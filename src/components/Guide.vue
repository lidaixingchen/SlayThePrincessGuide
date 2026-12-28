<script setup lang="ts">
import { computed, reactive } from 'vue'
import type { ComputedRef } from 'vue'
import {
  variants,
  visibleMemory,
  visibleAward,
  chapterTier,
  START,
  roots,
  branches,
  awards,
  cell,
  chapterCover,
} from '../domain/catalog.ts'
import { logo, galleryImage } from '../media.ts'
import type { Achievement, Chapter, Memory, Variant, Outcome, Step } from '../domain/catalog.ts'
import { facts, voices, visibleFact } from '../domain/navigation.ts'
import type { Fact, Voice } from '../domain/navigation.ts'
import {
  current,
  activeVariant,
  bi,
  other,
  t,
  localName,
  view,
  prefs,
  steps,
  showGroup,
  preview,
  partLabels,
  trace,
  openReference,
  trackText,
  visibleGroups,
  page,
  progress,
} from '../state.ts'
import { walkContextKey } from '../domain/walk-progress.ts'
import type { WalkContext } from '../domain/walk-progress.ts'
import { walkLabels } from '../i18n/walk.ts'
import { reading } from '../reading.ts'
import { captureWalkContext, locateWalkStep, openCompanion } from '../walk.ts'
import CheckMark from './CheckMark.vue'
import Glyph from './Glyph.vue'
import WalkSequence from './WalkSequence.vue'
import ChapterMark from './ChapterMark.vue'

