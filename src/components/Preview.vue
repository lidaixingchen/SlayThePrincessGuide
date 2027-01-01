<script setup lang="ts">
import { computed, ref, watch, nextTick, onMounted, onUnmounted, toRaw } from 'vue'
import type { ComputedRef, Ref } from 'vue'
import {
  ALL,
  achievements,
  cell,
  chapter,
  chapterKey,
  visibleMemory,
  atTier,
  saveText,
  detailSteps,
  START,
  BETWEEN,
  FINALE,
} from '../domain/catalog.ts'
import { logo, galleryImage, localImage } from '../media.ts'
import type { Achievement, Memory, Pair, Step } from '../domain/catalog.ts'
import { facts, visible, solutionInScope } from '../domain/navigation.ts'
import type { Fact } from '../domain/navigation.ts'
import { albumAdjacent, albumEntryReadable, albumScope, previewAlbumEntry } from '../album.ts'
import { albumEventCopy, albumPreviewEvents, albumRelationDetails } from '../domain/album.ts'
import type {
  AlbumDirection,
  AlbumEventCopy,
  AlbumPreviewEvents,
  AlbumRelationDetail,
} from '../domain/album.ts'
import {
  alternativeActions,
  actionRequirements,
  eventPoint,
  replayPoint,
  eventStatus,
  creditEndings,
} from '../domain/map-events.ts'
import type {
  CreditEnding,
  EventDestination,
  EventEntry,
  EventQuery,
  EventStatus,
  MapEvent,
} from '../domain/map-events.ts'
import { replayRequirement } from '../domain/map-replay.ts'
import type { ReplayRequirement } from '../domain/map-replay.ts'
import { checkRequirement } from '../domain/map-path.ts'
import { stablePosition } from '../domain/map-positions.ts'
import { entryOptions, firstDeliveryComplete, LAST_EMPTY } from '../domain/planner.ts'
import type { EntryAvailability } from '../domain/planner.ts'
import { albumLabels, detailText, replayText, sceneText } from '../i18n/album.ts'
import { checklistLabels } from '../i18n/checklist.ts'
import { returnLabels } from '../i18n/return-guide.ts'
import { plannerLabels } from '../i18n/planner.ts'
import { walkLabels } from '../i18n/walk.ts'
import { entryHint, entryLabel } from '../game-progress.ts'
import { branchQuery } from '../map/collection.ts'
import { reading } from '../reading.ts'
import { collectionRows } from '../progress-store.ts'
import { endingSelection } from '../checklist.ts'
import { galleryAudit } from '../domain/checklist.ts'
import type { GalleryAudit } from '../domain/checklist.ts'
import {
  ui,
  view,
  run,
  chapterConditions,
  prefs,
  t,
  bi,
  progress,
  currentGoalEvent,
  goalLabel,
  goalGroup,
  stepsFor,
  goalOrigin,
  preview,
  trace,
  inspect,
  inspectAction,
  reviewFromPreview,
  nodeTitle,
  localName,
  closeOverlay,
  returnToSource,
  targetVisible,
} from '../state.ts'
import type { Target, PreviewControl } from '../state.ts'
import { selectedWalkContext } from '../walk-context.ts'
import { followTarget, getWalkProgress, walkNotes } from '../walk.ts'
import { walkContextKey } from '../domain/walk-progress.ts'
import type { WalkContext, WalkNote, WalkProgress } from '../domain/walk-progress.ts'
import { requiredReturns } from '../domain/return-rewards.ts'
import { emptyReturnSummary } from '../domain/return-guide.ts'
import type { EmptyReturnSummary } from '../domain/return-guide.ts'
import Glyph from './Glyph.vue'
import CollectionCondition from './CollectionCondition.vue'
import ToolButton from './ToolButton.vue'
import ShareButton from './ShareButton.vue'
import CheckMark from './CheckMark.vue'
import PreviewRelations from './PreviewRelations.vue'
import MapActionDetail from './MapActionDetail.vue'
import AchievementIcon from './AchievementIcon.vue'

