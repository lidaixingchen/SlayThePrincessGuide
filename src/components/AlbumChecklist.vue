<script setup lang="ts">
import { computed } from 'vue'
import type { ComputedRef } from 'vue'
import { creditEndings, eventCounter, eventTarget } from '../domain/map-events.ts'
import type { CreditEnding, EventCounter, MapEvent } from '../domain/map-events.ts'
import { forecast } from '../domain/planner.ts'
import type { Forecast } from '../domain/planner.ts'
import type { Pair } from '../domain/catalog.ts'
import { albumLabels } from '../i18n/album.ts'
import { plannerLabels } from '../i18n/planner.ts'
import { collectionQuery } from '../map/collection.ts'
import {
  bi,
  goalLabel,
  hasProgress,
  prefs,
  preview,
  returnToSource,
  run,
  targetVisible,
  view,
} from '../state.ts'
import type { Target } from '../state.ts'
import CheckMark from './CheckMark.vue'
import Glyph from './Glyph.vue'

const target: ComputedRef<Target | null> = computed((): Target | null =>
  view.track && targetVisible(view.track) ? view.track : null,
)
const gallery: ComputedRef<boolean> = computed((): boolean => view.checklist === 'gallery')
const count: ComputedRef<EventCounter | undefined> = computed((): EventCounter | undefined => {
  const site: MapEvent | undefined =
    target.value && gallery.value
      ? eventTarget(target.value.id, target.value.origin, prefs.level)
      : undefined
  return site ? eventCounter(site, collectionQuery()) : undefined
})
const endings: ComputedRef<CreditEnding[]> = computed((): CreditEnding[] =>
  view.checklist === 'endings' ? creditEndings(prefs.level) : [],
)
const current: ComputedRef<Forecast> = computed((): Forecast => forecast(run.value))
function endingTarget(id: string): Target {
  return { kind: 'achievement', id }
}
function availability(ending: CreditEnding): Pair {
  if (
    run.value.source === 'unrecorded' ||
    current.value.possibleEndings.some((value: string): boolean => value === ending.result)
  )
    return plannerLabels.possibleEndings
  return current.value.endings.some((value: string): boolean => value === ending.result)
    ? albumLabels.endingAvailable
    : albumLabels.endingLater
}
function openEnding(id: string): void {
  preview(endingTarget(id), { ids: endings.value.map((ending: CreditEnding): string => ending.id) })
}
</script>

<template>
  <section v-if="target && view.checklist" class="album-checklist" :data-album-checklist="view.checklist">
    <header>
      <div>
        <p>{{ goalLabel(target) }}</p>
        <h2>{{ bi(gallery ? albumLabels.galleryChecklist : albumLabels.endingsChecklist) }}</h2>
      </div>
      <button
        type="button"
        v-if="view.source"
        class="small-link"
        data-return-source
        @click="returnToSource"
      >
        <Glyph name="back" :size="15" />{{ bi(albumLabels.returnToList) }}
      </button>
    </header>
    <div v-if="count" class="album-checklist-summary" aria-live="polite">
      <strong>{{ count.current }} / {{ count.required }}</strong>
      <p v-if="count.remaining === 0">{{ bi(albumLabels.galleryComplete) }}</p>
    </div>
    <ul v-if="endings.length" class="album-endings">
      <li v-for="ending in endings" :key="ending.id">
        <CheckMark kind="badges" :id="ending.id" :label="goalLabel(endingTarget(ending.id))" />
        <button type="button" :data-award="ending.id" @click="openEnding(ending.id)">
          <strong>{{ goalLabel(endingTarget(ending.id)) }}</strong>
          <small>{{ bi(availability(ending)) }}</small>
          <Glyph name="right" :size="15" />
        </button>
      </li>
    </ul>
    <p v-else-if="!gallery" class="album-endings-empty">{{ bi(albumLabels.endingsUnavailable) }}</p>
    <CheckMark
      v-if="!gallery || count?.remaining === 0 || hasProgress('badges', target.id)"
      kind="badges"
      :id="target.id"
      :label="goalLabel(target)"
      full
    />
  </section>
</template>