const context: ComputedRef<WalkContext> = computed(captureWalkContext)
const revealedDetails: Set<string> = reactive(new Set<string>())
const revealKey: ComputedRef<string> = computed((): string =>
  JSON.stringify([reading.mode, walkContextKey(context.value)]),
)
const showDetails: ComputedRef<boolean> = computed(
  (): boolean => reading.mode === 'full' || revealedDetails.has(revealKey.value),
)
function toggleDetails(): void {
  const key: string = revealKey.value
  if (revealedDetails.has(key)) revealedDetails.delete(key)
  else revealedDetails.add(key)
}
const destinations: ComputedRef<Chapter[]> = computed((): Chapter[] =>
  view.key === START
    ? roots.filter((g: Chapter): boolean => prefs.level >= chapterTier(g.key))
    : visibleGroups.value.filter((g: Chapter): boolean =>
        variants[g.key]!.some((v: Variant): boolean => v.origin === view.key),
      ),
)
const comments: ComputedRef<Fact[]> = computed((): Fact[] =>
  facts.filter((f: Fact): boolean => f.key === view.key && visibleFact(f, prefs.level)),
)
const voice: ComputedRef<Voice | undefined> = computed((): Voice | undefined =>
  voices.find((v: Voice): boolean => v.key === (view.origin || view.key)),
)
const options: ComputedRef<Outcome[]> = computed((): Outcome[] =>
  branches.filter(
    (o: Outcome): boolean =>
      o.key === view.key &&
      o.origins.includes(view.origin || view.key) &&
      visibleMemory(cell(o.cell), prefs.level),
  ),
)
const badges: ComputedRef<Achievement[]> = computed((): Achievement[] =>
  awards.filter(
    (a: Achievement): boolean =>
      a.key === view.key && visibleAward(a, prefs.level) && (!a.origin || a.origin === view.origin),
  ),
)
const cells: ComputedRef<Memory[]> = computed((): Memory[] =>
  current.value.cells.filter(
    (m: Memory): boolean => visibleMemory(m, prefs.level) && (!m.origin || m.origin === view.origin),
  ),
)
const hero: ComputedRef<string> = computed((): string =>
  view.track?.kind === 'memory' ? view.track.id : chapterCover(view.key, view.origin, prefs.level),
)
function onMap(): void {
  if (view.track) trace(view.track)
  else showGroup(view.key, 'map', view.origin)
}
function stepOnMap(step: Step, index: number): void {
  locateWalkStep(context.value, step, index)
}
function openFact(f: Fact): void {
  preview({ kind: 'fact', id: String(facts.indexOf(f)) })
}
function entry(o: Outcome): void {
  preview({ kind: 'memory', id: o.cell })
}
function references(): void {
  openReference('cross')
}
</script>
<template>
  <div :key="current.key" class="chapter-hero" :class="{ 'walk-hero-text': !showDetails }">
    <img v-if="showDetails" class="hero-drawing" :src="galleryImage(hero)" :alt="bi(current.title)" />
    <div class="hero-copy">
      <div class="kicker">
        {{ t(partLabels[chapterTier(view.key)]) }}
        <span class="chapter-kind"><Glyph name="star" :size="13" /> {{ t('guide') }}</span
        ><ChapterMark />
      </div>
      <h1>{{ bi(current.title) }}</h1>
      <p>{{ other(current.title) }}</p>
    </div>
  </div>
  <div v-if="view.track" class="tracking-banner">
    <Glyph name="pin" /><button class="target-label" @click="preview(view.track)">
      {{ t('track') }} · {{ trackText }}
    </button>
    <button class="small-link" @click="showGroup(view.key, 'guide', view.origin)">
      {{ t('exitTrack') }}
    </button>
  </div>
  <div class="reading-columns" :class="{ 'walk-reading-text': !showDetails }">
    <div>
      <div class="line-heading walk-guide-heading">
        <h2>{{ t('routeSteps') }}</h2>
        <div class="walk-guide-actions">
          <button
            class="small-link walk-show-path"
            :aria-label="t('showPath')"
            :title="t('showPath')"
            @click="onMap"
          >
            <Glyph name="map" /><span>{{ t('showPath') }}</span>
          </button>
          <button
            v-if="steps.length"
            class="action walk-companion-entry"
            type="button"
            @click="openCompanion"
          >
            <Glyph name="panel" :size="17" />{{ bi(walkLabels.companion) }}
          </button>
        </div>
      </div>
      <div v-if="activeVariant.origin" class="origin-row">
        <span>{{ t('from') }}</span>
        <button
          v-for="v in variants[view.key]"
          :key="v.origin"
          :aria-pressed="view.origin === v.origin"
          @click="
            variants[view.key]!.length > 1
              ? showGroup(view.key, 'guide', v.origin)
              : showGroup(v.origin, 'guide')
          "
        >
          {{ localName(v.origin) }}<Glyph v-if="variants[view.key]!.length === 1" name="right" :size="13" />
        </button>
      </div>
      <WalkSequence :context="context" :steps="steps" @locate="stepOnMap" />
      <button
        v-if="reading.mode !== 'full'"
        class="small-link walk-reveal-guide"
        type="button"
        :aria-expanded="showDetails"
        @click="toggleDetails"
      >
        <Glyph :name="showDetails ? 'eyeOff' : 'eye'" :size="17" />
        {{ bi(showDetails ? walkLabels.hideDetails : walkLabels.revealDetails) }}
      </button>
      <div v-if="showDetails && destinations.length" class="guide-section">
        <div class="line-heading">
          <h2>{{ t('linkTo') }}</h2>
        </div>
        <div class="destinations">
          <button v-for="g in destinations" :key="g.key" @click="showGroup(g.key, 'guide', view.key)">
            <img :src="logo(g.key)" alt="" /><span>{{ bi(g.title) }}</span
            ><Glyph name="right" :size="15" />
          </button>
        </div>
      </div>
      <div v-if="showDetails && options.length" class="guide-section">
        <div class="line-heading">
          <h2>{{ t('otherOutcomes') }}</h2>
          <button v-if="prefs.level === 4" class="small-link" @click="page('plan')">{{ t('plan') }}</button>
        </div>
        <div v-for="o in options" :key="o.id" class="outcome-line">
          <button @click="entry(o)">
            <strong>{{ bi(o.title) }}</strong
            ><small v-if="o.red && prefs.level === 4" class="red">{{ t('red') }}</small
            ><small>{{ cell(o.cell).pos }}</small
            ><Glyph name="right" :size="14" />
          </button>
        </div>
      </div>
      <div class="guide-section" v-if="showDetails && comments.length">
        <div class="line-heading">
          <h2>{{ t('notes') }}</h2>
        </div>
        <button v-for="f in comments" :key="f.title[1]" class="note-row" @click="openFact(f)">
          <strong>{{ bi(f.title) }}</strong>
          <p>{{ bi(f.body) }}</p>
        </button>
      </div>
    </div>
    <aside v-if="showDetails" class="chapter-aside">
      <div v-if="activeVariant.companions" class="voice extra-voices">
        <img :src="logo(view.key)" alt="" />
        <div>
          <span class="fine">{{ t('voices') }}</span>
          <p>{{ bi(activeVariant.companions) }}</p>
        </div>
      </div>
      <div v-else-if="voice" class="voice">
        <img :src="logo(voice.key)" alt="" />
        <div>
          <span class="fine">{{ t('voices') }}</span
          ><strong>{{ bi(voice.title) }}</strong
          ><small>{{ other(voice.title) }}</small>
        </div>
      </div>
      <div class="line-heading">
        <h2>{{ t('images') }}</h2>
        <button class="small-link" @click="showGroup(view.key, 'gallery')">
          {{ t('gallery') }} <Glyph name="right" :size="15" />
        </button>
      </div>
      <div class="photo-sheet">
        <button
          v-for="m in cells"
          :key="m.id"
          :class="{ done: progress.images.includes(m.id) }"
          :title="m.pos + ' · ' + bi(m.hint)"
          :aria-label="m.pos + ' · ' + bi(m.hint)"
          @click="preview({ kind: 'memory', id: m.id })"
        >
          <img :src="galleryImage(m.id, true)" loading="lazy" alt="" /><span>{{ m.pos }}</span>
        </button>
      </div>
      <div v-if="badges.length" class="line-heading">
        <h2>{{ t('associated') }}</h2>
        <button class="small-link" @click="showGroup(view.key, 'achievements')">
          {{ t('achievements') }} <Glyph name="right" :size="15" />
        </button>
      </div>
      <div v-for="a in badges" :key="a.id" class="small-award">
        <CheckMark kind="badges" :label="bi(a.title)" :id="a.id" /><button
          @click="preview({ kind: 'achievement', id: a.id })"
        >
          {{ bi(a.title) }}
        </button>
      </div>
      <button class="small-link guide-reference" @click="references">
        <Glyph name="scroll" :size="16" />{{ t('cross') }}
      </button>
    </aside>
  </div>
</template>
