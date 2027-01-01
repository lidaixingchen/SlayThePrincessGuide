<script setup lang="ts">
import type { Pair } from '../domain/catalog.ts'
import { bi, t } from '../state.ts'
import Glyph from './Glyph.vue'

defineProps<{ point: Pair }>()
</script>
<template>
  <p class="walk-save-now save-box">
    <Glyph name="bookmark" :size="16" />
    <span
      ><b>{{ t('savePoint') }}</b
      >{{ bi(point) }}</span
    >
  </p>
</template>
