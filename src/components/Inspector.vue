<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { FocusedAction, Target } from '../state.ts'
import type { ComputedRef, Ref } from 'vue'
import { chapter, isStory, saveText } from '../domain/catalog.ts'
import type { Chapter, Pair, Step, Tier } from '../domain/catalog.ts'
import { eventPoint, eventsForExit, eventTarget } from '../domain/map-events.ts'
import type { EventEntry, EventQuery, MapEvent } from '../domain/map-events.ts'
import { mapNote } from '../domain/map-notes.ts'
import type { MapNote } from '../domain/map-notes.ts'
import type { PathVisit } from '../domain/map-path.ts'
import { positionArrow, positionIndex, stablePosition } from '../domain/map-positions.ts'
import type { PositionBranch } from '../domain/map-positions.ts'
import { mapRoute, rankRouteOccurrences, visible } from '../domain/navigation.ts'
import type { MapExit, MapRouteResult, MapStepLocation } from '../domain/navigation.ts'
import { entryOptions, runStatus } from '../domain/planner.ts'
import type { EntryAvailability } from '../domain/planner.ts'
import type { ReadingMode } from '../domain/reading.ts'
import { targetRunCondition } from '../domain/collection.ts'
import type { GoalRunCondition } from '../domain/collection.ts'
import { replayText, sceneText } from '../i18n/album.ts'
import { conditionText, inspectorText as labels } from '../i18n/inspector.ts'
import { noteText } from '../i18n/map-notes.ts'
import { entryReasonText, plannerStatus, runConditionText } from '../i18n/planner.ts'
import { readText as read } from '../i18n/reading.ts'
import { walkLabels as walk } from '../i18n/walk.ts'
import { logo } from '../media.ts'
import { eventReadable, readablePoint, readableRoutePoint } from '../map/access.ts'
import { branchQuery, exitItems, here } from '../map/collection.ts'
import {
  currentActionLabel,
  displayedSteps,
  exitAtPoint,
  groupMapItems,
  inspectorItems,
  inspectorNoteRole,
} from '../map/inspector.ts'
import type { DisplayedStep, ExitPreview } from '../map/inspector.ts'
import {
  continueFromMap,
  exits,
  finishOnMap,
  focusKey,
  focusOrigin,
  following,
  followingPoint,
  previewedExit,
  previewExit,
  resumeRoute,
  saveHere,
  stepPoint,
  undoOnMap,
  visitIndex,
} from '../map/tracking.ts'
import { reading } from '../reading.ts'
import {
  bi,
  focusedAction,
  previewingAction,
  trace,
  goal,
  goalLabel,
  inspect,
  localName,
  mapStepId,
  moveToStep,
  nodeTitle,
  page,
  prefs,
  preview,
  routePlan,
  run,
  selected,
  steps,
  t,
  trackText,
  ui,
  undoMark,
  view,
} from '../state.ts'
import type { CollectionChange } from '../state.ts'
import { canUndoWalk, captureWalkContext } from '../walk.ts'
import Glyph from './Glyph.vue'
import MapActionDetail from './MapActionDetail.vue'
import MapActionPicker from './MapActionPicker.vue'
import MapExitCard from './MapExitCard.vue'
import MapItemRow from './MapItemRow.vue'
import MapNotes from './MapNotes.vue'
import ToolButton from './ToolButton.vue'
import WalkEntry from './WalkEntry.vue'

