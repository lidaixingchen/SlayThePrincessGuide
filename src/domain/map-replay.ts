import eventData from '../data/map-events.json' with { type: 'json' }
import { branches, outcomes } from './catalog.ts'
import type { Outcome, Pair } from './catalog.ts'
import { actionLabels, mapActions } from './map-actions.ts'
import type { MapAction } from './map-actions.ts'
import type { MapConditions, MapValue } from './map-path.ts'
import {
  CAPACITY,
  FIELDS,
  deliveryCount,
  deliveryOrder,
  entryOptions,
  full,
  remainingDeliveries,
  runMapConditions,
} from './planner.ts'
import type { EntryAvailability, Run, Slot } from './planner.ts'
import graph from '../data/route-stops.json' with { type: 'json' }

export type ReplayOrder = { kind: 'skipped' | 'other' } | { kind: 'round'; order: number; round: number }
export type ReplayRequirement =
  | { kind: 'guide' | 'deliver' | 'skipped'; canConfirm: false }
  | { kind: 'checkOrder'; action?: MapAction; canConfirm: false }
  | { kind: 'checkOutcome'; choices: MapAction[]; order: number | undefined; canConfirm: false }
  | { kind: 'blocked'; entries: EntryAvailability[]; canConfirm: false }
  | { kind: 'other'; other: MapAction; canConfirm: false }
  | {
      kind: 'round'
      action: MapAction
      order: number
      round: number
      delivered: number
      remaining: number | null
      canConfirm: boolean
    }

const replay: typeof eventData.replay = eventData.replay
export const replayChoices: { opening: Pair[]; advance: Pair } = {
  opening: replay.opening.map((ref: string): Pair => actionLabels[ref]!),
  advance: actionLabels[replay.advance[0]!]!,
}

const replayFields: Readonly<Record<string, string>> = graph.replayFields

function possibleOutcomes(slot: Slot): Outcome[] {
  if (slot.certain) return [outcomes.get(slot.id)!]
  return branches.filter(
    (outcome: Outcome): boolean =>
      outcome.state === slot.state &&
      (!slot.red || outcome.red) &&
      (slot.origin
        ? outcome.origins.includes(slot.origin)
        : !slot.possibleOrigins?.length ||
          slot.possibleOrigins.some((origin: string): boolean => outcome.origins.includes(origin))),
  )
}

export function replayRequirement(run: Run, action: MapAction, origin: string = ''): ReplayRequirement {
  const first: Outcome | undefined = outcomes.get(action.outcomes?.[0] ?? '')
  if (!first || run.source === 'unrecorded') return { kind: 'guide', canConfirm: false }
  const chapter: string = first.key
  const slot: Slot | undefined = run.slots.find((slot: Slot): boolean => slot.key === chapter)
  if (!slot) {
    const entries: EntryAvailability[] = entryOptions(run, chapter, origin)
    if (run.unresolvedSlots) return { kind: 'checkOrder', canConfirm: false }
    if (full(run) || entries.every((entry: EntryAvailability): boolean => entry.state === 'blocked'))
      return { kind: 'blocked', entries, canConfirm: false }
    return { kind: 'deliver', canConfirm: false }
  }
  const order: number | undefined = deliveryOrder(run, chapter)
  if (order === 1 && slot.state === replay.skipIfFirst) return { kind: 'skipped', canConfirm: false }

  // 存档可能只保留容器形态。只有所有可能结局指向同一回放时，才能给出回合。
  const candidates: string[] = possibleOutcomes(slot).map((outcome: Outcome): string => outcome.id)
  if (!candidates.length) return { kind: 'checkOutcome', choices: [], order, canConfirm: false }
  const matching: MapAction | undefined = mapActions.find(
    (path: MapAction): boolean =>
      path.mode === 'replay' &&
      candidates.every((id: string): boolean => path.outcomes?.includes(id) === true),
  )
  if (!matching) {
    const choices: MapAction[] = mapActions.filter(
      (path: MapAction): boolean =>
        path.mode === 'replay' &&
        candidates.some((id: string): boolean => path.outcomes?.includes(id) === true),
    )
    return { kind: 'checkOutcome', choices, order, canConfirm: false }
  }
  if (!matching.items.some((id: string): boolean => action.items.includes(id)))
    return { kind: 'other', other: matching, canConfirm: false }
  if (order === undefined) return { kind: 'checkOrder', action: matching, canConfirm: false }
  return {
    kind: 'round',
    action: matching,
    order,
    round: CAPACITY - order + 1,
    delivered: deliveryCount(run),
    remaining: remainingDeliveries(run),
    canConfirm: matching.id === action.id && full(run),
  }
}

export function replayOrder(run: Run, action: MapAction): ReplayOrder | undefined {
  const result: ReplayRequirement = replayRequirement(run, action)
  if (result.kind === 'round') {
    if (result.action.id !== action.id) return { kind: 'other' }
    return { kind: 'round', order: result.order, round: result.round }
  }
  if (result.kind === 'skipped' || result.kind === 'other') return { kind: result.kind }
}

export function canConfirmReplay(run: Run, action: MapAction): boolean {
  return replayRequirement(run, action).canConfirm
}

export function replayMapConditions(run: Run): MapConditions {
  const facts: Partial<Record<string, MapValue>> = { ...runMapConditions(run) }
  if (run.firstPrincess !== undefined) {
    facts.firstPrincess = run.firstPrincess
    facts.firstPrincessSet = true
  }
  if (run.finalOffer !== undefined) facts.finalOffer = run.finalOffer
  for (const slot of run.slots) {
    const order: number | undefined = deliveryOrder(run, slot.key)
    if (order !== undefined) facts[replayFields[FIELDS[order - 1]!]!] = slot.state
    // 巢穴的两种击杀共用一个脚本结局。只有候选都指向同一赋值才可代入交锋。
    const candidates: Outcome[] = possibleOutcomes(slot)
    const first: Outcome | undefined = candidates[0]
    if (
      first?.flag &&
      candidates.every((item: Outcome): boolean => item.flag === first.flag && item.value === first.value)
    )
      facts[replayFields[first.flag]!] = first.value
  }
  return facts
}
