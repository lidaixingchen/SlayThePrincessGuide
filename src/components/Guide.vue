<script setup lang="ts">
import { computed, nextTick, onWatcherCleanup, ref, watchPostEffect } from 'vue'
import type { ComputedRef, Ref } from 'vue'
import { atTier, chapterTier, variants } from '../domain/catalog.ts'
import type { Step, Variant } from '../domain/catalog.ts'
import { guideCover } from '../domain/guide-cover.ts'
import type { GuideCover } from '../domain/guide-cover.ts'
import { galleryImage } from '../media.ts'
import { facts, visibleFact, solutionInScope } from '../domain/navigation.ts'
import type { Fact } from '../domain/navigation.ts'
import {
  current,
  activeVariant,
  bi,
  goalLabel,
  localName,
  t,
  view,
  prefs,
  steps,
  stepsFor,
  showGroup,
  preview,
  partLabels,
  openReference,
  trackText,
  returnToSource,
} from '../state.ts'
import { walkContextKey } from '../domain/walk-progress.ts'
import type { WalkContext } from '../domain/walk-progress.ts'
import { chapterStart, switchSection } from '../domain/walk-section.ts'
import type { WalkSection } from '../domain/walk-section.ts'
import type { WalkReading } from '../state.ts'
import { isReturnGoal } from '../domain/return-guide.ts'
import { walkLabels as labels } from '../i18n/walk.ts'
import { reading } from '../reading.ts'
import {
  companionSession,
  canSeeWalk,
  captureWalkContext,
  followedSection,
  followingSession,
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
import WalkBranchSelect from './WalkBranchSelect.vue'
import WalkSequence from './WalkSequence.vue'
import ChapterMark from './ChapterMark.vue'
import AchievementIcon from './AchievementIcon.vue'
import ReturnGuide from './ReturnGuide.vue'
import OptionReading from './OptionReading.vue'

const context: ComputedRef<WalkContext> = computed(captureWalkContext)
const followingGoal: ComputedRef<boolean> = computed((): boolean => {
  const active: WalkContext | undefined = followingSession.value?.context
  return (
    !!context.value.track &&
    !!active &&
    canSeeWalk(active) &&
    walkContextKey(active) === walkContextKey(context.value)
  )
})
const followingElsewhere: ComputedRef<string> = computed((): string => {
  const active: WalkContext | undefined = followingSession.value?.context
  if (!active || !canSeeWalk(active) || walkContextKey(active) === walkContextKey(context.value)) return ''
  return bi(labels.followingElsewhere).replace(
    '{target}',
    active.track ? goalLabel(active.track) : localName(active.key),
  )
})
const selectedSection: ComputedRef<WalkSection | undefined> = computed((): WalkSection | undefined =>
  view.walkReading?.previewId ? view.walkReading.section : followedSection(context.value, steps.value),
)
const needsOrigin: ComputedRef<boolean> = computed((): boolean => {
  if (!view.walkReading?.pickOrigin) return false
  if (selectedSection.value === 'entry') return true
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
const showArtwork: ComputedRef<boolean> = computed(
  (): boolean => reading.illustrated && reading.mode === 'full',
)
const comments: ComputedRef<Fact[]> = computed((): Fact[] =>
  facts.filter((f: Fact): boolean => f.key === view.key && visibleFact(f, prefs.level)),
)
const hero: ComputedRef<GuideCover> = computed(
  (): GuideCover => guideCover(view.key, view.origin, prefs.level),
)
const returnGoal: ComputedRef<boolean> = computed(
  (): boolean => !!view.track && isReturnGoal(view.track.id),
)
const restricted: ComputedRef<boolean> = computed(
  (): boolean =>
    !returnGoal.value &&
    !!view.track &&
    !solutionInScope(view.track.id, prefs.level, view.origin, view.track.action),
)
const hasEntry: ComputedRef<boolean> = computed((): boolean => {
  if (returnGoal.value || restricted.value) return false
  const ordinary: Step[] = view.track ? stepsFor({ ...context.value, track: null }) : steps.value
  return chapterStart(view.key, ordinary) > 0
})
function chooseSection(section: WalkSection): void {
  if (view.track) {
    showGroup(view.key, 'guide', view.origin, section)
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
  view.walkReading = { ...next, pickOrigin: current?.pickOrigin }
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
const title: ComputedRef<string> = computed((): string => bi(current.value.title))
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
  showGroup(view.key, 'guide', view.origin)
  void nextTick((): void => heading.value?.focus({ preventScroll: true }))
}
function stepOnMap(step: Step, index: number): void {
  locateWalkStep(context.value, step, index)
}
function openFact(fact: Fact): void {
  preview({ kind: 'fact', id: String(facts.indexOf(fact)) })
}
</script>
<template>
  <div
    :key="current.key"
    class="chapter-hero"
    :class="{ 'walk-hero-text': !showArtwork, 'walk-hero-following': followingGoal }"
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
        {{ t(partLabels[chapterTier(view.key)]) }}
        <ChapterMark />
      </div>
      <h1 ref="heading" tabindex="-1">
        {{ title }}<span ref="titleSample" aria-hidden="true" :data-title="title" />
      </h1>
    </div>
  </div>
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
    <div v-if="!followingGoal" class="line-heading walk-guide-heading">
      <h2>{{ t('routeSteps') }}</h2>
      <div class="walk-guide-actions">
        <template v-if="view.track && guideTrackingCompact">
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
          v-if="steps.length && !returnGoal && !view.walkReading?.pickOrigin"
          class="action walk-companion-entry"
          type="button"
          @click="openCompanion"
        >
          <Glyph name="panel" :size="17" />{{
            bi(switchCompanion ? labels.switchCompanion : labels.companion)
          }}
        </button>
      </div>
    </div>
    <p v-if="followingElsewhere" class="fine" data-following-elsewhere>{{ followingElsewhere }}</p>
    <div v-if="hasEntry || (!returnGoal && activeVariant.origin)" class="walk-sections">
      <div v-if="hasEntry" class="walk-section-switch" role="group" :aria-label="bi(labels.sections)">
        <button
          type="button"
          :aria-pressed="selectedSection === 'chapter'"
          @click="chooseSection('chapter')"
        >
          {{ bi(labels.chapterGuide) }}
        </button>
        <button type="button" :aria-pressed="selectedSection === 'entry'" @click="chooseSection('entry')">
          {{ bi(labels.howToEnter) }}
        </button>
      </div>
      <WalkEntry v-if="!returnGoal && activeVariant.origin" :key="walkContextKey(context)" />
    </div>
    <WalkBranchSelect
      v-if="
        !returnGoal && !restricted && !view.walkReading?.pickOrigin && view.walkReading?.section !== 'entry'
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
      <WalkSequence
        v-else
        :key="walkContextKey(context)"
        :context="context"
        :steps="steps"
        route-details
        @locate="stepOnMap"
      >
        <template v-if="followingGoal" #tools>
          <button class="walk-toolbar-action walk-companion-entry" type="button" @click="openCompanion">
            <Glyph name="panel" :size="17" />{{
              bi(switchCompanion ? labels.switchCompanion : labels.companionMode)
            }}
          </button>
        </template>
      </WalkSequence>
    </div>
    <OptionReading v-if="view.walkReading?.option" />

    <details v-if="reading.mode === 'full'" class="walk-chapter-notes">
      <summary>{{ bi(labels.chapterNotes) }}</summary>
      <div class="walk-note-links">
        <button type="button" class="small-link" @click="showGroup(view.key, 'gallery')">
          <Glyph name="gallery" :size="16" />{{ t('gallery') }}
        </button>
        <button type="button" class="small-link" @click="showGroup(view.key, 'achievements')">
          <Glyph name="achievements" :size="16" />{{ t('achievements') }}
        </button>
        <button type="button" class="small-link" @click="openReference('cross')">
          <Glyph name="scroll" :size="16" />{{ t('cross') }}
        </button>
      </div>
      <button
        v-for="fact in comments"
        :key="fact.title[1]"
        class="note-row"
        type="button"
        @click="openFact(fact)"
      >
        <strong>{{ bi(fact.title) }}</strong>
        <p>{{ bi(fact.body) }}</p>
      </button>
    </details>
  </div>
</template>
