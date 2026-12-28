<script setup lang="ts">
import { computed, ref, watch, onUnmounted } from 'vue'
import type { ComputedRef, Ref } from 'vue'
import {
  achievements,
  awards,
  memories,
  ALL,
  chapterKey,
  cell,
  COLUMNS,
  visibleMemory,
  visibleAward,
} from '../domain/catalog.ts'
import { logo, galleryImage, quality } from '../media.ts'
import type { Chapter, Memory, Achievement } from '../domain/catalog.ts'
import { textMatches } from '../domain/navigation.ts'
import { albumEntryReadable, collectionMatches, previewAlbumEntry } from '../album.ts'
import { albumLabels } from '../i18n/album.ts'
import { reading } from '../reading.ts'
import {
  view,
  prefs,
  t,
  bi,
  other,
  localName,
  visibleGroups,
  openModal,
  progress,
  hasProgress,
  showGroup,
  uiText,
  mobile,
} from '../state.ts'
import type { Filter } from '../state.ts'
import Glyph from './Glyph.vue'
import ToolButton from './ToolButton.vue'
import CheckMark from './CheckMark.vue'
import '../styles/album.css'

interface Section {
  chapter: Chapter
  cells: Memory[]
  badges: Achievement[]
  found: number
  count: number
}
interface Hover {
  id: string
  x: number
  y: number
}
const filters: Filter[] = ['displayAll', 'missing', 'available']
const album: ComputedRef<boolean> = computed((): boolean => view.page === 'gallery')
const name: ComputedRef<string> = computed((): string => (album.value ? view.gallery : view.badges))
const filter: ComputedRef<Filter> = computed(
  (): Filter => (album.value ? view.memoryFilter : view.awardFilter),
)
const query: ComputedRef<string> = computed((): string =>
  (album.value ? view.galleryQuery : view.awardQuery).trim(),
)
const total: ComputedRef<number> = computed((): number => (album.value ? memories.size : achievements.size))
const checked: ComputedRef<string[]> = computed((): string[] =>
  album.value ? progress.value.images : progress.value.badges,
)
const pop: Ref<Hover | null> = ref(null)
const filtersOpen: Ref<boolean> = ref(false)
const PREVIEW_DELAY: number = 410
const PREVIEW_WIDTH: number = 290
const PREVIEW_HEIGHT: number = 246
const GAP: number = 12
let timer: number | undefined
function matchCell(m: Memory, g: Chapter): boolean {
  if (!collectionMatches('memory', m.id, filter.value)) return false
  if (!query.value) return true
  const details: readonly string[] = albumEntryReadable('memory', m.id) ? m.goal : []
  return (
    [...g.title, g.key].some((s: string): boolean => textMatches(s + m.pos, query.value)) ||
    textMatches([m.id, m.pos, ...m.hint, ...details].join(' '), query.value)
  )
}
function matchBadge(a: Achievement, g: Chapter): boolean {
  if (!collectionMatches('achievement', a.id, filter.value)) return false
  if (!query.value) return true
  const details: readonly string[] = albumEntryReadable('achievement', a.id) ? a.goal : []
  return textMatches([a.id, ...g.title, ...a.title, ...a.hint, ...details].join(' '), query.value)
}
const sections: ComputedRef<Section[]> = computed((): Section[] => {
  const show: Section[] = []
  visibleGroups.value.forEach((g: Chapter): void => {
    if (name.value !== ALL && name.value !== g.key) return
    const cells: Memory[] = album.value
      ? g.cells.filter((m: Memory): boolean => visibleMemory(m, prefs.level))
      : []
    const badges: Achievement[] = album.value
      ? []
      : awards.filter((a: Achievement): boolean => a.key === g.key && visibleAward(a, prefs.level))
    const base: (Memory | Achievement)[] = album.value ? cells : badges
    const list: Section = {
      chapter: g,
      cells: cells.filter((m: Memory): boolean => matchCell(m, g)),
      badges: badges.filter((a: Achievement): boolean => matchBadge(a, g)),
      count: base.length,
      found: base.filter((entry: Memory | Achievement): boolean => checked.value.includes(entry.id)).length,
    }
    if ((album.value ? list.cells : list.badges).length) show.push(list)
  })
  return show
})
const resultIds: ComputedRef<string[]> = computed((): string[] =>
  sections.value.flatMap((section: Section): string[] =>
    (album.value ? section.cells : section.badges).map((entry: Memory | Achievement): string => entry.id),
  ),
)
function hide(): void {
  window.clearTimeout(timer)
  pop.value = null
}
function peek(ev: PointerEvent, id: string): void {
  hide()
  if (mobile.value || ev.pointerType !== 'mouse' || !albumEntryReadable('memory', id)) return
  const rect: DOMRect = (ev.currentTarget as HTMLElement).getBoundingClientRect()
  const x: number = Math.max(
    GAP,
    Math.min(innerWidth - PREVIEW_WIDTH - GAP, rect.left + (rect.width - PREVIEW_WIDTH) / 2),
  )
  const y: number = rect.top > PREVIEW_HEIGHT ? rect.top - PREVIEW_HEIGHT : rect.bottom + GAP
  timer = window.setTimeout((): void => {
    pop.value = { id, x, y }
  }, PREVIEW_DELAY)
}
function chooseFilter(f: Filter): void {
  if (album.value) view.memoryFilter = f
  else view.awardFilter = f
}
function clear(): void {
  chooseFilter('displayAll')
  if (album.value) view.galleryQuery = ''
  else view.awardQuery = ''
}
function show(id: string): void {
  hide()
  previewAlbumEntry(
    { kind: album.value ? 'memory' : 'achievement', id },
    { ids: resultIds.value, filter: filter.value },
  )
}
function gridPosition(m: Memory): Record<string, string> | undefined {
  if (filter.value !== 'displayAll' || query.value || prefs.level === 4) return
  const [row, column]: string[] = m.pos.split('-')
  return { '--slot-row': row!, '--slot-column': column! }
}
watch([filter, name, query, album], hide)
watch(album, (): void => {
  filtersOpen.value = false
})
onUnmounted(hide)
</script>
<template>
  <div class="album-page">
    <div class="page-title">
      <h1>{{ t(album ? 'gallery' : 'achievements') }}</h1>
      <div class="counter">
        <strong>{{ checked.length }}</strong
        ><span>/ {{ total }}</span
        ><span class="meter"><span :style="{ width: (checked.length / total) * 100 + '%' }" /></span>
      </div>
    </div>
    <div class="catalog-filters">
      <div class="album-search-fields" id="album-search-fields" v-show="!mobile || filtersOpen">
        <label class="paper-search">
          <Glyph name="search" :size="16" />
          <input
            v-if="album"
            v-model="view.galleryQuery"
            :aria-label="t('searchGallery')"
            :placeholder="t('searchGallery')"
          />
          <input
            v-else
            v-model="view.awardQuery"
            :aria-label="t('searchBadges')"
            :placeholder="t('searchBadges')"
          />
          <button
            v-if="query"
            :title="t('clear')"
            @click="album ? (view.galleryQuery = '') : (view.awardQuery = '')"
          >
            <Glyph name="close" :size="15" />
          </button>
        </label>
        <select v-if="album" v-model="view.gallery" :aria-label="t('chapter')">
          <option :value="ALL">{{ t('chapterAll') }}</option>
          <option v-for="g in visibleGroups" :key="g.key" :value="g.key">{{ bi(g.title) }}</option>
        </select>
        <select v-else v-model="view.badges" :aria-label="t('chapter')">
          <option :value="ALL">{{ t('chapterAll') }}</option>
          <option v-for="g in visibleGroups" :key="g.key" :value="g.key">{{ bi(g.title) }}</option>
        </select>
      </div>
      <div class="segmented">
        <button
          v-for="f in filters"
          :key="f"
          :aria-pressed="filter === f"
          :data-filter="f"
          @click="chooseFilter(f)"
        >
          {{ t(f) }}
        </button>
      </div>
      <button
        v-if="mobile"
        type="button"
        class="tool album-filter-toggle"
        :aria-label="bi(albumLabels.filters)"
        :title="bi(albumLabels.filters)"
        aria-controls="album-search-fields"
        :aria-expanded="filtersOpen"
        :class="{ 'has-query': query || name !== ALL }"
        @click="filtersOpen = !filtersOpen"
      >
        <Glyph :name="filtersOpen ? 'up' : 'search'" :size="18" />
      </button>
    </div>
    <div class="album-hint">
      <span class="album-source"
        ><span v-if="album" class="album-source-note">{{ t('baseGallery') }}</span>
        <button v-if="album" class="small-link" data-art-source @click="openModal('art')">
          <Glyph name="gallery" :size="15" />{{ t(quality) }}
        </button>
      </span>
      <span role="status">{{ t('results') }} · {{ resultIds.length }}</span>
    </div>
    <div v-if="!sections.length" class="empty">
      <p>{{ t('noItems') }}</p>
      <button class="small-link" @click="clear">{{ t('clearFilter') }}</button>
    </div>
    <section v-for="s in sections" :key="s.chapter.key" class="chapter-block">
      <header class="section-title">
        <img v-if="reading.mode === 'full'" :src="logo(s.chapter.key)" alt="" loading="lazy" />
        <div class="album-chapter-name">
          <h2>{{ bi(s.chapter.title) }}</h2>
          <p>{{ other(s.chapter.title) }}</p>
        </div>
        <div class="section-count">{{ uiText(s.found, s.count) }}</div>
        <ToolButton icon="map" :label="t('jump')" @click="showGroup(s.chapter.key, 'map')" />
        <ToolButton icon="guide" :label="t('guide')" @click="showGroup(s.chapter.key, 'guide')" />
      </header>
      <div v-if="album" class="gallery-grid" :style="{ '--album-columns': COLUMNS }" @wheel.passive="hide">
        <figure
          v-for="m in s.cells"
          :key="m.id"
          :style="gridPosition(m)"
          :class="['memory-tile', { collected: hasProgress('images', m.id) }]"
        >
          <button
            :data-memory="m.id"
            :aria-label="
              bi(s.chapter.title) +
              ' ' +
              m.pos +
              (albumEntryReadable('memory', m.id) ? ' ' + bi(m.hint) : '')
            "
            @click="show(m.id)"
            @pointerenter="peek($event, m.id)"
            @pointerleave="hide"
          >
            <img
              v-if="albumEntryReadable('memory', m.id)"
              :src="galleryImage(m.id, true)"
              loading="lazy"
              decoding="async"
              :alt="bi(m.hint)"
            />
            <span v-else class="album-cover" aria-hidden="true"><Glyph name="lock" /></span>
            <span class="slot-number">{{ m.pos }}</span>
          </button>
          <CheckMark kind="images" :id="m.id" :label="bi(s.chapter.title) + ' ' + m.pos"
            ><span class="small-pos">{{ m.pos }}</span></CheckMark
          >
        </figure>
      </div>
      <div v-else class="award-list">
        <div
          v-for="a in s.badges"
          :key="a.id"
          class="award-row"
          :class="{ collected: hasProgress('badges', a.id) }"
        >
          <CheckMark kind="badges" :label="bi(a.title)" :id="a.id" />
          <button :data-award="a.id" @click="show(a.id)">
            <span class="award-name"
              ><strong>{{ bi(a.title) }}</strong
              ><small>{{ other(a.title) }}</small></span
            >
            <span class="award-task">{{
              albumEntryReadable('achievement', a.id) ? bi(a.goal) : bi(albumLabels.hint)
            }}</span
            ><Glyph name="right" :size="17" />
          </button>
        </div>
      </div>
    </section>
    <div
      v-if="pop && albumEntryReadable('memory', pop.id)"
      class="pop-thumb"
      :style="{ left: pop.x + 'px', top: pop.y + 'px' }"
    >
      <img :src="galleryImage(pop.id)" alt="" />
      <small>{{ localName(chapterKey(pop.id)) }} · {{ cell(pop.id).pos }}</small>
      <p>{{ bi(cell(pop.id).hint) }}</p>
    </div>
  </div>
</template>
