<script setup lang="ts">
import Glyph from './Glyph.vue'
defineProps<{ label: string; icon: string; size?: number }>()
</script>
<template>
  <button class="tool" type="button" :aria-label="label" :title="label">
    <Glyph :name="icon" :size="size" />
  </button>
</template>
