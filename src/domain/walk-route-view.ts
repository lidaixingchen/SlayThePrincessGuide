import conditionalMenus from '../data/conditional-menus.json' with { type: 'json' }
import type { Tier } from './catalog.ts'
import { eventPoint, eventsAt, eventsForExit } from './map-events.ts'
import type { EventEntry, EventQuery } from './map-events.ts'
import { originAt, routeExits, visible, vertices } from './navigation.ts'
import type { MapExit, MapRouteResult, MapStepLocation } from './navigation.ts'
import type { ReadingMode } from './reading.ts'
import type { WalkAction, WalkActionIdentity, WalkActionRecord, WalkRoute } from './walk-actions.ts'
import { walkState, walkMenuContext } from './walk-transitions.ts'
import type { WalkState } from './walk-transitions.ts'
import { menuOperations } from './route-bindings.ts'
import type { LocatedOperation } from './route-bindings.ts'
import { knownFacts } from './route-session.ts'
import { phaseFor } from './route-operations.ts'
import type { RouteContext } from './route-operations.ts'
import { readableActions } from './route-reading.ts'
import { exitForAction } from './walk-map.ts'
import type { WalkContext, WalkNote } from './walk-progress.ts'

const eventPrefix: string = 'event:'
const gameEvents: readonly string[] = conditionalMenus.gameNight.goals

// 攻略可概括中间对话。接续时优先展示上一项确认后的第一个实际菜单。
export function walkMenus(
  route: WalkRoute,
  note: WalkNote | undefined,
  actions: readonly WalkAction[],
  level: Tier,
): RouteContext[] {
  const state: WalkState = walkState(route, note)
  const menus: Map<string, RouteContext> = new Map()
  if (state.menu && state.position) {
    const matches: LocatedOperation[] = menuOperations(state.menu).filter(
      (entry: LocatedOperation): boolean => entry.from === state.position,
    )
    const current: LocatedOperation | undefined =
      matches.find((entry: LocatedOperation): boolean => entry.origin === state.origin) ?? matches[0]
    if (current) {
      const context: RouteContext = {
        menu: state.menu,
        position: state.position,
        origin: current.origin,
        facts: knownFacts(state.facts),
        constraints: state.constraints,
        phase: phaseFor(current.origin),
        occurrence:
          (note?.history.filter(
            (record: WalkActionRecord): boolean => record.transition?.menu === state.menu,
          ).length ?? 0) + 1,
      }
      if (readableActions(context, level).length) menus.set(state.menu, context)
    }
  }
  for (const action of actions) {
    const move: WalkActionIdentity['transition'] = action.transition
    if (!move || menus.has(move.menu)) continue
    const context: RouteContext = walkMenuContext(move, state, action.before)
    if (readableActions(context, level).length) menus.set(move.menu, context)
  }
  return [...menus.values()]
}

interface ChoiceInput<T extends WalkActionIdentity> {
  plan: MapRouteResult
  step?: string
  point: number
  actions: readonly T[]
  level: Tier
  readable?: (point: number) => boolean
}

export function walkChoiceExits<T extends WalkActionIdentity>({
  plan,
  step,
  point,
  actions,
  level,
  readable,
}: ChoiceInput<T>): ReadonlyMap<T, MapExit> {
  const allow = (id: number): boolean => visible(id, level) && (readable?.(id) ?? true)
  const exact: MapStepLocation | undefined = plan.steps.find(
    (location: MapStepLocation): boolean => step !== undefined && location.id === step,
  )
  const last: number = exact?.index ?? plan.nodes.lastIndexOf(point)
  const stage: number = exact ? plan.steps.indexOf(exact) : -1
  const matches: Map<T, MapExit> = new Map()
  if (!actions.length || last < 0 || !allow(point)) return matches
  const previous: number = stage > 0 ? Math.min(last, plan.steps[stage - 1]!.index + 1) : 0
  const end: number = stage < 0 ? last : (plan.steps[stage + 1]?.index ?? last)
  const distance: Map<T, number> = new Map()
  // 一步内可能经过多个菜单，只采用离当前操作最近且能唯一对应选项的分岔。
  for (let index: number = previous; index <= end; index++) {
    if (!allow(plan.nodes[index]!)) {
      if (index > last) break
      matches.clear()
      distance.clear()
      continue
    }
    const exits: MapExit[] = routeExits(plan, index, level, { allowed: allow })
    for (const action of actions) {
      const exit: MapExit | undefined = exitForAction(exits, action)
      if (!exit) continue
      const gap: number = Math.abs(index - last)
      if ((distance.get(action) ?? Infinity) <= gap) continue
      matches.set(action, exit)
      distance.set(action, gap)
    }
  }
  return matches
}

export interface WalkArrival {
  exit: MapExit
  history: readonly WalkActionRecord[]
}