const target: ComputedRef<Target> = computed((): Target => ui.preview!)
const group: ComputedRef<string> = computed((): string => goalGroup(target.value))
const memory: ComputedRef<Memory | null> = computed((): Memory | null =>
  target.value.kind === 'memory' ? cell(target.value.id) : null,
)
const badge: ComputedRef<Achievement | null> = computed((): Achievement | null =>
  target.value.kind === 'achievement' ? achievements.get(target.value.id)! : null,
)
const note: ComputedRef<Fact | null> = computed((): Fact | null =>
  target.value.kind === 'fact' ? facts[Number(target.value.id)]! : null,
)
const revealedArt: Ref<Set<string>> = ref(new Set<string>())
const revealedAnswers: Ref<Set<string>> = ref(new Set<string>())
const pictureControl: Ref<HTMLElement | null> = ref(null)
const answerTitle: Ref<HTMLElement | null> = ref(null)
const inScope: ComputedRef<boolean> = computed(
  (): boolean =>
    solutionInScope(target.value.id, prefs.level, origin.value, selectedTarget.value.action) &&
    (!eventOptions.value.hasSites || eventOptions.value.sites.length > 0),
)
const answerVisible: ComputedRef<boolean> = computed((): boolean => {
  const { kind, id }: Target = target.value
  return kind === 'fact' || (inScope.value && albumEntryReadable(kind, id, revealedAnswers.value.has(id)))
})
function artVisible(id: string): boolean {
  return albumEntryReadable('memory', id, revealedArt.value.has(id))
}
async function revealArt(id: string): Promise<void> {
  revealedArt.value.add(id)
  await nextTick()
  pictureControl.value?.focus()
}
async function revealAnswer(id: string): Promise<void> {
  revealedAnswers.value.add(id)
  await nextTick()
  answerTitle.value?.focus()
}
const pictureVisible: ComputedRef<boolean> = computed(
  (): boolean => !!memory.value && inScope.value && artVisible(memory.value.id),
)
const previewChapter: ComputedRef<string> = computed((): string =>
  memory.value && !answerVisible.value ? chapterKey(memory.value.id) : group.value,
)
const scope: ComputedRef<ReturnType<typeof albumScope>> = computed(
  (): ReturnType<typeof albumScope> => albumScope(target.value),
)
const allowed: ComputedRef<Memory[]> = computed((): Memory[] =>
  !scope.value && memory.value
    ? chapter(chapterKey(memory.value.id)).cells.filter((c: Memory): boolean =>
        visibleMemory(c, prefs.level),
      )
    : [],
)
const chosenOrigin: Ref<string | undefined> = ref()
const chosenAction: Ref<string | undefined> = ref(target.value.action)
const selectedTarget: ComputedRef<Target> = computed(
  (): Target => ({
    ...target.value,
    origin: chosenOrigin.value ?? target.value.origin,
    action: chosenAction.value,
  }),
)
const publicTarget: ComputedRef<Target> = computed((): Target => {
  if (answerVisible.value && primarySite.value?.kind === 'replay' && primarySite.value.action)
    return { ...selectedTarget.value, action: primarySite.value.action.id }
  if (!answerVisible.value) return { kind: target.value.kind, id: target.value.id }
  return selectedTarget.value
})
const manualShare: Ref<HTMLElement | null> = ref(null)
const origin: ComputedRef<string> = computed((): string => goalOrigin(selectedTarget.value))
const query: ComputedRef<EventQuery> = computed(
  (): EventQuery => branchQuery(chapterConditions(group.value), origin.value),
)
const routes: ComputedRef<EntryAvailability[]> = computed((): EntryAvailability[] => {
  if (
    !answerVisible.value ||
    !atTier(group.value, prefs.level) ||
    [START, BETWEEN, FINALE].includes(group.value)
  )
    return []
  const fixed: string = (memory.value ?? badge.value)?.origin ?? ''
  const order: Record<EntryAvailability['state'], number> = { open: 0, unknown: 1, blocked: 2 }
  return entryOptions(run.value, group.value, fixed)
    .filter((entry: EntryAvailability): boolean => atTier(entry.origin, prefs.level))
    .sort((a: EntryAvailability, b: EntryAvailability): number => order[a.state] - order[b.state])
})
const entry: ComputedRef<EntryAvailability | undefined> = computed((): EntryAvailability | undefined =>
  routes.value.find(
    (candidate: EntryAvailability): boolean => candidate.origin === (origin.value || group.value),
  ),
)
const chapterPath: ComputedRef<string | undefined> = computed((): string | undefined => {
  if (routes.value.length !== 1 || !entry.value || entry.value.origin === group.value) return
  return bi(albumLabels.chapterPath)
    .replace('{from}', localName(entry.value.origin))
    .replace('{to}', localName(group.value))
})
const chapterProgress: ComputedRef<string | undefined> = computed((): string | undefined => {
  const selected: EntryAvailability | undefined = entry.value
  if (!selected) return
  if (routes.value.length > 1 && selected.state === 'open' && run.value.active?.key !== selected.key) return
  return entryHint(selected)
})
function changeOrigin(event: Event): void {
  chosenOrigin.value = (event.currentTarget as HTMLSelectElement).value
  chosenAction.value = undefined
}
const eventOptions: ComputedRef<AlbumPreviewEvents> = computed(
  (): AlbumPreviewEvents =>
    note.value
      ? { sites: [], hasSites: false }
      : albumPreviewEvents(target.value.id, query.value, chosenAction.value),
)
const sites: ComputedRef<MapEvent[]> = computed((): MapEvent[] =>
  answerVisible.value ? eventOptions.value.sites : [],
)
const primarySite: ComputedRef<MapEvent | undefined> = computed((): MapEvent | undefined =>
  answerVisible.value ? eventOptions.value.primary : undefined,
)
const hasPaths: ComputedRef<boolean> = computed(
  (): boolean => sites.value.length > 1 && sites.value.some((site: MapEvent): boolean => !!site.action),
)
const shownSites: ComputedRef<MapEvent[]> = computed((): MapEvent[] =>
  hasPaths.value && primarySite.value ? [primarySite.value] : sites.value,
)
const related: ComputedRef<AlbumRelationDetail[]> = computed((): AlbumRelationDetail[] =>
  answerVisible.value && !note.value
    ? albumRelationDetails(
        target.value.id,
        query.value,
        shownSites.value,
        ({ item, event }: EventEntry): boolean =>
          albumEntryReadable(item.kind, item.id, revealedAnswers.value.has(item.id)) &&
          solutionInScope(
            item.id,
            prefs.level,
            event.origins.includes(origin.value) ? origin.value : event.origins[0],
            event.action?.id,
          ),
      )
    : [],
)
const destination: ComputedRef<EventDestination | undefined> = computed(
  (): EventDestination | undefined => primarySite.value?.destination,
)
const gallery: ComputedRef<GalleryAudit | undefined> = computed((): GalleryAudit | undefined =>
  destination.value === 'gallery'
    ? galleryAudit(progress.value.images, collectionRows.value.images.gallery, prefs.level, ALL)
    : undefined,
)
const returnCount: ComputedRef<number> = computed((): number => requiredReturns(target.value.id))
const returnSummary: ComputedRef<EmptyReturnSummary | undefined> = computed(
  (): EmptyReturnSummary | undefined =>
    destination.value === 'emptyReturns' ? emptyReturnSummary(run.value) : undefined,
)
function changePath(event: Event): void {
  chosenAction.value = (event.currentTarget as HTMLSelectElement).value || undefined
}
function pathName(site: MapEvent): string {
  if (!site.action) return visiblePoint(eventPoint(site)) ?? bi(albumLabels.operation)
  const result: ReplayRequirement = replayRequirement(run.value, site.action, origin.value)
  return (
    bi(site.action.title) +
    ((result.kind === 'round' || result.kind === 'checkOrder') && result.action?.id === site.action.id
      ? ` · ${bi(replayText.recordedPath)}`
      : '')
  )
}
const nextReturn: ComputedRef<string> = computed((): string => {
  const rewards: readonly string[] = returnSummary.value?.next ?? []
  return rewards
    .map((id: string): Target => ({ kind: achievements.has(id) ? 'achievement' : 'memory', id }))
    .filter(targetVisible)
    .map(goalLabel)
    .join(bi(['、', ', ']))
})
const guideLabel: ComputedRef<string> = computed((): string => {
  if (destination.value === 'gallery')
    return bi(gallery.value?.complete ? albumLabels.reviewGallery : albumLabels.openGallery)
  if (destination.value === 'endings')
    return bi(
      creditEndings(prefs.level).some((ending: CreditEnding): boolean => ending.id === endingSelection.item)
        ? albumLabels.resumeCredits
        : albumLabels.chooseCredits,
    )
  if (destination.value === 'emptyReturns') return bi(albumLabels.openReturns)
  const context: WalkContext = selectedWalkContext({
    key: group.value,
    origin: origin.value,
    track: selectedTarget.value,
  })
  const key: string = walkContextKey(context)
  const progress: WalkProgress = getWalkProgress(context, stepsFor(context))
  const record: WalkNote | undefined = walkNotes.value[key]
  if (!record) return bi(albumLabels.followGuide)
  if (!progress.finished) return bi(albumLabels.resumeGuide).replace('{step}', String(progress.index + 1))
  const visitedReplay: boolean =
    !memory.value?.replay ||
    record.history.some(
      (entry: WalkNote['history'][number]): boolean =>
        entry.stepId === 'goal-' + target.value.id && entry.option === 'continue',
    )
  const collected: boolean = memory.value
    ? collectionRows.value.images.ids.includes(target.value.id)
    : collectionRows.value.badges.ids.includes(target.value.id)
  return (memory.value || badge.value) && visitedReplay && !collected
    ? bi(walkLabels.reviewResult)
    : bi(albumLabels.followGuide)
})
const canSwitch: ComputedRef<boolean> = computed(
  (): boolean =>
    !!view.track &&
    (view.track.kind !== target.value.kind ||
      view.track.id !== target.value.id ||
      view.track.origin !== origin.value ||
      currentGoalEvent(view.track, view.origin)?.id !== primarySite.value?.id),
)
function visiblePoint(point?: number): string | undefined {
  return point !== undefined && visible(point, prefs.level) ? nodeTitle(point) : undefined
}
interface PreviewSite extends AlbumEventCopy {
  site: MapEvent
  title?: string
  status: EventStatus
}
const siteDetails: ComputedRef<PreviewSite[]> = computed((): PreviewSite[] => {
  const deliveries: Set<number> = new Set()
  return shownSites.value.map((site: MapEvent): PreviewSite => {
    const point: number | undefined = eventPoint(site)
    let title: string | undefined = visiblePoint(point)
    if (title && site.locationContext) title += ' · ' + bi(site.locationContext)
    // 普通交付与终局交付会共用地图落点，仍分别保留触发条件与收集关系。
    if (site.kind === 'delivery' && point !== undefined) {
      if (deliveries.has(point)) title = undefined
      deliveries.add(point)
    }
    return { site, title, status: eventStatus(site, query.value), ...albumEventCopy(site, target.value.id) }
  })
})
const primaryCopy: ComputedRef<PreviewSite | undefined> = computed((): PreviewSite | undefined =>
  siteDetails.value.find(({ site }: PreviewSite): boolean => site.id === primarySite.value?.id),
)
const mainGoal: ComputedRef<Pair | undefined> = computed((): Pair | undefined => {
  if (destination.value || primarySite.value?.action) return
  return primaryCopy.value?.goal ?? (memory.value ?? badge.value)?.goal
})
const saveHint: ComputedRef<Pair | undefined> = computed((): Pair | undefined => {
  if (destination.value || !answerVisible.value || note.value) return
  return primaryCopy.value?.saveNote ?? saveText(group.value, origin.value, prefs.level)
})
const goodEndingConflict: ComputedRef<boolean> = computed(
  (): boolean => badge.value?.id === 'ACH_GOOD' && firstDeliveryComplete(query.value) === true,
)
const changedReward: Target = { kind: 'achievement', id: 'ACH_GOOD2' }
const thornKiss: Target = { kind: 'achievement', id: 'ACH_THORN_KISS', origin: 'witch' }
const canReadThornKiss: ComputedRef<boolean> = computed(
  (): boolean =>
    primarySite.value?.id === 'thorn-step-into-freedom' &&
    solutionInScope(thornKiss.id, prefs.level, thornKiss.origin) &&
    albumEntryReadable('achievement', thornKiss.id, revealedAnswers.value.has(thornKiss.id)),
)
const gameAward: ComputedRef<boolean> = computed(
  (): boolean => primarySite.value?.id === 'happy-game-with-opportunist',
)
const replayLocation: ComputedRef<number | undefined> = computed((): number | undefined => {
  if (!inScope.value) return
  const point: number | undefined = replayPoint(primarySite.value, prefs.level)
  if (point !== undefined && visible(point, prefs.level)) return point
})
function locationLabel(site: MapEvent): Pair {
  if (site.kind === 'replay') return replayText.delivery
  if (!site.verified) return albumLabels.clue
  return site.kind === 'note' || site.node === undefined ? albumLabels.note : albumLabels.operation
}
function locate(site: MapEvent, point: number | undefined = eventPoint(site)): void {
  if (point !== undefined && visible(point, prefs.level)) {
    if (site.action) inspectAction(target.value.id, origin.value, site.action.id, point)
    else inspect(point, { origin: origin.value })
  }
}
const detailsScroll: Ref<HTMLElement | null> = ref(null)
function reviewProgress(control: PreviewControl): void {
  reviewFromPreview(selectedTarget.value, control, detailsScroll.value?.scrollTop ?? 0)
}
const dialogTitle: Ref<HTMLElement | null> = ref(null)
interface PreviewPosition {
  top: number
  related: string
  origin: string
  action?: string
}
const positions: WeakMap<Target, PreviewPosition> = new WeakMap()
function openRelated(next: Target): void {
  positions.set(toRaw(target.value), {
    top: detailsScroll.value?.scrollTop ?? 0,
    related: next.id,
    origin: origin.value,
    action: chosenAction.value,
  })
  preview(next)
}
function openReplayPath(next: Target): void {
  if (next.id === target.value.id) {
    chosenOrigin.value = next.origin
    chosenAction.value = next.action
  } else openRelated(next)
}
const route: ComputedRef<Step[]> = computed((): Step[] =>
  !answerVisible.value ||
  note.value ||
  destination.value ||
  memory.value?.replay ||
  [START, BETWEEN, FINALE].includes(group.value)
    ? []
    : detailSteps(group.value, origin.value, target.value.id, chosenAction.value),
)
const index: ComputedRef<number> = computed((): number =>
  allowed.value.findIndex((v: Memory): boolean => v.id === target.value.id),
)
function neighbor(direction: AlbumDirection): Target | undefined {
  if (scope.value) return albumAdjacent(target.value, direction)
  const next: Memory | undefined = allowed.value[index.value + direction]
  return next ? { kind: 'memory', id: next.id, origin: origin.value } : undefined
}
const previous: ComputedRef<Target | undefined> = computed((): Target | undefined => neighbor(-1))
const next: ComputedRef<Target | undefined> = computed((): Target | undefined => neighbor(1))
const ZOOM_STEP: number = 0.5
const MAXIMUM: number = 4
const BASE: number = 1
const large: Ref<boolean> = ref(false)
const scale: Ref<number> = ref(BASE)
const dx: Ref<number> = ref(0)
const dy: Ref<number> = ref(0)
let originX: number = 0
let originY: number = 0
let moving: boolean = false
function reset(): void {
  scale.value = BASE
  dx.value = 0
  dy.value = 0
}
function zoom(change: number): void {
  if (!pictureVisible.value) return
  scale.value = Math.min(MAXIMUM, Math.max(BASE, scale.value + change))
  if (scale.value === BASE) reset()
}
function start(ev: PointerEvent): void {
  moving = true
  originX = ev.clientX - dx.value
  originY = ev.clientY - dy.value
  const targetElement: HTMLElement = ev.currentTarget as HTMLElement
  targetElement.setPointerCapture(ev.pointerId)
}
function drag(ev: PointerEvent): void {
  if (!moving || scale.value === BASE) return
  const maxX: number = (innerWidth * (scale.value - BASE)) / 2
  const maxY: number = (innerHeight * (scale.value - BASE)) / 2
  dx.value = Math.max(-maxX, Math.min(maxX, ev.clientX - originX))
  dy.value = Math.max(-maxY, Math.min(maxY, ev.clientY - originY))
}
function stop(): void {
  moving = false
}
function turn(direction: AlbumDirection): void {
  const adjacent: Target | undefined = direction === -1 ? previous.value : next.value
  if (!adjacent) return
  if (scope.value && adjacent.kind !== 'fact') {
    const relatedOrigin: string | undefined = goalGroup(adjacent) === group.value ? origin.value : undefined
    previewAlbumEntry({ ...adjacent, kind: adjacent.kind, origin: relatedOrigin }, scope.value)
  } else preview(adjacent, { adjacent: true })
}
function navigate(e: KeyboardEvent): void {
  if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return
  const element: EventTarget | null = e.target
  if (
    element instanceof HTMLElement &&
    element.closest('input, textarea, select, [contenteditable], .manual-link')
  )
    return
  if (e.key === 'ArrowLeft') turn(-1)
  if (e.key === 'ArrowRight') turn(1)
  if (e.key === 'Escape' && (large.value || ui.parents.length)) {
    e.preventDefault()
    if (large.value) large.value = false
    else closeOverlay()
    return
  }
  if (large.value && (e.key === '+' || e.key === '=')) zoom(ZOOM_STEP)
  if (large.value && e.key === '-') zoom(-ZOOM_STEP)
}
watch(target, async (current: Target): Promise<void> => {
  const position: PreviewPosition | undefined = positions.get(toRaw(current))
  chosenOrigin.value = position?.origin
  chosenAction.value = position ? position.action : current.action
  moving = false
  reset()
  if (!memory.value || !inScope.value) large.value = false
  await nextTick()
  const body: HTMLElement | null = detailsScroll.value
  if (!body) return
  const relatedItem: HTMLElement | null = position
    ? body.querySelector(`[data-related-item="${CSS.escape(position.related)}"]`)
    : null
  const fold: HTMLDetailsElement | null | undefined = relatedItem?.closest('details')
  if (fold) fold.open = true
  body.scrollTop = position?.top ?? 0
  const control: HTMLElement | null = relatedItem ?? dialogTitle.value
  control?.focus({ preventScroll: true })
})
watch(large, reset)
watch(inScope, (visible: boolean): void => {
  if (!visible) large.value = false
})
watch(answerVisible, async (visible: boolean): Promise<void> => {
  if (visible || !detailsScroll.value?.contains(document.activeElement)) return
  await nextTick()
  dialogTitle.value?.focus({ preventScroll: true })
})
onMounted((): void => window.addEventListener('keydown', navigate))
onUnmounted((): void => window.removeEventListener('keydown', navigate))
</script>
<template>
  <template v-if="large && memory">
    <section class="large-art">
      <div
        v-if="pictureVisible"
        ref="pictureControl"
        class="art-pan"
        tabindex="-1"
        @wheel.prevent="zoom($event.deltaY < 0 ? ZOOM_STEP : -ZOOM_STEP)"
        @pointerdown="start"
        @pointermove="drag"
        @pointerup="stop"
        @pointercancel="stop"
        @dblclick="scale === BASE ? zoom(BASE) : reset()"
      >
        <img
          :src="galleryImage(memory.id)"
          :alt="bi(memory.hint)"
          :style="{ transform: 'translate(' + dx + 'px,' + dy + 'px) scale(' + scale + ')' }"
          draggable="false"
        />
      </div>
      <div v-else class="album-cover">
        <button type="button" class="action" data-reveal-art @click="revealArt(memory.id)">
          <Glyph name="eye" />{{ bi(albumLabels.revealArt) }}
        </button>
      </div>
      <h2 id="dialog-title" class="preview-art-title" aria-live="polite">{{ goalLabel(target) }}</h2>
      <div class="art-controls">
        <ToolButton
          v-if="memory || scope"
          :label="t('previous')"
          icon="left"
          :disabled="!previous"
          @click="turn(-1)"
        />
        <ToolButton
          :label="t('zoomOut')"
          icon="minus"
          :disabled="!pictureVisible || scale === BASE"
          @click="zoom(-ZOOM_STEP)"
        />
        <button class="percent" :title="t('fitImage')" :disabled="!pictureVisible" @click="reset">
          {{ scale * 100 }}%
        </button>
        <ToolButton
          :label="t('zoomIn')"
          icon="plus"
          :disabled="!pictureVisible || scale === MAXIMUM"
          @click="zoom(ZOOM_STEP)"
        />
        <ToolButton
          v-if="memory || scope"
          :label="t('next')"
          icon="right"
          :disabled="!next"
          @click="turn(1)"
        />
        <ToolButton :label="t('close')" icon="close" @click="large = false" />
      </div>
    </section>
  </template>
  <template v-else>
    <div class="dialog-heading preview-heading">
      <component
        :is="badge ? AchievementIcon : 'div'"
        class="preview-title"
        v-bind="badge ? { id: badge.id, size: 'detail' } : {}"
      >
        <div>
          <small v-if="!memory || previewChapter !== chapterKey(memory.id)">
            {{ t(target.kind) }} · {{ localName(previewChapter) }}
          </small>
          <h2 id="dialog-title" ref="dialogTitle" tabindex="-1" aria-live="polite">
            {{ goalLabel(target) }}
          </h2>
        </div>
      </component>
      <button
        v-if="ui.list || view.source"
        class="small-link preview-list-nav"
        type="button"
        data-return-source
        @click="returnToSource"
      >
        <Glyph name="back" :size="15" />{{ bi(albumLabels.returnToList) }}
      </button>
      <div class="tools">
        <ShareButton
          :key="`${publicTarget.kind}/${publicTarget.id}/${publicTarget.origin ?? ''}/${publicTarget.action ?? ''}`"
          :item="publicTarget"
          :manual-target="manualShare"
        />
        <template v-if="memory || scope"
          ><ToolButton
            :label="t('previous')"
            icon="left"
            :disabled="!previous"
            @click="turn(-1)" /><ToolButton
            :label="t('next')"
            icon="right"
            :disabled="!next"
            @click="turn(1)"
        /></template>
        <ToolButton
          :label="ui.parents.length ? bi(albumLabels.goBack) : t('close')"
          :icon="ui.parents.length ? 'back' : 'close'"
          @click="closeOverlay"
        />
      </div>
    </div>
    <div ref="manualShare"></div>
    <div ref="detailsScroll" class="detail-scroll scrollable">
      <div
        class="detail-layout"
        :class="{ compact: !memory, 'covered-preview': memory && !pictureVisible }"
      >
        <div v-if="memory" class="detail-media">
          <template v-if="pictureVisible">
            <button
              :aria-label="t(localImage(memory.id) ? 'fullImage' : 'artView')"
              ref="pictureControl"
              class="art-display"
              @click="large = true"
            >
              <img :src="galleryImage(memory.id)" :alt="bi(memory.hint)" />
              <Glyph name="expand" :size="25" />
            </button>
          </template>
          <div v-else-if="inScope" class="album-cover detail-cover">
            <button type="button" class="action" data-reveal-art @click="revealArt(memory.id)">
              <Glyph name="eye" />{{ bi(albumLabels.revealArt) }}
            </button>
          </div>
          <div class="game-quote" v-if="inScope">
            <small>{{ t('official') }}</small>
            <p>{{ bi(memory.hint) }}</p>
          </div>
        </div>
        <div class="detail-copy">
          <img
            v-if="!memory && reading.mode === 'full' && reading.illustrated"
            class="story-icon"
            :src="logo(group)"
            alt=""
          />
          <p v-if="note">{{ bi(note.body) }}</p>
          <template v-if="badge">
            <div class="game-quote">
              <small>{{ t('official') }}</small>
              <p>{{ bi(badge.hint) }}</p>
            </div>
          </template>
          <template v-if="(memory || badge) && answerVisible">
            <h3 ref="answerTitle" tabindex="-1">{{ bi(albumLabels.unlock) }}</h3>
            <section v-if="gallery" class="preview-summary">
              <p>
                {{
                  bi(detailText.galleryProgress)
                    .replace('{confirmed}', String(gallery.cumulative.confirmed))
                    .replace('{total}', String(gallery.cumulative.total))
                    .replace('{missing}', String(gallery.cumulative.missing.length))
                }}
              </p>
              <p v-if="gallery.file">
                {{ bi(detailText.galleryFile).replace('{missing}', String(gallery.file.missing.length)) }}
              </p>
              <p v-if="gallery.file?.unknown">{{ bi(checklistLabels.unknownFile) }}</p>
              <p v-if="gallery.complete">{{ bi(albumLabels.galleryComplete) }}</p>
              <p v-else>{{ bi(detailText.galleryRoutes) }}</p>
            </section>
            <p v-else-if="destination === 'endings'" class="goal-text">{{ bi(detailText.creditsGoal) }}</p>
            <section v-else-if="returnSummary" class="preview-counter" data-empty-returns>
              <h4>{{ bi(albumLabels.emptyReturns) }}</h4>
              <p v-if="returnSummary.count !== null">
                {{ bi(returnLabels.known).replace('{count}', String(returnSummary.count)) }}
              </p>
              <p v-else>
                {{ bi(run.source === 'imported' ? albumLabels.missingReturns : returnLabels.unknown) }}
              </p>
              <p>{{ bi(detailText.returnRequired).replace('{count}', String(returnCount)) }}</p>
              <p v-if="returnCount === LAST_EMPTY">{{ bi(detailText.returnFinal) }}</p>
              <p v-if="returnSummary.count === null || returnSummary.count < returnCount">
                {{ bi(returnSummary.blocked ? detailText.returnBlocked : detailText.returnsGoal) }}
              </p>
              <p v-else-if="returnCount !== LAST_EMPTY">{{ bi(detailText.returnReached) }}</p>
              <p v-if="nextReturn">{{ bi(detailText.returnNext).replace('{targets}', nextReturn) }}</p>
            </section>
            <p
              v-if="!destination && chapterPath && primarySite?.id !== 'thorn-step-into-freedom'"
              class="preview-via"
            >
              {{ chapterPath }}
            </p>
            <section v-if="!destination && (routes.length > 1 || chapterProgress)" class="preview-entry">
              <label v-if="routes.length > 1">
                <span>{{ bi(albumLabels.sourceEntry) }}</span>
                <select :value="origin" data-preview-entry @change="changeOrigin">
                  <option v-for="candidate in routes" :key="candidate.origin" :value="candidate.origin">
                    {{ entryLabel(candidate) }}
                  </option>
                </select>
              </label>
              <p v-if="chapterProgress" :data-entry-state="entry?.state">{{ chapterProgress }}</p>
              <button
                v-if="chapterProgress && entry?.state !== 'open' && reading.mode === 'full'"
                class="small-link"
                type="button"
                data-preview-progress="entry"
                @click="reviewProgress('entry')"
              >
                {{ bi(plannerLabels.viewProgress) }} <Glyph name="right" :size="14" />
              </button>
            </section>
            <p v-if="goodEndingConflict" class="preview-warning" data-event-status="conflict">
              {{
                bi(targetVisible(changedReward) ? detailText.goodEndingConflict : detailText.earlierSave)
              }}
            </p>
            <p v-if="mainGoal" class="goal-text">{{ bi(mainGoal) }}</p>
            <p v-if="gameAward" class="preview-milestone">
              <strong>{{ bi(detailText.gameCheck) }}</strong> · {{ bi(detailText.gameAward) }}
            </p>
            <section v-if="!destination && hasPaths" class="preview-entry">
              <label>
                <span>{{ bi(sceneText.choose) }}</span>
                <select :value="primarySite?.action?.id ?? ''" data-preview-path @change="changePath">
                  <option v-for="site in sites" :key="site.id" :value="site.action?.id ?? ''">
                    {{ pathName(site) }}
                  </option>
                </select>
              </label>
            </section>
            <p v-if="saveHint" class="save-box">
              <Glyph name="bookmark" :size="16" />
              <span
                ><strong>{{ t('savePoint') }}</strong> · {{ bi(saveHint) }}</span
              >
            </p>
            <ul v-if="!destination && shownSites.length" class="preview-sites">
              <li
                v-for="{ site, title, goal, status, conditions, saveNote } in siteDetails"
                :key="site.id"
                :data-preview-event="site.id"
              >
                <p v-if="site.kind !== 'replay' && title" class="preview-location">
                  <span
                    ><strong>{{ bi(locationLabel(site)) }}</strong> {{ title }}</span
                  >
                  <button
                    type="button"
                    class="small-link"
                    :aria-label="site.locationContext ? bi(albumLabels.inspect) + ' · ' + title : undefined"
                    @click="locate(site)"
                  >
                    <Glyph name="locate" :size="15" />{{ bi(albumLabels.inspect) }}
                  </button>
                </p>
                <MapActionDetail
                  v-if="site.action"
                  :action="site.action"
                  :chapter="site.key"
                  :origin="origin"
                  :show-finale="site.kind === 'replay' && replayLocation !== undefined"
                  preview-paths
                  @path="openReplayPath"
                  @review="reviewProgress('delivery')"
                >
                  <template v-if="title" #delivery-location>
                    <button type="button" class="small-link" @click="locate(site)">
                      <Glyph name="locate" :size="15" />{{ bi(replayText.deliveryLocation) }}
                    </button>
                  </template>
                  <template v-if="replayLocation !== undefined" #finale-location>
                    <button
                      type="button"
                      class="small-link"
                      data-replay-location
                      @click="locate(site, replayLocation)"
                    >
                      <Glyph name="locate" :size="15" />{{ bi(replayText.locate) }}
                    </button>
                  </template>
                </MapActionDetail>
                <p v-if="!site.action && goal && site.id !== primarySite?.id && goal !== mainGoal">
                  {{ bi(goal) }}
                </p>
                <CollectionCondition
                  v-if="
                    !(goodEndingConflict && site.id === primarySite?.id) &&
                    (status === 'conflict' || conditions.length)
                  "
                  :status="status"
                />
                <p v-for="condition in conditions" :key="condition[0]">{{ bi(condition) }}</p>
                <details
                  v-if="alternativeActions(site).some(visiblePoint)"
                  class="fold preview-alternatives"
                >
                  <summary>{{ bi(albumLabels.alternativePaths) }}</summary>
                  <template v-for="point in alternativeActions(site)" :key="point">
                    <p v-if="visiblePoint(point)" :data-preview-action="stablePosition(point)">
                      <strong>{{ bi(albumLabels.alternative) }}</strong> · {{ nodeTitle(point) }}
                      <button type="button" class="small-link" @click="locate(site, point)">
                        <Glyph name="locate" :size="15" />{{ bi(albumLabels.inspect) }}
                      </button>
                      <CollectionCondition
                        v-for="condition in actionRequirements(site, point)"
                        :key="condition.name"
                        :status="checkRequirement(chapterConditions(site.key), condition)"
                        :condition="condition.label"
                      />
                    </p>
                  </template>
                </details>
                <p
                  v-if="
                    site.id !== primarySite?.id &&
                    saveNote &&
                    (!site.advice || site.advice !== primarySite?.advice)
                  "
                  class="relation-save"
                >
                  <Glyph name="bookmark" :size="14" />{{ t('savePoint') }} ·
                  {{ bi(saveNote) }}
                </p>
                <p v-if="visiblePoint(site.saveAt) && !saveNote" class="relation-save">
                  <Glyph name="bookmark" :size="14" />{{ t('savePoint') }} · {{ visiblePoint(site.saveAt) }}
                </p>
              </li>
            </ul>
            <details v-if="canReadThornKiss" :key="target.id" class="fold">
              <summary>{{ bi(albumLabels.alternativePaths) }}</summary>
              <p>{{ bi(detailText.thornKissEntry) }}</p>
              <button
                type="button"
                class="small-link"
                :data-related-item="thornKiss.id"
                @click="openRelated(thornKiss)"
              >
                {{ goalLabel(thornKiss) }} <Glyph name="right" :size="14" />
              </button>
            </details>
            <details v-if="route.length" :key="`${target.id}/${origin}/${chosenAction ?? ''}`" class="fold">
              <summary>{{ t('entry') }} · {{ localName(group) }}</summary>
              <ol>
                <li v-for="(s, i) in route" :key="i">{{ bi(s.text) }}</li>
              </ol>
            </details>
          </template>
          <p v-else-if="!inScope" class="save-box" data-solution-range>{{ bi(detailText.protected) }}</p>
          <button
            v-else-if="memory || badge"
            type="button"
            class="action preview-reveal-answer"
            data-reveal-answer
            @click="revealAnswer(target.id)"
          >
            <Glyph name="guide" />{{ bi(albumLabels.revealAnswer) }}
          </button>
          <PreviewRelations :groups="related" :origin="origin" @open="openRelated" />
        </div>
      </div>
    </div>
    <footer class="dialog-actions">
      <CheckMark
        v-if="memory || badge"
        :kind="memory ? 'images' : 'badges'"
        :id="target.id"
        :label="goalLabel(target)"
        full
      />
      <template v-if="answerVisible">
        <button
          v-if="!destination && (note || shownSites.some((site) => visiblePoint(eventPoint(site))))"
          type="button"
          class="action"
          data-track-map
          :aria-label="
            canSwitch ? bi(albumLabels.switchTarget) + ' · ' + goalLabel(selectedTarget) : undefined
          "
          @click="trace(selectedTarget)"
        >
          <Glyph name="map" />{{ bi(canSwitch ? albumLabels.switchTarget : albumLabels.follow) }}
        </button>
        <button type="button" class="action ink" data-follow-guide @click="followTarget(selectedTarget)">
          <Glyph name="guide" />{{ guideLabel }}
        </button>
      </template>
    </footer>
  </template>
</template>
