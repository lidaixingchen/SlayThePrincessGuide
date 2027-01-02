<script setup lang="ts">
import { computed, nextTick, onWatcherCleanup, ref, watchPostEffect } from 'vue'
import type { ComputedRef, Ref } from 'vue'
import { atTier, chapterTier, variants } from '../domain/catalog.ts'
import type { Step, Variant } from '../domain/catalog.ts'
import { directionFor } from '../domain/chapter-directions.ts'
import type { ChapterDirection } from '../domain/chapter-directions.ts'
import { directionLabels } from '../i18n/directions.ts'
import { guideCover } from '../domain/guide-cover.ts'
import type { GuideCover } from '../domain/guide-cover.ts'
import { galleryImage } from '../media.ts'
import {
  followingGoal,
  guideChapter as chapter,
  guideContext as context,
  guideDirections as directions,
  guideRoute as route,
  restrictedGoal as restricted,
  returnGoal,
} from '../guide-reading.ts'
import {
  bi,
  goalLabel,
  localName,
  t,
  view,
  prefs,
  steps,
  stepsFor,
  showGroup,
  trace,
  preview,
  partLabels,
  trackText,
  returnToSource,
} from '../state.ts'
import { walkContextKey } from '../domain/walk-progress.ts'
import type { WalkContext } from '../domain/walk-progress.ts'
import { chapterStart, switchSection } from '../domain/walk-section.ts'
import type { WalkSection } from '../domain/walk-section.ts'
import type { Target, WalkReading } from '../state.ts'
import { walkLabels as labels } from '../i18n/walk.ts'
import { reading } from '../reading.ts'
import { paletteFor } from '../domain/reading.ts'
import type { Palette } from '../domain/reading.ts'
import { selectBranch } from '../walk-context.ts'
import {
  companionSession,
  canSeeWalk,
  endFollowing,
  followedSection,
  followingSession,
  getWalkProgress,
  locateWalkStep,
  openCompanion,
} from '../walk.ts'
import { canReturnToChecklist, creditsParent, returnToChecklist } from '../checklist.ts'
import { checklistLabels } from '../i18n/checklist.ts'
import { voidCredits } from '../domain/checklist.ts'
import { run } from '../progress-store.ts'
import {
  guideSourceHidden,
  guideTrackingCompact,
  hideGuideSource,
  setGuideTrackingCompact,
} from '../chapter-notices.ts'
import AlbumChecklist from './AlbumChecklist.vue'
import Glyph from './Glyph.vue'
import ToolButton from './ToolButton.vue'
import WalkEntry from './WalkEntry.vue'
import WalkDestinations from './WalkDestinations.vue'
import WalkChapterNotes from './WalkChapterNotes.vue'
import WalkBranchSelect from './WalkBranchSelect.vue'
import WalkSequence from './WalkSequence.vue'
import ChapterMark from './ChapterMark.vue'
import AchievementIcon from './AchievementIcon.vue'
import ReturnGuide from './ReturnGuide.vue'
import OptionReading from './OptionReading.vue'

