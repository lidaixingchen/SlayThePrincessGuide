import {
  availableActions,
  canFollowMenu,
  chooseAction,
  enterChapter,
  phaseFor,
} from './route-operations.ts'
import type { ActionOutcome, AvailableAction, RouteContext, RouteStop } from './route-operations.ts'
import type { MapConditions, MapValue } from './map-path.ts'
import { optionOperations } from './route-bindings.ts'
import type { LocatedOperation } from './route-bindings.ts'
import { applyTransition, knownFacts, recordTransition, sameFacts } from './route-session.ts'
import type { RecordedTransition, RouteAnchor } from './route-session.ts'
import type { WalkActionRecord, WalkConditions, WalkRoute } from './walk-actions.ts'
import type { WalkNote } from './walk-progress.ts'
import type { MenuItem } from './menu-spec.ts'
import { chapterOneBasement } from './menu-opening.ts'
import type { FactConstraint } from './route-conditions.ts'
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

export interface WalkState {
  facts: MapConditions
  constraints?: readonly FactConstraint[]
  arrivals?: readonly RouteStop[]
  menu?: string
  position?: string
  origin?: string
}

// 只在重放时推导已确认停点必需的事实。撤销这次确认后，相应的约束随之消失。
function observedState(state: WalkState, action: WalkActionRecord, move: RecordedTransition): WalkState {
  const facts: MapConditions = applyTransition(state.facts, move)
  if (!move.operationId || (!action.observed && !state.constraints?.length)) return { facts }
  const context: RouteContext = {
    position: move.from,
    menu: move.menu,
    origin: move.origin,
    phase: move.phase,
    occurrence: action.occurrence + 1,
    facts: withBlade(state.facts, action.before),
    constraints: state.constraints,
  }
  const outcomes: ActionOutcome[] = chooseAction(context, {
    operationId: move.operationId,
    position: move.position,
    menu: move.menu,
    option: action.option,
    occurrence: context.occurrence,
  }).filter((outcome: ActionOutcome): boolean => outcome.stop.ref === move.stop?.ref)
  const first: ActionOutcome | undefined = outcomes[0]
  if (!first) return { facts }
  const assumptions: MapConditions = Object.fromEntries(
    Object.entries(first.assumptions).filter(
      ([name, value]: [string, MapValue | undefined]): boolean =>
        !name.includes('>') &&
        facts[name] === undefined &&
        outcomes.every((outcome: ActionOutcome): boolean => outcome.assumptions[name] === value),
    ),
  )
  const constraints: FactConstraint[] = first.constraints.filter((test: FactConstraint): boolean =>
    outcomes.every((outcome: ActionOutcome): boolean =>
      outcome.constraints.some(
        (other: FactConstraint): boolean =>
          test.name === other.name &&
          test.min === other.min &&
          test.max === other.max &&
          test.exclude === other.exclude &&
          test.value === other.value &&
          test.truthy === other.truthy,
      ),
    ),
  )
  return { facts: projectedFacts({ facts, assumptions }), constraints }
}

// 同一条已确认记录会用于候选、定位和回退。只复用与当时事实相同的入章结果。
const entered: WeakMap<RecordedTransition, { before: MapConditions; state: WalkState }> = new WeakMap()

export function walkState(route: WalkRoute, note?: WalkNote): WalkState {
  let facts: MapConditions = note?.start.at?.facts ?? note?.start.facts ?? route.facts
  let state: WalkState = { facts }
  for (const action of note?.history ?? []) {
    const move: RecordedTransition | undefined = action.transition
    if (!move) {
      state = { facts, constraints: state.constraints, arrivals: state.arrivals }
      continue
    }
    const seen: WalkState = observedState(state, action, move)
    facts = seen.facts
    state = {
      ...seen,
      position: move.destination,
      origin: move.origin,
      menu: move.stop?.kind === 'menu' ? move.stop.ref : undefined,
    }
    if (move.stop?.kind !== 'chapter') continue
    const prior: { before: MapConditions; state: WalkState } | undefined = entered.get(move)
    if (prior && !state.constraints?.length && sameFacts(prior.before, facts)) {
      state = prior.state
      facts = state.facts
      continue
    }
    const context: RouteContext = {
      origin: move.origin,
      menu: move.menu,
      position: move.from,
      phase: move.phase,
      occurrence: action.occurrence + 1,
      facts,
      constraints: state.constraints,
    }
    const entries: ActionOutcome[] = enterChapter(context, {
      after: facts,
      destination: move.destination,
      stop: move.stop,
      assumptions: {},
      constraints: state.constraints ?? [],
      events: [],
      preview: false,
    })
    if (entries.length) {
      facts = Object.fromEntries(
        Object.entries(entries[0]!.after).filter(([name, value]: [string, MapValue | undefined]): boolean =>
          entries.every((entry: ActionOutcome): boolean => entry.after[name] === value),
        ),
      )
      const first: ActionOutcome = entries[0]!
      const known: boolean =
        first.stop.kind === 'menu' &&
        entries.every(
          (entry: ActionOutcome): boolean =>
            entry.stop.kind === 'menu' &&
            entry.stop.ref === first.stop.ref &&
            entry.destination === first.destination,
        )
      state = {
        facts,
        arrivals: entries.map((entry: ActionOutcome): RouteStop => entry.stop),
        ...(known && { menu: first.stop.ref, position: first.destination, origin: move.origin }),
      }
    }
    if (!context.constraints?.length) entered.set(move, { before: context.facts, state })
  }
  return state
}

