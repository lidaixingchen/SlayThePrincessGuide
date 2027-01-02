<script setup lang="ts">
import { computed } from 'vue'
import type { ComputedRef } from 'vue'
import { facts, visibleFact } from '../domain/navigation.ts'
import type { Fact } from '../domain/navigation.ts'
import { walkLabels as labels } from '../i18n/walk.ts'
import { bi, openReference, prefs, preview, showGroup, t } from '../state.ts'
import Glyph from './Glyph.vue'

const props: Readonly<{ chapter: string }> = defineProps<{ chapter: string }>()
const comments: ComputedRef<Fact[]> = computed((): Fact[] =>
  facts.filter((f: Fact): boolean => f.key === props.chapter && visibleFact(f, prefs.level)),
)
function openFact(fact: Fact): void {
  preview({ kind: 'fact', id: String(facts.indexOf(fact)) })
}
</script>
<template>
  <details class="walk-chapter-notes">
    <summary>{{ bi(labels.chapterNotes) }}</summary>
    <div class="walk-note-links">
      <button type="button" class="small-link" @click="showGroup(chapter, 'gallery')">
        <Glyph name="gallery" :size="16" />{{ t('gallery') }}
      </button>
      <button type="button" class="small-link" @click="showGroup(chapter, 'achievements')">
        <Glyph name="achievements" :size="16" />{{ t('achievements') }}
      </button>
      <button type="button" class="small-link" @click="openReference('cross')">
        <Glyph name="scroll" :size="16" />{{ t('cross') }}
      </button>
    </div>
    <button
      v-for="fact in comments"
      :key="fact.title[1]"
      class="note-row"
      type="button"
      @click="openFact(fact)"
    >
      <strong>{{ bi(fact.title) }}</strong>
      <p>{{ bi(fact.body) }}</p>
    </button>
  </details>
</template>
