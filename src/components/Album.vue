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
  goalLabel,
  targetVisible,
  visibleGroups,
  openModal,
  progress,
  hasProgress,
  showGroup,
  uiText,
  mobile,
  ui,
  restoreScroll,
  undoMark,
} from '../state.ts'
import type { CollectionChange, Filter } from '../state.ts'
import type { ListSource } from '../list-return.ts'
import Glyph from './Glyph.vue'
import ToolButton from './ToolButton.vue'
import CheckMark from './CheckMark.vue'
import AlbumChecklist from './AlbumChecklist.vue'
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
const changes: ComputedRef<CollectionChange[]> = computed((): CollectionChange[] =>
  ui.changes.filter((change: CollectionChange): boolean => change.kind !== 'vessels'),
)
const primaryChange: ComputedRef<CollectionChange | undefined> = computed(
  (): CollectionChange | undefined =>
    changes.value.find(
      (item: CollectionChange): boolean => item.kind === (album.value ? 'images' : 'badges'),
    ) ?? changes.value[0],
)
function changeLabel(change: CollectionChange): string {
  const name: string = goalLabel({
    kind: change.kind === 'images' ? 'memory' : 'achievement',
    id: change.id,
  })
  return t('undo') + ' · ' + name + ' · ' + t(change.checked ? 'mark' : 'unmark')
}
const checklistVisible: ComputedRef<boolean> = computed(
  (): boolean => !!view.checklist && !!view.track && targetVisible(view.track),
)
const name: ComputedRef<string> = computed((): string => (album.value ? view.gallery : view.badges))
const filter: ComputedRef<Filter> = computed(
  (): Filter => (album.value ? view.memoryFilter : view.awardFilter),
)
const query: ComputedRef<string> = computed((): string =>
  (album.value ? view.galleryQuery : view.awardQuery).trim(),
)
const visibleIds: ComputedRef<string[]> = computed((): string[] =>
  album.value
    ? Array.from(memories.values())
        .filter((memory: Memory): boolean => visibleMemory(memory, prefs.level))
        .map((memory: Memory): string => memory.id)
    : Array.from(achievements.values())
        .filter((award: Achievement): boolean => visibleAward(award, prefs.level))
        .map((award: Achievement): string => award.id),
)
const total: ComputedRef<number> = computed((): number => visibleIds.value.length)
const checked: ComputedRef<string[]> = computed((): string[] => {
  const items: string[] = album.value ? progress.value.images : progress.value.badges
  return visibleIds.value.filter((id: string): boolean => items.includes(id))
})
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
  const details: readonly string[] = albumEntryReadable('memory', m.id) ? [...m.hint, ...m.goal] : []
  return (
    [...g.title, g.key].some((s: string): boolean => textMatches(s + m.pos, query.value)) ||
    textMatches([m.id, m.pos, ...details].join(' '), query.value)
  )
}
function matchBadge(a: Achievement, g: Chapter): boolean {
  if (!collectionMatches('achievement', a.id, filter.value)) return false
  if (!query.value) return true
  const details: readonly string[] = albumEntryReadable('achievement', a.id) ? [...a.hint, ...a.goal] : []
  return textMatches([a.id, ...g.title, ...a.title, ...details].join(' '), query.value)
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
const scopeComplete: ComputedRef<boolean> = computed((): boolean => {
  if (filter.value !== 'missing' || query.value || resultIds.value.length) return false
  const scoped: string[] = visibleIds.value.filter(
    (id: string): boolean =>
      name.value === ALL || (album.value ? chapterKey(id) : achievements.get(id)!.key) === name.value,
  )
  return scoped.length > 0 && scoped.every((id: string): boolean => checked.value.includes(id))
})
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
watch(
  (): ListSource | undefined => ui.list,
  (current: ListSource | undefined, previous: ListSource | undefined): void => {
    if (!current && previous?.page === view.page && !ui.modal) {
      view.scroll = previous.scroll
      restoreScroll(previous)
    }
  },
)
onUnmounted(hide)
</script>
<template>
  <div class="album-page">
    <div class="page-title">
      <h1>{{ t(album ? 'gallery' : 'achievements') }}</h1>
      <div class="counter">
        <strong>{{ checked.length }}</strong
        ><span>/ {{ total }}</span
        ><span class="meter"
          ><span :style="{ width: (total ? (checked.length / total) * 100 : 0) + '%' }"
        /></span>
      </div>
    </div>
    <AlbumChecklist v-if="checklistVisible" />
    <div v-if="primaryChange" class="album-undo">
      <button type="button" class="small-link" data-album-undo @click="undoMark(primaryChange)">
        <Glyph name="undo" :size="16" />{{ changeLabel(primaryChange) }}
      </button>
      <details v-if="changes.length > 1" class="fold">
        <summary>{{ bi(albumLabels.undo) }}（{{ changes.length }}）</summary>
        <button
          v-for="change in changes"
          :key="change.id"
          type="button"
          class="small-link"
          :data-undo-item="change.id"
          @click="undoMark(change)"
        >
          {{ changeLabel(change) }}
        </button>
      </details>
    </div>
    <template v-if="!(checklistVisible && view.checklist === 'endings')">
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
        <p>{{ scopeComplete ? bi(albumLabels.missingInScopeDone) : t('noItems') }}</p>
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
        <div
          v-if="album"
          class="gallery-grid"
          :style="{ '--album-columns': COLUMNS }"
          @wheel.passive="hide"
        >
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
    </template>
  </div>
</template>