// 只取实际带到本步骤的操作。同一菜单内的后续选择不会提前计入下一段路。
export function walkArrival(
  plan: MapRouteResult,
  step: string | undefined,
  history: readonly WalkActionRecord[] | undefined,
  level: Tier,
  readable?: (point: number) => boolean,
): WalkArrival | undefined {
  if (!step || !history || history.at(-1)?.nextStepId !== step) return
  const index: number = history.findLastIndex((row: WalkActionRecord): boolean => row.stepId !== step)
  const record: WalkActionRecord | undefined = history[index]
  if (!record || record.nextStepId !== step) return
  const from: MapStepLocation | undefined = plan.steps.find(
    (item: MapStepLocation): boolean => item.id === record.stepId,
  )
  const to: MapStepLocation | undefined = plan.steps.find(
    (item: MapStepLocation): boolean => item.id === step,
  )
  if (!from || !to || from.index >= to.index) return
  const exit: MapExit | undefined = walkChoiceExits({
    plan,
    point: from.point,
    step: record.stepId,
    actions: [record],
    level,
    readable,
  }).get(record)
  if (!exit) return
  const path: number[] = [exit.source, ...exit.via, exit.destination]
  const visited: number[] = plan.nodes.slice(from.index, to.index + 1)
  const start: number = visited.lastIndexOf(exit.source)
  if (start < 0 || !path.every((point: number, n: number): boolean => visited[start + n] === point)) return
  return { exit, history: history.slice(0, index + 1) }
}

export type WalkEventTiming = 'check' | 'here' | 'next'
export interface WalkEventRow {
  entry: EventEntry
  timing: WalkEventTiming
}
interface EventInput extends EventQuery {
  context: WalkContext
  point: number
  mode: ReadingMode
  preview: boolean
  exit?: MapExit
  arrival?: WalkArrival
  events?: ReadonlySet<string>
}

export function verifiedWalkEvents(
  history: readonly Pick<WalkActionRecord, 'option' | 'transition'>[],
): ReadonlySet<string> {
  return new Set(
    history.flatMap(
      ({ option, transition }: Pick<WalkActionRecord, 'option' | 'transition'>): readonly string[] =>
        option.startsWith(eventPrefix) ? [option.slice(eventPrefix.length)] : (transition?.events ?? []),
    ),
  )
}

export function canCheckWalkEvent(
  target: string | undefined,
  id: string,
  events?: ReadonlySet<string>,
): boolean {
  if (!target || !gameEvents.includes(target) || !gameEvents.includes(id)) return true
  return !!events?.has(id)
}

export function routeStepEvents(options: EventInput): WalkEventRow[] {
  const { context, point, mode, preview, exit, arrival, events, ...query }: EventInput = options
  const rows: Map<string, WalkEventRow> = new Map()
  const target: string | undefined = context.track?.id
  const origin: string =
    vertices[point]?.key === context.key ? context.origin : originAt(point, context.origin)
  function add(entry: EventEntry, timing: WalkEventTiming, source: string = origin): void {
    const { item, event }: EventEntry = entry
    if (event.kind === 'note' || event.kind === 'global') return
    if (!event.verified || entry.status === 'conflict' || rows.has(item.id)) return
    if (mode !== 'full' && target !== item.id && !entry.collected) return
    const entryOrigin: string = event.key === context.key ? context.origin : source
    if (event.origins.length && !event.origins.includes(entryOrigin)) return
    if (!canCheckWalkEvent(target, item.id, events)) return
    rows.set(item.id, { entry, timing })
  }
  function along(branch: MapExit, history?: readonly WalkActionRecord[]): void {
    const pathQuery: EventQuery = { ...query, path: branch.outcome }
    function include(entry: EventEntry, source: string): void {
      if (!history) {
        add(entry, 'next', source)
        return
      }
      if (entry.status !== 'satisfied' || entry.event.kind !== 'action') return
      const steps: readonly (readonly string[])[] = entry.event.action?.steps ?? []
      const offset: number = history.length - steps.length
      if (
        offset < 0 ||
        !steps.every((choices: readonly string[], index: number): boolean =>
          choices.includes(history[offset + index]!.option),
        )
      )
        return
      add(entry, 'check', source)
    }
    for (const node of [...branch.via, branch.destination]) {
      const source: string = originAt(node, origin)
      for (const entry of eventsAt(node, { ...pathQuery, origin: source })) {
        if (eventPoint(entry.event) !== node || entry.event.edge) continue
        include(entry, source)
      }
    }
    for (const arrow of branch.arrows) {
      for (const entry of eventsForExit([branch.source, branch.destination, arrow], pathQuery))
        include(entry, originAt(branch.destination, origin))
    }
  }
  if (!preview && mode === 'full' && arrival) along(arrival.exit, arrival.history)
  for (const entry of eventsAt(point, { ...query, origin })) {
    if (eventPoint(entry.event) !== point || entry.event.edge) continue
    const reached: boolean = !preview && (events?.has(entry.item.id) ?? false)
    const canCheckHere: boolean =
      !preview &&
      entry.event.kind === 'action' &&
      entry.status === 'satisfied' &&
      !entry.event.requires?.length &&
      !entry.event.conditions.length
    add(entry, reached || canCheckHere ? 'check' : 'here')
  }
  if (!preview && mode === 'full' && exit) along(exit)
  return [...rows.values()]
}