export function walkFacts(route: WalkRoute, note?: WalkNote): MapConditions {
  return walkState(route, note).facts
}

// 玩家确认在游戏里做出的选择后，只记录同一实际停点下确定的赋值与授予。
function observedTransition(
  context: RouteContext,
  action: AvailableAction,
  results: ActionOutcome[],
): RecordedTransition {
  const first: ActionOutcome = results[0]!
  const move: RecordedTransition = recordTransition(context, action, first)
  if (results.length === 1) return move
  const changes: Partial<Record<string, MapValue>> = {}
  for (const [name, value] of Object.entries(move.set)) {
    if (results.every((result: ActionOutcome): boolean => result.after[name] === value))
      changes[name] = value
  }
  move.set = changes
  move.cleared = Object.keys(context.facts)
    .filter(
      (key: string): boolean =>
        context.facts[key] !== undefined &&
        changes[key] === undefined &&
        results.some((result: ActionOutcome): boolean => result.after[key] !== context.facts[key]),
    )
    .sort()
  move.events = first.events.filter((event: string, index: number): boolean =>
    results.every((result: ActionOutcome): boolean => result.events[index] === event),
  )
  return move
}

export function walkOutcomes(
  item: MenuItem,
  origin: string,
  state: WalkConditions,
  current: WalkState,
  history: readonly WalkActionRecord[],
): RecordedTransition[] {
  const { facts, constraints }: WalkState = current
  const option: string = item.id
  const options: readonly LocatedOperation[] = optionOperations(option)
  if (!options.length) return []
  const last: RecordedTransition | undefined = history.findLast(
    (item: WalkActionRecord): boolean => !!item.transition,
  )?.transition
  const candidates: LocatedOperation[] = options.filter(
    (item: LocatedOperation): boolean => item.origin === origin,
  )
  const group: readonly LocatedOperation[] = candidates.length ? candidates : options
  const operation: LocatedOperation =
    group.find(
      (item: LocatedOperation): boolean => item.from === last?.destination && item.menu === last.stop?.ref,
    ) ??
    group.find((item: LocatedOperation): boolean => item.from === last?.position) ??
    group[0]!
  if (
    last?.stop &&
    !(current.arrivals ?? [last.stop]).some((stop: RouteStop): boolean =>
      canFollowMenu(stop, operation.menu, facts),
    )
  )
    return []
  // 楼梯的两种走法在游戏中共用一句选项。按玩家实际选择的持刀状态进入地下室。
  const blade: WalkConditions['blade'] =
    state.blade ?? (option === chapterOneBasement ? item.bladeAfter : undefined)
  if (blade && typeof facts.blade === 'boolean' && facts.blade !== (blade === 'armed')) return []
  const selected: MapConditions = withBlade(facts, { blade })
  // 接续棋局前，玩家已在入口确认款待进度。棋局已经开始时直接核对结果。
  const meal: MapConditions = item.hospitalityBefore
    ? {
        happyEaten: state.hospitality === 'ate',
        happyRefusedFood: state.hospitality === 'refused',
        happyPlayed: false,
      }
    : {}
  for (const [name, value] of Object.entries(meal))
    if (facts[name] !== undefined && facts[name] !== value) return []
  const context: RouteContext = {
    origin: operation.origin,
    position: operation.from,
    menu: operation.menu,
    phase: phaseFor(operation.origin),
    occurrence: history.length + 1,
    facts: { ...selected, ...meal },
    constraints,
  }
  const located: AvailableAction | undefined = availableActions(context).find(
    (item: AvailableAction): boolean => item.option === option,
  )
  if (!located) return []
  const source: LocatedOperation | undefined = group.find(
    (item: LocatedOperation): boolean => item.id === located.operationId,
  )
  if (!source) return []
  context.position = source.from
  const action: AvailableAction = { ...located, from: source.from }
  const outcomes: ActionOutcome[] = chooseAction(context, action)
  const byStop: Map<string, ActionOutcome[]> = new Map()
  for (const outcome of outcomes) {
    const same: ActionOutcome[] = byStop.get(outcome.stop.ref) ?? []
    same.push(outcome)
    byStop.set(outcome.stop.ref, same)
  }
  return [...byStop.values()].map(
    (results: ActionOutcome[]): RecordedTransition => observedTransition(context, action, results),
  )
}
