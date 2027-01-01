<script lang="ts">
import type { MapReading } from '../state.ts'

// 定位交付或终局会重建详情面板，显露状态只随这次主动定位传递。
const revealedReplayVisits: WeakSet<MapReading> = new WeakSet()
</script>

<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import type { FocusedAction, Target } from '../state.ts'
import type { ComputedRef, Ref } from 'vue'
import { chapter, isStory, saveText } from '../domain/catalog.ts'
import type { Chapter, Pair, Step, Tier } from '../domain/catalog.ts'
import { eventPoint, eventsFor } from '../domain/map-events.ts'
import type { EventEntry, MapEvent } from '../domain/map-events.ts'
import { mapNote } from '../domain/map-notes.ts'
import type { MapNote } from '../domain/map-notes.ts'
import { mapLinksFrom, solutionInScope, visible } from '../domain/navigation.ts'
import type { WalkAction } from '../domain/walk-actions.ts'
import WalkOutcomes from './WalkOutcomes.vue'
import type { MapExit, MapStepLocation } from '../domain/navigation.ts'
import { entryOptions, runStatus } from '../domain/planner.ts'
import type { EntryAvailability } from '../domain/planner.ts'
import type { ReadingMode } from '../domain/reading.ts'
import { targetRunCondition } from '../domain/collection.ts'
import type { GoalRunCondition } from '../domain/collection.ts'
import { replayText, sceneText } from '../i18n/album.ts'
import { conditionText, inspectorText as labels } from '../i18n/inspector.ts'
import type { ReplayPhase } from '../i18n/inspector.ts'
import { noteText } from '../i18n/map-notes.ts'
import { plannerLabels, plannerStatus, runConditionText } from '../i18n/planner.ts'
import { entryHint, entryLabel } from '../game-progress.ts'
import { readText as read } from '../i18n/reading.ts'
import { walkLabels as walk } from '../i18n/walk.ts'
import { logo } from '../media.ts'
import { followingSession } from '../walk.ts'
import { readablePoint } from '../map/access.ts'
import { exitItems, here } from '../map/collection.ts'
import {
  comparisonLocations,
  choicePrompt,
  currentActionLabel,
  displayedSteps,
  forkChoices,
  groupMapItems,
  inspectorItems,
  inspectorNoteRole,
  thornReleaseContext,
} from '../map/inspector.ts'
import type { ComparisonLocation, DisplayedStep, ExitReading, ForkChoices } from '../map/inspector.ts'
import {
  arrival,
  currentConditions,
  arrowChoice,
  backToChoice,
  continueFromMap,
  enterBranch,
  exits,
  finishOnMap,
  exitAction,
  mapTurn,
  mapSaving,
  mapTurnFailed,
  mapSaveFailed,
  retryMapTurn,
  focusKey,
  focusOrigin,
  following,
  followingPoint,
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
  hasGameProgress,
  inspect,
  localName,
  mapStepId,
  moveToStep,
  nodeTitle,
  openGameProgress,
  page,
  prefs,
  preview,
  routePlan,
  run,
  selected,
  steps,
  t,
  currentGoalEvent,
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
import RouteChoices from './RouteChoices.vue'
import MapExitConditions from './MapExitConditions.vue'
import MapThornReview from './MapThornReview.vue'
import MapItemRow from './MapItemRow.vue'
import MapNotes from './MapNotes.vue'
import ToolButton from './ToolButton.vue'
import WalkEntry from './WalkEntry.vue'

const emit: (event: 'highlight', option: number | undefined) => void = defineEmits<{
  highlight: [option: number | undefined]
}>()
const revealed: Ref<boolean> = ref(revealedReplayVisits.delete(view.mapReading))
const collapsedReplay: Ref<string> = ref('')
const pointed: Ref<number | undefined> = ref()
const focused: Ref<number | undefined> = ref()
function focusChoice(option: number | undefined): void {
  if (option !== undefined) pointed.value = undefined
  focused.value = option
}
function clearHighlight(): void {
  pointed.value = undefined
  focused.value = undefined
}
onMounted((): void => window.addEventListener('blur', clearHighlight))
onUnmounted((): void => window.removeEventListener('blur', clearHighlight))
watch(
  [
    (): ReadingMode => reading.mode,
    (): Tier => prefs.level,
    (): number => view.focus,
    (): string => view.origin,
  ],
  (): void => {
    revealed.value = revealedReplayVisits.delete(view.mapReading)
    clearHighlight()
  },
)
watch([(): ReadingMode => reading.mode, (): Tier => prefs.level, (): number => view.focus], (): void => {
  collapsedReplay.value = ''
})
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
  if (view.track && view.track.kind !== 'fact') return currentGoalEvent(view.track, view.origin)
})
const trackedClue: ComputedRef<boolean> = computed((): boolean => trackedEvent.value?.verified === false)
const actionTarget: ComputedRef<Target | undefined> = computed((): Target | undefined =>
  focusedAction.value ? { kind: 'memory', ...focusedAction.value.target } : undefined,
)
const replayStage: ComputedRef<ReplayPhase | undefined> = computed((): ReplayPhase | undefined => {
  const scene: FocusedAction | undefined = focusedAction.value
  if (!scene || scene.finale === undefined || !readablePoint(scene.finale) || !readablePoint(scene.point))
    return
  if (!solutionInScope(scene.target.id, prefs.level, scene.target.origin, scene.action.id)) return
  return view.focus === scene.finale ? 'finale' : 'delivery'
})
const sharedTrackingTitle: ComputedRef<string> = computed((): string =>
  view.track && !view.compactTracking ? trackText.value : '',
)
function showsTrackedTitle(title: string): boolean {
  if (!sharedTrackingTitle.value) return false
  const comparable: (name: string) => string = (name: string): string =>
    name
      .replace(/["“”]/g, '')
      .replace(/^the\s+/i, '')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase()
  return comparable(title) === comparable(sharedTrackingTitle.value)
}
interface ReplayApproach {
  action: string
  point: number
}
const replayApproaches: ComputedRef<Map<string, ReplayApproach>> = computed(
  (): Map<string, ReplayApproach> => {
    const result: Map<string, ReplayApproach> = new Map()
    const scene: FocusedAction | undefined = focusedAction.value
    if (!replayStage.value || !scene) return result
    const { id }: FocusedAction['target'] = scene.target
    for (const site of eventsFor(id, { level: prefs.level })) {
      const point: number | undefined = replayStage.value === 'finale' ? scene.finale : eventPoint(site)
      if (site.kind !== 'replay' || !site.action || point === undefined || !readablePoint(point)) continue
      for (const origin of site.origins) {
        if (!solutionInScope(id, prefs.level, origin, site.action.id)) continue
        if (!result.has(origin) || site.action.id === scene.action.id)
          result.set(origin, { action: site.action.id, point })
      }
    }
    return result
  },
)
function changeReplayApproach(event: Event): void {
  const origin: string = (event.currentTarget as HTMLSelectElement).value
  const approach: ReplayApproach | undefined = replayApproaches.value.get(origin)
  const target: FocusedAction['target'] | undefined = focusedAction.value?.target
  if (!approach || !target) return
  openReplayPoint(
    approach.point,
    { id: target.id, origin, action: approach.action },
    '[data-replay-origin]',
  )
}
const actionExpanded: ComputedRef<boolean> = computed(
  (): boolean =>
    !!focusedAction.value &&
    showRoute.value &&
    (focusedAction.value.action.mode !== 'replay' ||
      (!!replayStage.value && focusedAction.value.target.id !== collapsedReplay.value)),
)
const comparisons: ComputedRef<ComparisonLocation[]> = computed((): ComparisonLocation[] =>
  showRoute.value ? comparisonLocations(view.focus, prefs.level, readablePoint) : [],
)
const atRoute: ComputedRef<boolean> = computed((): boolean => visitIndex.value >= 0)
const previousChoice: ComputedRef<ExitReading | undefined> = computed(
  (): ExitReading | undefined => arrowChoice.value ?? arrival.value,
)
const thornReview: ComputedRef<number | undefined> = computed((): number | undefined => {
  const read: ExitReading | undefined = previousChoice.value
  if (!read) return
  const thorn: ReturnType<typeof thornReleaseContext> = thornReleaseContext(
    read.source.point,
    read.exit,
    prefs.level,
  )
  if (thorn?.skipsKiss) return thorn.review
})
const fork: ComputedRef<ForkChoices> = computed(
  (): ForkChoices => forkChoices(arrowChoice.value ? [arrowChoice.value.exit] : exits.value, prefs.level),
)
const highlightedChoice: ComputedRef<number | undefined> = computed((): number | undefined =>
  showRoute.value ? (pointed.value ?? focused.value) : undefined,
)
watch(highlightedChoice, (option: number | undefined): void => emit('highlight', option))
function focusAfterNavigation(selector: string): void {
  void nextTick((): void => {
    const target: HTMLElement | null = document.querySelector<HTMLElement>('.inspector ' + selector)
    target?.focus({ preventScroll: true })
    target?.scrollIntoView({ block: 'nearest' })
  })
}
function expandReplay(): void {
  collapsedReplay.value = ''
  focusAfterNavigation('.map-scene-heading h3')
}
function collapseReplay(): void {
  const target: Target | undefined = actionTarget.value
  if (!target) return
  collapsedReplay.value = target.id
  focusAfterNavigation(`[data-replay-requirements="${target.id}"]`)
}
function openReplayPoint(point: number, target: FocusedAction['target'], selector: string): void {
  inspect(point, { scene: target, origin: target.origin })
  if (view.focus !== point || !replayStage.value) return
  const visit: MapReading = view.mapReading
  revealedReplayVisits.add(visit)
  revealed.value = true
  void nextTick((): void => {
    revealedReplayVisits.delete(visit)
  })
  focusAfterNavigation(selector)
}
function goToReplayStage(): void {
  const scene: FocusedAction | undefined = focusedAction.value
  const point: number | undefined = replayStage.value === 'finale' ? scene?.point : scene?.finale
  if (!replayStage.value || !scene || point === undefined) return
  openReplayPoint(point, scene.target, '.map-scene-heading h3')
}
function closeDetails(): void {
  view.inspect = false
  void nextTick((): void => {
    document.querySelector<HTMLElement>('[data-open-details]')?.focus({ preventScroll: true })
  })
}
function followedAction(exit: MapExit): WalkAction | undefined {
  if (trackedClue.value || arrowChoice.value || !stepActions.value || !currentStep.value?.following) return
  return exitAction(exit)
}
async function openChoice(exit: MapExit, keyboard: boolean): Promise<void> {
  clearHighlight()
  const action: WalkAction | undefined = followedAction(exit)
  if (action) await finishOnMap(action)
  else enterBranch(exit)
  if (keyboard) focusAfterNavigation('.inspector-head h2')
}
function backToFork(read: ExitReading): void {
  backToChoice(read)
  focusAfterNavigation(`[data-exit="${read.exit.option}"] .map-exit-content`)
}
const recommended: ComputedRef<MapExit | undefined> = computed((): MapExit | undefined =>
  trackedClue.value || !atRoute.value
    ? undefined
    : exits.value.find((exit: MapExit): boolean => exit.recommended),
)
const currentChoice: ComputedRef<string | undefined> = computed((): string | undefined => {
  if (reading.mode !== 'first' || showRoute.value || trackedClue.value) return
  const label: Pair | undefined = currentActionLabel(arrowChoice.value?.exit ?? recommended.value)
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
  void continueFromMap()
}
const additionalActions: ComputedRef<WalkAction[]> = computed((): WalkAction[] => {
  if (!stepActions.value || !currentStep.value?.following || currentStep.value.complete) return []
  const mapped: Set<WalkAction | undefined> = new Set(
    fork.value.choices.map(({ exit }): WalkAction | undefined => followedAction(exit)),
  )
  return mapTurn.value?.actions.filter((action: WalkAction): boolean => !mapped.has(action)) ?? []
})

const siteItems: ComputedRef<EventEntry[]> = computed((): EventEntry[] => {
  const read: ExitReading | undefined = previousChoice.value
  const items: Map<string, EventEntry> = new Map(
    here.value.map((item: EventEntry): [string, EventEntry] => [item.item.id, item]),
  )
  if (read) for (const item of exitItems(read.exit)) items.set(item.item.id, item)
  return inspectorItems([...items.values()], view.track?.id, trackedEvent.value)
})
function visibleExitItems(exit: MapExit): EventEntry[] {
  return inspectorItems(exitItems(exit), view.track?.id, trackedEvent.value)
}
const groupedItems: ComputedRef<ReturnType<typeof groupMapItems>> = computed(
  (): ReturnType<typeof groupMapItems> => groupMapItems(siteItems.value, view.track?.id),
)
const clues: ComputedRef<EventEntry[]> = computed((): EventEntry[] =>
  groupedItems.value.related.filter((entry: EventEntry): boolean => entry.relation === 'clue'),
)
const deliveryRewards: ComputedRef<EventEntry[]> = computed((): EventEntry[] =>
  [groupedItems.value.current, ...groupedItems.value.related].filter(
    (entry: EventEntry | undefined): entry is EventEntry =>
      !!entry && entry.relation !== 'clue' && entry.event.kind !== 'replay',
  ),
)
const finaleRewards: ComputedRef<EventEntry[]> = computed((): EventEntry[] =>
  [groupedItems.value.current, ...groupedItems.value.related].filter(
    (entry: EventEntry | undefined): entry is EventEntry =>
      !!entry &&
      entry.event.kind === 'replay' &&
      solutionInScope(entry.item.id, prefs.level, focusOrigin.value, entry.event.action?.id),
  ),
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
  isStory(focusKey.value) || !hasGameProgress.value ? [] : entryOptions(run.value, focusKey.value),
)
const currentEntry: ComputedRef<EntryAvailability | undefined> = computed(
  (): EntryAvailability | undefined =>
    entrances.value.find(
      (entry: EntryAvailability): boolean => entry.origin === (focusOrigin.value || focusKey.value),
    ),
)
const runCondition: ComputedRef<GoalRunCondition | undefined> = computed(
  (): GoalRunCondition | undefined => {
    if (hasGameProgress.value && (view.track?.kind === 'memory' || view.track?.kind === 'achievement'))
      return targetRunCondition(run.value, { kind: view.track.kind, id: view.track.id }, prefs.level)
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
  <section
    v-if="selected && noteRole"
    class="inspector scrollable"
    :aria-label="bi(labels.details)"
    tabindex="-1"
  >
    <header>
      <button
        v-if="previousChoice && showRoute"
        type="button"
        class="small-link"
        data-back-fork
        @click="backToFork(previousChoice)"
      >
        <Glyph name="left" :size="15" />
        {{
          bi(mapLinksFrom(previousChoice.source.point).length > 1 ? labels.backToFork : labels.backOneStep)
        }}
      </button>
      <span v-else>{{ bi(labels.details) }}</span>
      <ToolButton icon="close" :label="bi(labels.closeDetails)" @click="closeDetails" />
    </header>

    <div v-if="noteOnly" class="inspector-head">
      <h2>{{ bi(noteRole === 'legend' ? noteText.legend : labels.voice) }}</h2>
    </div>
    <div v-else class="inspector-head">
      <img v-if="reading.mode === 'full'" :src="logo(focusKey)" alt="" />
      <h2 tabindex="-1" :class="{ 'map-tracking-title': showsTrackedTitle(localName(focusKey)) }">
        {{ localName(focusKey) }}
      </h2>
      <p v-if="focusOrigin">{{ t('from') }} {{ localName(focusOrigin) }}</p>
      <div
        v-if="
          !hasNote &&
          selected.n !== location.anchor &&
          (!focusedAction || !showRoute) &&
          !(showRoute && (arrowChoice || choicePrompt(view.focus)))
        "
        class="focus-name"
        :class="{ 'map-tracking-title': showsTrackedTitle(nodeTitle(view.focus)) }"
      >
        <strong>{{ nodeTitle(view.focus) }}</strong>
      </div>
      <details v-if="comparisons.length" class="map-comparison map-disclosure">
        <summary>{{ bi(labels.compareRoutes) }}</summary>
        <template v-for="row in comparisons" :key="row.point">
          <div v-if="row.point === view.focus" aria-current="location">
            <span>{{ bi(labels.viewing) }}</span>
            <span v-if="row.origin">{{ localName(row.origin) }} → </span>{{ nodeTitle(row.destination) }}
          </div>
          <button
            v-else
            type="button"
            class="small-link"
            @click="inspect(row.point, { origin: row.origin })"
          >
            <span
              ><template v-if="row.origin">{{ localName(row.origin) }} → </template
              >{{ nodeTitle(row.destination) }}</span
            >
            <Glyph name="right" :size="15" />
          </button>
        </template>
      </details>
      <button
        v-if="view.track && groupedItems.current && (!focusedAction || !showRoute)"
        type="button"
        class="small-link map-focus-target"
        :class="{ 'map-tracking-title': sharedTrackingTitle }"
        @click="preview(view.track)"
      >
        {{ trackText }}
      </button>
    </div>

    <section
      v-if="focusedAction && actionTarget && actionExpanded && !noteOnly"
      class="map-inspector-block map-scene"
      :data-replay-item="replayStage ? actionTarget.id : undefined"
    >
      <div class="map-scene-heading">
        <h3 tabindex="-1">
          <span v-if="showsTrackedTitle(goalLabel(actionTarget))" class="map-tracking-summary">
            {{ bi(labels.currentTarget) }}
          </span>
          <button
            type="button"
            class="small-link"
            :class="{ 'map-tracking-title': showsTrackedTitle(goalLabel(actionTarget)) }"
            @click="preview(actionTarget)"
          >
            {{ goalLabel(actionTarget) }} <Glyph name="right" :size="15" />
          </button>
        </h3>
        <ToolButton
          v-if="replayStage === 'delivery'"
          icon="up"
          :label="bi(replayText.close)"
          @click="collapseReplay"
        />
      </div>
      <label v-if="replayApproaches.size > 1" class="map-approach-picker">
        {{ bi(labels.switchOrigin) }}
        <select :value="focusedAction.target.origin" data-replay-origin @change="changeReplayApproach">
          <option v-for="replayOrigin in replayApproaches.keys()" :key="replayOrigin" :value="replayOrigin">
            {{ localName(replayOrigin) }}
          </option>
        </select>
      </label>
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
        :stage="replayStage"
        :show-finale="!!replayStage"
      >
        <template v-if="replayStage === 'delivery'" #finale-location>
          <button type="button" class="small-link" data-replay-stage="delivery" @click="goToReplayStage">
            <Glyph name="locate" :size="15" />{{ bi(replayText.locate) }}
          </button>
        </template>
        <template v-if="replayStage === 'finale'" #delivery-location>
          <button type="button" class="small-link" data-replay-stage="finale" @click="goToReplayStage">
            <Glyph name="locate" :size="15" />{{ bi(replayText.deliveryLocation) }}
          </button>
        </template>
      </MapActionDetail>
      <div v-if="previewingAction" class="map-scene-controls">
        <button type="button" class="small-link" data-track-action @click="trace(actionTarget)">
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

    <MapNotes v-if="hasNote && !arrowChoice" :point="view.focus" @locate="inspect" />

    <template v-if="!noteOnly">
      <button
        v-if="
          reading.mode !== 'full' &&
          (focusedAction ||
            arrowChoice ||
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

      <MapThornReview v-if="showRoute && thornReview !== undefined" :point="thornReview" />
      <p v-if="showRoute && view.mapReading.resumed" class="map-fork-hint" role="status">
        {{
          bi(
            view.mapReading.resumed.kind === 'leave'
              ? labels.leaveStopped
              : view.mapReading.resumed.kind === 'menu'
                ? labels.revisitMenu
                : labels.revisitStage,
          )
        }}
      </p>
      <section v-if="showRoute && fork.choices.length" class="map-inspector-block">
        <h3 class="map-fork-heading">
          <span>{{
            bi(fork.context ?? (fork.choices.length === 1 ? labels.nextStep : labels.currentFork))
          }}</span>
          <small v-if="focused !== undefined && pointed === undefined">{{
            bi(labels.keyboardChoice)
          }}</small>
          <template v-else>
            <small class="map-hover-hint">{{ bi(labels.hoverChoice) }}</small>
            <small class="map-touch-hint">{{ bi(labels.tapChoice) }}</small>
          </template>
        </h3>
        <p v-if="fork.hint" class="map-fork-hint">{{ bi(fork.hint) }}</p>
        <MapExitConditions :conditions="fork.shared" />
        <div class="map-exits">
          <MapExitCard
            v-for="choice in fork.choices"
            :key="choice.exit.option"
            :class="{ 'is-highlighted': highlightedChoice === choice.exit.option }"
            :choice="choice"
            :action="followedAction(choice.exit)"
            :origin="focusOrigin"
            :items="arrowChoice ? [] : visibleExitItems(choice.exit)"
            :at-route="!trackedClue && (arrowChoice ? arrowChoice.route === routePlan : atRoute)"
            @point="pointed = $event"
            @focus-option="focusChoice"
            @choose="openChoice"
          />
        </div>
        <details
          v-if="arrowChoice && hasNote"
          class="map-disclosure"
          :class="{ 'map-exit-voice': note?.kind === 'voice' }"
        >
          <summary>{{ bi(note?.kind === 'voice' ? labels.voiceChange : noteText.details) }}</summary>
          <MapNotes :point="view.focus" @locate="inspect" />
        </details>
      </section>

      <RouteChoices
        v-if="showRoute && !trackedClue && prefs.reading.mode === 'full'"
        :point="view.focus"
        :facts="currentConditions"
        :resumed="view.mapReading.resumed"
      />
      <section
        v-if="showRoute && (deliveryRewards.length || finaleRewards.length || clues.length)"
        class="map-inspector-block"
      >
        <h3>
          {{ bi(arrowChoice ? labels.exitItems : labels.here) }}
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
        <h4 v-if="finaleRewards.length && deliveryRewards.length">{{ bi(replayText.checkNow) }}</h4>
        <ul
          v-if="deliveryRewards.length"
          class="map-items"
          :data-replay-group="finaleRewards.length ? 'delivery' : undefined"
        >
          <MapItemRow
            v-for="item in deliveryRewards"
            :key="item.item.id"
            :entry="item"
            :origin="focusOrigin"
            :current="item === groupedItems.current"
            :show-conditions="!sharedConditions.length"
          />
        </ul>
        <h4 v-if="finaleRewards.length">{{ bi(replayText.unlockAtFinale) }}</h4>
        <ul v-if="finaleRewards.length" class="map-items" data-replay-group="finale">
          <MapItemRow
            v-for="item in finaleRewards"
            :key="item.item.id"
            :entry="item"
            :origin="focusOrigin"
            :current="item === groupedItems.current"
            :expanded="actionExpanded && actionTarget?.id === item.item.id"
            @expand="expandReplay"
          />
        </ul>
        <details
          v-if="clues.length"
          class="map-disclosure"
          :open="!deliveryRewards.length && !finaleRewards.length"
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
              <small v-if="row.complete">{{ bi(walk.completed) }}</small>
              <small v-else-if="row.following">{{ bi(walk.follow) }}</small>
              <small v-else-if="row === currentStep">{{ bi(labels.viewing) }}</small>
            </button>
          </li>
        </ul>
        <div v-if="currentStep" class="map-step-actions">
          <button
            v-if="stepActions && (!currentStep.following || view.mapReading.browsing)"
            type="button"
            class="action ink"
            :disabled="mapSaving"
            data-map-continue
            @click="continueHere"
          >
            {{ bi(walk.startHere) }}
          </button>
          <button
            v-if="mapTurn?.needsDelivery"
            type="button"
            class="small-link"
            data-await-delivery
            @click="openGameProgress"
          >
            {{ bi(replayText.checkDelivery) }}
          </button>
          <p v-if="additionalActions[0]?.item.voiceUnknown" class="map-walk-prompt">
            {{ bi(walk.confirmGameVoice) }}
          </p>
          <p v-if="mapTurn?.blocked && currentStep.following" class="map-walk-prompt" data-walk-blocked>
            {{ bi(walk.changedPath) }}
          </p>
          <template v-for="action in additionalActions" :key="action.menu + ':' + action.option">
            <WalkOutcomes
              v-if="action.outcomes"
              :choice="action"
              :pending="mapSaving"
              on-map
              @select="finishOnMap"
            />
            <button
              v-else
              :data-walk-action="action.option"
              type="button"
              class="game-choice"
              :disabled="mapSaving"
              data-map-finish
              @click="finishOnMap(action)"
            >
              <span
                ><small v-if="action.item.when" class="map-action-when">{{ bi(action.item.when) }}</small
                >{{ bi(action.item.label) }}</span
              >
            </button>
          </template>
          <button type="button" class="small-link" data-map-open-guide @click="openGuide">
            <Glyph name="guide" :size="17" /> {{ bi(labels.previewGuide) }}
          </button>
        </div>
        <button
          v-else-if="
            !followingSession &&
            !localSteps.length &&
            view.track &&
            !trackedClue &&
            followingPoint !== undefined
          "
          class="small-link"
          type="button"
          @click="resumeRoute"
        >
          <Glyph name="back" :size="15" /> {{ bi(labels.returnToRoute) }}
        </button>
        <p v-if="mapTurnFailed" role="alert">
          {{ bi(read.choicesError) }}
          <button type="button" class="small-link" data-retry-map-turn @click="retryMapTurn">
            {{ bi(read.retry) }}
          </button>
        </p>
        <p v-if="mapSaveFailed" role="status">{{ bi(walk.tryAgain) }}</p>
        <button
          v-if="undoStep && !trackedClue && !view.mapReading.browsing"
          :disabled="mapSaving"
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
                <small v-if="row.complete">{{ bi(walk.completed) }}</small>
                <small v-else-if="row.following">{{ bi(walk.follow) }}</small>
              </button>
            </li>
          </ul>
        </details>
      </section>

      <section
        v-if="showRoute && (entrances.length || runCondition || routeWarning)"
        class="map-inspector-block"
      >
        <h3>
          {{ bi(entrances.length || runCondition ? plannerStatus[runStatus(run)] : labels.targetPath) }}
        </h3>
        <p v-if="currentEntry" :data-entry-state="currentEntry.state">
          {{ entryHint(currentEntry) }}
        </p>
        <p v-if="runCondition" :data-entry-state="runCondition.state">
          {{ bi(runConditionText(runCondition, hasGameProgress)) }}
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
        <button
          v-if="currentEntry?.state === 'blocked' || runCondition?.state === 'conflict'"
          class="small-link"
          type="button"
          @click="openGameProgress"
        >
          <Glyph name="plan" :size="15" /> {{ bi(plannerLabels.viewProgress) }}
        </button>
        <details v-if="entrances.length > 1" class="map-disclosure">
          <summary>{{ bi(labels.seeEntries) }}</summary>
          <ul class="map-conditions">
            <li v-for="entry in entrances" :key="entry.origin" :data-entry-state="entry.state">
              {{ entryLabel(entry) }}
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
