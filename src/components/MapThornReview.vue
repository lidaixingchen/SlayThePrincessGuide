<script setup lang="ts">
import type { Step } from '../domain/catalog.ts'
import { inspectorText as labels } from '../i18n/inspector.ts'
import { thornAnswerStep } from '../map/inspector.ts'
import { stepPoint } from '../map/tracking.ts'
import { bi, inspect, moveToStep, steps } from '../state.ts'
import Glyph from './Glyph.vue'

const props: Readonly<{ point: number }> = defineProps<{ point: number }>()
function reviewWitch(): void {
  const index: number = steps.value.findIndex((step: Step): boolean => step.id === thornAnswerStep)
  if (index >= 0 && stepPoint(index) === props.point) moveToStep(steps.value[index]!, index)
  else inspect(props.point)
}
</script>
<template>
  <details class="map-disclosure map-thorn-review">
    <summary>{{ bi(labels.reviewWitch) }}</summary>
    <p>{{ bi(labels.missingKiss) }}</p>
    <button class="small-link" type="button" @click="reviewWitch">
      <Glyph name="locate" :size="15" /> {{ bi(labels.reviewWitch) }}
    </button>
  </details>
</template>
