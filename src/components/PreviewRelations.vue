<script setup lang="ts">
import { albumEntryReadable } from '../album.ts'
import type { AlbumRelation } from '../domain/album.ts'
import { eventPoint } from '../domain/map-events.ts'
import type { EventEntry } from '../domain/map-events.ts'
import { visible } from '../domain/navigation.ts'
import { albumLabels, relationLabels } from '../i18n/album.ts'
import { bi, enough, goalLabel, localName, nodeTitle, prefs, t } from '../state.ts'
import type { Target } from '../state.ts'
import Glyph from './Glyph.vue'
import CollectionCondition from './CollectionCondition.vue'
import CollectionIcon from './CollectionIcon.vue'

interface Props {
  groups: AlbumRelation[]
  origin: string
  saveNote?: string
}

const props: Readonly<Props> = defineProps<Props>()
const emit: (event: 'open', target: Target) => void = defineEmits<{ open: [target: Target] }>()

function relatedTarget(entry: EventEntry): Target {
  const { item, event }: EventEntry = entry
  const origin: string | undefined = event.origins.includes(props.origin) ? props.origin : event.origins[0]
  return { kind: item.kind, id: item.id, origin }
}

function visibleSavePoint(entry: EventEntry): string | undefined {
  if (entry.event.saveNote) {
    const hint: string = bi(entry.event.saveNote)
    return hint === props.saveNote ? undefined : hint
  }
  const point: number | undefined = entry.event.saveAt
  return point !== undefined && visible(point, prefs.level) ? nodeTitle(point) : undefined
}
function visibleOrigins(entry: EventEntry): string {
  return entry.event.origins
    .filter((key: string): boolean => !!key && enough(key))
    .map(localName)
    .join(' / ')
}
function triggerLocation(entry: EventEntry): string | undefined {
  if (!entry.event.verified || entry.event.kind === 'note') return
  const point: number | undefined = eventPoint(entry.event)
  return point !== undefined && visible(point, prefs.level) ? nodeTitle(point) : undefined
}
</script>

<template>
  <section v-if="groups.length" class="preview-relations" aria-labelledby="relations-title">
    <h3 id="relations-title">{{ bi(albumLabels.associated) }}</h3>
    <section
      v-for="group in groups"
      :key="group.fork ?? group.relation"
      class="also relation-group"
      :data-event-relation="group.relation"
      :data-related-fork="group.fork"
    >
      <h4>
        {{
          bi(
            group.fork
              ? albumLabels.fork
              : relationLabels[
                  group.relation === 'delivery' &&
                  group.items.every((entry: EventEntry): boolean => entry.simultaneous)
                    ? 'together'
                    : group.relation
                ],
          )
        }}
      </h4>
      <ul>
        <li v-for="entry in group.items" :key="entry.item.id">
          <button
            type="button"
            :data-related-item="entry.item.id"
            :data-linked-memory="entry.item.kind === 'memory' ? entry.item.id : undefined"
            @click="emit('open', relatedTarget(entry))"
          >
            <CollectionIcon :kind="entry.item.kind" :id="entry.item.id" />
            <span
              >{{ goalLabel(relatedTarget(entry)) }} <small>{{ t(entry.item.kind) }}</small></span
            >
            <small v-if="entry.collected">{{ t('marked') }}</small>
            <Glyph name="right" :size="14" />
          </button>
          <div v-if="albumEntryReadable(entry.item.kind, entry.item.id)" class="relation-conditions">
            <template v-if="group.relation !== 'clue'">
              <p v-if="group.relation === 'together' && triggerLocation(entry)">
                {{ bi(albumLabels.operation) }} · {{ triggerLocation(entry) }}
              </p>
              <CollectionCondition v-if="entry.conditions.length" :status="entry.status" />
              <p v-for="condition in entry.conditions" :key="condition[0]">{{ bi(condition) }}</p>
            </template>
            <p
              v-if="(group.fork || group.relation === 'exclusive') && visibleSavePoint(entry)"
              class="relation-save"
            >
              <Glyph name="bookmark" :size="14" />
              {{ t('savePoint') }} · {{ visibleSavePoint(entry) }}
            </p>
            <p v-if="visibleOrigins(entry) && group.relation !== 'clue'">
              {{ t('entry') }} · {{ visibleOrigins(entry) }}
            </p>
          </div>
        </li>
      </ul>
    </section>
  </section>
</template>
