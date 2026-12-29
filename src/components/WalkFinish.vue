<script setup lang="ts">
import { computed } from 'vue'
import type { ComputedRef } from 'vue'
import { atTier, roots, START, variants, ordered } from '../domain/catalog.ts'
import type { Chapter, Checklist, Variant } from '../domain/catalog.ts'
import type { WalkContext } from '../domain/walk-progress.ts'
import { bi, goalLabel, hasProgress, mark, prefs, preview, showGroup } from '../state.ts'
import type { Target } from '../state.ts'
import { walkLabels as labels } from '../i18n/walk.ts'
import Glyph from './Glyph.vue'

const props: Readonly<{ context: WalkContext; compact: boolean }> = defineProps<{
  context: WalkContext
  compact: boolean
}>()
const target: ComputedRef<Target | null> = computed((): Target | null => props.context.track)
const collection: ComputedRef<Checklist | null> = computed((): Checklist | null => {
  if (target.value?.kind === 'memory') return 'images'
  if (target.value?.kind === 'achievement') return 'badges'
  return null
})
const obtained: ComputedRef<boolean> = computed(
  (): boolean => !!collection.value && !!target.value && hasProgress(collection.value, target.value.id),
)
function record(): void {
  if (collection.value && target.value && !obtained.value) mark(collection.value, target.value.id)
}
const destinations: ComputedRef<Chapter[]> = computed((): Chapter[] => {
  const key: string = props.context.key
  const paths: Chapter[] =
    key === START
      ? roots
      : ordered.filter((ch: Chapter): boolean =>
          variants[ch.key]!.some((v: Variant): boolean => v.origin === key),
        )
  return paths.filter((ch: Chapter): boolean => atTier(ch.key, prefs.level))
})
</script>
<template>
  <section class="walk-finished">
    <h4 role="status"><Glyph name="check" :size="17" />{{ bi(labels.complete) }}</h4>
    <template v-if="target && collection">
      <p>{{ goalLabel(target) }}</p>
      <p v-if="obtained" role="status">{{ bi(labels.collected) }}</p>
      <div v-else class="walk-task-actions">
        <button type="button" class="walk-primary" @click="record">{{ bi(labels.record) }}</button>
        <button v-if="!compact" type="button" @click="preview(target)">{{ bi(labels.reviewGoal) }}</button>
      </div>
    </template>
    <details v-else-if="!compact && destinations.length">
      <summary>{{ bi(labels.branch) }}</summary>
      <div class="walk-branches">
        <button
          v-for="dest in destinations"
          :key="dest.key"
          type="button"
          @click="showGroup(dest.key, 'guide', context.key)"
        >
          {{ bi(dest.title) }}<Glyph name="right" :size="14" />
        </button>
      </div>
    </details>
    <p v-else>{{ bi(labels.endHint) }}</p>
  </section>
</template>
