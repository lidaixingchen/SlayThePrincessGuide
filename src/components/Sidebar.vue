<script setup lang="ts">
import { computed, ref, watch, nextTick } from 'vue'
import type { ComputedRef, Ref } from 'vue'
import { atTier, chapterTier, variants, ALL } from '../domain/catalog.ts'
import type { Chapter, Tier } from '../domain/catalog.ts'
import { searchGuide } from '../domain/search.ts'
import { fromGroup } from '../domain/navigation.ts'
import type { Hit } from '../domain/navigation.ts'
import { searchText } from '../i18n/search.ts'
import { readablePoint } from '../map/access.ts'
import {
  mobile,
  ui,
  t,
  bi,
  prefs,
  view,
  localName,
  showGroup,
  visibleGroups,
  partLabels,
  tiers,
  fromHit,
  openModal,
  groupMatches,
  home,
  browseAll,
  dismiss,
  tally,
  revealedCells,
  inspect,
  currentTrail,
} from '../state.ts'
import Glyph from './Glyph.vue'
import { pictures } from '../media.ts'
import ToolButton from './ToolButton.vue'
const query: Ref<HTMLInputElement | null> = ref(null)
const searching: ComputedRef<boolean> = computed((): boolean => !!ui.search.trim())
const list: ComputedRef<Hit[]> = computed((): Hit[] =>
  searchGuide(ui.search, {
    level: prefs.level,
    mode: prefs.reading.mode,
    key: view.key,
    origin: view.origin,
    route: currentTrail.value,
    readablePoint,
  }),
)
const picked: Ref<number> = ref(0)
const open: Ref<Tier[]> = ref([1, 2, 3, 4])
const index: Ref<HTMLElement | null> = ref(null)
const showAll: ComputedRef<boolean> = computed((): boolean =>
  ['gallery', 'achievements'].includes(view.page),
)
const active: ComputedRef<string> = computed((): string =>
  view.page === 'gallery' ? view.gallery : view.page === 'achievements' ? view.badges : view.key,
)
const sections = (id: Tier): Chapter[] =>
  visibleGroups.value.filter((c: Chapter): boolean => chapterTier(c.key) === id)
const openTiers: ComputedRef<Tier[]> = computed((): Tier[] =>
  tiers.filter((n: Tier): boolean => n <= prefs.level),
)
interface GalleryProgress {
  confirmed: number
  total: number
}
const galleryProgress: ComputedRef<GalleryProgress> = computed(
  (): GalleryProgress =>
    visibleGroups.value.reduce(
      (progress: GalleryProgress, group: Chapter): GalleryProgress => ({
        confirmed: progress.confirmed + tally(group),
        total: progress.total + revealedCells(group).length,
      }),
      { confirmed: 0, total: 0 },
    ),
)

