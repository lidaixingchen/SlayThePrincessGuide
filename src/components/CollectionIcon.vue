<script setup lang="ts">
import { computed } from 'vue'
import type { ComputedRef } from 'vue'
import { albumEntryReadable } from '../album.ts'
import { memories, visibleMemory } from '../domain/catalog.ts'
import type { Memory } from '../domain/catalog.ts'
import { galleryImage } from '../media.ts'
import { reading } from '../reading.ts'
import { prefs } from '../state.ts'
import AchievementIcon from './AchievementIcon.vue'
import Glyph from './Glyph.vue'

interface Props {
  kind: 'achievement' | 'memory'
  id: string
}
const props: Readonly<Props> = defineProps<Props>()
const thumbnail: ComputedRef<string | null> = computed((): string | null => {
  if (props.kind !== 'memory' || !reading.illustrated) return null
  const memory: Memory | undefined = memories.get(props.id)
  return memory && visibleMemory(memory, prefs.level) && albumEntryReadable('memory', props.id)
    ? galleryImage(props.id, true)
    : null
})
</script>

<template>
  <AchievementIcon v-if="kind === 'achievement'" :id="id" size="small" />
  <span v-else class="collection-thumbnail" aria-hidden="true">
    <img v-if="thumbnail" :key="thumbnail" :src="thumbnail" loading="lazy" alt="" />
    <Glyph v-else name="gallery" />
  </span>
</template>

<style scoped>
.collection-thumbnail {
  display: inline-grid;
  place-items: center;
  width: 1.25em;
  height: 1.25em;
  flex: none;
}
.collection-thumbnail img,
.collection-thumbnail .icon {
  width: 100%;
  height: 100%;
  object-fit: contain;
}
</style>
