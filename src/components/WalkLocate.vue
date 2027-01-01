<script setup lang="ts">
import { walkLabels as labels } from '../i18n/walk.ts'
import { bi, mobile } from '../state.ts'
import Glyph from './Glyph.vue'

defineProps<{ compact?: boolean }>()
</script>

<template>
  <button type="button" class="walk-locate" :title="bi(labels.map)" :aria-label="bi(labels.map)">
    <Glyph name="map" :size="16" /><span>{{ bi(mobile || compact ? labels.stepMap : labels.map) }}</span>
  </button>
</template>
