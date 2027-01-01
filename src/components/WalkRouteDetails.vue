<script setup lang="ts">
import { computed, ref } from 'vue'
import type { ComputedRef, Ref } from 'vue'
import type { Pair, Step } from '../domain/catalog.ts'
import { albumEventCopy } from '../domain/album.ts'
import { mapRoute, visible } from '../domain/navigation.ts'
import type { MapExit, MapRouteResult, MapStepLocation } from '../domain/navigation.ts'
import { eventPoint } from '../domain/map-events.ts'
import type { MapEvent } from '../domain/map-events.ts'
import { alignWalkMenu, confirmedMapRoute } from '../domain/walk-map.ts'
import { routeStepPoint } from '../domain/sharing.ts'
import {
  routeStepEvents,
  verifiedWalkEvents,
  walkArrival,
  walkChoiceExits,
} from '../domain/walk-route-view.ts'
import type { WalkArrival, WalkEventRow } from '../domain/walk-route-view.ts'
import type { WalkAction } from '../domain/walk-actions.ts'
import type { WalkContext, WalkNote } from '../domain/walk-progress.ts'
import { readableRoutePoint } from '../map/access.ts'
import { branchQuery } from '../map/collection.ts'
import { reading } from '../reading.ts'
import { bi, chapterConditions, currentGoalEvent, goalLabel, prefs, preview } from '../state.ts'
import type { Target } from '../state.ts'
import { walkLabels as labels } from '../i18n/walk.ts'
import CollectionIcon from './CollectionIcon.vue'
import CheckMark from './CheckMark.vue'
import Glyph from './Glyph.vue'

interface Props {
  context: WalkContext
  step: Step
  index: number
  actions: readonly WalkAction[]
  highlight?: WalkAction
  note?: WalkNote
  preview: boolean
  checkpoint?: string
  compact?: boolean
}
interface StepLocation {
  point: number
  arrival?: WalkArrival
  exits: ReadonlyMap<WalkAction, MapExit>
}
const props: Readonly<Props> = defineProps<Props>()
const collectedOpen: Ref<boolean> = ref(false)
const goalEvent: ComputedRef<MapEvent | undefined> = computed((): MapEvent | undefined => {
  const { track, origin }: WalkContext = props.context
  if (track && props.step.id === 'goal-' + track.id) return currentGoalEvent(track, origin)
})
const location: ComputedRef<StepLocation | undefined> = computed((): StepLocation | undefined => {
  const { key, origin, track }: WalkContext = props.context
  const base: MapRouteResult = confirmedMapRoute(
    mapRoute(key, origin, eventPoint(goalEvent.value), track?.id, {
      action: track?.action,
      conditions: chapterConditions(key),
    }),
    props.note,
  )
  if (base.issue === 'range' || base.status === 'collection') return
  const plan: MapRouteResult = props.actions.length ? alignWalkMenu(base, props.actions, prefs.level) : base
  const point: number =
    plan.steps.find((entry: MapStepLocation): boolean => entry.id === props.step.id)?.point ??
    routeStepPoint(key, origin, track?.id ?? '', props.step, props.index, track?.action)
  if (!visible(point, prefs.level) || !readableRoutePoint(point)) return
  if (reading.mode !== 'full' || (props.preview && !props.actions.length))
    return { point, exits: new Map() }
  const exits: ReadonlyMap<WalkAction, MapExit> = walkChoiceExits({
    plan,
    step: props.step.id,
    point,
    actions: props.actions,
    level: prefs.level,
    readable: readableRoutePoint,
  })
  const arrival: WalkArrival | undefined = walkArrival(
    plan,
    props.step.id,
    props.note?.history,
    prefs.level,
    readableRoutePoint,
  )
  return { point, exits, arrival }
})

