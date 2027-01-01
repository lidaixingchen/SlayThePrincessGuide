<script setup lang="ts">
import { computed } from 'vue'
import type { ComputedRef } from 'vue'
import type { MapAction } from '../domain/map-actions.ts'
import { actionsAt } from '../domain/map-events.ts'
import { replayRequirement } from '../domain/map-replay.ts'
import type { ReplayRequirement } from '../domain/map-replay.ts'
import { solutionInScope } from '../domain/navigation.ts'
import { replayText, sceneText } from '../i18n/album.ts'
import { bi, goalLabel, inspectAction, prefs, run } from '../state.ts'
import Glyph from './Glyph.vue'

interface Props {
  id: string
  origin: string
  point: number
  selected?: string
}
const props: Readonly<Props> = defineProps<Props>()
const actions: ComputedRef<MapAction[]> = computed((): MapAction[] =>
  actionsAt(props.id, props.point, { level: prefs.level, origin: props.origin }).filter(
    (action: MapAction): boolean => solutionInScope(props.id, prefs.level, props.origin, action.id),
  ),
)
function pathName(action: MapAction): string {
  const result: ReplayRequirement = replayRequirement(run.value, action, props.origin)
  return (
    bi(action.title) +
    ((result.kind === 'round' || result.kind === 'checkOrder') && result.action?.id === action.id
      ? ` · ${bi(replayText.recordedPath)}`
      : '')
  )
}
function select(event: Event): void {
  const action: string = (event.currentTarget as HTMLSelectElement).value
  inspectAction(props.id, props.origin, action, props.point)
}
</script>

<template>
  <label v-if="actions.length > 1" class="scene-picker">
    <span>{{ bi(sceneText.choose) }}</span>
    <select
      :value="selected ?? ''"
      :aria-label="bi(sceneText.choose) + ' · ' + goalLabel({ kind: 'memory', id })"
      :data-scene-picker="id"
      @change="select"
    >
      <option v-if="!selected" value="" disabled>{{ bi(sceneText.preview) }} ({{ actions.length }})</option>
      <option v-for="action in actions" :key="action.id" :value="action.id">{{ pathName(action) }}</option>
    </select>
  </label>
  <button
    v-else-if="!selected && actions[0]"
    type="button"
    class="small-link map-item-action"
    :data-inspect-action="actions[0].id"
    @click="inspectAction(id, origin, actions[0].id, point)"
  >
    <Glyph name="locate" :size="15" />{{ bi(actions[0].title) }}
  </button>
</template>

<style scoped>
.scene-picker {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-items: center;
  gap: 0.5rem;
  margin-block: 0.4rem 0.7rem;
  color: var(--muted);
  font: 14px/1.4 var(--sans);
}
.scene-picker select {
  min-width: 0;
  max-width: 100%;
  min-height: var(--tool);
  border: 1px solid var(--line);
  background: var(--soft);
  color: var(--ink);
  padding: 6px;
  text-overflow: ellipsis;
}
</style>
