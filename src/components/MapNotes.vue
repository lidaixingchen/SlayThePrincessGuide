<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import type { ComputedRef, Ref } from 'vue'
import type { Tier } from '../domain/catalog.ts'
import type { ReadingMode } from '../domain/reading.ts'
import { mapLegend, mapNote, mapNoteLinks, visibleMapNote } from '../domain/map-notes.ts'
import type { MapNote } from '../domain/map-notes.ts'
import { positionIndex } from '../domain/map-positions.ts'
import { visible } from '../domain/navigation.ts'
import { noteText } from '../i18n/map-notes.ts'
import { reading } from '../reading.ts'
import { bi, prefs, view } from '../state.ts'
import ToolButton from './ToolButton.vue'

interface Props {
  point: number
  toolbar?: boolean
}
const props: Readonly<Props> = defineProps<Props>()
const emit: (event: 'locate', point: number) => void = defineEmits<{ locate: [point: number] }>()
const revealed: Ref<boolean> = ref(false)
const expanded: Ref<boolean> = ref(false)
const dialog: Ref<HTMLDialogElement | null> = ref(null)
const dialogBody: Ref<HTMLElement | null> = ref(null)

const hasNote: ComputedRef<boolean> = computed(
  (): boolean => visible(props.point, prefs.level) && mapNote(props.point) !== undefined,
)
const current: ComputedRef<MapNote | undefined> = computed((): MapNote | undefined =>
  visibleMapNote(props.point, prefs.level, reading.mode, revealed.value),
)
const sections: ComputedRef<readonly MapNote[]> = computed((): readonly MapNote[] => {
  const note: MapNote | undefined = current.value
  if (note === undefined) return []
  if (!expanded.value || note.kind !== 'legend' || reading.mode !== 'full') return [note]
  return mapLegend.flatMap(({ id }: MapNote): MapNote[] => {
    const point: number = positionIndex(id)!
    const section: MapNote | undefined = visibleMapNote(point, prefs.level, reading.mode)
    return section === undefined ? [] : [section]
  })
})

async function openReader(): Promise<void> {
  if (expanded.value || !current.value) return
  expanded.value = true
  await nextTick()
  const panel: HTMLDialogElement | null = dialog.value
  if (!panel) return
  panel.showModal()
  panel.querySelector<HTMLElement>('[data-current-note]')?.focus()
}

function closeReader(): void {
  dialog.value?.close()
  expanded.value = false
}

function locate(point: number): void {
  closeReader()
  emit('locate', point)
}

watch(
  [
    (): number => props.point,
    (): string => view.origin,
    (): Tier => prefs.level,
    (): ReadingMode => reading.mode,
  ],
  (): void => {
    closeReader()
    revealed.value = false
  },
)
</script>

<template>
  <section
    v-if="hasNote"
    :class="toolbar ? 'map-legend-trigger' : 'map-notes'"
    :aria-label="bi(noteText.details)"
  >
    <ToolButton
      v-if="toolbar"
      :label="bi(noteText.legend)"
      icon="guide"
      aria-haspopup="dialog"
      data-map-read-legend
      @click="openReader"
    />
    <div v-else class="map-notes-controls">
      <button
        v-if="reading.mode !== 'full'"
        class="small-link map-note-button"
        type="button"
        :aria-expanded="revealed"
        @click="revealed = !revealed"
      >
        {{ bi(revealed ? noteText.conceal : noteText.reveal) }}
      </button>
      <button
        v-if="current"
        class="small-link map-note-button"
        type="button"
        aria-haspopup="dialog"
        @click="openReader"
      >
        {{ bi(noteText.readWide) }}
      </button>
    </div>

    <dialog
      v-if="expanded"
      ref="dialog"
      class="map-note-reader"
      :aria-label="bi(current?.kind === 'legend' ? noteText.legend : noteText.details)"
      @keydown.stop
      @cancel.prevent="closeReader"
      @close="expanded = false"
    >
      <div class="map-note-reader-head">
        <h2>{{ bi(current?.kind === 'legend' ? noteText.legend : noteText.details) }}</h2>
        <button class="small-link map-note-button" type="button" @click="closeReader">
          {{ bi(noteText.close) }}
        </button>
      </div>
      <div ref="dialogBody" class="map-note-reader-body"></div>
    </dialog>

    <Teleport :to="dialogBody ?? 'body'" :disabled="!expanded || !dialogBody">
      <div
        v-if="current && (!toolbar || expanded)"
        class="map-note-topics"
        :class="{ 'map-note-columns': sections.length > 1 }"
      >
        <article
          v-for="note in sections"
          :key="note.id"
          class="map-note-topic"
          :data-current-note="note.id === current.id ? '' : undefined"
          :tabindex="expanded ? -1 : undefined"
        >
          <h3>{{ bi(note.title) }}</h3>
          <div v-for="(group, index) in note.groups" :key="index" class="map-note-group">
            <h4 v-if="group.title">{{ bi(group.title) }}</h4>
            <p v-if="group.lead" class="map-note-lead">{{ bi(group.lead) }}</p>
            <ul v-if="group.rules" class="map-note-rules">
              <li v-for="rule in group.rules" :key="rule.text[0]">
                {{ bi(rule.text) }}
                <p v-if="rule.example" class="map-note-example">
                  <strong>{{ bi(noteText.example) }}</strong>
                  {{ bi(rule.example) }}
                </p>
              </li>
            </ul>
            <dl v-if="group.voices" class="map-note-voices">
              <template v-for="voice in group.voices" :key="voice.title[1]">
                <dt>{{ bi(voice.alias) }}</dt>
                <dd>
                  {{ bi(voice.title) }}
                  <span v-if="voice.context">{{ bi(voice.context) }}</span>
                </dd>
              </template>
            </dl>
            <p v-if="group.links" class="map-note-links">
              <button
                v-for="link in mapNoteLinks(group, prefs.level)"
                :key="link.point"
                class="small-link map-note-button"
                type="button"
                :aria-label="bi(noteText.locate) + ' · ' + bi(link.label)"
                @click="locate(link.point)"
              >
                {{ bi(link.label) }}
              </button>
            </p>
          </div>
        </article>
      </div>
    </Teleport>
  </section>
</template>

<style src="../styles/map-notes.css"></style>
