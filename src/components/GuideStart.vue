<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import type { ComputedRef, Ref } from 'vue'
import { chapterNavigation, forestRecord, trackedGuideStep } from '../chapter-navigation.ts'
import { START, chapterTier } from '../domain/catalog.ts'
import type { WalkProgress } from '../domain/walk-progress.ts'
import { guideStartText as labels } from '../i18n/guide-start.ts'
import { bi, goalLabel, page, partLabels, t, view } from '../state.ts'
import Glyph from './Glyph.vue'

const emit: (event: 'findChapter') => void = defineEmits<{ findChapter: [] }>()
const choose: Ref<boolean> = ref(false)
const saved: Ref<HTMLElement | null> = ref(null)
const record: ComputedRef<WalkProgress | undefined> = computed(forestRecord)
const tracked: ComputedRef<string | undefined> = computed(trackedGuideStep)

function openForest(): void {
  if (record.value) {
    choose.value = true
    void nextTick((): void => saved.value?.querySelector('button')?.focus())
    return
  }
  void chapterNavigation.startForest?.()
}
</script>

<template>
  <section class="guide-start" data-guide-start>
    <h1 tabindex="-1">{{ bi(labels.heading) }}</h1>
    <button
      type="button"
      class="guide-start-forest"
      data-guide-forest
      :aria-expanded="record ? choose : undefined"
      @click="openForest"
    >
      <span>
        <small>{{ bi(labels.newGame) }} · {{ t(partLabels[chapterTier(START)]) }}</small>
        <strong>{{ bi(labels.forest) }} <Glyph name="right" :size="19" /></strong>
      </span>
      <svg
        class="guide-start-sketch"
        viewBox="0 0 220 100"
        aria-hidden="true"
        fill="none"
        stroke="currentColor"
        stroke-linejoin="round"
      >
        <path
          d="M2 96 Q111 26 217 85 M30 90 Q117 31 218 88 M5 94l28-10 60-24 30-4 58 18 35 14 M59 96q71-30 61-40 M98 99q48-28 26-42"
        />
        <path
          d="M85 36l12-15 45-5 18 14-39 6-16-14-13 14-6 1 M96 33v25l26-4 30 6V33 M122 37v18 M105 55V42h8v12 M130 42l8-1v7l-8 1z M143 41l5-1v7l-5 1z M134 17V8l7-1v10 M101 28l20 13 34-6 M88 51l16-17 M102 31l16 12 M105 29l16 13 M154 26l-31 5 M151 23l-30 4 M145 20l-28 4"
        />
        <path
          d="M27 87V25m-9 21 9-21 9 22-8-5 14 21-13-6 15 22-17-9-20 12 16-25-13 7 14-22z M51 78V44l-8 16 6-2-11 14 11-3-8 10 M192 79V8l-11 29 9-6-16 24 14-7-21 25 25-10 23 15-18-28 13 5-15-25 9 6z"
        />
        <path
          stroke-width="2"
          d="M43 18h2m22 19h1m87-26h2m12 31h2M57 8h2m-32 0h1M7 39h1M80 22h1m128-2h1M119 8h1"
        />
      </svg>
    </button>
    <div v-if="choose && record" ref="saved" class="guide-start-saved">
      <button
        v-if="!record.finished"
        type="button"
        class="action selected"
        @click="chapterNavigation.startForest?.()"
      >
        {{ bi(labels.continueForest).replace('{step}', String(record.index + 1)) }}
      </button>
      <button type="button" class="action" @click="chapterNavigation.startForest?.(true)">
        {{ bi(labels.readFromStart) }}
      </button>
    </div>
    <div v-if="tracked && view.track" class="guide-start-row">
      <strong>{{ bi(labels.tracked) }}</strong>
      <button type="button" data-guide-trace @click="chapterNavigation.openTrackedGuide?.()">
        <Glyph name="pin" :size="17" />{{ goalLabel(view.track) }} <Glyph name="right" :size="17" />
      </button>
    </div>
    <div class="guide-start-links">
      <button type="button" data-guide-find @click="emit('findChapter')">
        {{ bi(labels.findChapter) }} <Glyph name="right" :size="17" />
      </button>
      <button type="button" data-guide-memory @click="page('gallery')">
        {{ bi(labels.pickMemory) }} <Glyph name="right" :size="17" />
      </button>
      <button type="button" data-guide-achievement @click="page('achievements')">
        {{ bi(labels.pickAchievement) }} <Glyph name="right" :size="17" />
      </button>
    </div>
  </section>
</template>

<style scoped>
.guide-start {
  padding-block: var(--space-2);
}
.guide-start h1 {
  margin: 0 0 0.55em;
  font-weight: 400;
}
.guide-start-forest {
  display: flex;
  width: 100%;
  min-height: 112px;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 14px clamp(12px, 4%, 29px);
  background: #302627;
  color: var(--white);
  border-top: 2px solid var(--red);
  text-align: start;
}
.guide-start-forest strong {
  display: flex;
  align-items: center;
  gap: 0.45em;
  margin-top: 5px;
  font: 600 clamp(18px, 3vw, 28px) / 1.4 var(--hand);
}
.guide-start-forest strong > svg {
  flex: none;
}
.guide-start-sketch {
  width: clamp(78px, 36%, 220px);
  height: auto;
  flex: none;
}
.guide-start-forest small,
.guide-start-sketch,
.guide-start-forest:hover strong {
  color: #e0bb91;
}
.guide-start-saved,
.guide-start-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 18px;
  border-bottom: 1px solid var(--line);
  padding-block: var(--space-1);
}
.guide-start-links {
  display: grid;
}
.guide-start-links button {
  border-bottom: 1px solid var(--line);
  padding-block: var(--space-3);
}
.guide-start-row button,
.guide-start-links button {
  flex: 1 1 auto;
  min-height: var(--tap);
  gap: var(--space-2);
  justify-content: space-between;
  padding-inline: var(--space-2);
  text-align: start;
  color: var(--accent);
}
.guide-start :is(.guide-start-row, .guide-start-links) button:is(:hover, :focus-visible) {
  background: var(--washed);
  text-decoration: underline;
}
</style>
