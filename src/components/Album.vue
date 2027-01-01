<script setup lang="ts">
import { computed, nextTick, ref, watch, onUnmounted } from 'vue'
import type { ComputedRef, Ref, WritableComputedRef } from 'vue'
import { ALL, chapterKey, cell, COLUMNS } from '../domain/catalog.ts'
import { albumChapterItems, albumScopeCounts } from '../domain/album.ts'
import { logo, galleryImage, quality } from '../media.ts'
import type { Chapter, Memory, Achievement } from '../domain/catalog.ts'
import { textMatches } from '../domain/navigation.ts'
import { albumEntryReadable, collectionMatches, previewAlbumEntry } from '../album.ts'
import { openCollectionProgress } from '../collection-progress.ts'
import { albumLabels } from '../i18n/album.ts'
import { catalogCounts, catalogLabels } from '../i18n/catalog.ts'
import { collectionRows, storageStatus } from '../progress-store.ts'
import { reading } from '../reading.ts'
import {
  view,
  prefs,
  t,
  bi,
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
import { captureSource, focusSource } from '../list-return.ts'
import { activatesRow } from '../row-action.ts'
import type { ListSource } from '../list-return.ts'
import Glyph from './Glyph.vue'
import ToolButton from './ToolButton.vue'
import CheckMark from './CheckMark.vue'
import AlbumChecklist from './AlbumChecklist.vue'
import AchievementIcon from './AchievementIcon.vue'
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
const root: Ref<HTMLElement | null> = ref(null)
const chapterControl: Ref<HTMLSelectElement | null> = ref(null)
const searchControl: Ref<HTMLInputElement | null> = ref(null)
const IMPORT_DISMISSED_KEY: string = 'princess-guide.gallery-import-dismissed'
const album: ComputedRef<boolean> = computed((): boolean => view.page === 'gallery')
const category: ComputedRef<'images' | 'badges'> = computed((): 'images' | 'badges' =>
  album.value ? 'images' : 'badges',
)
const changes: ComputedRef<CollectionChange[]> = computed((): CollectionChange[] =>
  ui.changes.filter(
    (change: CollectionChange): boolean => change.kind !== 'vessels' && !change.reminderDismissed,
  ),
)
const primaryChange: ComputedRef<CollectionChange | undefined> = computed(
  (): CollectionChange | undefined =>
    changes.value.find((item: CollectionChange): boolean => item.kind === category.value) ??
    changes.value[0],
)
async function dismissReminders(): Promise<void> {
  const origin: CollectionChange | undefined = primaryChange.value
  const container: HTMLElement | null | undefined = root.value?.closest('.paper-scroll')
  const source: ListSource | undefined =
    origin && container ? captureSource(view, container, origin.id, visibleIds.value) : undefined
  for (const change of changes.value) change.reminderDismissed = true
  await nextTick()
  if (!source || !container || source.page !== view.page) return
  const mark: HTMLElement | null | undefined = root.value?.querySelector(
    `[data-mark="${CSS.escape(source.id)}"]:enabled`,
  )
  if (mark?.getClientRects().length) {
    mark.focus()
    return
  }
  if (checklistVisible.value && view.checklist === 'endings') {
    const result: HTMLElement | null | undefined =
      root.value?.querySelector('[data-checklist-empty]') ??
      root.value?.querySelector('[data-checklist-result]')
    result?.focus()
    return
  }
  focusSource(container, source)
}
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
function skippedImport(): boolean {
  try {
    return sessionStorage.getItem(IMPORT_DISMISSED_KEY) !== null
  } catch {
    return false
  }
}
const importDismissed: Ref<boolean> = ref(skippedImport())
const offerImport: ComputedRef<boolean> = computed(
  (): boolean =>
    album.value &&
    reading.mode === 'collect' &&
    !checklistVisible.value &&
    storageStatus.value !== 'loading' &&
    !importDismissed.value &&
    !collectionRows.value.images.revision,
)
async function dismissImport(): Promise<void> {
  importDismissed.value = true
  try {
    sessionStorage.setItem(IMPORT_DISMISSED_KEY, 'dismissed')
  } catch {
    // 本页仍可收起导入入口。
  }
  await nextTick()
  chapterControl.value?.focus()
}
const name: ComputedRef<string> = computed((): string => (album.value ? view.gallery : view.badges))
const chapterSelect: WritableComputedRef<string> = computed({
  get: (): string => name.value,
  set: (key: string): void => {
    if (album.value) view.gallery = key
    else view.badges = key
  },
})
const filter: ComputedRef<Filter> = computed(
  (): Filter => (album.value ? view.memoryFilter : view.awardFilter),
)
const queryInput: WritableComputedRef<string> = computed({
  get: (): string => (album.value ? view.galleryQuery : view.awardQuery),
  set: (value: string): void => {
    if (album.value) view.galleryQuery = value
    else view.awardQuery = value
  },
})
const query: ComputedRef<string> = computed((): string => queryInput.value.trim())
const visibleIds: ComputedRef<string[]> = computed((): string[] =>
  visibleGroups.value.flatMap((group: Chapter): string[] => {
    const { cells, badges }: ReturnType<typeof albumChapterItems> = albumChapterItems(group, prefs.level)
    return (album.value ? cells : badges).map((entry: Memory | Achievement): string => entry.id)
  }),
)
const counts: ComputedRef<ReturnType<typeof albumScopeCounts>> = computed(
  (): ReturnType<typeof albumScopeCounts> => albumScopeCounts(prefs.level, progress.value),
)
const total: ComputedRef<number> = computed((): number => visibleIds.value.length)
const checked: ComputedRef<string[]> = computed((): string[] => {
  const items: string[] = album.value ? progress.value.images : progress.value.badges
  return visibleIds.value.filter((id: string): boolean => items.includes(id))
})
const pop: Ref<Hover | null> = ref(null)
const filtersOpen: Ref<boolean> = ref(!!query.value)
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
    const { cells, badges }: ReturnType<typeof albumChapterItems> = albumChapterItems(g, prefs.level)
    const count: ReturnType<typeof albumScopeCounts>['total'] = counts.value.chapters.get(g.key)!
    const tally: typeof count.memories = album.value ? count.memories : count.achievements
    const list: Section = {
      chapter: g,
      cells: album.value ? cells.filter((m: Memory): boolean => matchCell(m, g)) : [],
      badges: album.value ? [] : badges.filter((a: Achievement): boolean => matchBadge(a, g)),
      count: tally.total,
      found: tally.confirmed,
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
const resultCount: ComputedRef<string> = computed((): string => {
  const count: string = String(resultIds.value.length)
  if (query.value) return t('results') + ' · ' + count
  const labels: (typeof catalogCounts)[typeof category.value] = catalogCounts[category.value]
  if (filter.value !== 'displayAll') return bi(labels[filter.value]).replace('{count}', count)
  return bi(name.value === ALL ? labels.all : labels.chapter).replace('{count}', count)
})
const resultCountVisible: ComputedRef<boolean> = computed(
  (): boolean => sections.value.length > 0 && (filter.value !== 'displayAll' || !!query.value),
)
const showSource: ComputedRef<boolean> = computed((): boolean => album.value && sections.value.length > 0)
const scopeTotal: ComputedRef<number> = computed((): number => {
  if (name.value === ALL) return total.value
  const count: ReturnType<typeof albumScopeCounts>['total'] | undefined = counts.value.chapters.get(
    name.value,
  )
  return (album.value ? count?.memories.total : count?.achievements.total) ?? 0
})
const emptyMessage: ComputedRef<string> = computed((): string => {
  if (query.value) return bi(catalogLabels.emptySearch)
  if (!scopeTotal.value) return bi(catalogLabels.emptyScope)
  if (filter.value === 'available') return bi(catalogLabels.emptyCollected)
  return bi(albumLabels.missingInScopeDone)
})
function jumpChapter(event: Event): void {
  const select: HTMLSelectElement = event.currentTarget as HTMLSelectElement
  const heading: HTMLElement | null | undefined = root.value?.querySelector(
    `[data-album-section="${CSS.escape(select.value)}"]`,
  )
  select.value = ''
  heading?.focus({ preventScroll: true })
  heading?.closest('.chapter-block')?.scrollIntoView({ block: 'start' })
}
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
async function clearSearch(): Promise<void> {
  queryInput.value = ''
  filtersOpen.value = true
  await nextTick()
  searchControl.value?.focus()
}
async function showAllItems(): Promise<void> {
  chooseFilter('displayAll')
  await nextTick()
  root.value?.querySelector<HTMLButtonElement>('[data-filter="displayAll"]')?.focus()
}
async function showAllChapters(): Promise<void> {
  chapterSelect.value = ALL
  await nextTick()
  chapterControl.value?.focus()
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
watch([album, query], ([current, text]: [boolean, string], [previous]: [boolean, string]): void => {
  if (current !== previous || text) filtersOpen.value = !!text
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
  <div ref="root" class="album-page">
    <div class="page-title">
      <h1>{{ t(album ? 'gallery' : 'achievements') }}</h1>
      <button
        type="button"
        class="counter"
        aria-haspopup="dialog"
        :aria-label="t('progress') + ' · ' + t(category) + ' · ' + uiText(checked.length, total)"
        @click="openCollectionProgress(category)"
      >
        <strong>{{ checked.length }}</strong
        ><span>/ {{ total }}</span
        ><span class="meter"
          ><span :style="{ width: (total ? (checked.length / total) * 100 : 0) + '%' }"
        /></span>
        <Glyph name="right" :size="16" />
      </button>
    </div>
    <AlbumChecklist v-if="checklistVisible" />
    <div v-if="primaryChange" class="album-undo">
      <button type="button" class="small-link" data-album-undo @click="undoMark(primaryChange)">
        <Glyph name="undo" :size="16" />{{ changeLabel(primaryChange) }}
      </button>
      <ToolButton :label="t('closeUndo')" icon="close" @click="dismissReminders" />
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
        <div class="album-chapter-controls">
          <label class="album-chapter-picker">
            <span>{{ t('chapter') }}</span>
            <select
              ref="chapterControl"
              v-model="chapterSelect"
              :aria-label="t('chapter')"
              data-album-chapter
            >
              <option :value="ALL">{{ t('chapterAll') }}</option>
              <option v-for="g in visibleGroups" :key="g.key" :value="g.key">{{ bi(g.title) }}</option>
            </select>
          </label>
          <select
            v-if="name === ALL"
            class="album-jump"
            :aria-label="bi(catalogLabels.jumpChapter)"
            :disabled="!sections.length"
            @change="jumpChapter"
          >
            <option value="" selected disabled>{{ bi(catalogLabels.jumpChapter) }}</option>
            <option v-for="s in sections" :key="s.chapter.key" :value="s.chapter.key">
              {{ bi(s.chapter.title) }}
            </option>
          </select>
        </div>
        <div class="segmented">
          <button
            v-for="f in filters"
            :key="f"
            type="button"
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
          aria-controls="album-search-fields"
          :aria-expanded="filtersOpen"
          :class="{ 'has-query': query }"
          @click="filtersOpen = !filtersOpen"
        >
          <Glyph :name="filtersOpen ? 'up' : 'search'" :size="18" />
          <span>{{ bi(catalogLabels.search) }}</span>
        </button>
        <div class="paper-search" id="album-search-fields" v-show="!mobile || filtersOpen">
          <Glyph name="search" :size="16" />
          <input
            ref="searchControl"
            v-model="queryInput"
            :aria-label="t(album ? 'searchGallery' : 'searchBadges')"
            :placeholder="t(album ? 'searchGallery' : 'searchBadges')"
          />
          <button
            v-if="query"
            type="button"
            :aria-label="t('clear')"
            :title="t('clear')"
            @click="clearSearch"
          >
            <Glyph name="close" :size="15" />
          </button>
        </div>
      </div>
      <div v-if="offerImport" class="album-import">
        <button type="button" class="small-link" aria-haspopup="dialog" @click="openModal('progress')">
          <Glyph name="upload" :size="16" />{{ bi(catalogLabels.importGallery) }}
        </button>
        <button type="button" class="small-link" @click="dismissImport">
          {{ bi(catalogLabels.later) }}
        </button>
      </div>
      <div class="album-hint" :class="{ 'album-hint-announcement': !showSource && !resultCountVisible }">
        <div v-if="showSource" class="album-source">
          <span class="album-source-note">{{ t('baseGallery') }}</span>
          <button type="button" class="small-link" data-art-source @click="openModal('art')">
            <Glyph name="gallery" :size="15" />{{ t(quality) }}
          </button>
          <details class="album-slot-info">
            <summary class="small-link">
              <Glyph name="info" :size="15" />{{ bi(catalogLabels.slotNumbering) }}
            </summary>
            <p>{{ t('baseGallery') }}</p>
          </details>
        </div>
        <span role="status" data-album-count :class="{ 'album-count-announcement': !resultCountVisible }">
          {{ resultCount }}
        </span>
      </div>
      <div v-if="!sections.length" class="empty album-empty">
        <p data-list-empty tabindex="-1">{{ emptyMessage }}</p>
        <button v-if="query" type="button" class="action" @click="clearSearch">
          {{ bi(catalogLabels.clearSearch) }}
        </button>
        <button
          v-else-if="scopeTotal && filter !== 'displayAll'"
          type="button"
          class="action"
          @click="showAllItems"
        >
          {{ bi(catalogLabels.showAllItems) }}
        </button>
        <button v-else-if="name !== ALL" type="button" class="action" @click="showAllChapters">
          {{ t('chapterAll') }}
        </button>
      </div>
      <section v-for="s in sections" :key="s.chapter.key" class="chapter-block">
        <header class="section-title">
          <img v-if="reading.mode === 'full'" :src="logo(s.chapter.key)" alt="" loading="lazy" />
          <h2 class="album-chapter-name" :data-album-section="s.chapter.key" tabindex="-1">
            {{ bi(s.chapter.title) }}
          </h2>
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
            <button
              class="award-open selectable-row"
              type="button"
              :data-award="a.id"
              @click="activatesRow($event) && show(a.id)"
            >
              <AchievementIcon :id="a.id" size="list" />
              <span class="award-name"
                ><strong>{{ bi(a.title) }}</strong></span
              >
              <span class="award-task">{{
                albumEntryReadable('achievement', a.id) ? bi(a.goal) : bi(albumLabels.hint)
              }}</span
              ><Glyph class="award-arrow" name="right" :size="17" />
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
