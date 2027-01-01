import { computed } from 'vue'
import type { ComputedRef } from 'vue'
import { eventsAt, eventsForExit, eventNotesAt } from '../domain/map-events.ts'
import type { EventEntry, EventQuery, MapEvent } from '../domain/map-events.ts'
import { deliveryCount } from '../domain/planner.ts'
import type { MapExit } from '../domain/navigation.ts'
import type { MapConditions } from '../domain/map-path.ts'
import { view, prefs, run, progress, hasGameProgress } from '../state.ts'
import { eventReadable, readablePoint } from './access.ts'
import { walkNotes } from '../progress-store.ts'
import { canCheckWalkEvent, verifiedWalkEvents } from '../domain/walk-route-view.ts'
import { currentConditions, focusKey, focusOrigin, trackingKey } from './tracking.ts'

export function collectionQuery(origin?: string): EventQuery {
  return {
    origin,
    level: prefs.level,
    progress: progress.value,
    cruelReplies: run.value.cruel ?? undefined,
    emptyReturns: run.value.empty ?? undefined,
    deliveries: hasGameProgress.value ? deliveryCount(run.value) : undefined,
    firstVessel: hasGameProgress.value && !run.value.unresolvedSlots ? run.value.slots[0]?.key : undefined,
  }
}
export function branchQuery(
  conditions: MapConditions | undefined = currentConditions.value,
  origin?: string,
): EventQuery {
  const query: EventQuery = collectionQuery(origin)
  if (!conditions) return query
  query.path = conditions
  if (typeof conditions.blade === 'boolean') query.bladeHeld = conditions.blade
  if (conditions.thornVoice !== undefined) query.smitten = conditions.thornVoice === 'smitten'
  if (conditions.denVoice !== undefined)
    query.facts = {
      denSkeptic: conditions.denVoice === 'skeptic',
      denStubborn: conditions.denVoice === 'stubborn',
    }
  if (typeof conditions.forcedThrow === 'boolean') {
    query.facts = { ...query.facts, adversaryRise: conditions.forcedThrow }
    query.siteFacts = {
      'fury-unarmed-perseverance': conditions.forcedThrow,
      'fury-slay-after-deconstruction':
        !conditions.forcedThrow && conditions.furyFromTower === false && query.bladeHeld === true,
    }
  }
  return query
}
function onEntrance(site: MapEvent): boolean {
  return site.key !== focusKey.value || !site.origins.length || site.origins.includes(focusOrigin.value)
}
const confirmedEvents: ComputedRef<ReadonlySet<string>> = computed(
  (): ReadonlySet<string> => verifiedWalkEvents(walkNotes.value[trackingKey.value]?.history ?? []),
)
function allowed(item: EventEntry): boolean {
  return (
    onEntrance(item.event) &&
    eventReadable(item.item) &&
    canCheckWalkEvent(view.track?.id, item.item.id, confirmedEvents.value)
  )
}
export const here: ComputedRef<EventEntry[]> = computed((): EventEntry[] =>
  eventsAt(view.focus, branchQuery()).filter(allowed),
)
export const attached: ComputedRef<number[]> = computed((): number[] => {
  const points: Set<number> = new Set()
  for (const site of eventNotesAt(view.focus, collectionQuery())) {
    if (!onEntrance(site) || !site.items.some(eventReadable)) continue
    for (const point of site.marks) if (readablePoint(point)) points.add(point)
  }
  return [...points]
})
export function exitItems(exit: MapExit): EventEntry[] {
  const entries: Map<string, EventEntry> = new Map()
  const query: EventQuery = branchQuery(exit.outcome)
  for (const arrow of exit.arrows) {
    for (const entry of eventsForExit([exit.source, exit.destination, arrow], query)) {
      if (allowed(entry)) entries.set(entry.item.id, entry)
    }
  }
  return [...entries.values()]
}