defineEmits<{ fit: [] }>()
const revealed: Ref<boolean> = ref(false)
watch(
  [
    (): ReadingMode => reading.mode,
    (): Tier => prefs.level,
    (): number => view.focus,
    (): string => view.origin,
    (): string | undefined => focusedAction.value?.action.id,
  ],
  (): void => {
    revealed.value = false
  },
)
const showRoute: ComputedRef<boolean> = computed((): boolean => reading.mode === 'full' || revealed.value)
const location: ComputedRef<Chapter> = computed((): Chapter => chapter(focusKey.value))
const note: ComputedRef<MapNote | undefined> = computed((): MapNote | undefined => mapNote(view.focus))
const hasNote: ComputedRef<boolean> = computed((): boolean => note.value !== undefined)
type NoteRole = ReturnType<typeof inspectorNoteRole>
const noteRole: ComputedRef<NoteRole> = computed((): NoteRole => inspectorNoteRole(view.focus, prefs.level))
const noteOnly: ComputedRef<boolean> = computed(
  (): boolean => noteRole.value === 'legend' || noteRole.value === 'voice',
)
const trackedEvent: ComputedRef<MapEvent | undefined> = computed((): MapEvent | undefined => {
  if (view.track && view.track.kind !== 'fact')
    return eventTarget(view.track.id, view.origin, prefs.level, view.track.action)
})
const trackedClue: ComputedRef<boolean> = computed((): boolean => trackedEvent.value?.verified === false)
const actionTarget: ComputedRef<Target | undefined> = computed((): Target | undefined =>
  focusedAction.value ? { kind: 'memory', ...focusedAction.value.target } : undefined,
)
interface ReplayStage {
  name: 'delivery' | 'finale'
  point: number
}
const replayStage: ComputedRef<ReplayStage | undefined> = computed((): ReplayStage | undefined => {
  const scene: FocusedAction | undefined = focusedAction.value
  if (!scene || scene.finale === undefined || !readablePoint(scene.finale) || !readablePoint(scene.point))
    return
  return view.focus === scene.finale
    ? { name: 'finale', point: scene.point }
    : { name: 'delivery', point: scene.finale }
})
const same: ComputedRef<number[]> = computed((): number[] => {
  if (!selected.value || hasNote.value) return []
  // 切换同名位置时沿用首次查询的顺序，避免跨章后重新排序又跳回首项。
  const matches: number[] = view.mapReading.matchOrder
    ? view.mapReading.matchOrder
        .map(positionIndex)
        .filter((point: number | undefined): point is number => point !== undefined)
    : rankRouteOccurrences(selected.value.n, view.key, view.origin, prefs.level, routePlan.value)
  return matches.filter(readablePoint)
})
const occurrence: ComputedRef<number> = computed((): number => same.value.indexOf(view.focus))
function cycle(by: -1 | 1): void {
  const list: number[] = same.value
  inspect(list[(occurrence.value + by + list.length) % list.length]!, {
    matchOrder: list.map((point: number): string => stablePosition(point)!),
  })
}
const atRoute: ComputedRef<boolean> = computed((): boolean => visitIndex.value >= 0)
const tracedPreview: ComputedRef<ExitPreview | undefined> = computed((): ExitPreview | undefined => {
  const index: number | undefined = view.mapReading.branch
  const exit: MapExit | undefined = previewedExit.value
  if (index !== undefined && exit) {
    const source: PathVisit | undefined = routePlan.value.visits[index]
    if (source) return { index, exit, source }
  }
  const read: ExitPreview | undefined = exitAtPoint(routePlan.value, view.focus, prefs.level, {
    allowed: readableRoutePoint,
  })
  if (read) return read
})
const exitPreview: ComputedRef<ExitPreview | undefined> = computed((): ExitPreview | undefined => {
  if (tracedPreview.value) return tracedPreview.value
  const branches: readonly PositionBranch[] = positionArrow(view.focus)?.edges ?? []
  for (const branch of branches) {
    const route: MapRouteResult = mapRoute(focusKey.value, focusOrigin.value, branch.from)
    const read: ExitPreview | undefined = exitAtPoint(route, view.focus, prefs.level, {
      allowed: readableRoutePoint,
    })
    if (read) return read
  }
})
function backToFork(read: ExitPreview): void {
  inspect(read.source.point, tracedPreview.value ? { visit: read.index } : {})
}
const recommended: ComputedRef<MapExit | undefined> = computed((): MapExit | undefined =>
  trackedClue.value || !atRoute.value
    ? undefined
    : exits.value.find((exit: MapExit): boolean => exit.recommended),
)
const alternatives: ComputedRef<MapExit[]> = computed((): MapExit[] =>
  exits.value.filter((exit: MapExit): boolean => exit !== recommended.value),
)
const currentChoice: ComputedRef<string | undefined> = computed((): string | undefined => {
  if (reading.mode !== 'first' || showRoute.value || trackedClue.value) return
  const label: Pair | undefined = currentActionLabel(exitPreview.value?.exit ?? recommended.value)
  if (label) return bi(label)
})
const localSave: ComputedRef<Pair | undefined> = computed((): Pair | undefined => {
  if (trackedEvent.value?.node === view.focus && trackedEvent.value?.saveNote)
    return trackedEvent.value.saveNote
  if (saveHere.value) return saveHere.value
  if (selected.value?.n !== location.value.anchor) return
  return saveText(focusKey.value, focusOrigin.value, prefs.level)
})
const shownSteps: ComputedRef<DisplayedStep[]> = computed((): DisplayedStep[] =>
  previewingAction.value
    ? []
    : displayedSteps(
        steps.value,
        (step: Step, index: number): number | undefined => {
          if (!trackedClue.value) return stepPoint(index)
          if (step.id === 'goal-' + view.track?.id) return
          const known: MapStepLocation | undefined = routePlan.value.steps.find(
            (location: MapStepLocation): boolean => location.id === step.id,
          )
          if (known && readablePoint(known.point)) return known.point
        },
        view.focus,
        mapStepId.value,
        following.value,
      ),
)
const localSteps: ComputedRef<DisplayedStep[]> = computed((): DisplayedStep[] =>
  shownSteps.value.filter((row: DisplayedStep): boolean => row.here),
)
const otherSteps: ComputedRef<DisplayedStep[]> = computed((): DisplayedStep[] =>
  shownSteps.value.filter((row: DisplayedStep): boolean => !row.here),
)
const currentStep: ComputedRef<DisplayedStep | undefined> = computed(
  (): DisplayedStep | undefined =>
    localSteps.value.find((row: DisplayedStep): boolean => row.current) ??
    (localSteps.value.length === 1 ? localSteps.value[0] : undefined),
)
const stepActions: ComputedRef<boolean> = computed(
  (): boolean =>
    !trackedClue.value && !!currentStep.value && (atRoute.value || !!view.mapReading.stepId || !view.track),
)
const undoStep: ComputedRef<boolean> = computed((): boolean => canUndoWalk(captureWalkContext()))
function stepLabel(row: DisplayedStep): string {
  return bi(labels.stepTitle)
    .replace('{number}', String(row.index + 1))
    .replace('{title}', bi(row.step.title ?? row.step.text))
}
function readStep(row: DisplayedStep): void {
  moveToStep(row.step, row.index)
}
function selectStep(): void {
  if (!currentStep.value || view.mapReading.stepId === currentStep.value.step.id) return
  view.mapReading = { ...view.mapReading, stepId: currentStep.value.step.id, visit: undefined }
}
function openGuide(): void {
  selectStep()
  page('guide', currentStep.value?.step.id)
}
function continueHere(): void {
  selectStep()
  continueFromMap()
}
function finishHere(): void {
  selectStep()
  finishOnMap()
}