function sourceFor(row: Hit): string {
  const origin: string | undefined = row.origin
  return origin && variants[row.key]!.length > 1 && atTier(origin, prefs.level)
    ? `${t('sourceRoute')} ${localName(origin)}`
    : ''
}
function openHit(hit: Hit): void {
  if (hit.point === undefined) fromHit(hit)
  else inspect(hit.point, { origin: hit.origin })
}
function openChapter(key: string): void {
  if (view.page === 'map' && view.track) inspect(fromGroup(key, key === view.key ? view.origin : ''))
  else showGroup(key)
}
function toggle(i: Tier): void {
  open.value = open.value.includes(i)
    ? open.value.filter((v: Tier): boolean => i !== v)
    : [...open.value, i]
}
function select(delta: number): void {
  if (!list.value.length) return
  picked.value = (picked.value + delta + list.value.length) % list.value.length
  const box: HTMLElement | null = index.value
  const el: HTMLElement | undefined = box?.querySelectorAll<HTMLElement>('.match')[picked.value]
  if (box && el) {
    const bounds: DOMRect = el.getBoundingClientRect()
    const outside: DOMRect = box.getBoundingClientRect()
    if (bounds.bottom > outside.bottom) box.scrollTop += bounds.bottom - outside.bottom
    if (bounds.top < outside.top) box.scrollTop -= outside.top - bounds.top
  }
}
function go(): void {
  const hit: Hit | undefined = list.value[picked.value]
  if (hit) openHit(hit)
}
function leaveSearch(): void {
  ui.search = ''
  query.value?.blur()
}
function showSpoilers(): void {
  ui.popover = true
  ui.menu = false
}
function focusField(): void {
  query.value?.focus()
  query.value?.select()
}
function align(): void {
  const box: HTMLElement | null = index.value
  const row: HTMLElement | null | undefined = box?.querySelector('.chapter-link.active')
  if (!row || !box) return
  const bound: DOMRect = box.getBoundingClientRect()
  const rect: DOMRect = row.getBoundingClientRect()
  if (rect.top < bound.top || rect.bottom > bound.bottom)
    box.scrollTop += rect.top - bound.top - (box.clientHeight - rect.height) / 2
}
watch(list, (): void => {
  picked.value = 0
  if (index.value) index.value.scrollTop = 0
  if (!searching.value) void nextTick(align)
})
watch(
  active,
  (): void => {
    if (active.value !== ALL && !open.value.includes(chapterTier(active.value)))
      open.value.push(chapterTier(active.value))
    void nextTick(align)
  },
  { immediate: true },
)
defineExpose({ focusField })
</script>
<template>
  <aside
    class="sidebar"
    :class="{ expanded: ui.menu }"
    :aria-label="t('directory')"
    :inert="(mobile && !ui.menu) || (!mobile && ui.collapsed)"
  >
    <div class="identity">
      <button class="image-brand" @click="home" :aria-label="t('reset')">
        <span class="princess" aria-hidden="true"></span>
        <span class="wordmark">{{ t('title') }}</span>
        <span class="wordmark-sub">{{ t('subtitle') }}</span>
      </button>
      <ToolButton v-if="mobile" :label="t('close')" icon="close" @click="dismiss" />
    </div>
    <div class="search-shell">
      <label class="search-field">
        <Glyph name="search" :size="17" />
        <input
          ref="query"
          v-model="ui.search"
          :placeholder="prefs.reading.mode === 'full' ? bi(searchText.guide) : t('search')"
          :aria-label="t('openSearch')"
          :title="prefs.reading.mode === 'full' ? bi(searchText.guideTip) : t('searchTip')"
          autocomplete="off"
          spellcheck="false"
          @keydown.down.prevent="select(1)"
          @keydown.up.prevent="select(-1)"
          @keydown.enter.prevent="go"
          @keydown.esc.stop="leaveSearch"
        />
        <button v-if="searching" :aria-label="t('clear')" @click.prevent="ui.search = ''">
          <Glyph name="close" :size="16" />
        </button>
        <kbd v-else>/</kbd>
      </label>
    </div>
    <nav ref="index" class="catalog">
      <template v-if="searching">
        <p class="sidebar-heading">
          {{ t('results') }} <small>{{ list.length }}</small>
        </p>
        <p v-if="!list.length" class="small-copy">{{ t('noMatches') }}</p>
        <button
          v-for="(row, i) in list"
          :key="row.kind + row.id"
          class="match"
          :class="{ selected: i === picked }"
          :data-search-kind="row.kind"
          :data-search-point="row.point"
          @click="openHit(row)"
          @pointermove="picked = i"
        >
          <small>
            {{ t(row.kind) }}{{ row.kind === 'chapter' ? '' : ' · ' + localName(row.key) }}
            {{ sourceFor(row) ? ' · ' + sourceFor(row) : '' }}
          </small>
          <span>{{ bi(row.label) }}</span>
          <small v-if="row.sub">{{ bi(row.sub) }}</small>
        </button>
      </template>
      <template v-else>
        <button v-if="showAll" class="chapter-link" :class="{ active: active === ALL }" @click="browseAll">
          <Glyph name="gallery" :size="15" />{{ t('chapterAll') }}
        </button>
        <section v-for="id in openTiers" :key="id">
          <button class="sidebar-heading" :aria-expanded="open.includes(id)" @click="toggle(id)">
            <span>{{ t(partLabels[id]) }}</span
            ><i></i><Glyph :name="open.includes(id) ? 'down' : 'right'" :size="14" />
          </button>
          <div v-if="open.includes(id)">
            <button
              v-for="g in sections(id)"
              :key="g.key"
              class="chapter-link"
              :class="{ active: groupMatches(g.key) }"
              :data-chapter="g.key"
              :aria-current="groupMatches(g.key) ? 'location' : undefined"
              @click="openChapter(g.key)"
            >
              <Glyph :name="groupMatches(g.key) ? 'star' : 'diamond'" :size="14" />
              <span>{{ bi(g.title) }}</span>
              <small v-if="view.page === 'gallery'">{{ tally(g) }} / {{ revealedCells(g).length }}</small>
              <Glyph v-else-if="groupMatches(g.key)" name="right" :size="14" />
            </button>
          </div>
        </section>
        <button v-if="prefs.level < 4" class="hidden-groups" @click="showSpoilers">
          <Glyph name="lock" :size="15" />{{ t('protected') }}
        </button>
      </template>
    </nav>
    <div class="side-bottom">
      <button class="progress-launch" @click="openModal('progress')">
        <span><Glyph name="archive" :size="16" />{{ t('progress') }}</span
        ><span>{{ galleryProgress.confirmed }} <em>/</em> {{ galleryProgress.total }}</span>
        <i><i :style="{ width: (galleryProgress.confirmed / galleryProgress.total) * 100 + '%' }" /></i>
      </button>
      <div class="side-links">
        <button :aria-label="t('archive')" :title="t('archive')" @click="openModal('progress')">
          <Glyph name="upload" :size="15" />{{ t('archiveShort') }}
        </button>
        <button data-artwork :aria-label="t('artTitle')" :title="t('artTitle')" @click="openModal('art')">
          <Glyph :name="pictures ? 'check' : 'gallery'" :size="15" />{{ t('artwork') }}
        </button>
        <button :aria-label="t('info')" @click="openModal('help')">
          <Glyph name="info" :size="15" />{{ t('aboutShort') }}
        </button>
      </div>
    </div>
  </aside>
</template>
