<script setup lang="ts">
import { computed } from 'vue'
import type { ComputedRef } from 'vue'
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
interface ChapterGroup {
  scene: string
  start: number
  steps: Step[]
}
const groups: ComputedRef<ChapterGroup[]> = computed((): ChapterGroup[] => {
  const chapters: ChapterGroup[] = []
  props.steps.forEach((step: Step, index: number): void => {
    const scene: string = step.scene ?? props.chapter
    const previous: ChapterGroup | undefined = chapters.at(-1)
    if (previous?.scene === scene) previous.steps.push(step)
    else chapters.push({ scene, start: index, steps: [step] })
  })
  return chapters
})
</script>
<template>
  <div class="walk-route" role="group" :aria-label="bi(labels.index)">
    <section v-for="group in groups" :key="group.start">
      <h4>{{ chapterTitle(group.scene) }}</h4>
      <ol :start="group.start + 1">
        <li
          v-for="(step, n) in group.steps"
          :key="step.id"
          class="walk-route-row"
          :aria-current="group.start + n === index ? 'step' : undefined"
        >
          <button type="button" class="walk-stage" @click="emit('review', group.start + n)">
            <span class="walk-stage-number">{{ group.start + n + 1 }}</span>
            <span>{{ step.title ? bi(step.title) : target }}</span>
            <small v-if="group.start + n === progress.index && following && !progress.finished">{{
              bi(labels.follow)
            }}</small>
            <span v-if="progress.complete.includes(group.start + n)" class="walk-stage-done">
              <Glyph name="check" :size="16" /><span class="walk-screen-reader">{{
                bi(labels.completed)
              }}</span>
            </span>
          </button>
        </li>
      </ol>
    </section>
  </div>
</template>