const target: ComputedRef<Target | undefined> = computed(
  (): Target | undefined => route.value?.track ?? undefined,
)
const followingElsewhere: ComputedRef<string> = computed((): string => {
  const active: WalkContext | undefined = followingSession.value?.context
  if (
    followingGoal.value ||
    !active ||
    !canSeeWalk(active) ||
    walkContextKey(active) === walkContextKey(context.value)
  )
    return ''
  const path: ChapterDirection | undefined = directionFor(active, prefs.level)
  if (path && getWalkProgress(active, path.steps).finished) return ''
  return bi(labels.followingElsewhere).replace(
    '{target}',
    active.track ? goalLabel(active.track) : path ? bi(path.title) : localName(active.key),
  )
})
const selectedSection: ComputedRef<WalkSection | undefined> = computed((): WalkSection | undefined =>
  view.direction
    ? 'chapter'
    : view.walkReading?.previewId
      ? view.walkReading.section
      : followedSection(context.value, steps.value),
)
const choosing: ComputedRef<boolean> = computed((): boolean => directions.value.length > 0)
const direction: ComputedRef<ChapterDirection | undefined> = computed((): ChapterDirection | undefined =>
  directionFor(context.value, prefs.level),
)
const needsOrigin: ComputedRef<boolean> = computed((): boolean => {
  if (!view.walkReading?.pickOrigin) return false
  if (selectedSection.value === 'entry' || choosing.value) return true
  const first: Step | undefined = steps.value.find((step: Step): boolean => step.scene === view.key)
  return variants[view.key]!.some(
    (route: Variant): boolean =>
      atTier(route.origin, prefs.level) &&
      route.steps.find((step: Step): boolean => step.scene === view.key)?.anchor !== first?.anchor,
  )
})
const switchCompanion: ComputedRef<boolean> = computed(
  (): boolean =>
    !!companionSession.value &&
    walkContextKey(companionSession.value.context) !== walkContextKey(context.value),
)
const companionLabel: ComputedRef<string> = computed((): string =>
  bi(switchCompanion.value ? labels.switchCompanion : labels.companion),
)
const showArtwork: ComputedRef<boolean> = computed(
  (): boolean => reading.illustrated && reading.mode === 'full',
)
const palette: ComputedRef<Palette> = computed(
  (): Palette => paletteFor(chapter.value.key, reading.illustrated),
)
const hero: ComputedRef<GuideCover> = computed(
  (): GuideCover => guideCover(chapter.value.key, chapter.value.origin, prefs.level),
)
const firstInChapter: ComputedRef<number> = computed((): number => {
  if (view.checklist || returnGoal.value || restricted.value) return -1
  const ordinary: Step[] =
    view.track || view.direction
      ? stepsFor({ key: chapter.value.key, origin: chapter.value.origin, track: null })
      : steps.value
  return chapterStart(chapter.value.key, ordinary)
})
const hasEntry: ComputedRef<boolean> = computed((): boolean => firstInChapter.value > 0)
const hasRoute: ComputedRef<boolean> = computed(
  (): boolean => !!target.value && firstInChapter.value >= 0 && !!steps.value.length,
)
const routeLabel: ComputedRef<string> = computed((): string => {
  if (target.value?.kind === 'achievement') return bi(labels.achievementRoute)
  if (target.value?.kind === 'memory') return bi(labels.memoryRoute)
  return bi(labels.goalRoute)
})
function readRoute(): void {
  const saved: WalkReading['fromRoute'] = view.walkReading?.fromRoute
  if (!saved || !route.value?.track) return
  selectBranch(route.value)
  trace(route.value.track, 'guide', saved.reading)
}
function chooseSection(section: WalkSection): void {
  if (view.direction) {
    if (section === 'entry') showGroup(view.key, 'guide', view.origin, section)
    return
  }
  if (view.track) {
    showGroup(chapter.value.key, 'guide', chapter.value.origin, section, {
      context: context.value,
      reading: view.walkReading,
    })
    return
  }
  const current: WalkReading | undefined = view.walkReading
  if (selectedSection.value === section) return
  const next: WalkReading | undefined = switchSection(
    view.key,
    steps.value,
    section,
    view.origin,
    view.origin,
    current,
  )
  if (!next) return
  const active: WalkContext | undefined = followingSession.value?.context
  if (
    section === 'chapter' &&
    active &&
    walkContextKey(active) === walkContextKey(context.value) &&
    followedSection(active, steps.value) === section &&
    !current?.pickOrigin
  ) {
    view.walkReading = { positions: next.positions }
    return
  }
  view.walkReading = { ...next, pickOrigin: current?.pickOrigin, fromRoute: current?.fromRoute }
}
const sourceLabel: ComputedRef<string> = computed((): string =>
  bi(
    view.source?.page === 'achievements'
      ? labels.returnAwards
      : view.source?.page === 'plan'
        ? labels.returnPlanning
        : labels.returnMemory,
  ),
)
const heading: Ref<HTMLElement | null> = ref(null)
const title: ComputedRef<string> = computed((): string => localName(chapter.value.key))
const titleSample: Ref<HTMLElement | null> = ref(null)
watchPostEffect((): void => {
  const sample: HTMLElement | null = titleSample.value
  const element: HTMLElement | null = heading.value
  if (!sample || !element) return
  // 用独立字号测量整行字宽，切换语言或字体时重算，标题自身缩放不会触发循环。
  const observer: ResizeObserver = new ResizeObserver((entries: ResizeObserverEntry[]): void => {
    const em: number = parseFloat(getComputedStyle(sample).fontSize)
    element.style.setProperty('--title-ems', String(entries[0]!.contentRect.width / em))
  })
  observer.observe(sample)
  onWatcherCleanup((): void => observer.disconnect())
})
const returnVisible: ComputedRef<boolean> = computed(
  (): boolean =>
    (canReturnToChecklist.value || !!view.source) &&
    (followingGoal.value || !guideSourceHidden(canReturnToChecklist.value)),
)
function dismissSource(): void {
  hideGuideSource(canReturnToChecklist.value)
  void nextTick((): void => heading.value?.focus({ preventScroll: true }))
}
function toggleTracking(compact: boolean): void {
  setGuideTrackingCompact(compact)
  void nextTick((): void => {
    const selector: string = compact ? '[data-show-guide-tracking]' : '.walk-guide-tracking .target-label'
    const control: HTMLElement | null = document.querySelector(selector) ?? heading.value
    control?.focus({ preventScroll: true })
  })
}
function stopTracking(): void {
  if (followingGoal.value) endFollowing()
  if (view.walkReading?.fromRoute) view.walkReading.fromRoute = undefined
  else showGroup(chapter.value.key, 'guide', chapter.value.origin, 'chapter')
  view.source = undefined
  void nextTick((): void => heading.value?.focus({ preventScroll: true }))
}
function stepOnMap(step: Step, index: number): void {
  locateWalkStep(context.value, step, index)
}
</script>
<template>
  <div
    class="chapter-hero"
    :data-palette="reading.illustrated ? palette : undefined"
    :class="{ 'walk-hero-text': !showArtwork, 'walk-hero-following': hasRoute }"
  >
    <img
      v-if="showArtwork"
      class="hero-drawing"
      :class="{ 'hero-underwater': hero.underwater }"
      :data-frame="hero.frame"
      :style="{ objectPosition: hero.position }"
      :src="galleryImage(hero.image)"
      :alt="title"
    />
    <div class="hero-copy">
      <div class="kicker">
        {{ t(partLabels[chapterTier(chapter.key)]) }}
        <ChapterMark :palette="palette" />
      </div>
      <h1 ref="heading" tabindex="-1">
        {{ title }}<span ref="titleSample" aria-hidden="true" :data-title="title" />
      </h1>
    </div>
  </div>
  <header v-if="!view.checklist" class="walk-guide-heading">
    <h2 :class="{ 'walk-screen-reader': hasEntry || hasRoute || choosing }">{{ t('routeSteps') }}</h2>
    <div
      v-if="hasEntry || hasRoute"
      class="segmented walk-section-switch"
      role="group"
      :aria-label="bi(labels.sections)"
    >
      <button
        v-if="hasRoute"
        type="button"
        data-guide-route
        :aria-pressed="!!view.track"
        @click="readRoute"
      >
        {{ routeLabel }}
      </button>
      <button
        type="button"
        data-guide-chapter
        :aria-pressed="selectedSection === 'chapter'"
        @click="chooseSection('chapter')"
      >
        {{ bi(labels.chapterGuide) }}
      </button>
      <button
        v-if="hasEntry"
        type="button"
        data-guide-entry
        :aria-pressed="selectedSection === 'entry'"
        @click="chooseSection('entry')"
      >
        {{ bi(labels.howToEnter) }}
      </button>
    </div>
    <p v-if="followingElsewhere" class="fine" data-following-elsewhere>{{ followingElsewhere }}</p>
    <div class="walk-guide-actions">
      <button
        v-if="choosing && !needsOrigin"
        type="button"
        data-chapter-map
        class="walk-toolbar-action"
        @click="showGroup(view.key, 'map', view.origin)"
      >
        <Glyph name="map" :size="17" />{{ bi(directionLabels.map) }}
      </button>
      <button
        v-if="direction"
        type="button"
        data-change-direction
        class="walk-toolbar-action"
        @click="showGroup(view.key, 'guide', view.origin, 'chapter')"
      >
        <Glyph name="back" :size="17" />{{ bi(directionLabels.chooseAgain) }}
      </button>
      <template v-if="view.track && !followingGoal && guideTrackingCompact">
        <ToolButton
          data-show-guide-tracking
          :label="t('expandTracking')"
          icon="pin"
          @click="toggleTracking(false)"
        />
        <button class="small-link" type="button" @click="stopTracking">
          {{ bi(labels.stopTracking) }}
        </button>
      </template>
      <button
        v-if="steps.length && !choosing && !returnGoal && !view.walkReading?.pickOrigin"
        class="walk-toolbar-action walk-companion-entry"
        type="button"
        :title="companionLabel"
        :aria-label="companionLabel"
        @click="openCompanion"
      >
        <Glyph name="panel" :size="17" />
        <span>{{ switchCompanion ? companionLabel : bi(labels.companionMode) }}</span>
      </button>
    </div>
  </header>
  <div
    v-if="!view.checklist && view.track && !followingGoal && !guideTrackingCompact"
    class="tracking-banner walk-guide-tracking"
  >
    <div class="walk-notice-content">
      <button class="target-label" type="button" @click="preview(view.track)">
        <AchievementIcon v-if="view.track.kind === 'achievement'" :id="view.track.id" size="small" />
        <Glyph v-else name="pin" />
        {{ t('track') }} · {{ trackText }}
      </button>
      <button class="small-link" type="button" @click="stopTracking">{{ bi(labels.stopTracking) }}</button>
    </div>
    <ToolButton :label="t('collapseTracking')" icon="close" @click="toggleTracking(true)" />
  </div>
  <div
    v-if="!view.checklist && (returnVisible || followingGoal)"
    class="tracking-banner walk-guide-source"
    :class="{ 'walk-follow-source': followingGoal }"
  >
    <button
      v-if="returnVisible && canReturnToChecklist"
      type="button"
      class="small-link"
      data-return-checklist
      @click="returnToChecklist"
    >
      <Glyph name="back" :size="16" />{{ bi(checklistLabels.returnToChecklist) }}
    </button>
    <button
      v-else-if="returnVisible"
      class="small-link"
      type="button"
      data-return-source
      @click="returnToSource"
    >
      <Glyph name="back" :size="16" />{{ sourceLabel }}
    </button>
    <button
      v-if="followingGoal && target"
      type="button"
      class="walk-goal-title"
      data-walk-target
      @click="preview(target)"
    >
      <small>{{ bi(labels.follow) }}</small>
      <span>{{ goalLabel(target) }}</span>
    </button>
    <button
      v-if="followingGoal"
      class="small-link walk-stop-tracking"
      type="button"
      data-stop-guide-tracking
      @click="stopTracking"
    >
      {{ bi(labels.stopTracking) }}
    </button>
    <ToolButton v-else :label="t('closeReturn')" icon="close" @click="dismissSource" />
  </div>

  <AlbumChecklist v-if="view.checklist" />
  <div v-else class="walk-guide-reading">
    <WalkEntry v-if="!returnGoal && context.origin" :key="walkContextKey(context)" />
    <WalkBranchSelect
      v-if="
        !choosing &&
        !returnGoal &&
        !restricted &&
        !view.walkReading?.pickOrigin &&
        view.walkReading?.section !== 'entry'
      "
      :context="context"
      :steps="steps"
    />
    <p v-if="restricted" class="save-box" data-solution-range>{{ t('protected') }}</p>
    <div data-walk-route-content>
      <template v-if="returnGoal">
        <ReturnGuide />
        <AlbumChecklist v-if="creditsParent && voidCredits(run)" credits />
      </template>
      <p v-else-if="needsOrigin" class="save-box" data-choose-origin>{{ bi(labels.selectOrigin) }}</p>
      <WalkDestinations
        v-else-if="choosing"
        :key="walkContextKey(context)"
        :context="context"
        :directions="directions"
      />
      <WalkSequence
        v-else
        :key="walkContextKey(context)"
        :context="context"
        :steps="steps"
        :banner-chapter="chapter.key"
        route-details
        @locate="stepOnMap"
      >
        <template v-if="reading.mode === 'full'" #notes>
          <WalkChapterNotes :chapter="chapter.key" />
        </template>
      </WalkSequence>
    </div>
    <OptionReading v-if="view.walkReading?.option" />
    <WalkChapterNotes
      v-if="reading.mode === 'full' && (returnGoal || needsOrigin || !steps.length)"
      :chapter="chapter.key"
    />
  </div>
</template>