function itemsAt(point: number, exit?: MapExit): WalkEventRow[] {
  return routeStepEvents({
    ...branchQuery(exit?.outcome ?? chapterConditions(props.context.key)),
    context: props.context,
    point,
    mode: reading.mode,
    preview: props.preview,
    exit,
    arrival: location.value?.arrival,
    events: verifiedWalkEvents(props.note?.history ?? []),
  }).filter(
    (row: WalkEventRow): boolean =>
      row.entry.item.id !== props.context.track?.id && row.entry.item.id !== props.checkpoint,
  )
}
const here: ComputedRef<WalkEventRow[]> = computed((): WalkEventRow[] =>
  location.value ? itemsAt(location.value.point) : [],
)
const upcoming: ComputedRef<WalkEventRow[]> = computed((): WalkEventRow[] => {
  if (!location.value || !props.highlight) return []
  const { point, exits }: StepLocation = location.value
  const exit: MapExit | undefined = exits.get(props.highlight)
  if (!exit) return []
  return itemsAt(point, exit).filter(
    ({ entry, timing }: WalkEventRow): boolean => timing === 'next' && !entry.collected,
  )
})
const collected: ComputedRef<WalkEventRow[]> = computed((): WalkEventRow[] =>
  here.value.filter((row: WalkEventRow): boolean => row.entry.collected),
)
const entries: ComputedRef<WalkEventRow[]> = computed((): WalkEventRow[] => {
  const missing: WalkEventRow[] = here.value.filter((row: WalkEventRow): boolean => !row.entry.collected)
  return collectedOpen.value ? [...missing, ...collected.value] : missing
})

function target({ entry }: WalkEventRow): Target {
  return {
    kind: entry.item.kind,
    id: entry.item.id,
    origin: entry.event.origins.includes(props.context.origin) ? props.context.origin : undefined,
    action: entry.event.action?.id,
  }
}

function openEntry(row: WalkEventRow): Record<string, () => void> {
  return props.compact ? {} : { click: (): void => preview(target(row)) }
}

function detail({ entry }: WalkEventRow): Pair | undefined {
  const { event, item }: WalkEventRow['entry'] = entry
  const goal: Target | null = props.context.track
  if (goal && goalEvent.value?.id === event.id && !event.action?.detail) {
    const shared: Pair | undefined = albumEventCopy(event, goal.id).goal
    if (shared && albumEventCopy(event, item.id).goal === shared) return
  }
  return event.action?.detail ?? item.goal
}
</script>

<template>
  <aside
    v-if="here.length || upcoming.length"
    class="walk-route-context"
    :aria-label="bi(labels.stepContext)"
  >
    <section v-if="here.length" class="walk-route-section walk-route-collect">
      <div class="walk-route-heading">
        <h4>{{ bi(labels.hereItems) }}</h4>
        <button
          v-if="collected.length"
          type="button"
          class="small-link"
          :aria-expanded="collectedOpen"
          @click="collectedOpen = !collectedOpen"
        >
          {{ bi(collectedOpen ? labels.hideCollected : labels.showCollected) }}
        </button>
      </div>
      <ul v-if="entries.length" class="walk-event-list">
        <li
          v-for="row in entries"
          :key="row.entry.item.id"
          :data-walk-event="row.entry.item.id"
          :data-walk-timing="row.timing"
        >
          <component
            :is="compact ? 'div' : 'button'"
            :type="compact ? undefined : 'button'"
            class="walk-event-open"
            v-on="openEntry(row)"
          >
            <CollectionIcon :kind="row.entry.item.kind" :id="row.entry.item.id" />
            <span class="walk-event-copy">
              <strong>{{ goalLabel(target(row)) }}</strong>
              <small v-if="reading.mode === 'full' && detail(row)">{{ bi(detail(row)!) }}</small>
              <small v-else-if="reading.mode !== 'full'">{{
                bi(row.timing === 'check' ? labels.checkNow : labels.atThisSpot)
              }}</small>
            </span>
            <Glyph v-if="!compact" name="right" :size="16" />
          </component>
          <CheckMark
            v-if="row.timing === 'check'"
            :kind="row.entry.item.kind === 'achievement' ? 'badges' : 'images'"
            :id="row.entry.item.id"
            :label="goalLabel(target(row))"
          />
        </li>
      </ul>
      <p v-else class="fine">{{ bi(labels.localCollected) }}</p>
    </section>
    <section v-if="upcoming.length" class="walk-route-section walk-event-preview" aria-live="polite">
      <div class="walk-route-heading">
        <h4>{{ bi(labels.onThisBranch) }}</h4>
      </div>
      <ul class="walk-event-list">
        <li
          v-for="{ entry } in upcoming"
          :key="entry.item.id"
          :data-walk-event="entry.item.id"
          data-walk-timing="next"
        >
          <CollectionIcon :kind="entry.item.kind" :id="entry.item.id" />
          <div class="walk-event-copy">
            <strong>{{ goalLabel(entry.item) }}</strong>
            <small>{{ bi(entry.event.action?.detail ?? entry.item.goal) }}</small>
          </div>
        </li>
      </ul>
    </section>
  </aside>
</template>
