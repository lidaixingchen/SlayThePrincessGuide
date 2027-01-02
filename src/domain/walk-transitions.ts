import {
  availableActions,
  openingContext,
  chooseAction,
  enterChapter,
  phaseFor,
} from './route-operations.ts'
import { approachMenu, possibleStop, sharedFacts } from './walk-links.ts'
import type { ActionOutcome, AvailableAction, RouteContext, RouteStop } from './route-operations.ts'
import type { MapConditions, MapValue } from './map-path.ts'
import { optionOperations } from './route-bindings.ts'
import type { LocatedOperation } from './route-bindings.ts'
import { applyTransition, knownFacts, recordTransition, sameTransition } from './route-session.ts'
import type { RecordedTransition, RouteAnchor } from './route-session.ts'
import type { WalkAction, WalkActionRecord, WalkConditions, WalkRoute } from './walk-actions.ts'
import type { WalkNote } from './walk-progress.ts'
import type { MenuItem } from './menu-spec.ts'
import { chapterOneBasement } from './menu-opening.ts'
import conditionalMenus from '../data/conditional-menus.json' with { type: 'json' }
import type { ActionFacts, FactConstraint } from './route-conditions.ts'
import { projectedFacts } from './route-conditions.ts'

function withBlade(facts: MapConditions, state: WalkConditions): MapConditions {
  return state.blade ? { ...facts, blade: state.blade === 'armed' } : facts
}

export function guideAnchor(
  move: RecordedTransition,
  facts: MapConditions,
  before: WalkConditions,
): RouteAnchor {
  return {
    position: move.from,
    origin: move.origin,
    menu: move.menu,
    phase: move.phase,
    facts: knownFacts(withBlade(facts, before)),
  }
}

export interface WalkArrival extends ActionFacts {
  stop?: RouteStop
  position?: string
  origin?: string
}

export interface WalkState {
  facts: MapConditions
  constraints?: readonly FactConstraint[]
  paths?: readonly WalkArrival[]
  menu?: string
  position?: string
  origin?: string
}

interface ScriptMove {
  context: RouteContext
  action: AvailableAction
  result: ActionOutcome
}

type ScriptItem = Pick<MenuItem, 'id' | 'bladeAfter' | 'hospitalityBefore'>

// 同一条确认记录在下一句、撤销和读档时共享实际来路。序列化只保留已确认的事实。
const routes: WeakMap<RecordedTransition, readonly ScriptMove[]> = new WeakMap()
const replayed: WeakMap<WalkActionRecord, { before: WalkState; after: WalkState }> = new WeakMap()
const origins: WeakMap<MapConditions, Map<WalkConditions['blade'], WalkState>> = new WeakMap()

function sharedState(candidates: readonly WalkArrival[]): WalkState {
  const paths: readonly WalkArrival[] =
    candidates.length === 1
      ? candidates
      : [
          ...new Map(
            candidates.map((candidate: WalkArrival): [string, WalkArrival] => [
              JSON.stringify(candidate),
              candidate,
            ]),
          ).values(),
        ]
  const first: WalkArrival = paths[0]!
  const placed: boolean = paths.every(
    (path: WalkArrival): boolean =>
      path.position === first.position &&
      path.origin === first.origin &&
      path.stop?.kind === first.stop?.kind &&
      path.stop?.ref === first.stop?.ref,
  )
  const constraints: FactConstraint[] = (first.constraints ?? []).filter((test: FactConstraint): boolean =>
    paths.every(
      (path: WalkArrival): boolean =>
        path.constraints?.some(
          (other: FactConstraint): boolean =>
            test.name === other.name &&
            test.min === other.min &&
            test.max === other.max &&
            test.exclude === other.exclude &&
            test.value === other.value &&
            test.truthy === other.truthy,
        ) ?? false,
    ),
  )
  return {
    paths,
    facts: sharedFacts(paths.map((path: WalkArrival): MapConditions => path.facts)),
    ...(constraints.length && { constraints }),
    ...(placed && {
      position: first.position,
      origin: first.origin,
      menu: first.stop?.kind === 'menu' ? first.stop.ref : undefined,
    }),
  }
}

// 展开某个可选菜单时，只使用能走到这个菜单的操作前史。选择本身尚未发生。
export function walkMenuContext(
  move: RecordedTransition,
  state: WalkState,
  before: WalkConditions,
): RouteContext {
  const paths: readonly ScriptMove[] | undefined = routes.get(move)
  const prior: WalkState = paths?.length
    ? sharedState(
        paths.map(
          ({ context }: ScriptMove): WalkArrival => ({
            facts: context.facts,
            constraints: context.constraints,
          }),
        ),
      )
    : state
  return {
    ...guideAnchor(move, prior.facts, before),
    constraints: prior.constraints,
    occurrence: paths?.[0]?.context.occurrence ?? 1,
  }
}

