<script setup lang="ts">
import type { Checklist, Pair } from '../domain/catalog.ts'
import type { EventEntry } from '../domain/map-events.ts'
import { conditionText, inspectorText as labels } from '../i18n/inspector.ts'
import { bi, focusedAction, goalLabel, goalOrigin, hasGameProgress, preview, t } from '../state.ts'
import { sceneText } from '../i18n/album.ts'
import type { Target } from '../state.ts'
import CheckMark from './CheckMark.vue'
import Glyph from './Glyph.vue'
import MapActionPicker from './MapActionPicker.vue'

interface Props {
  entry: EventEntry
  origin: string
  current?: boolean
  showConditions?: boolean
}
const props: Readonly<Props> = defineProps<Props>()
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
        <Glyph :name="entry.item.kind === 'memory' ? 'gallery' : 'achievements'" :size="17" />
        <span>
          <small v-if="current">{{ bi(labels.currentTarget) }}</small>
          {{ goalLabel(target()) }}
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
      {{
        entry.collected
          ? t('marked')
          : entry.event.kind === 'replay'
            ? bi(sceneText.replay)
            : bi(labels.laterDelivery)
      }}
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
  </li>
</template>
