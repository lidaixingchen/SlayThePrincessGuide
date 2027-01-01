import { START } from './catalog.ts'
import { walkContextKey } from './walk-progress.ts'
import type { WalkNote } from './walk-progress.ts'
import type { WalkActionRecord } from './walk-actions.ts'
import {
  availableActions,
  chooseAction,
  continueRoute,
  nextActionContext,
  openingContext,
  phaseFor,
} from './route-operations.ts'
import type { ActionOutcome, AvailableAction, RouteContext, RouteStop } from './route-operations.ts'
import type { MapConditions, MapValue } from './map-path.ts'
import { menuOperations } from './route-bindings.ts'
import type { LocatedOperation } from './route-bindings.ts'
import { positionBinding, positionIndex } from './map-positions.ts'
import { validRouteFacts } from './route-facts.ts'

export interface RouteAnchor {
  position: string
  origin: string
  phase: string
  menu: string
  facts: MapConditions
  opening?: true
}

export interface RecordedTransition {
  operationId?: string
  origin: string
  phase: string
  from: string
  position: string
  destination: string
  menu: string
  stop?: RouteStop
  events: readonly string[]
  set: MapConditions
  cleared: string[]
}

export interface RouteFrame {
  context: RouteContext
  boundary?: ActionOutcome
}

export interface ScriptTurn {
  action?: AvailableAction
  result: ActionOutcome
  occurrence: number
  source: string
}

export const scriptWalkKey: string = walkContextKey({
  key: START,
  origin: '',
  track: null,
  branch: 'script',
})

export function knownFacts(facts: MapConditions): MapConditions {
  return Object.fromEntries(
    Object.entries(facts).filter(
      ([, value]: [string, MapValue | undefined]): boolean => value !== undefined,
    ),
  )
}

export function sameFacts(a: MapConditions, b: MapConditions): boolean {
  return (
    Object.keys(a).length === Object.keys(b).length &&
    Object.keys(a).every((key: string): boolean => a[key] === b[key])
  )
}

function sameList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((item: string, index: number): boolean => item === b[index])
}

export function sameTransition(a?: RecordedTransition, b?: RecordedTransition): boolean {
  if (!a || !b) return a === b
  return (
    Object.keys(b).every((key: string): boolean => Object.hasOwn(a, key)) &&
    (!b.stop || Object.keys(b.stop).every((key: string): boolean => key === 'kind' || key === 'ref')) &&
    a.operationId === b.operationId &&
    a.origin === b.origin &&
    a.phase === b.phase &&
    a.from === b.from &&
    a.position === b.position &&
    a.destination === b.destination &&
    a.menu === b.menu &&
    a.stop?.kind === b.stop?.kind &&
    a.stop?.ref === b.stop?.ref &&
    Array.isArray(b.events) &&
    Array.isArray(b.cleared) &&
    !!b.set &&
    typeof b.set === 'object' &&
    !Array.isArray(b.set) &&
    sameList(a.events, b.events) &&
    sameList(a.cleared, b.cleared) &&
    sameFacts(a.set, b.set)
  )
}

export function routeAnchor(context: RouteContext): RouteAnchor {
  const { position, origin, phase, menu, facts }: RouteContext = context
  return { position, origin, phase, menu, facts: knownFacts(facts) }
}

// 逐步记录赋值和清除的事实。新游戏的初值由脚本给出，存档只保存起点及其后的变化。
export function recordTransition(
  context: RouteContext,
  action: AvailableAction | undefined,
  result: ActionOutcome,
): RecordedTransition {
  const changed: Partial<Record<string, MapValue>> = {}
  const cleared: string[] = []
  for (const [key, value] of Object.entries(result.after)) {
    if (value !== undefined && value !== context.facts[key]) changed[key] = value
  }
  for (const key of Object.keys(context.facts)) {
    if (context.facts[key] !== undefined && result.after[key] === undefined) cleared.push(key)
  }
  return {
    ...(action && { operationId: action.operationId }),
    origin: context.origin,
    phase: context.phase,
    from: context.position,
    position: action?.position ?? context.position,
    destination: result.destination,
    menu: context.menu,
    stop: result.stop,
    events: [...result.events],
    set: changed,
    cleared: cleared.sort(),
  }
}

export function applyTransition(facts: MapConditions, move: RecordedTransition): MapConditions {
  const after: Partial<Record<string, MapValue>> = { ...facts, ...move.set }
  for (const name of move.cleared) delete after[name]
  return after
}

export function scriptTurns(frame: RouteFrame): ScriptTurn[] {
  const { context, boundary }: RouteFrame = frame
  const base: Pick<ScriptTurn, 'occurrence' | 'source'> = {
    occurrence: context.occurrence,
    source: context.menu,
  }
  if (boundary)
    return continueRoute(context, boundary).map(
      (result: ActionOutcome): ScriptTurn => ({ ...base, result }),
    )
  return availableActions(context).flatMap((action: AvailableAction): ScriptTurn[] =>
    chooseAction(context, action).map((result: ActionOutcome): ScriptTurn => ({ ...base, action, result })),
  )
}

export function previewTurn(frame: RouteFrame, turn: ScriptTurn): RouteFrame {
  const { context }: RouteFrame = frame
  const { result }: ScriptTurn = turn
  const menu: RouteContext | undefined = nextActionContext(context, result)
  if (menu) return { context: menu }
  return {
    context: {
      origin: context.origin,
      position: result.destination,
      phase: result.stop.kind,
      menu: result.stop.ref,
      occurrence: context.occurrence + 1,
      facts: result.after,
      assumptions: result.assumptions,
      constraints: result.constraints,
      chapterHistory: result.chapterHistory,
      preview: result.preview,
    },
    boundary: result,
  }
}