function arrivals({ context, result }: ScriptMove, observed: boolean): WalkArrival[] {
  const onward: ActionOutcome[] = enterChapter(context, result)
  return (onward.length ? onward : [result]).map((entry: ActionOutcome): WalkArrival => {
    const facts: MapConditions = entry.after
    const assumptions: MapConditions = Object.fromEntries(
      Object.entries(entry.assumptions).filter(
        ([key]: [string, MapValue | undefined]): boolean => !key.includes('>') && facts[key] === undefined,
      ),
    )
    return {
      stop: entry.stop,
      origin: context.origin,
      position: entry.destination,
      facts: observed ? projectedFacts({ facts, assumptions }) : facts,
      ...(entry.constraints.length && { constraints: entry.constraints }),
      ...(entry.chapterHistory && { chapterHistory: entry.chapterHistory }),
      ...(!observed && Object.keys(assumptions).length && { assumptions }),
    }
  })
}

function replay(
  state: WalkState,
  action: WalkActionRecord,
  history: readonly WalkActionRecord[],
): WalkState {
  const move: RecordedTransition | undefined = action.transition
  if (!move) return state
  let matches: readonly ScriptMove[] | undefined = routes.get(move)
  if (!matches) {
    const item: ScriptItem = {
      id: action.option,
      bladeAfter: action.after.blade,
      ...(move.menu === conditionalMenus.gameNight.parlor &&
        action.before.hospitality && {
          hospitalityBefore: action.before.hospitality,
        }),
    }
    const possibilities: RecordedTransition[] = walkOutcomes(
      item,
      action.origin,
      action.before,
      state,
      history,
    )
    const recorded: RecordedTransition | undefined = move.stop
      ? possibilities.find((candidate: RecordedTransition): boolean => sameTransition(candidate, move))
      : sharedTransition(possibilities, state.facts)
    if (recorded && sameTransition(recorded, move)) matches = routes.get(recorded)
  }
  if (!matches?.length) return { facts: applyTransition(state.facts, move) }
  return sharedState(
    matches.flatMap((path: ScriptMove): WalkArrival[] => arrivals(path, !!action.observed)),
  )
}

let forest: WalkState | undefined

function initialState(route: WalkRoute, note?: WalkNote): WalkState {
  if (note?.start.at?.opening) {
    if (!forest) {
      const start: RouteContext = openingContext()
      forest = { facts: start.facts, menu: start.menu, position: start.position, origin: start.origin }
    }
    return forest
  }
  const initial: MapConditions = note?.start.at?.facts ?? note?.start.facts ?? route.facts
  const anchor: WalkConditions | undefined = note?.start.anchor?.conditions
  const starts: Map<WalkConditions['blade'], WalkState> = origins.get(initial) ?? new Map()
  const state: WalkState = starts.get(anchor?.blade) ?? {
    facts: anchor?.blade && initial.blade === undefined ? withBlade(initial, anchor) : initial,
  }
  starts.set(anchor?.blade, state)
  origins.set(initial, starts)
  return state
}

export function walkState(route: WalkRoute, note?: WalkNote): WalkState {
  let state: WalkState = initialState(route, note)
  const history: readonly WalkActionRecord[] = note?.history ?? []
  for (const [index, action] of history.entries()) {
    const cached: { before: WalkState; after: WalkState } | undefined = replayed.get(action)
    if (cached?.before === state) {
      state = cached.after
      continue
    }
    const after: WalkState = replay(state, action, history.slice(0, index))
    replayed.set(action, { before: state, after })
    state = after
  }
  return state
}

export function walkFacts(route: WalkRoute, note?: WalkNote): MapConditions {
  return walkState(route, note).facts
}

// 兼容多条来路时，先分别执行，再记录共同发生的变化。不同的地图落点留给后续选择区分。
function record(paths: readonly ScriptMove[], before: MapConditions): RecordedTransition {
  const { context, action, result }: ScriptMove = paths[0]!
  const sameStop: boolean = paths.every(
    ({ result: other }: ScriptMove): boolean =>
      other.stop.ref === result.stop.ref && other.stop.kind === result.stop.kind,
  )
  const after: MapConditions = sharedFacts(
    paths.map((path: ScriptMove): MapConditions => path.result.after),
  )
  const move: RecordedTransition = recordTransition({ ...context, facts: before }, action, {
    ...result,
    after,
  })
  if (!sameStop) delete move.stop
  if (
    !sameStop ||
    paths.some((path: ScriptMove): boolean => path.result.destination !== result.destination)
  )
    move.destination = move.from
  move.events = result.events.filter((event: string, index: number): boolean =>
    paths.every((path: ScriptMove): boolean => path.result.events[index] === event),
  )
  routes.set(move, paths)
  return move
}

export function sharedTransition(
  moves: readonly RecordedTransition[],
  facts: MapConditions,
): RecordedTransition | undefined {
  if (moves.length < 2) return moves[0]
  const paths: ScriptMove[] = moves.flatMap(
    (move: RecordedTransition): readonly ScriptMove[] => routes.get(move) ?? [],
  )
  return paths.length ? record(paths, facts) : undefined
}

