<script setup lang="ts">
import { ref, onMounted } from 'vue'
import type { Ref } from 'vue'
import { loadDrawing } from '../map/drawing.ts'
import { bi } from '../state.ts'
import { readText } from '../i18n/reading.ts'
import MapBoard from './MapBoard.vue'
import Glyph from './Glyph.vue'

const state: Ref<'loading' | 'ready' | 'error'> = ref('loading')
async function openMap(): Promise<void> {
  state.value = 'loading'
  try {
    await loadDrawing()
    state.value = 'ready'
  } catch {
    state.value = 'error'
  }
}
onMounted(openMap)
</script>
<template>
  <MapBoard v-if="state === 'ready'" />
  <section v-else class="unfolding-map" role="status">
    <Glyph name="map" :size="36" />
    <p>{{ bi(state === 'loading' ? readText.loadingMap : readText.mapError) }}</p>
    <button v-if="state === 'error'" class="action" data-reload-map @click="openMap">
      {{ bi(readText.retry) }}
    </button>
  </section>
</template>
<style scoped>
.unfolding-map {
  display: grid;
  place-content: center;
  justify-items: center;
  gap: 16px;
  flex: 1;
  padding: 28px;
  text-align: center;
  font-size: var(--reading-size);
  line-height: 1.7;
}
.unfolding-map .icon {
  color: var(--red);
}
</style>
