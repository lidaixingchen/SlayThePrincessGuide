<script setup lang="ts">
import { computed, ref, watch, nextTick, onMounted, onUnmounted, toRaw } from 'vue'
import type { ComputedRef, Ref } from 'vue'
import {
  achievements,
  cell,
  chapter,
  chapterKey,
  visibleMemory,
  atTier,
  saveText,
  detailSteps,
  scriptPath,
  START,
  BETWEEN,
  FINALE,
} from '../domain/catalog.ts'
import { logo, galleryImage, localImage } from '../media.ts'
import type { Achievement, Memory, Pair, Step } from '../domain/catalog.ts'
import { facts, visible, solutionInScope } from '../domain/navigation.ts'
import type { Fact } from '../domain/navigation.ts'
import { albumAdjacent, albumEntryReadable, albumScope, previewAlbumEntry } from '../album.ts'
import { albumRelations } from '../domain/album.ts'
import type { AlbumDirection, AlbumRelation } from '../domain/album.ts'
import {
  alternativeActions,
  actionRequirements,
  eventConditions,
  eventCounter,
  eventPoint,
  replayPoint,
  eventStatus,
  eventTarget,
  eventsFor,
  globalEvents,
} from '../domain/map-events.ts'
import type { EventCounter, EventItem, EventQuery, MapEvent } from '../domain/map-events.ts'
import { replayRequirement } from '../domain/map-replay.ts'
import type { ReplayRequirement } from '../domain/map-replay.ts'
import { checkRequirement } from '../domain/map-path.ts'
import { stablePosition } from '../domain/map-positions.ts'
import { entryOptions } from '../domain/planner.ts'
import type { EntryAvailability } from '../domain/planner.ts'
import { albumLabels, replayText, sceneText } from '../i18n/album.ts'
import { plannerLabels } from '../i18n/planner.ts'
import { entryHint, entryLabel } from '../game-progress.ts'
import { collectionQuery } from '../map/collection.ts'
import { reading } from '../reading.ts'
import {
  ui,
  view,
  run,
  hasGameProgress,
  chapterConditions,
  prefs,
  t,
  bi,
  other,
  goalLabel,
  goalGroup,
  stepsFor,
  goalOrigin,
  goal,
  preview,
  trace,
  inspect,
  inspectAction,
  reviewFromPreview,
  nodeTitle,
  localName,
  closeOverlay,
  returnToSource,
} from '../state.ts'
import type { Target, PreviewControl } from '../state.ts'
import { selectedWalkContext } from '../walk-context.ts'
import { followTarget, getWalkProgress, walkNotes } from '../walk.ts'
import { walkContextKey } from '../domain/walk-progress.ts'
import type { WalkContext, WalkProgress } from '../domain/walk-progress.ts'
import { isReturnGoal } from '../domain/return-guide.ts'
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
const item: ComputedRef<Memory | Achievement | Fact> = computed((): Memory | Achievement | Fact =>
  goal(target.value),
)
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
const inScope: ComputedRef<boolean> = computed((): boolean =>
  solutionInScope(
    target.value.id,
    prefs.level,
    memory.value?.replay ? selectedTarget.value.origin : target.value.origin,
    memory.value?.replay ? selectedTarget.value.action : target.value.action,
  ),
)
const answerVisible: ComputedRef<boolean> = computed((): boolean => {
  const { kind, id }: Target = target.value
  return (
    kind === 'fact' ||
    ((!memory.value?.replay || inScope.value) &&
      albumEntryReadable(kind, id, revealedAnswers.value.has(id)))
  )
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
const pic: ComputedRef<Memory | null> = memory
const pictureVisible: ComputedRef<boolean> = computed(
  (): boolean => !!pic.value && artVisible(pic.value.id),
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
  if (answerVisible.value && mainSite.value?.kind === 'replay' && mainSite.value.action)
    return { ...selectedTarget.value, action: mainSite.value.action.id }
  if (!answerVisible.value && memory.value?.replay) return { kind: 'memory', id: target.value.id }
  return selectedTarget.value
})
const origin: ComputedRef<string> = computed((): string => goalOrigin(selectedTarget.value))
const query: ComputedRef<EventQuery> = computed((): EventQuery => collectionQuery(origin.value))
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
const related: ComputedRef<AlbumRelation[]> = computed((): AlbumRelation[] =>
  answerVisible.value && !note.value ? albumRelations(target.value.id, query.value) : [],
)
const sites: ComputedRef<MapEvent[]> = computed((): MapEvent[] =>
  answerVisible.value && !note.value
    ? eventsFor(target.value.id, query.value).filter(
        (event: MapEvent): boolean =>
          atTier(event.key, prefs.level) &&
          (event.kind !== 'replay' ||
            solutionInScope(target.value.id, prefs.level, origin.value, event.action?.id)),
      )
    : [],
)
const mainSite: ComputedRef<MapEvent | undefined> = computed((): MapEvent | undefined =>
  answerVisible.value && !note.value
    ? eventTarget(target.value.id, origin.value, prefs.level, chosenAction.value)
    : undefined,
)
const hasPaths: ComputedRef<boolean> = computed(
  (): boolean => sites.value.length > 1 && sites.value.some((site: MapEvent): boolean => !!site.action),
)
const shownSites: ComputedRef<MapEvent[]> = computed((): MapEvent[] =>
  hasPaths.value && mainSite.value ? [mainSite.value] : sites.value,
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
const counter: ComputedRef<EventCounter | undefined> = computed((): EventCounter | undefined =>
  mainSite.value?.destination === 'emptyReturns' ? eventCounter(mainSite.value, query.value) : undefined,
)
const nextMilestone: ComputedRef<number | undefined> = computed((): number | undefined => {
  const current: number | undefined = counter.value?.current
  if (current === undefined) return undefined
  const milestones: number[] = globalEvents(query.value)
    .filter((site: MapEvent): boolean => site.destination === 'emptyReturns' && (site.count ?? 0) > current)
    .map((site: MapEvent): number => site.count!)
  return milestones.length ? Math.min(...milestones) : undefined
})
const guideLabel: ComputedRef<string> = computed((): string => {
  if (mainSite.value?.destination || isReturnGoal(selectedTarget.value.id))
    return bi(albumLabels.followGuide)
  const context: WalkContext = selectedWalkContext({
    key: group.value,
    origin: origin.value,
    track: selectedTarget.value,
  })
  const key: string = walkContextKey(context)
  const progress: WalkProgress = getWalkProgress(context, stepsFor(context))
  return walkNotes.value[key] && !progress.finished
    ? bi(albumLabels.resumeGuide).replace('{step}', String(progress.index + 1))
    : bi(albumLabels.followGuide)
})
const canSwitch: ComputedRef<boolean> = computed(
  (): boolean =>
    !!view.track &&
    (view.track.kind !== target.value.kind ||
      view.track.id !== target.value.id ||
      view.track.origin !== origin.value ||
      eventTarget(view.track.id, view.origin, prefs.level, view.track.action)?.id !== mainSite.value?.id),
)
function visiblePoint(point?: number): string | undefined {
  return point !== undefined && visible(point, prefs.level) ? nodeTitle(point) : undefined
}
function siteGoal(site: MapEvent): Pair | undefined {
  const item: EventItem | undefined = site.items.find(
    (entry: EventItem): boolean => entry.id === target.value.id,
  )
  const general: Pair | undefined = (memory.value ?? badge.value)?.goal
  if (item && (!general || bi(general) !== bi(item.goal))) return item.goal
}
const replayLocation: ComputedRef<number | undefined> = computed((): number | undefined => {
  if (!inScope.value) return
  const point: number | undefined = replayPoint(mainSite.value, prefs.level)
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
  group.value === START || group.value === BETWEEN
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
const sources: ComputedRef<string[]> = computed((): string[] => {
  const data: Memory | Fact | Achievement = item.value
  if ('ref' in data) return [data.ref]
  const references: Set<string> = new Set()
  for (const site of sites.value) {
    for (const source of site.items.find((entry: EventItem): boolean => entry.id === target.value.id)
      ?.sources ?? [])
      references.add(`${source.file}:${source.line}`)
  }
  if (references.size) return [...references]
  return data.grants
    .split(/[,，、·]\s*/)
    .map((ref: string): string =>
      ref.trim().replace(/^(\w+)\.rpy/, (_: string, k: string): string => scriptPath(k)),
    )
})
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
  if (large.value && e.key === 'Escape') {
    e.preventDefault()
    large.value = false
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
  if (!pic.value) large.value = false
  await nextTick()
  const body: HTMLElement | null = detailsScroll.value
  if (!body) return
  body.scrollTop = position?.top ?? 0
  const relatedItem: HTMLElement | null = position
    ? body.querySelector(`[data-related-item="${CSS.escape(position.related)}"]`)
    : null
  const control: HTMLElement | null = relatedItem ?? dialogTitle.value
  control?.focus({ preventScroll: true })
})
watch(large, reset)
onMounted((): void => window.addEventListener('keydown', navigate))
onUnmounted((): void => window.removeEventListener('keydown', navigate))
</script>
<template>
  <template v-if="large && pic">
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
          :src="galleryImage(pic.id)"
          :alt="bi(pic.hint)"
          :style="{ transform: 'translate(' + dx + 'px,' + dy + 'px) scale(' + scale + ')' }"
          draggable="false"
        />
      </div>
      <div v-else class="album-cover">
        <button type="button" class="action" data-reveal-art @click="revealArt(pic.id)">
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
          <small
            >{{ bi(albumLabels.currentItem) }} · {{ t(target.kind) }} ·
            {{ localName(previewChapter) }}</small
          >
          <h2 id="dialog-title" ref="dialogTitle" tabindex="-1" aria-live="polite">
            {{ goalLabel(target) }}
          </h2>
          <small v-if="badge" :lang="prefs.lang === 'zh' ? 'en' : 'zh-CN'">{{ other(badge.title) }}</small>
        </div>
      </component>
      <div class="tools">
        <ShareButton :item="publicTarget" />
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
    <div ref="detailsScroll" class="detail-scroll scrollable">
      <nav v-if="ui.list || view.source" class="preview-list-nav">
        <button class="small-link" type="button" data-return-source @click="returnToSource">
          <Glyph name="back" :size="15" />{{ bi(albumLabels.returnToList) }}
        </button>
      </nav>
      <div class="detail-layout" :class="{ compact: !pic, 'covered-preview': pic && !pictureVisible }">
        <div v-if="pic" class="detail-media">
          <template v-if="pictureVisible">
            <button
              :aria-label="t(localImage(pic.id) ? 'fullImage' : 'artView')"
              ref="pictureControl"
              class="art-display"
              @click="large = true"
            >
              <img :src="galleryImage(pic.id)" :alt="bi(pic.hint)" />
              <Glyph name="expand" :size="25" />
            </button>
            <div class="picture-byline">
              <span>{{ localName(chapterKey(pic.id)) }} · {{ pic.pos }}</span>
              <button class="small-link" @click="large = true">
                {{ t(localImage(pic.id) ? 'fullImage' : 'artView') }}
              </button>
            </div>
          </template>
          <div v-else-if="inScope" class="album-cover detail-cover">
            <button type="button" class="action" data-reveal-art @click="revealArt(pic.id)">
              <Glyph name="eye" />{{ bi(albumLabels.revealArt) }}
            </button>
          </div>
          <div class="game-quote" v-if="memory && inScope">
            <small>{{ t('official') }}</small>
            <p>{{ bi(memory.hint) }}</p>
            <p class="fine">{{ other(memory.hint) }}</p>
          </div>
        </div>
        <div class="detail-copy">
          <img
            v-if="!pic && reading.mode === 'full' && reading.illustrated"
            class="story-icon"
            :src="logo(group)"
            alt=""
          />
          <template v-if="note"
            ><h3>{{ other(note.title) }}</h3>
            <p>{{ bi(note.body) }}</p></template
          >
          <template v-if="badge">
            <div class="game-quote">
              <small>{{ t('official') }}</small>
              <p>{{ bi(badge.hint) }}</p>
              <p class="fine">{{ other(badge.hint) }}</p>
            </div>
          </template>
          <template v-if="(memory || badge) && answerVisible">
            <h3 ref="answerTitle" tabindex="-1">{{ t('unlock') }}</h3>
            <p v-if="chapterPath" class="preview-via">{{ chapterPath }}</p>
            <p v-if="!mainSite?.action" class="goal-text">{{ bi((memory ?? badge)!.goal) }}</p>
            <section v-if="routes.length > 1 || chapterProgress" class="preview-entry">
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
            <section v-if="hasGameProgress && counter" class="preview-counter" data-empty-returns>
              <h4>{{ bi(albumLabels.emptyReturns) }}</h4>
              <p v-if="counter.current !== undefined">
                {{ bi(albumLabels.knownCount) }} · {{ counter.current }} /
                {{ counter.required }}
              </p>
              <p v-else>{{ bi(albumLabels.missingReturns) }}</p>
              <p v-if="nextMilestone !== undefined">
                {{ bi(albumLabels.nextThreshold) }} · {{ nextMilestone }}
              </p>
            </section>
            <section v-if="hasPaths" class="preview-entry">
              <label>
                <span>{{ bi(sceneText.choose) }}</span>
                <select :value="mainSite?.action?.id ?? ''" data-preview-path @change="changePath">
                  <option v-for="site in sites" :key="site.id" :value="site.action?.id ?? ''">
                    {{ pathName(site) }}
                  </option>
                </select>
              </label>
            </section>
            <ul v-if="shownSites.length" class="preview-sites">
              <li v-for="site in shownSites" :key="site.id" :data-preview-event="site.id">
                <p v-if="visiblePoint(eventPoint(site))">
                  <strong>{{ bi(locationLabel(site)) }}</strong
                  ><template v-if="!site.action || site.kind === 'replay'">
                    · {{ visiblePoint(eventPoint(site)) }}</template
                  >
                  <button
                    v-if="site.kind !== 'global'"
                    type="button"
                    class="small-link"
                    @click="locate(site)"
                  >
                    <Glyph name="locate" :size="15" />{{
                      bi(site.kind === 'replay' ? replayText.deliveryLocation : albumLabels.triggerLocation)
                    }}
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
                />
                <p v-if="site.kind === 'replay' && replayLocation !== undefined">
                  <strong>{{ bi(replayText.finale) }}</strong> · {{ nodeTitle(replayLocation) }}
                  <button
                    type="button"
                    class="small-link"
                    data-replay-location
                    @click="locate(site, replayLocation)"
                  >
                    <Glyph name="locate" :size="15" />{{ bi(replayText.locate) }}
                  </button>
                </p>
                <p v-if="!site.action && siteGoal(site)">{{ bi(siteGoal(site)!) }}</p>
                <template v-if="eventConditions(site).length">
                  <p v-for="condition in eventConditions(site)" :key="condition[0]">{{ bi(condition) }}</p>
                  <CollectionCondition :status="eventStatus(site, query)" />
                </template>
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
                <p v-if="site.saveAt !== undefined && visiblePoint(site.saveAt)" class="relation-save">
                  <Glyph name="bookmark" :size="14" />{{ t('savePoint') }} · {{ visiblePoint(site.saveAt) }}
                </p>
              </li>
            </ul>
            <details v-if="route.length" class="fold" :open="route.length <= 3">
              <summary>{{ t('entry') }} · {{ localName(group) }}</summary>
              <ol>
                <li v-for="(s, i) in route" :key="i">{{ bi(s.text) }}</li>
              </ol>
            </details>
            <p v-if="mainSite?.kind !== 'global'" class="save-box">
              <Glyph name="bookmark" :size="16" />{{
                bi(mainSite?.saveNote ?? saveText(group, origin, prefs.level))
              }}
            </p>
          </template>
          <p v-else-if="!inScope" class="save-box" data-solution-range>{{ t('protected') }}</p>
          <button
            v-else-if="memory || badge"
            type="button"
            class="action preview-reveal-answer"
            data-reveal-answer
            @click="revealAnswer(target.id)"
          >
            <Glyph name="guide" />{{ bi(albumLabels.revealAnswer) }}
          </button>
          <PreviewRelations
            :groups="related"
            :origin="origin"
            :save-note="mainSite?.saveNote && bi(mainSite.saveNote)"
            @open="openRelated"
          />
          <details v-if="answerVisible" class="fold refs">
            <summary>{{ t('evidence') }}</summary>
            <code v-for="src in sources" :key="src">{{ src }}</code>
            <code v-if="memory"
              >gallery_staging.rpy · en {{ memory.source }} / zh-Hans {{ memory.translation }}</code
            >
            <code v-if="badge">{{ badge.id }}</code>
          </details>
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
          v-if="!mainSite?.destination && !isReturnGoal(selectedTarget.id)"
          type="button"
          class="action"
          data-track-map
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