function scriptMoves(
  item: ScriptItem,
  operation: LocatedOperation,
  state: WalkConditions,
  path: WalkArrival,
  occurrence: number,
  source: WalkState,
): ScriptMove[] {
  const option: string = item.id
  const facts: MapConditions | undefined = path.stop
    ? approachMenu(path.stop, operation.menu, path.facts, source)
    : path.facts
  if (!facts) return []
  const blade: WalkConditions['blade'] =
    state.blade ?? (option === chapterOneBasement ? item.bladeAfter : undefined)
  if (blade && typeof facts.blade === 'boolean' && facts.blade !== (blade === 'armed')) return []
  const meal: MapConditions = item.hospitalityBefore
    ? {
        happyEaten: state.hospitality === 'ate',
        happyRefusedFood: state.hospitality === 'refused',
        happyPlayed: false,
      }
    : {}
  for (const [name, value] of Object.entries(meal))
    if (facts[name] !== undefined && facts[name] !== value) return []
  const adjacent: boolean = path.stop?.ref === operation.menu
  const context: RouteContext = {
    origin: operation.origin,
    position: operation.from,
    menu: operation.menu,
    phase: phaseFor(operation.origin),
    occurrence,
    facts: { ...withBlade(facts, { blade }), ...meal },
    ...(adjacent && {
      constraints: path.constraints,
      assumptions: path.assumptions,
      chapterHistory: path.chapterHistory,
    }),
  }
  const located: AvailableAction | undefined = availableActions(context).find(
    (entry: AvailableAction): boolean => entry.option === option,
  )
  if (!located) return []
  const binding: LocatedOperation | undefined = optionOperations(option).find(
    (entry: LocatedOperation): boolean => entry.id === located.operationId,
  )
  if (!binding) return []
  context.position = binding.from
  const action: AvailableAction = { ...located, from: binding.from }
  return chooseAction(context, action)
    .filter((result: ActionOutcome): boolean => possibleStop(option, result.stop))
    .map((result: ActionOutcome): ScriptMove => ({ context, action, result }))
}

// 帮助中的例子必须逐个菜单走得通。试走不改写玩家的来路或授予。
export function followsExample(
  state: WalkState,
  options: readonly string[],
  actions: readonly WalkAction[],
  history: readonly WalkActionRecord[],
): boolean {
  function atMenu(
    path: WalkArrival,
    item: ScriptItem,
    origin: string,
    before: WalkConditions,
  ): ScriptMove[] {
    if (path.stop?.kind !== 'menu') return []
    const found: LocatedOperation[] = optionOperations(item.id).filter(
      (op: LocatedOperation): boolean => op.menu === path.stop!.ref,
    )
    const operation: LocatedOperation | undefined =
      found.find((op: LocatedOperation): boolean => op.origin === origin) ?? found[0]
    if (!operation) return []
    const occurrence: number =
      history.filter((entry: WalkActionRecord): boolean => entry.transition?.menu === operation.menu)
        .length + 1
    return scriptMoves(item, operation, before, path, occurrence, state)
  }
  function follows(path: WalkArrival, index: number): boolean {
    // 补选一条路径后，玩家仍应能在同一次到达的菜单上做出所有当前选择。
    if (index === options.length)
      return actions.every(
        (action: WalkAction): boolean =>
          action.transition?.menu === path.stop?.ref &&
          atMenu(path, action.item, action.origin, action.before).length > 0,
      )
    return atMenu(path, { id: options[index]! }, actions[0]!.origin, {}).some((move: ScriptMove): boolean =>
      arrivals(move, false).some((next: WalkArrival): boolean => follows(next, index + 1)),
    )
  }
  return actions.length > 0 && !!state.paths?.some((path: WalkArrival): boolean => follows(path, 0))
}

export function walkOutcomes(
  item: ScriptItem,
  origin: string,
  state: WalkConditions,
  current: WalkState,
  history: readonly WalkActionRecord[],
): RecordedTransition[] {
  const options: readonly LocatedOperation[] = optionOperations(item.id)
  if (!options.length) return []
  const candidates: LocatedOperation[] = options.filter(
    (entry: LocatedOperation): boolean => entry.origin === origin,
  )
  const group: readonly LocatedOperation[] = candidates.length ? candidates : options
  const byStop: Map<string, ScriptMove[]> = new Map()
  const occurrence: number =
    history.filter((entry: WalkActionRecord): boolean => entry.transition?.menu === group[0]!.menu).length +
    1
  for (const path of current.paths ?? [current]) {
    const operation: LocatedOperation =
      group.find(
        (candidate: LocatedOperation): boolean =>
          candidate.from === path.position || candidate.position === path.position,
      ) ?? group[0]!
    for (const move of scriptMoves(item, operation, state, path, occurrence, current)) {
      const key: string = move.result.stop.kind + '/' + move.result.stop.ref
      const entries: ScriptMove[] = byStop.get(key) ?? []
      entries.push(move)
      byStop.set(key, entries)
    }
  }
  return [...byStop.values()].map(
    (entries: ScriptMove[]): RecordedTransition => record(entries, current.facts),
  )
}
