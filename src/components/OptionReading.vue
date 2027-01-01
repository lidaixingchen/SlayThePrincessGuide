<script setup lang="ts">
import { computed, nextTick, shallowRef, watch } from 'vue'
import type { ComputedRef, ShallowRef } from 'vue'
import { canReadIndexedOption } from '../chapter-navigation.ts'
import type { IndexedOption } from '../domain/option-search.ts'
import { searchText } from '../i18n/search.ts'
import { bi, inspect, localName, view } from '../state.ts'
import Glyph from './Glyph.vue'

const option: ComputedRef<IndexedOption | undefined> = computed((): IndexedOption | undefined => {
  const selected: IndexedOption | undefined = view.walkReading?.option
  if (view.page === 'guide' && selected && canReadIndexedOption(selected)) return selected
})
const destination: ShallowRef<HTMLElement | null> = shallowRef(null)
const heading: ShallowRef<HTMLElement | null> = shallowRef(null)

watch(
  option,
  async (selected: IndexedOption | undefined): Promise<void> => {
    if (!selected) {
      destination.value = null
      return
    }
    await nextTick()
    if (selected !== option.value) return
    destination.value = document.querySelector<HTMLElement>('.walk-current-target, .book-page')
    const step: HTMLElement | null = document.querySelector<HTMLElement>('.walk-current-target')
    if (step) destination.value = step
    await nextTick()
    if (selected !== option.value) return
    heading.value?.focus({ preventScroll: true })
    heading.value?.scrollIntoView({ block: 'nearest' })
  },
  { immediate: true, flush: 'post' },
)

function locate(selected: IndexedOption): void {
  inspect(selected.point, { origin: selected.origin, stepId: selected.destination.stepId })
}
</script>

<template>
  <Teleport v-if="option && destination" :to="destination">
    <section class="option-reading" aria-labelledby="option-reading-title" data-option-reading>
      <h3 id="option-reading-title" ref="heading" tabindex="-1">{{ bi(searchText.readingOption) }}</h3>
      <small>{{ localName(option.key) }} · {{ bi(option.sub) }}</small>
      <blockquote :data-option-id="option.option" :data-option-menu="option.menu">
        {{ bi(option.label) }}
      </blockquote>
      <p v-if="option.condition">{{ bi(option.condition) }}</p>
      <button class="small-link" type="button" @click="locate(option)">
        <Glyph name="map" :size="16" />{{ bi(searchText.optionOnMap) }}
      </button>
    </section>
  </Teleport>
</template>

<style scoped>
.option-reading {
  margin-block: 16px;
  padding: 14px 18px;
  border: 1px solid var(--line);
  border-inline-start: 3px solid var(--red);
  background: var(--dim);
}
.option-reading h3,
.option-reading blockquote,
.option-reading p {
  margin: 0 0 8px;
}
.option-reading blockquote {
  padding: 0;
  font-weight: 600;
}
</style>
