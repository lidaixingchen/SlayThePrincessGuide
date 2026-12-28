<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { ComputedRef, Ref } from 'vue'
import { saveText, variant } from '../domain/catalog.ts'
import type { Pair, Step } from '../domain/catalog.ts'
import { walkContextKey, walkSource } from '../domain/walk-progress.ts'
import type { WalkContext, WalkProgress, WalkSource } from '../domain/walk-progress.ts'
import { walkLabels } from '../i18n/walk.ts'
import type { ReadingMode } from '../domain/reading.ts'
import { reading } from '../reading.ts'
import { bi, prefs, t } from '../state.ts'
import { getWalkDisplay, getWalkProgress, setWalkDisplay, updateWalkProgress } from '../walk.ts'
import type { WalkDisplay } from '../walk.ts'
import Glyph from './Glyph.vue'
import WalkStep from './WalkStep.vue'
import '../styles/companion.css'

interface Props {
  context: WalkContext
  steps: Step[]
  compact?: boolean
}
const props: Readonly<Props> = defineProps<Props>()
const emit: (event: 'locate', step: Step, index: number) => void = defineEmits<{
  locate: [step: Step, index: number]
}>()
const compactDisplay: Ref<WalkDisplay> = ref('step')
const currentAction: Ref<HTMLElement | null> = ref(null)
const routeKey: ComputedRef<string> = computed((): string => walkContextKey(props.context))
const total: ComputedRef<number> = computed((): number => props.steps.length)
const progress: ComputedRef<WalkProgress> = computed(
  (): WalkProgress => getWalkProgress(props.context, total.value),
)
const active: ComputedRef<Step | undefined> = computed(
  (): Step | undefined => props.steps[progress.value.index],
)
const source: ComputedRef<WalkSource> = computed(
  (): WalkSource => walkSource(props.context, progress.value.index),
)
const display: ComputedRef<WalkDisplay> = computed(
  (): WalkDisplay => (props.compact ? compactDisplay.value : getWalkDisplay(props.context, reading.mode)),
)
const save: ComputedRef<Pair> = computed(
  (): Pair => saveText(props.context.key, props.context.origin, prefs.level),
)
const saveAtStep: ComputedRef<boolean> = computed(
  (): boolean => variant(props.context.key, props.context.origin).save.anchor === active.value?.anchor,
)

watch([routeKey, (): ReadingMode => reading.mode], (): void => {
  compactDisplay.value = 'step'
})

function setDisplay(mode: WalkDisplay): void {
  if (props.compact) compactDisplay.value = mode
  else setWalkDisplay(props.context, reading.mode, mode)
}
function go(index: number): void {
  updateWalkProgress(props.context, total.value, { type: 'go', index })
}
function review(index: number): void {
  go(index)
  currentAction.value?.focus()
}
function check(index: number): void {
  updateWalkProgress(props.context, total.value, { type: 'check', index })
}
function locate(index: number): void {
  const step: Step | undefined = props.steps[index]
  if (!step) return
  go(index)
  emit('locate', step, index)
}
function switchStep(event: KeyboardEvent): void {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
  event.preventDefault()
  go(progress.value.index + (event.key === 'ArrowLeft' ? -1 : 1))
}
</script>

<template>
  <section v-if="active" class="walk-sequence" :class="{ 'walk-compact': compact }">
    <div class="walk-toolbar">
      <div class="walk-switch" role="group" :aria-label="bi(walkLabels.routeMode)">
        <button type="button" :aria-pressed="display === 'step'" @click="setDisplay('step')">
          <Glyph name="locate" :size="16" />{{ bi(walkLabels.follow) }}
        </button>
        <button type="button" :aria-pressed="display === 'all'" @click="setDisplay('all')">
          <Glyph name="scroll" :size="16" />{{ bi(walkLabels.all) }}
        </button>
      </div>
      <div class="walk-tally">
        <progress :value="progress.complete.length" :max="total" :aria-label="bi(walkLabels.progress)" />
        <small>{{ bi(walkLabels.completed) }} {{ progress.complete.length }} / {{ total }}</small>
      </div>
    </div>

    <div ref="currentAction" class="walk-current-target" tabindex="-1">
      <WalkStep :key="routeKey" :step="active" :index="progress.index" :total="total" :source="source" />
    </div>
    <div class="walk-controls">
      <div class="walk-nav" role="group" :aria-label="t('routeSteps')" @keydown="switchStep">
        <button type="button" :disabled="progress.index === 0" @click="go(progress.index - 1)">
          <Glyph name="left" :size="17" />{{ bi(walkLabels.previous) }}
        </button>
        <button type="button" :disabled="progress.index === total - 1" @click="go(progress.index + 1)">
          {{ bi(walkLabels.next) }}<Glyph name="right" :size="17" />
        </button>
      </div>
      <label class="walk-check">
        <input
          type="checkbox"
          :checked="progress.complete.includes(progress.index)"
          @change="check(progress.index)"
        />
        {{ bi(walkLabels.done) }}
      </label>
      <button
        type="button"
        class="walk-locate"
        :aria-label="bi(walkLabels.map)"
        :title="bi(walkLabels.map)"
        @click="locate(progress.index)"
      >
        <Glyph name="pin" :size="17" /><span>{{ bi(walkLabels.map) }}</span>
      </button>
    </div>

    <ol v-if="display === 'all'" class="walk-route" :aria-label="bi(walkLabels.all)">
      <li
        v-for="(step, index) in steps"
        :key="index"
        :aria-current="index === progress.index ? 'step' : undefined"
      >
        <div class="walk-route-row">
          <label class="walk-check walk-check-icon" :title="bi(walkLabels.done)">
            <input
              type="checkbox"
              :checked="progress.complete.includes(index)"
              :aria-label="`${bi(walkLabels.done)} ${index + 1}`"
              @change="check(index)"
            />
          </label>
          <button type="button" class="walk-stage" @click="review(index)">
            <span>{{ index + 1 }}.</span>{{ bi(step.text) }}
          </button>
          <button
            type="button"
            class="walk-locate"
            :aria-label="`${bi(walkLabels.map)} ${index + 1}`"
            :title="bi(walkLabels.map)"
            @click="locate(index)"
          >
            <Glyph name="pin" :size="17" />
          </button>
        </div>
      </li>
    </ol>

    <section class="save-box walk-save">
      <Glyph name="bookmark" :size="17" />
      <div>
        <p v-if="reading.mode === 'full'">
          <strong>{{ t('savePoint') }}</strong>
          {{ bi(save) }}
        </p>
        <template v-else>
          <p v-if="saveAtStep" class="walk-save-now">{{ bi(walkLabels.savePrompt) }}</p>
          <details :key="routeKey">
            <summary>{{ t('savePoint') }}</summary>
            <p>{{ bi(save) }}</p>
          </details>
        </template>
      </div>
    </section>

    <details
      v-if="progress.complete.length && (compact || display === 'step')"
      :key="routeKey"
      class="walk-completed"
    >
      <summary>{{ bi(walkLabels.completed) }} ({{ progress.complete.length }})</summary>
      <ol>
        <li v-for="index in progress.complete" :key="index" :value="index + 1">
          <button type="button" class="small-link" @click="review(index)">
            {{ bi(steps[index]!.text) }}
          </button>
        </li>
      </ol>
    </details>
  </section>
</template>
