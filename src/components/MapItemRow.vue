<script setup lang="ts">
import { computed } from 'vue'
import type { ComputedRef } from 'vue'
import type { Checklist, Pair } from '../domain/catalog.ts'
import type { EventEntry } from '../domain/map-events.ts'
import { replayRequirement } from '../domain/map-replay.ts'
import type { ReplayRequirement } from '../domain/map-replay.ts'
import { conditionText, inspectorText as labels } from '../i18n/inspector.ts'
import {
  bi,
  focusedAction,
  goalLabel,
  goalOrigin,
  hasGameProgress,
  inspectAction,
  preview,
  run,
  t,
} from '../state.ts'
import { replayOrderText, replaySceneText, replayText } from '../i18n/album.ts'
import type { Target } from '../state.ts'
import CheckMark from './CheckMark.vue'
import CollectionIcon from './CollectionIcon.vue'
import Glyph from './Glyph.vue'
import MapActionPicker from './MapActionPicker.vue'

interface Props {
  entry: EventEntry
  origin: string
  current?: boolean
  showConditions?: boolean
  expanded?: boolean
}
const props: Readonly<Props> = defineProps<Props>()
const emit: (event: 'expand') => void = defineEmits<{ expand: [] }>()
function target(): Target {
  const { item, event }: EventEntry = props.entry
  return {
    kind: item.kind,
    id: item.id,
    origin: event.origins.includes(props.origin) ? props.origin : event.origins[0],
    action:
      focusedAction.value?.target.id === item.id && focusedAction.value.point === event.node
        ? focusedAction.value.action.id
        : event.action?.id,
  }
}
function checklist(): Checklist {
  return props.entry.item.kind === 'memory' ? 'images' : 'badges'
}
function inspectedConditions(): readonly Pair[] {
  return props.entry.conditions.slice(1)
}
const finale: ComputedRef<boolean> = computed((): boolean => props.entry.event.kind === 'replay')
const summary: ComputedRef<Pair | undefined> = computed((): Pair | undefined => {
  const { action }: EventEntry['event'] = props.entry.event
  if (!finale.value || !action) return
  const active: Target = target()
  const result: ReplayRequirement = replayRequirement(run.value, action, active.origin)
  return result.kind === 'round' ? replayOrderText(result) : replaySceneText(action)
})
function openRequirements(): void {
  const active: Target = target()
  if (!active.action || props.entry.event.node === undefined) return
  inspectAction(active.id, goalOrigin(active), active.action, props.entry.event.node)
  emit('expand')
}
</script>
<template>
  <li
    class="map-item-row"
    :class="{ 'map-item-current': current }"
    :data-map-item="entry.item.id"
    :data-map-item-condition="entry.status"
  >
    <div class="map-item-main">
      <button
        class="map-item-link"
        type="button"
        :data-linked-memory="entry.item.kind === 'memory' ? entry.item.id : undefined"
        @click="preview(target())"
      >
        <CollectionIcon :kind="entry.item.kind" :id="entry.item.id" />
        <span>
          <small v-if="current">{{ bi(labels.currentTarget) }}</small>
          {{ goalLabel(target()) }} <small>{{ t(entry.item.kind) }}</small>
        </span>
        <Glyph name="right" :size="15" />
      </button>
      <CheckMark
        v-if="
          entry.relation !== 'clue' &&
          entry.event.kind !== 'replay' &&
          entry.event.verified &&
          (entry.status !== 'conflict' || entry.collected)
        "
        :kind="checklist()"
        :id="entry.item.id"
        :label="goalLabel(target())"
      />
    </div>
    <template v-if="finale">
      <p v-if="entry.collected || (!expanded && summary)" class="map-item-status">
        <span v-if="entry.collected">{{ t('marked') }}</span>
        <span v-if="!expanded && summary">{{ entry.collected ? ' · ' : '' }}{{ bi(summary) }}</span>
      </p>
      <button
        v-if="!expanded && entry.event.action && entry.event.node !== undefined"
        type="button"
        class="small-link map-item-action"
        :data-inspect-action="entry.event.action.id"
        :data-replay-requirements="entry.item.id"
        :aria-label="bi(replayText.requirements) + ' · ' + goalLabel(target())"
        @click="openRequirements"
      >
        {{ bi(replayText.requirements) }} <Glyph name="right" :size="15" />
      </button>
    </template>
    <template v-else>
      <MapActionPicker
        v-if="
          entry.event.action && entry.event.node !== undefined && focusedAction?.target.id !== entry.item.id
        "
        :id="entry.item.id"
        :origin="goalOrigin(target())"
        :point="entry.event.node"
      />
      <p v-if="entry.relation === 'clue' || !entry.event.verified" class="map-item-status">
        {{ bi(labels.clues) }} · {{ bi(conditionText.unknown) }}
      </p>
      <p v-else-if="entry.relation === 'delivery'" class="map-item-status">
        {{ entry.collected ? t('marked') : bi(labels.laterDelivery) }}
      </p>
      <p
        v-else-if="entry.status === 'conflict' || (hasGameProgress && entry.status === 'unknown')"
        class="map-item-status"
      >
        {{ bi(conditionText[entry.status]) }}
      </p>
      <p v-else-if="entry.collected" class="map-item-status">{{ t('marked') }}</p>
      <ul v-if="showConditions && inspectedConditions().length" class="map-conditions">
        <li v-for="condition in inspectedConditions()" :key="condition[0]">{{ bi(condition) }}</li>
      </ul>
    </template>
  </li>
</template>
