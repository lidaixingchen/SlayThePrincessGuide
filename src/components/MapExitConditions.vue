<script setup lang="ts">
import { checkRequirement } from '../domain/map-path.ts'
import type { ConditionResult } from '../domain/map-path.ts'
import type { MapExitCondition } from '../domain/navigation.ts'
import { conditionText, inspectorText as labels } from '../i18n/inspector.ts'
import { bi, hasGameProgress, runConditions } from '../state.ts'

defineProps<{ conditions: readonly MapExitCondition[] }>()

function recorded(condition: MapExitCondition): ConditionResult {
  return condition.recorded ?? checkRequirement(runConditions.value, condition)
}
</script>

<template>
  <span v-for="condition in conditions" :key="condition.name" class="map-choice-condition">
    {{ bi(condition.label) }}
    <small v-if="condition.status !== 'satisfied'">
      {{ bi(labels.readoutExpected) }} · {{ bi(conditionText[condition.status]) }}
    </small>
    <small v-if="hasGameProgress">
      {{ bi(labels.readoutRecorded) }} · {{ bi(conditionText[recorded(condition)]) }}
    </small>
  </span>
</template>