export function beginOpening(): WalkNote {
  const initial: RouteContext = openingContext()
  const note: WalkNote = beginScriptWalk(initial)
  note.start.at = { ...routeAnchor(initial), facts: {}, opening: true }
  return note
}

export function beginScriptWalk(context: RouteContext): WalkNote {
  if (context.preview || Object.keys(context.assumptions ?? {}).length || context.constraints?.length)
    throw new Error('steps')
  const at: RouteAnchor = routeAnchor(context)
  if (!validRouteFacts(at.facts)) throw new Error('steps')
  return {
    revision: 0,
    cursor: context.menu,
    start: { stepId: context.menu, kind: 'script', at },
    history: [],
  }
}

function initialFrame(note: WalkNote): RouteFrame {
  const at: RouteAnchor | undefined = note.start.at
  if (
    note.start.kind !== 'script' ||
    !at ||
    !validAnchor(at) ||
    at.menu !== note.start.stepId ||
    note.start.anchor !== undefined ||
    note.start.facts !== undefined
  )
    throw new Error('steps')
  const context: RouteContext = at.opening ? openingContext() : { ...at, occurrence: 1 }
  if (
    context.menu !== at.menu ||
    context.origin !== at.origin ||
    context.position !== at.position ||
    context.phase !== at.phase ||
    (at.opening && Object.keys(at.facts).length)
  )
    throw new Error('steps')
  return { context }
}

export function validAnchor(at: RouteAnchor): boolean {
  if (
    !at ||
    at.phase !== phaseFor(at.origin) ||
    !validRouteFacts(at.facts) ||
    (at.opening !== undefined && at.opening !== true) ||
    Object.keys(at).some(
      (key: string): boolean => !['origin', 'position', 'phase', 'menu', 'facts', 'opening'].includes(key),
    )
  )
    return false
  return menuOperations(at.menu).some(
    (action: LocatedOperation): boolean => action.origin === at.origin && action.from === at.position,
  )
}

function cursor(frame: RouteFrame): string | null {
  return frame.boundary?.stop.kind === 'ending' ? null : frame.context.menu
}

function record(frame: RouteFrame, turn: ScriptTurn, next: RouteFrame, index: number): WalkActionRecord {
  const { context }: RouteFrame = frame
  const scene: string = positionBinding(positionIndex(context.position)!)!.key
  return {
    scene,
    origin: context.origin,
    stepId: context.menu,
    menu: context.menu,
    option: turn.action?.option ?? 'continue',
    occurrence: index,
    nextStepId: cursor(next),
    before: {},
    after: {},
    transition: recordTransition(context, turn.action, turn.result),
  }
}

function confirmed(
  frame: RouteFrame,
  option: string,
  operationId: string | undefined,
): ScriptTurn | undefined {
  const { context, boundary }: RouteFrame = frame
  const action: AvailableAction | undefined = boundary
    ? undefined
    : availableActions(context).find(
        (choice: AvailableAction): boolean =>
          choice.option === option && choice.operationId === operationId,
      )
  if (!action && (!boundary || operationId || option !== 'continue')) return
  const results: ActionOutcome[] = action
    ? chooseAction(context, action)
    : continueRoute(context, boundary!)
  if (results.length !== 1 || results[0]!.preview) return
  return { action, result: results[0]!, source: context.menu, occurrence: context.occurrence }
}

export function restoreScriptWalk(note: WalkNote): RouteFrame {
  let frame: RouteFrame = initialFrame(note)
  for (const [index, item] of note.history.entries()) {
    const turn: ScriptTurn | undefined = confirmed(frame, item.option, item.transition?.operationId)
    if (!turn) throw new Error('steps', { cause: index })
    const next: RouteFrame = previewTurn(frame, turn)
    const expected: WalkActionRecord = record(frame, turn, next, index)
    if (
      item.stepId !== expected.stepId ||
      item.menu !== expected.menu ||
      item.origin !== expected.origin ||
      item.scene !== expected.scene ||
      item.occurrence !== index ||
      item.nextStepId !== expected.nextStepId ||
      Object.keys(item.before).length ||
      Object.keys(item.after).length ||
      !sameTransition(expected.transition, item.transition)
    )
      throw new Error('steps', { cause: index })
    frame = next
  }
  if (cursor(frame) !== note.cursor) throw new Error('steps', { cause: note.history.length })
  return frame
}

export function confirmScriptTurn(note: WalkNote, selection: ScriptTurn): WalkNote {
  if (
    selection.result.preview ||
    note.cursor === null ||
    selection.source !== note.cursor ||
    selection.occurrence !== note.history.length + 1
  )
    return note
  const frame: RouteFrame = restoreScriptWalk(note)
  const turn: ScriptTurn | undefined = confirmed(
    frame,
    selection.action?.option ?? 'continue',
    selection.action?.operationId,
  )
  if (
    !turn ||
    !sameTransition(
      recordTransition(frame.context, turn.action, turn.result),
      recordTransition(frame.context, selection.action, selection.result),
    )
  )
    return note
  const next: RouteFrame = previewTurn(frame, turn)
  const row: WalkActionRecord = record(frame, turn, next, note.history.length)
  return { ...note, history: [...note.history, row], cursor: row.nextStepId }
}

export function rewindScriptWalk(note: WalkNote, keep: number = note.history.length - 1): WalkNote {
  if (keep < 0 || keep >= note.history.length || !Number.isInteger(keep)) return note
  const earlier: WalkNote = {
    ...note,
    history: note.history.slice(0, keep),
    cursor: note.history[keep]!.stepId,
  }
  restoreScriptWalk(earlier)
  return earlier
}
