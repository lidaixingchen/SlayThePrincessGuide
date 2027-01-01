<script setup lang="ts">
import type { Step } from '../domain/catalog.ts'
import type { WalkProgress } from '../domain/walk-progress.ts'
import { walkLabels as labels } from '../i18n/walk.ts'
import { bi, chapterTitle } from '../state.ts'
import Glyph from './Glyph.vue'

interface Props {
  steps: Step[]
  progress: WalkProgress
  index: number
  chapter: string
  target: string
  following: boolean
}
const props: Readonly<Props> = defineProps<Props>()
type IndexAction = (event: 'review', index: number) => void
const emit: IndexAction = defineEmits<IndexAction>()
function scene(index: number): string {
  return props.steps[index]?.scene ?? props.chapter
}
</script>
<template>
  <ol class="walk-route" :aria-label="bi(labels.index)">
    <li v-for="(step, n) in steps" :key="step.id" :aria-current="n === index ? 'step' : undefined">
      <h4 v-if="n === 0 || scene(n) !== scene(n - 1)">{{ chapterTitle(scene(n)) }}</h4>
      <div class="walk-route-row">
        <button type="button" class="walk-stage" @click="emit('review', n)">
          <span class="walk-stage-number">{{ n + 1 }}</span>
          <span>{{ step.title ? bi(step.title) : target }}</span>
          <small v-if="n === progress.index && following && !progress.finished">{{
            bi(labels.follow)
          }}</small>
          <span v-if="progress.complete.includes(n)" class="walk-stage-done"
            ><Glyph name="check" :size="16" /><span class="walk-screen-reader">{{
              bi(labels.completed)
            }}</span></span
          >
        </button>
      </div>
    </li>
  </ol>
</template>
