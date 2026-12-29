<script setup lang="ts">
import { computed } from 'vue'
import type { ComputedRef } from 'vue'
import type { EventEntry } from '../domain/map-events.ts'
import { checkRequirement } from '../domain/map-path.ts'
import type { ConditionResult } from '../domain/map-path.ts'
import type { MapExit, MapExitCondition } from '../domain/navigation.ts'
import { conditionText, exitReturns, inspectorText as labels } from '../i18n/inspector.ts'
import { exitInScope, thornAnswerStep, thornReleaseContext } from '../map/inspector.ts'
import { stepPoint } from '../map/tracking.ts'
import {
  bi,
  inspect,
  moveToStep,
  nodeTitle,
  prefs,
  routePlan,
  run,
  runConditions,
  steps,
  view,
} from '../state.ts'
import type { Step } from '../domain/catalog.ts'
import Glyph from './Glyph.vue'
import MapItemRow from './MapItemRow.vue'

interface Props {
  exit: MapExit
  source: number
  origin: string
  items: readonly EventEntry[]
  atRoute: boolean
  previewing?: boolean
}
const props: Readonly<Props> = defineProps<Props>()
const emit: (event: 'preview', option: MapExit) => void = defineEmits<{ preview: [option: MapExit] }>()
const thorn: ComputedRef<ReturnType<typeof thornReleaseContext>> = computed(
  (): ReturnType<typeof thornReleaseContext> => thornReleaseContext(props.source, props.exit, prefs.level),
)
function reviewWitch(point: number): void {
  const index: number = steps.value.findIndex((step: Step): boolean => step.id === thornAnswerStep)
  if (index >= 0 && stepPoint(index) === point) moveToStep(steps.value[index]!, index)
  else inspect(point)
}
function recorded(condition: MapExitCondition): ConditionResult {
  return condition.recorded ?? checkRequirement(runConditions.value, condition)
}
</script>
<template>
  <article
    v-if="exitInScope(source, exit, prefs.level)"
    class="map-exit-card"
    :data-exit="exit.option"
    :data-recommended="atRoute && exit.recommended"
  >
    <h4>{{ nodeTitle(exit.option) }}</h4>
    <p v-if="thorn">{{ bi(thorn.skipsKiss ? labels.skippedKiss : labels.kissPath) }}</p>
    <p v-else-if="exit.destination !== exit.option" class="map-exit-destination">
      <Glyph name="forward" :size="15" />{{ nodeTitle(exit.destination) }}
    </p>
    <ul v-if="exit.conditions.length" class="map-conditions">
      <li v-for="condition in exit.conditions" :key="condition.label[0]">
        {{ bi(condition.label) }}
        <small>
          {{ bi(labels.readoutExpected) }} · {{ bi(conditionText[condition.status]) }}
          <template v-if="view.track || run.source !== 'unrecorded'">
            <br />{{ bi(labels.readoutRecorded) }} ·
            {{ bi(conditionText[recorded(condition)]) }}
          </template>
        </small>
      </li>
    </ul>
    <p
      v-if="atRoute && view.track && routePlan.target !== source && !exit.recommended && !thorn?.skipsKiss"
      class="map-item-status"
    >
      {{ bi(exitReturns[exit.returnsToTarget]) }}
    </p>
    <div class="map-exit-actions">
      <button
        v-if="!previewing"
        type="button"
        class="small-link"
        :aria-label="bi(labels.previewExit) + ' · ' + bi(exit.label)"
        @click="emit('preview', exit)"
      >
        {{ bi(labels.previewExit) }} <Glyph name="right" :size="15" />
      </button>
      <button
        v-else-if="exit.destination !== exit.option"
        type="button"
        class="small-link"
        @click="inspect(exit.destination)"
      >
        {{ nodeTitle(exit.destination) }} <Glyph name="right" :size="15" />
      </button>
    </div>
    <details v-if="thorn && (!thorn.skipsKiss || previewing)" class="map-disclosure">
      <summary>{{ bi(labels.reviewWitch) }}</summary>
      <p>{{ bi(labels.missingKiss) }}</p>
      <button class="small-link" type="button" @click="reviewWitch(thorn.review)">
        <Glyph name="locate" :size="15" /> {{ bi(labels.reviewWitch) }}
      </button>
    </details>
    <details v-if="items.length && !previewing" class="map-disclosure">
      <summary>{{ bi(labels.exitItems) }}</summary>
      <ul class="map-items">
        <MapItemRow
          v-for="item in items"
          :key="item.item.id"
          :entry="item"
          :origin="origin"
          show-conditions
        />
      </ul>
    </details>
  </article>
</template>
