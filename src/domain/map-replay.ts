import eventData from '../data/map-events.json' with { type: 'json' }
import { branches, outcomes } from './catalog.ts'
import type { Outcome, Pair } from './catalog.ts'
import { actionLabels } from './map-actions.ts'
import type { MapAction } from './map-actions.ts'
import { CAPACITY } from './planner.ts'
import type { Run, Slot } from './planner.ts'

export type ReplayOrder = { kind: 'skipped' | 'other' } | { kind: 'round'; order: number; round: number }

const replay: typeof eventData.replay = eventData.replay
export const replayChoices: { opening: Pair[]; advance: Pair } = {
  opening: replay.opening.map((ref: string): Pair => actionLabels[ref]!),
  advance: actionLabels[replay.advance[0]!]!,
}

export function replayOrder(run: Run, action: MapAction): ReplayOrder | undefined {
  const accepted: readonly string[] | undefined = action.outcomes
  if (!accepted || run.source === 'unrecorded' || run.unresolvedSlots) return
  const chapter: string = outcomes.get(accepted[0]!)!.key
  const index: number = run.slots.findIndex((slot: Slot): boolean => slot.key === chapter)
  const slot: Slot | undefined = run.slots[index]
  if (!slot) return
  if (index === 0 && slot.state === replay.skipIfFirst) return { kind: 'skipped' }

  // 存档可能只保留容器形态。只有所有可能结局指向同一回放时，才能给出回合。
  const candidates: string[] = slot.certain
    ? [slot.id]
    : branches
        .filter(
          (outcome: Outcome): boolean =>
            outcome.state === slot.state && (!slot.origin || outcome.origins.includes(slot.origin)),
        )
        .map((outcome: Outcome): string => outcome.id)
  const matches: string[] = candidates.filter((id: string): boolean => accepted.includes(id))
  if (!matches.length) return { kind: 'other' }
  if (matches.length === candidates.length)
    return { kind: 'round', order: index + 1, round: CAPACITY - index }
}
