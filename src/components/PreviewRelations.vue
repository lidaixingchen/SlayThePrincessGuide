<script setup lang="ts">
import type { AlbumRelationDetail, AlbumRelationEvent } from '../domain/album.ts'
import type { Pair } from '../domain/catalog.ts'
import type { EventEntry } from '../domain/map-events.ts'
import { visible } from '../domain/navigation.ts'
import { albumLabels, detailText, relationLabels, replayText } from '../i18n/album.ts'
import { bi, enough, goalLabel, inspectAction, localName, nodeTitle, prefs, t } from '../state.ts'
import type { Target } from '../state.ts'
import Glyph from './Glyph.vue'
import CollectionCondition from './CollectionCondition.vue'
import CollectionIcon from './CollectionIcon.vue'

interface Props {
  groups: AlbumRelationDetail[]
  origin: string
}

const props: Readonly<Props> = defineProps<Props>()
const emit: (event: 'open', target: Target) => void = defineEmits<{ open: [target: Target] }>()

function relatedTarget(entry: EventEntry): Target {
  const { item, event }: EventEntry = entry
  const origin: string | undefined = event.origins.includes(props.origin) ? props.origin : event.origins[0]
  return { kind: item.kind, id: item.id, origin, action: event.action?.id }
}

function heading(group: AlbumRelationDetail): string {
  const label: Pair = group.fork
    ? albumLabels.fork
    : group.relation === 'earlier' || group.relation === 'variant'
      ? detailText[group.relation]
      : relationLabels[group.relation]
  return group.count > 1
    ? bi(label) + bi(detailText.relatedCount).replace('{count}', String(group.count))
    : bi(label)
}

function place(point?: number): string | undefined {
  return point !== undefined && visible(point, prefs.level) ? nodeTitle(point) : undefined
}

function places(block: AlbumRelationEvent): string {
  return block.points.map(place).filter(Boolean).join(' / ')
}

function origins(block: AlbumRelationEvent): string {
  return block.origins
    .filter((key: string): boolean => enough(key))
    .map(localName)
    .join(' / ')
}

function locateFinale(block: AlbumRelationEvent): void {
  const target: Target = relatedTarget(block.items[0]!)
  if (block.finale !== undefined && target.action && visible(block.finale, prefs.level))
    inspectAction(target.id, target.origin ?? '', target.action, block.finale)
}
</script>

<template>
  <section v-if="groups.length" class="preview-relations" :aria-label="bi(albumLabels.associated)">
    <section
      v-for="group in groups"
      :key="group.fork ?? group.relation"
      class="also relation-group"
      :data-event-relation="group.relation"
      :data-related-fork="group.fork"
    >
      <h4>{{ heading(group) }}</h4>
      <div v-if="place(group.point) || place(group.saveAt)" class="relation-conditions">
        <p v-if="place(group.saveAt)" class="relation-save">
          <Glyph name="bookmark" :size="14" /> {{ t('savePoint') }} · {{ place(group.saveAt) }}
        </p>
        <p v-if="place(group.point)">{{ bi(albumLabels.operation) }} · {{ place(group.point) }}</p>
      </div>
      <div v-for="block in group.events" :key="block.items[0]!.item.id" class="relation-event">
        <div
          v-if="
            block.shared ||
            block.conditions.length ||
            places(block) ||
            place(block.finale) ||
            block.saveNote ||
            place(block.saveAt) ||
            origins(block) ||
            block.status === 'conflict'
          "
          class="relation-conditions"
        >
          <CollectionCondition v-if="block.status" :status="block.status" />
          <p v-if="block.shared">{{ bi(block.shared) }}</p>
          <p v-for="condition in block.conditions" :key="condition[0]">{{ bi(condition) }}</p>
          <p v-if="places(block)">{{ bi(albumLabels.operation) }} · {{ places(block) }}</p>
          <p v-if="place(block.finale)">
            {{ bi(replayText.finale) }} · {{ place(block.finale) }}
            <button class="small-link" type="button" @click="locateFinale(block)">
              {{ bi(replayText.locate) }}
            </button>
          </p>
          <p v-if="block.saveNote || place(block.saveAt)" class="relation-save">
            <Glyph name="bookmark" :size="14" />
            {{ t('savePoint') }} · {{ block.saveNote ? bi(block.saveNote) : place(block.saveAt) }}
          </p>
          <p v-if="origins(block)">{{ t('entry') }} · {{ origins(block) }}</p>
        </div>
        <ul>
          <li v-for="entry in block.items" :key="entry.item.id">
            <button
              type="button"
              class="relation-target"
              :data-related-item="entry.item.id"
              :data-linked-memory="entry.item.kind === 'memory' ? entry.item.id : undefined"
              @click="emit('open', relatedTarget(entry))"
            >
              <CollectionIcon :kind="entry.item.kind" :id="entry.item.id" />
              <span
                ><small>{{ t(entry.item.kind) }}</small> {{ goalLabel(relatedTarget(entry)) }}</span
              >
              <small v-if="entry.collected">{{ t('marked') }}</small>
              <Glyph name="right" :size="14" />
            </button>
            <div v-if="entry.detail" class="relation-conditions">
              <p>{{ bi(entry.detail) }}</p>
            </div>
          </li>
        </ul>
      </div>
    </section>
  </section>
</template>