const previewItems: ComputedRef<EventEntry[]> = computed((): EventEntry[] => {
  const reading: ExitPreview | undefined = exitPreview.value
  if (!reading) return []
  const { exit, source }: ExitPreview = reading
  const query: EventQuery = branchQuery(exit.outcome, focusOrigin.value)
  const items: Map<string, EventEntry> = new Map(
    here.value.map((item: EventEntry): [string, EventEntry] => [item.item.id, item]),
  )
  for (const graphic of exit.arrows) {
    for (const item of eventsForExit([source.point, exit.destination, graphic], query)) {
      if (eventReadable(item.item)) items.set(item.item.id, item)
    }
  }
  return [...items.values()]
})
const siteItems: ComputedRef<EventEntry[]> = computed((): EventEntry[] =>
  inspectorItems(exitPreview.value ? previewItems.value : here.value, view.track?.id, trackedEvent.value),
)
function visibleExitItems(exit: MapExit): EventEntry[] {
  return inspectorItems(exitItems(exit), view.track?.id, trackedEvent.value)
}
const groupedItems: ComputedRef<ReturnType<typeof groupMapItems>> = computed(
  (): ReturnType<typeof groupMapItems> => groupMapItems(siteItems.value, view.track?.id),
)
const clues: ComputedRef<EventEntry[]> = computed((): EventEntry[] =>
  groupedItems.value.related.filter((entry: EventEntry): boolean => entry.relation === 'clue'),
)
const rewards: ComputedRef<EventEntry[]> = computed((): EventEntry[] =>
  groupedItems.value.related.filter((entry: EventEntry): boolean => entry.relation !== 'clue'),
)
const sharedConditions: ComputedRef<readonly Pair[]> = computed((): readonly Pair[] => {
  const [first, ...rest]: EventEntry[] = siteItems.value
  if (
    !first ||
    !rest.length ||
    rest.some((entry: EventEntry): boolean => entry.event.id !== first.event.id)
  )
    return []
  return first.conditions.slice(1)
})
const singleExit: ComputedRef<MapExit | undefined> = computed((): MapExit | undefined =>
  !exitPreview.value && !recommended.value && alternatives.value.length === 1
    ? alternatives.value[0]
    : undefined,
)
const verifiedCount: ComputedRef<number> = computed(
  (): number =>
    siteItems.value.filter(
      (entry: EventEntry): boolean =>
        entry.event.verified && entry.relation === 'together' && entry.status === 'satisfied',
    ).length,
)
const undoItem: ComputedRef<CollectionChange | undefined> = computed((): CollectionChange | undefined =>
  ui.changes.find((change: CollectionChange): boolean =>
    siteItems.value.some(
      (entry: EventEntry): boolean =>
        entry.item.id === change.id && (entry.item.kind === 'memory' ? 'images' : 'badges') === change.kind,
    ),
  ),
)
const markedEvent: ComputedRef<EventEntry | undefined> = computed((): EventEntry | undefined =>
  siteItems.value.find(
    (entry: EventEntry): boolean =>
      entry.event.marks.includes(view.focus) && entry.event.node !== view.focus,
  ),
)
const eventLocation: ComputedRef<number | undefined> = computed((): number | undefined => {
  const point: number | undefined = eventPoint(markedEvent.value?.event)
  if (point !== undefined && point !== view.focus && readablePoint(point)) return point
})

