<script setup lang="ts">
import { computed, ref } from 'vue'
import type { ComputedRef, Ref } from 'vue'
import { variants } from '../domain/catalog.ts'
import type { Variant } from '../domain/catalog.ts'
import { bi, goal, localName, showGroup, t, trace, view } from '../state.ts'
import { walkLabels as labels } from '../i18n/walk.ts'
import Glyph from './Glyph.vue'

const choices: ComputedRef<Variant[]> = computed((): Variant[] => variants[view.key]!)
const single: ComputedRef<boolean> = computed((): boolean => choices.value.length === 1)
const fixed: ComputedRef<boolean> = computed((): boolean => {
  if (!view.track) return false
  const detail: ReturnType<typeof goal> = goal(view.track)
  return 'origin' in detail && !!detail.origin
})
const pending: Ref<string> = ref('')
function select(origin: string): void {
  pending.value = ''
  if (!single.value && origin === view.origin) return
  if (view.track && (single.value || fixed.value)) {
    pending.value = origin
    return
  }
  if (view.track) trace({ ...view.track, origin }, 'guide')
  else change(origin)
}
function change(origin: string): void {
  if (single.value) showGroup(origin, 'guide')
  else showGroup(view.key, 'guide', origin)
}
</script>
<template>
  <div class="origin-row">
    <span>{{ fixed ? bi(labels.requiredOrigin) : t('from') }}</span>
    <template v-if="single">
      <strong>{{ localName(view.origin) }}</strong>
      <button type="button" class="walk-parent" @click="select(view.origin)">
        {{ bi(labels.viewParent) }}<Glyph name="right" :size="13" />
      </button>
    </template>
    <template v-else>
      <button
        v-for="entry in choices"
        :key="entry.origin"
        type="button"
        :aria-pressed="view.origin === entry.origin"
        @click="select(entry.origin)"
      >
        {{ localName(entry.origin) }}
      </button>
    </template>
    <div
      v-if="pending"
      class="walk-conflict"
      role="group"
      :aria-label="bi(labels.conflict)"
      @keydown.esc.stop="pending = ''"
    >
      <p role="status">{{ bi(labels.conflict) }}</p>
      <button type="button" @click="pending = ''">{{ bi(labels.keepTarget) }}</button>
      <button type="button" @click="change(pending)">
        {{
          bi(single ? labels.changeChapter : labels.changeOrigin).replace('{chapter}', localName(pending))
        }}
      </button>
    </div>
  </div>
</template>
