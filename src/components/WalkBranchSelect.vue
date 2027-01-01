<script setup lang="ts">
import { computed, nextTick } from 'vue'
import type { ComputedRef } from 'vue'
import type { Pair, Step } from '../domain/catalog.ts'
import type { WalkContext } from '../domain/walk-progress.ts'
import { walkContextKey } from '../domain/walk-progress.ts'
import { walkLabels } from '../i18n/walk.ts'
import { bi, prefs } from '../state.ts'
import { resumeSavedWalk, savedWalkChoices } from '../walk.ts'
import type { SavedWalk } from '../walk-context.ts'

const props: Readonly<{ context: WalkContext; steps: readonly Step[] }> = defineProps<{
  context: WalkContext
  steps: readonly Step[]
}>()

const text = {
  label: ['选择走法', 'Choose a saved path'],
  normal: ['默认走法', 'Default path'],
  branch: ['走法 {number}', 'Path {number}'],
  start: ['从第 {step} 步开始', 'Started at step {step}'],
} satisfies Record<string, Pair>

const rows: ComputedRef<SavedWalk[]> = computed((): SavedWalk[] =>
  savedWalkChoices(props.context, props.steps),
)
const active: ComputedRef<string> = computed((): string => walkContextKey(props.context))
const activeInList: ComputedRef<boolean> = computed((): boolean =>
  rows.value.some((entry: SavedWalk): boolean => walkContextKey(entry.context) === active.value),
)

function title(entry: SavedWalk, index: number): string {
  const { progress, conditions }: SavedWalk = entry
  const path: string = entry.context.branch
    ? bi(text.branch).replace('{number}', String(index + 1))
    : bi(text.normal)
  const step: string = bi(walkLabels.stepCount)
    .replace('{step}', String(progress.index + 1))
    .replace('{total}', String(props.steps.length))
  const details: (string | undefined)[] = [
    path,
    step,
    progress.finished ? bi(walkLabels.completed) : undefined,
    entry.startIndex ? bi(text.start).replace('{step}', String(entry.startIndex + 1)) : undefined,
    !progress.finished
      ? bi(walkLabels.completedCount).replace('{count}', String(progress.complete.length))
      : undefined,
  ]
  if (prefs.reading.mode === 'full') {
    if (conditions?.blade) details.push(bi(walkLabels[conditions.blade]))
    if (conditions?.hospitality) details.push(bi(walkLabels[conditions.hospitality]))
    if (conditions?.voice) details.push(bi(walkLabels[conditions.voice]))
  }
  return details.filter(Boolean).join(' · ')
}

async function choose(event: Event): Promise<void> {
  const selection: HTMLSelectElement = event.currentTarget as HTMLSelectElement
  const entry: SavedWalk | undefined = rows.value.find(
    (candidate: SavedWalk): boolean => walkContextKey(candidate.context) === selection.value,
  )
  if (!entry || !resumeSavedWalk(entry.context)) {
    selection.value = active.value
    return
  }
  await nextTick()
  const heading: HTMLElement | null = document.querySelector('.walk-guide-reading .walk-current h3')
  heading?.focus({ preventScroll: true })
  heading?.scrollIntoView({ block: 'nearest' })
}
</script>

<template>
  <label v-if="rows.length" class="saved-walks">
    <span>{{ bi(text.label) }}</span>
    <select :value="activeInList ? active : ''" data-walk-branch-choice @change="choose">
      <option v-if="!activeInList" value="" disabled>{{ bi(text.label) }}</option>
      <option
        v-for="(entry, index) in rows"
        :key="walkContextKey(entry.context)"
        :value="walkContextKey(entry.context)"
      >
        {{ title(entry, index) }}
      </option>
    </select>
  </label>
</template>

<style scoped>
.saved-walks {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
  margin-block: 0 16px;
  font-size: 14px;
}
.saved-walks > span {
  flex: none;
}
.saved-walks select {
  width: min(100%, 36rem);
  min-height: 38px;
  padding: 6px 8px;
  color: var(--ink);
  background: var(--paper);
  border: 1px solid var(--line);
}
</style>