const fixedOrigin: ComputedRef<string> = computed((): string => {
  if (!view.track || focusKey.value !== view.key) return ''
  const item: ReturnType<typeof goal> = goal(view.track)
  return 'origin' in item ? item.origin : ''
})
const entrances: ComputedRef<EntryAvailability[]> = computed((): EntryAvailability[] =>
  isStory(focusKey.value) ? [] : entryOptions(run.value, focusKey.value),
)
const currentEntry: ComputedRef<EntryAvailability | undefined> = computed(
  (): EntryAvailability | undefined =>
    entrances.value.find(
      (entry: EntryAvailability): boolean => entry.origin === (focusOrigin.value || focusKey.value),
    ),
)
const runCondition: ComputedRef<GoalRunCondition | undefined> = computed(
  (): GoalRunCondition | undefined => {
    if (view.track?.kind === 'memory' || view.track?.kind === 'achievement')
      return targetRunCondition(run.value, { kind: view.track.kind, id: view.track.id })
  },
)
const routeWarning: ComputedRef<Pair | undefined> = computed((): Pair | undefined => {
  if (!view.track || trackedClue.value) return
  const plan: typeof routePlan.value = routePlan.value
  if (plan.status === 'note') return labels.routeNote
  if (plan.issue === 'conflict') return labels.routeConflict
  if (plan.issue === 'range') return labels.routeRange
  if (plan.issue === 'unknown') return labels.routeUnknown
  if (plan.issue === 'disconnected') return labels.routeDisconnected
})
</script>
<template>
  <section v-if="selected && noteRole" class="inspector scrollable" :aria-label="bi(labels.details)">
    <header>
      <span>{{ bi(labels.details) }}</span>
      <ToolButton icon="close" :label="t('close')" @click="view.inspect = false" />
    </header>

    <div v-if="noteOnly" class="inspector-head">
      <h2>{{ bi(noteRole === 'legend' ? noteText.legend : labels.voice) }}</h2>
    </div>
    <div v-else class="inspector-head">
      <img v-if="reading.mode === 'full'" :src="logo(focusKey)" alt="" />
      <h2>{{ localName(focusKey) }}</h2>
      <p v-if="focusOrigin">{{ t('from') }} {{ localName(focusOrigin) }}</p>
      <div
        v-if="!hasNote && selected.n !== location.anchor && (!focusedAction || !showRoute)"
        class="focus-name"
      >
        <strong>{{ nodeTitle(view.focus) }}</strong>
      </div>
      <button
        v-if="view.track && groupedItems.current && (!focusedAction || !showRoute)"
        type="button"
        class="small-link map-focus-target"
        @click="preview(view.track)"
      >
        {{ trackText }}
      </button>
    </div>

    <section
      v-if="focusedAction && actionTarget && showRoute && !noteOnly"
      class="map-inspector-block map-scene"
      :data-replay-item="replayStage ? actionTarget.id : undefined"
    >
      <h3>
        <template v-if="replayStage">{{ bi(replayText[replayStage.name]) }} · </template>
        <button type="button" class="small-link" @click="preview(actionTarget)">
          {{ goalLabel(actionTarget) }} <Glyph name="right" :size="15" />
        </button>
      </h3>
      <MapActionPicker
        :id="focusedAction.target.id"
        :origin="focusedAction.target.origin"
        :point="view.focus"
        :selected="focusedAction.action.id"
      />
      <MapActionDetail
        :key="focusedAction.action.id + view.focus"
        :action="focusedAction.action"
        :chapter="focusedAction.site.key"
        :origin="focusedAction.target.origin"
        :finale="replayStage?.name === 'finale'"
      />
      <div v-if="replayStage || previewingAction" class="map-scene-controls">
        <button
          v-if="replayStage"
          type="button"
          class="small-link"
          :data-replay-stage="replayStage.name"
          @click="
            inspect(replayStage.point, { scene: focusedAction.target, origin: focusedAction.target.origin })
          "
        >
          <Glyph name="locate" :size="15" />
          {{ bi(replayStage.name === 'delivery' ? replayText.locate : replayText.back) }}
        </button>
        <button
          v-if="previewingAction"
          type="button"
          class="small-link"
          data-track-action
          @click="trace(actionTarget)"
        >
          <Glyph name="pin" :size="15" />{{ bi(view.track ? sceneText.switch : sceneText.track) }}
        </button>
      </div>
    </section>
    <p v-else-if="trackedClue && !noteOnly" class="map-target-clue" role="status">
      <Glyph name="info" :size="17" /> {{ bi(labels.unverifiedTarget) }}
    </p>

    <p v-if="localSave && !hasNote" class="save-box map-save-hint">
      <Glyph name="bookmark" :size="17" />
      <span
        ><strong>{{ bi(labels.saveBefore) }}</strong
        >{{ bi(localSave) }}</span
      >
    </p>

    <MapNotes v-if="hasNote && !exitPreview" :point="view.focus" @locate="inspect" />

    <template v-if="!noteOnly">
      <button
        v-if="
          reading.mode !== 'full' &&
          (focusedAction ||
            exitPreview ||
            exits.length ||
            shownSteps.length ||
            siteItems.length ||
            routeWarning)
        "
        class="small-link reading-route"
        type="button"
        :aria-expanded="showRoute"
        @click="revealed = !revealed"
      >
        <Glyph :name="revealed ? 'eyeOff' : 'eye'" />
        {{ bi(revealed ? read.conceal : read.reveal) }}
      </button>

      <section v-if="currentChoice" class="map-inspector-block">
        <h3>{{ bi(labels.currentChoice) }}</h3>
        <strong>{{ currentChoice }}</strong>
      </section>

      <section v-if="showRoute && exitPreview" class="map-inspector-block">
        <h3>{{ bi(walk.browsing) }}</h3>
        <MapExitCard
          :exit="exitPreview.exit"
          :source="exitPreview.source.point"
          :origin="focusOrigin"
          :items="siteItems"
          :at-route="!!tracedPreview && !trackedClue"
          previewing
        />
        <button type="button" class="small-link" @click="backToFork(exitPreview)">
          <Glyph name="left" :size="15" /> {{ bi(labels.backToFork) }}
        </button>
        <details
          v-if="hasNote"
          class="map-disclosure"
          :class="{ 'map-exit-voice': note?.kind === 'voice' }"
        >
          <summary>{{ bi(note?.kind === 'voice' ? labels.voiceChange : noteText.details) }}</summary>
          <MapNotes :point="view.focus" @locate="inspect" />
        </details>
      </section>

      <section
        v-else-if="showRoute && !singleExit && (recommended || alternatives.length)"
        class="map-inspector-block"
      >
        <h3>{{ bi(alternatives.length ? labels.currentFork : labels.recommended) }}</h3>
        <p v-if="recommended && alternatives.length" class="map-inspector-subhead">
          {{ bi(labels.recommended) }}
        </p>
        <MapExitCard
          v-if="recommended"
          :exit="recommended"
          :source="view.focus"
          :origin="focusOrigin"
          :items="visibleExitItems(recommended)"
          :at-route="atRoute"
          @preview="previewExit"
        />
        <h4 v-if="alternatives.length" class="map-inspector-subhead">{{ bi(labels.otherExits) }}</h4>
        <div v-if="alternatives.length" class="map-exits">
          <MapExitCard
            v-for="exit in alternatives"
            :key="exit.option"
            :exit="exit"
            :source="view.focus"
            :origin="focusOrigin"
            :items="visibleExitItems(exit)"
            :at-route="atRoute && !trackedClue"
            @preview="previewExit"
          />
        </div>
      </section>

      <div v-if="same.length > 1" class="occurrences">
        <ToolButton :label="t('priorMatch')" icon="left" :size="17" @click="cycle(-1)" />
        <span>{{ t('sameLabel') }} · {{ occurrence + 1 }} / {{ same.length }}</span>
        <ToolButton :label="t('nextMatch')" icon="right" :size="17" @click="cycle(1)" />
      </div>

      <section v-if="showRoute && siteItems.length" class="map-inspector-block">
        <h3>
          {{ bi(exitPreview ? labels.exitItems : labels.here) }}
          <small v-if="verifiedCount">{{ verifiedCount }}</small>
        </h3>
        <button
          v-if="eventLocation !== undefined"
          class="small-link"
          type="button"
          @click="inspect(eventLocation)"
        >
          <Glyph name="locate" :size="15" /> {{ nodeTitle(eventLocation) }}
        </button>
        <ul v-if="sharedConditions.length" class="map-conditions">
          <li v-for="condition in sharedConditions" :key="condition[0]">{{ bi(condition) }}</li>
        </ul>
        <ul v-if="groupedItems.current || rewards.length" class="map-items">
          <MapItemRow
            v-if="groupedItems.current"
            :entry="groupedItems.current"
            :origin="focusOrigin"
            current
            :show-conditions="!sharedConditions.length"
          />
          <MapItemRow
            v-for="item in rewards"
            :key="item.item.id"
            :entry="item"
            :origin="focusOrigin"
            :show-conditions="!sharedConditions.length"
          />
        </ul>
        <details
          v-if="clues.length"
          class="map-disclosure"
          :open="!rewards.length && !groupedItems.current"
        >
          <summary>{{ bi(labels.clues) }}</summary>
          <ul class="map-items">
            <MapItemRow v-for="item in clues" :key="item.item.id" :entry="item" :origin="focusOrigin" />
          </ul>
        </details>
        <button v-if="undoItem" type="button" class="small-link" @click="undoMark(undoItem)">
          <Glyph name="undo" :size="15" /> {{ t('undo') }}
        </button>
      </section>

      <button
        v-if="showRoute && singleExit"
        type="button"
        class="small-link map-next-location"
        @click="previewExit(singleExit)"
      >
        <Glyph name="forward" :size="16" />{{ bi(labels.previewExit) }} · {{ bi(singleExit.label) }}
      </button>
      <section v-if="showRoute && shownSteps.length" class="map-inspector-block map-inspector-steps">
        <h3>{{ t('routeSteps') }}</h3>
        <p v-if="localSteps.length > 1 && !currentStep">{{ bi(labels.pickStep) }}</p>
        <ul v-if="localSteps.length" class="map-step-list">
          <li v-for="row in localSteps" :key="row.step.id">
            <button
              :aria-current="row === currentStep ? 'step' : undefined"
              :data-map-step="row.step.id"
              type="button"
              @click="readStep(row)"
            >
              {{ stepLabel(row) }}
              <small v-if="row === currentStep">{{ bi(labels.viewing) }}</small>
              <small v-if="row.following">{{ bi(walk.follow) }}</small>
              <small v-if="row.complete">{{ bi(walk.completed) }}</small>
            </button>
          </li>
        </ul>
        <div v-if="currentStep" class="map-step-actions">
          <button
            v-if="stepActions && !currentStep.following"
            type="button"
            class="action ink"
            data-map-continue
            @click="continueHere"
          >
            {{ bi(walk.startHere) }}
          </button>
          <button
            v-else-if="stepActions && !currentStep.complete"
            type="button"
            class="action ink"
            data-map-finish
            @click="finishHere"
          >
            {{ bi(currentStep.index === steps.length - 1 ? walk.finish : walk.confirm) }}
          </button>
          <button type="button" class="small-link" data-map-open-guide @click="openGuide">
            <Glyph name="guide" :size="17" /> {{ bi(labels.previewGuide) }}
          </button>
        </div>
        <button
          v-else-if="!localSteps.length && view.track && !trackedClue && followingPoint !== undefined"
          class="small-link"
          type="button"
          @click="resumeRoute"
        >
          <Glyph name="back" :size="15" /> {{ bi(labels.returnToRoute) }}
        </button>
        <button
          v-if="undoStep && !trackedClue"
          type="button"
          class="small-link"
          data-map-undo-step
          @click="undoOnMap"
        >
          <Glyph name="undo" :size="15" /> {{ t('undo') }}
        </button>
        <details v-if="otherSteps.length" class="map-disclosure">
          <summary>{{ bi(walk.showIndex) }}</summary>
          <ul class="map-step-list">
            <li v-for="row in otherSteps" :key="row.step.id">
              <button :data-map-step="row.step.id" type="button" @click="readStep(row)">
                {{ stepLabel(row) }}
                <small v-if="row.following">{{ bi(walk.follow) }}</small>
                <small v-if="row.complete">{{ bi(walk.completed) }}</small>
              </button>
            </li>
          </ul>
        </details>
      </section>

      <section
        v-if="showRoute && (entrances.length || runCondition || routeWarning)"
        class="map-inspector-block"
      >
        <h3>{{ bi(labels.currentRun) }}</h3>
        <p>{{ bi(plannerStatus[runStatus(run)]) }}</p>
        <p v-if="currentEntry" :data-entry-state="currentEntry.state">
          {{ localName(currentEntry.origin) }} · {{ bi(entryReasonText(currentEntry.reason)) }}
        </p>
        <p v-if="runCondition" :data-entry-state="runCondition.state">
          {{ bi(runConditionText(runCondition)) }}
        </p>
        <p v-if="routeWarning" role="status">{{ bi(routeWarning) }}</p>
        <ul v-if="routePlan.blocked?.conditions.length" class="map-conditions">
          <li v-for="condition in routePlan.blocked.conditions" :key="condition.label[0]">
            {{ bi(condition.label) }} · {{ bi(labels.readoutExpected) }} ·
            {{ bi(conditionText[condition.status]) }}
          </li>
        </ul>
        <button
          v-if="routePlan.blocked && visible(routePlan.blocked.from, prefs.level)"
          class="small-link"
          type="button"
          @click="inspect(routePlan.blocked.from)"
        >
          <Glyph name="locate" :size="15" /> {{ bi(labels.reviewCondition) }}
        </button>
        <template v-if="currentEntry?.state === 'blocked' || runCondition?.state === 'conflict'">
          <p v-if="!trackedClue">{{ bi(labels.generalRoute) }}</p>
          <button class="small-link" type="button" @click="page('plan')">
            <Glyph name="plan" :size="15" /> {{ bi(labels.openPlanner) }}
          </button>
        </template>
        <details v-if="entrances.length > 1" class="map-disclosure">
          <summary>{{ bi(labels.seeEntries) }}</summary>
          <ul class="map-conditions">
            <li v-for="entry in entrances" :key="entry.origin" :data-entry-state="entry.state">
              {{ localName(entry.origin) }} · {{ bi(entryReasonText(entry.reason)) }}
              <small v-if="fixedOrigin && entry.origin !== fixedOrigin">
                {{ bi(labels.requiresOrigin).replace('{chapter}', localName(fixedOrigin)) }}
              </small>
            </li>
          </ul>
        </details>
      </section>

      <WalkEntry
        v-if="showRoute && focusOrigin"
        scope="map"
        :chapter-key="focusKey"
        :origin="focusOrigin"
      />

      <div v-if="!currentStep && !trackedClue" class="map-step-actions">
        <button type="button" class="small-link" @click="openGuide">
          <Glyph name="guide" :size="17" /> {{ t('guide') }}
        </button>
      </div>
    </template>
  </section>
</template>

<style src="../styles/inspector.css"></style>
