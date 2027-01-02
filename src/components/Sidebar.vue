<script setup lang="ts">
import { computed, ref, shallowRef, watch, nextTick, onMounted, onUnmounted } from 'vue'
import type { ComputedRef, Ref, ShallowRef, WritableComputedRef } from 'vue'
import { achievements, atTier, cell, chapterTier, variants, ALL } from '../domain/catalog.ts'
import type { Chapter, Tier } from '../domain/catalog.ts'
import { findChapters } from '../domain/chapter-search.ts'
import { albumScopeCounts } from '../domain/album.ts'
import type { AlbumCount, CollectionCount } from '../domain/album.ts'
import { genericMapHit, groupSearchHits, searchGuide, searchHitId } from '../domain/search.ts'
import type { ChapterResults, SearchEntry, SearchHit, SearchSection } from '../domain/search.ts'
import type { IndexedOption } from '../domain/option-search.ts'
import { captions, mapLinksFrom, vertices, visible } from '../domain/navigation.ts'
import type { MapLink } from '../domain/navigation.ts'
import { searchText } from '../i18n/search.ts'
import { readText } from '../i18n/reading.ts'
import { guideStartText } from '../i18n/guide-start.ts'
import { readablePoint } from '../map/access.ts'
import { chapterNavigation, directoryVisible } from '../chapter-navigation.ts'
import type { FollowingPosition } from '../chapter-navigation.ts'
import { followingGoal, guideContext, guideDirections } from '../guide-reading.ts'
import { hidePlannerReturn, plannerReminder } from '../chapter-notices.ts'
import { getSearchOptions } from '../sections.ts'
import { collapseFollowing, followingSession, followedStepNumber, walkNotes } from '../walk.ts'
import { walkContextKey } from '../domain/walk-progress.ts'
import type { WalkContext } from '../domain/walk-progress.ts'
import {
  bi,
  chapterTitle,
  currentTrail,
  dismiss,
  fromHit,
  goalLabel,
  home,
  inspect,
  localName,
  mobile,
  openModal,
  partLabels,
  prefs,
  progress,
  steps,
  stepsFor,
  t,
  tiers,
  ui,
  view,
  visibleGroups,
} from '../state.ts'
import type { Page } from '../state.ts'
import Glyph from './Glyph.vue'
import ToolButton from './ToolButton.vue'
import AchievementIcon from './AchievementIcon.vue'
import FollowConflict from './FollowConflict.vue'
import { pictures } from '../media.ts'

interface SearchRow {
  id: string
  hit: SearchHit
  group?: SearchEntry
  child?: boolean
  occurrence?: number
}
interface SearchBlock {
  section: SearchSection
  rows: SearchRow[]
}
interface SearchChapter {
  result: ChapterResults
  rows: SearchBlock[]
}
interface SearchPosition {
  query: string
  rowId: string
  top: number
  expanded: string[]
  historyId?: number
}
interface DirectoryPosition {
  open: Tier[]
  top: number
  key: string
}
interface PlanSection {
  id: string
  label: string
}

const query: Ref<HTMLInputElement | null> = ref(null)
const sidebar: Ref<HTMLElement | null> = ref(null)
const index: Ref<HTMLElement | null> = ref(null)
const picked: Ref<number> = ref(0)
const pickedResult: Ref<string | undefined> = ref()
const expandedResults: Ref<string[]> = ref([])
const previousSearch: Ref<SearchPosition | undefined> = ref()
const directory: Map<Page, DirectoryPosition> = new Map()
const options: ShallowRef<readonly IndexedOption[]> = shallowRef([])
const optionStatus: Ref<'idle' | 'loading' | 'ready' | 'error'> = ref('idle')
const chapterSearch: Ref<boolean> = ref(false)
const chapterQuery: Ref<string> = ref('')
const searchQuery: WritableComputedRef<string> = computed({
  get: (): string => (chapterSearch.value ? chapterQuery.value : ui.search),
  set: (value: string): void => {
    if (chapterSearch.value) chapterQuery.value = value
    else ui.search = value
  },
})
const searching: ComputedRef<boolean> = computed((): boolean => !chapterSearch.value && !!ui.search.trim())
const directorySearching: ComputedRef<boolean> = computed(
  (): boolean => chapterSearch.value || searching.value,
)
const matchingChapters: ComputedRef<Chapter[]> = computed((): Chapter[] =>
  findChapters(chapterQuery.value, visibleGroups.value),
)
const list: ComputedRef<SearchHit[]> = computed((): SearchHit[] =>
  searchGuide(ui.search, {
    level: prefs.level,
    mode: prefs.reading.mode,
    key: view.key,
    origin: view.origin,
    route: currentTrail.value,
    readablePoint,
    readableOption: chapterNavigation.readableOption,
    options: options.value,
  }),
)
const groups: ComputedRef<ChapterResults[]> = computed((): ChapterResults[] => groupSearchHits(list.value))
const searchChapters: ComputedRef<SearchChapter[]> = computed((): SearchChapter[] =>
  groups.value.map(
    (result: ChapterResults): SearchChapter => ({
      result,
      rows: result.sections.map(
        (section: SearchSection): SearchBlock => ({
          section,
          rows: section.entries.flatMap(entryRows),
        }),
      ),
    }),
  ),
)
const rows: ComputedRef<SearchRow[]> = computed((): SearchRow[] =>
  searchChapters.value.flatMap(({ result, rows }: SearchChapter): SearchRow[] => [
    ...(result.chapter ? [{ id: searchHitId(result.chapter), hit: result.chapter }] : []),
    ...rows.flatMap((block: SearchBlock): SearchRow[] => block.rows),
  ]),
)
const selectedResult: ComputedRef<string | undefined> = computed((): string | undefined =>
  rows.value.some((row: SearchRow): boolean => row.id === pickedResult.value)
    ? pickedResult.value
    : rows.value[0]?.id,
)
const canSearchOptions: ComputedRef<boolean> = computed(
  (): boolean =>
    prefs.reading.mode === 'full' || (prefs.reading.mode === 'first' && !!chapterNavigation.readableOption),
)
const pendingOptions: ComputedRef<boolean> = computed(
  (): boolean =>
    canSearchOptions.value && (optionStatus.value === 'idle' || optionStatus.value === 'loading'),
)
const showAll: ComputedRef<boolean> = computed(
  (): boolean => view.page === 'gallery' || view.page === 'achievements',
)
const active: ComputedRef<string> = computed((): string => {
  if (view.page === 'gallery') return view.gallery
  if (view.page === 'achievements') return view.badges
  if (view.page === 'guide' && view.guideStart) return ALL
  if (view.page === 'plan') return ALL
  return chapterNavigation.chapter?.() ?? view.key
})
const sections = (part: Tier): Chapter[] =>
  visibleGroups.value.filter((group: Chapter): boolean => chapterTier(group.key) === part)
const openTiers: ComputedRef<Tier[]> = computed((): Tier[] =>
  tiers.filter((part: Tier): boolean => part <= prefs.level),
)
function directoryPosition(current: Page): DirectoryPosition {
  const cached: DirectoryPosition | undefined = directory.get(current)
  if (cached) return cached
  const initial: Tier[] =
    active.value === ALL || chapterTier(active.value) <= 2 ? [1, 2] : [chapterTier(active.value)]
  const position: DirectoryPosition = { open: initial, top: 0, key: active.value }
  directory.set(current, position)
  return position
}
const open: Ref<Tier[]> = ref(directoryPosition(view.page).open)
const foldedChapter: ComputedRef<Tier | undefined> = computed((): Tier | undefined => {
  if (active.value === ALL) return
  const tier: Tier = chapterTier(active.value)
  if (!open.value.includes(tier)) return tier
})
const counts: ComputedRef<ReturnType<typeof albumScopeCounts>> = computed(
  (): ReturnType<typeof albumScopeCounts> => albumScopeCounts(prefs.level, progress.value),
)
const following: ComputedRef<FollowingPosition | undefined> = computed((): FollowingPosition | undefined =>
  directoryVisible() ? chapterNavigation.following?.() : undefined,
)
const followingTitle: ComputedRef<string> = computed((): string => {
  const position: FollowingPosition | undefined = following.value
  if (!position) return ''
  if (view.page === 'guide' && !view.guideStart && !view.checklist && followingGoal.value)
    return localName(position.key)
  const title: string = chapterTitle(position.key)
  return position.target ? `${position.target} · ${title}` : title
})
const planningSections: ShallowRef<PlanSection[]> = shallowRef([])
const planningSelection: Ref<string> = ref('')
const mobileTyping: Ref<boolean> = ref(false)
const keyboardHeight: Ref<number | undefined> = ref()
let drawerTrigger: HTMLElement | undefined
let drawerNavigation: boolean = false
let observer: MutationObserver | undefined
let restoreOnPreviewClose: boolean = false

async function loadOptions(): Promise<void> {
  if (optionStatus.value === 'loading' || optionStatus.value === 'ready') return
  optionStatus.value = 'loading'
  try {
    options.value = await getSearchOptions()
    optionStatus.value = 'ready'
  } catch {
    optionStatus.value = 'error'
  }
}
function sourceFor(hit: SearchHit): string {
  const origin: string | undefined =
    hit.origin ||
    (hit.sub && hit.kind === 'memory'
      ? cell(hit.id).origin
      : hit.sub && hit.kind === 'achievement'
        ? achievements.get(hit.id)?.origin
        : undefined)
  const key: string = hit.kind === 'memory' ? cell(hit.id).target : hit.key
  return origin &&
    atTier(origin, prefs.level) &&
    (hit.kind === 'option' ? origin !== key : variants[key]!.length > 1)
    ? t('sourceRoute') + ' ' + localName(origin)
    : ''
}
function optionTarget(hit: SearchHit): string {
  if (hit.kind !== 'option') return ''
  const { kind, id, origin }: IndexedOption['destination'] = hit.destination
  const target: string = kind === 'memory' || kind === 'achievement' ? goalLabel({ kind, id }) : ''
  const chapter: string = kind === 'route' && id !== hit.key ? localName(id) : ''
  const entry: string =
    origin && origin !== hit.origin && atTier(origin, prefs.level)
      ? t('sourceRoute') + ' ' + localName(origin)
      : ''
  return [target, chapter, entry].filter(Boolean).join(' · ')
}
function description(row: SearchRow): string {
  const { hit, child }: SearchRow = row
  if (hit.kind === 'option') {
    const target: string = optionTarget(hit)
    return [child && !target ? '' : bi(hit.sub), hit.condition && bi(hit.condition), !child && target]
      .filter(Boolean)
      .join(' · ')
  }
  if (hit.kind === 'memory' && hit.sub && cell(hit.id).target !== hit.key)
    return [bi(hit.sub), bi(searchText.triggers) + ' · ' + localName(cell(hit.id).target)].join(' / ')
  if (hit.sub) return bi(hit.sub)
  if (!genericMapHit(hit) || hit.point === undefined) return ''
  const names: string[] = mapLinksFrom(hit.point).flatMap((link: MapLink): string[] => {
    if (!visible(link.destination, prefs.level) || !readablePoint(link.destination)) return []
    return [bi(captions[vertices[link.destination]!.n]!)]
  })
  return [...new Set(names)].join(' / ')
}
function resultName(row: SearchRow): string {
  const { hit }: SearchRow = row
  if (hit.kind === 'memory') return cell(hit.id).pos
  if (row.child && hit.kind === 'option') return optionTarget(hit) || bi(hit.sub)
  return bi(hit.label)
}
function collected(hit: SearchHit): string {
  if (hit.kind === 'achievement') return t(progress.value.badges.includes(hit.id) ? 'marked' : 'unmarked')
  return ''
}
function entryRows(entry: SearchEntry): SearchRow[] {
  if (entry.hits.length === 1) return [{ id: searchHitId(entry.first), hit: entry.first }]
  const heading: SearchRow = { id: entry.id, hit: entry.first, group: entry }
  if (!expandedResults.value.includes(entry.id)) return [heading]
  const children: SearchRow[] = entry.hits.map(
    (hit: SearchHit): SearchRow => ({
      id: searchHitId(hit),
      hit,
      child: true,
    }),
  )
  const occurrences: Map<string, SearchRow[]> = new Map()
  for (const row of children) {
    const context: string = JSON.stringify([resultName(row), sourceFor(row.hit), description(row)])
    const identical: SearchRow[] = occurrences.get(context) ?? []
    identical.push(row)
    occurrences.set(context, identical)
  }
  for (const identical of occurrences.values()) {
    if (identical.length > 1)
      identical.forEach((row: SearchRow, number: number): void => {
        row.occurrence = number + 1
      })
  }
  return [heading, ...children]
}
function chapterCount(key: string): CollectionCount | undefined {
  const count: AlbumCount | undefined = counts.value.chapters.get(key)
  return view.page === 'gallery' ? count?.memories : count?.achievements
}
function chapterStep(key: string): number | undefined {
  if (view.page !== 'guide') return
  const current: WalkContext = guideContext.value
  if (current.track && active.value === key)
    return followingGoal.value ? followedStepNumber(current, steps.value) : undefined
  const readingChapter: boolean = !current.track && current.key === key
  if (!readingChapter && variants[key]!.length > 1) return
  const context: WalkContext = readingChapter
    ? current
    : { key, origin: variants[key]![0]!.origin, track: null }
  if (!walkNotes.value[walkContextKey(context)]) return
  return followedStepNumber(context, stepsFor(context))
}
function formatStep(step: number): string {
  return bi(searchText.step).replace('{step}', String(step))
}
function focusHeading(): void {
  const heading: HTMLElement | null = document.querySelector(
    '.workspace :is(h1, .map-inspector h2, .inspector h2)',
  )
  if (heading) {
    heading.setAttribute('tabindex', '-1')
    heading.focus({ preventScroll: true })
  } else {
    document.querySelector<HTMLElement>('.map-board [tabindex="0"]')?.focus({ preventScroll: true })
  }
}
function finishDrawer(focus: () => void = focusHeading): void {
  if (!mobile.value) return
  drawerNavigation = true
  ui.menu = false
  void nextTick(focus)
}
function openChapter(key: string): void {
  drawerNavigation = true
  chapterNavigation.openChapter?.(key)
  leaveSearch(false)
  if (mobile.value) finishDrawer()
  else void nextTick(focusHeading)
}
function openGuideStart(): void {
  chapterNavigation.openGuideStart?.()
  leaveSearch(false)
  if (mobile.value) finishDrawer()
  else void nextTick(focusHeading)
}
function openHit(hit: SearchHit, rowId: string): void {
  drawerNavigation = true
  previousSearch.value = {
    query: ui.search,
    rowId,
    top: index.value?.scrollTop ?? 0,
    expanded: [...expandedResults.value],
    historyId: (history.state as { guide?: number } | null)?.guide,
  }
  if (hit.kind === 'chapter') chapterNavigation.openChapter?.(hit.key)
  else if (hit.kind === 'option') chapterNavigation.viewOption?.(hit)
  else if (hit.point !== undefined) inspect(hit.point, { origin: hit.origin })
  else fromHit(hit)
  const targetPage: Page = view.page
  const position: DirectoryPosition = directoryPosition(targetPage)
  if (active.value !== ALL) {
    const tier: Tier = chapterTier(active.value)
    if (!position.open.includes(tier)) position.open = [...position.open, tier]
  }
  leaveSearch(false)
  open.value = position.open
  restoreOnPreviewClose = ui.modal === 'preview'
  if (!ui.modal) {
    if (mobile.value) finishDrawer()
    else void nextTick(focusHeading)
  }
}
function selectResult(row: SearchRow): void {
  if (!row.group) {
    openHit(row.hit, row.id)
    return
  }
  const id: string = row.group.id
  expandedResults.value = expandedResults.value.includes(id)
    ? expandedResults.value.filter((entry: string): boolean => entry !== id)
    : [...expandedResults.value, id]
}
function toggle(part: Tier): void {
  open.value = open.value.includes(part)
    ? open.value.filter((item: Tier): boolean => item !== part)
    : [...open.value, part]
  directoryPosition(view.page).open = open.value
}
function rememberDirectoryScroll(): void {
  if (!directorySearching.value && index.value) directoryPosition(view.page).top = index.value.scrollTop
}
function align(element: HTMLElement | null | undefined, heading?: HTMLElement | null): void {
  const box: HTMLElement | null = index.value
  if (!box || !element) return
  const rect: DOMRect = element.getBoundingClientRect()
  const boundary: DOMRect = box.getBoundingClientRect()
  const top: number = heading?.getBoundingClientRect().top ?? rect.top
  if (
    heading &&
    rect.bottom - top <= boundary.height &&
    (top < boundary.top || rect.bottom > boundary.bottom)
  ) {
    box.scrollTop += Math.floor(top - boundary.top)
    return
  }
  if (rect.bottom > boundary.bottom) box.scrollTop += Math.ceil(rect.bottom - boundary.bottom)
  else if (rect.top < boundary.top) box.scrollTop -= Math.ceil(boundary.top - rect.top)
}
function currentDirectoryItem(): HTMLElement | null | undefined {
  return index.value?.querySelector('[aria-current="location"]')
}
function revealChapter(): void {
  if (!directoryVisible() || directorySearching.value) return
  const row: HTMLElement | null | undefined = currentDirectoryItem()
  const heading: HTMLElement | null | undefined =
    view.page === 'guide' ? row?.closest('section')?.querySelector('.sidebar-heading') : undefined
  align(row, heading)
}
function select(delta: number, focus: boolean = false): void {
  const chapterOnly: boolean = chapterSearch.value
  const selector: string = chapterOnly ? '[data-chapter-result]' : '[data-search-row]'
  const results: HTMLElement[] = Array.from(index.value?.querySelectorAll<HTMLElement>(selector) ?? [])
  if (!results.length) return
  const current: number = chapterOnly
    ? picked.value
    : rows.value.findIndex((row: SearchRow): boolean => row.id === selectedResult.value)
  const next: number = (current + delta + results.length) % results.length
  const row: HTMLElement | undefined = results[next]
  if (chapterOnly) picked.value = next
  else pickedResult.value = row?.dataset.searchRow
  align(row)
  if (focus) row?.focus({ preventScroll: true })
}
function go(): void {
  if (chapterSearch.value) {
    const chapter: Chapter | undefined = matchingChapters.value[picked.value]
    if (chapter) openChapter(chapter.key)
    return
  }
  const hit: SearchRow | undefined = rows.value.find(
    (row: SearchRow): boolean => row.id === selectedResult.value,
  )
  if (hit) selectResult(hit)
}
function leaveSearch(blur: boolean = true): void {
  if (chapterSearch.value) chapterSearch.value = false
  else ui.search = ''
  if (blur) query.value?.blur()
}
async function restoreSearch(): Promise<void> {
  const position: SearchPosition | undefined = previousSearch.value
  if (!position) return
  ui.search = position.query
  await nextTick()
  expandedResults.value = position.expanded
  pickedResult.value = position.rowId
  await nextTick()
  if (index.value) index.value.scrollTop = position.top
  const row: HTMLElement | undefined = resultControl(selectedResult.value)
  if (row) row.focus({ preventScroll: true })
  else focusField()
}
function resultControl(id: string | undefined): HTMLElement | undefined {
  return Array.from(index.value?.querySelectorAll<HTMLElement>('[data-search-row]') ?? []).find(
    (control: HTMLElement): boolean => control.dataset.searchRow === id,
  )
}
function pointAtResult(id: string): void {
  const focused: Element | null = document.activeElement
  if (!(focused instanceof HTMLElement) || !focused.dataset.searchRow) pickedResult.value = id
}
function restoreSearchHistory(event: PopStateEvent): void {
  const historyId: number | undefined = previousSearch.value?.historyId
  if (historyId === undefined || (event.state as { guide?: number } | null)?.guide !== historyId) return
  if (mobile.value) ui.menu = true
  void restoreSearch()
}
function showSpoilers(): void {
  ui.popover = true
  ui.menu = false
}
function focusField(): void {
  chapterSearch.value = false
  query.value?.focus()
  query.value?.select()
}
function focusChapters(): void {
  chapterSearch.value = true
  query.value?.focus()
  query.value?.select()
}
function leaveChapterSearch(): void {
  chapterSearch.value = false
  query.value?.focus()
}
function resizeKeyboard(): void {
  const viewport: VisualViewport | null = window.visualViewport
  mobileTyping.value =
    mobile.value &&
    document.activeElement === query.value &&
    !!viewport &&
    viewport.height < document.documentElement.clientHeight
  keyboardHeight.value = mobileTyping.value ? viewport?.height : undefined
}
function onEscape(event: KeyboardEvent): void {
  if (event.key !== 'Escape' || event.defaultPrevented || ui.modal || ui.popover) return
  if (chapterSearch.value) {
    event.preventDefault()
    event.stopPropagation()
    leaveChapterSearch()
  } else if (searching.value) {
    event.preventDefault()
    event.stopPropagation()
    leaveSearch()
  } else if (mobile.value && ui.menu) {
    event.preventDefault()
    event.stopPropagation()
    dismiss()
  }
}
function refreshPlanning(): void {
  if (view.page !== 'plan') {
    if (planningSections.value.length) planningSections.value = []
    return
  }
  const elements: NodeListOf<HTMLElement> = document.querySelectorAll('.workspace [data-plan-section][id]')
  const entries: PlanSection[] = Array.from(elements).map(
    (element: HTMLElement): PlanSection => ({
      id: element.id,
      label: element.dataset.planSection || element.textContent?.trim() || '',
    }),
  )
  if (JSON.stringify(entries) !== JSON.stringify(planningSections.value)) planningSections.value = entries
}
function openPlanSection(id: string): void {
  const section: HTMLElement | null = document.getElementById(id)
  if (!section) return
  planningSelection.value = id
  const focus = (): void => {
    section.scrollIntoView({ block: 'start' })
    section.setAttribute('tabindex', '-1')
    section.focus({ preventScroll: true })
  }
  if (mobile.value) finishDrawer(focus)
  else focus()
}
function backToPlan(): void {
  drawerNavigation = true
  chapterNavigation.returnPlan?.()
}
function backToFollowing(): void {
  drawerNavigation = true
  chapterNavigation.resume?.()
  finishDrawer()
}
function focusAfterNoticeDismiss(selector?: string): void {
  void nextTick((): void => {
    const control: HTMLElement | null | undefined = selector
      ? sidebar.value?.querySelector(selector)
      : undefined
    if (control) {
      control.focus({ preventScroll: true })
    } else if (mobile.value && ui.menu) {
      const fallback: HTMLElement | null | undefined =
        sidebar.value?.querySelector('[aria-current="location"]') ??
        sidebar.value?.querySelector('.identity > .tool')
      fallback?.focus({ preventScroll: true })
    } else focusHeading()
  })
}
function dismissFollowing(): void {
  collapseFollowing()
  focusAfterNoticeDismiss('[data-sidebar-return-following]')
}
function dismissPlanner(): void {
  hidePlannerReturn()
  focusAfterNoticeDismiss()
}
function dismissSearchReturn(): void {
  previousSearch.value = undefined
  focusAfterNoticeDismiss()
}
function returnHome(): void {
  if (view.page === 'guide') openGuideStart()
  else {
    home()
    finishDrawer()
  }
}

watch(
  directorySearching,
  (enabled: boolean): void => {
    const directoryState: DirectoryPosition = directoryPosition(view.page)
    if (enabled) {
      directoryState.top = index.value?.scrollTop ?? directoryState.top
    }
    void nextTick((): void => {
      if (index.value) index.value.scrollTop = enabled ? 0 : directoryState.top
    })
  },
  { flush: 'sync' },
)
watch([searching, canSearchOptions], ([enabled, optionsEnabled]: [boolean, boolean]): void => {
  if (enabled && optionsEnabled) void loadOptions()
})
watch([searchQuery, chapterSearch], (): void => {
  picked.value = 0
  pickedResult.value = undefined
  expandedResults.value = []
  if (directorySearching.value && index.value) index.value.scrollTop = 0
})
watch(rows, (): void => {
  const focused: Element | null = document.activeElement
  if (!searching.value || !(focused instanceof HTMLElement) || !focused.dataset.searchRow) return
  const id: string = focused.dataset.searchRow
  void nextTick((): void => {
    if (
      !searching.value ||
      (document.activeElement !== document.body && document.activeElement !== focused)
    )
      return
    const control: HTMLElement | null | undefined =
      resultControl(id) ?? resultControl(selectedResult.value) ?? query.value
    control?.focus({ preventScroll: true })
    if (control !== query.value) align(control)
  })
})
watch(
  (): Page => view.page,
  (current: Page): void => {
    chapterSearch.value = false
    const firstVisit: boolean = !directory.has(current)
    const position: DirectoryPosition = directoryPosition(current)
    open.value = position.open
    void nextTick((): void => {
      if (index.value && !directorySearching.value) index.value.scrollTop = position.top
      if (firstVisit && current === 'guide') revealChapter()
      refreshPlanning()
    })
  },
)
watch([active, (): Page => view.page], ([key, current]): void => {
  const position: DirectoryPosition = directoryPosition(current)
  if (position.key === key) return
  position.key = key
  if (key === ALL) return
  const part: Tier = chapterTier(key)
  if (!open.value.includes(part)) toggle(part)
  void nextTick(revealChapter)
})
watch(directoryVisible, (visible: boolean): void => {
  if (visible) void nextTick(revealChapter)
})
watch(
  (): boolean => mobile.value && ui.menu,
  (opened: boolean): void => {
    if (opened) {
      const focused: Element | null = document.activeElement
      drawerTrigger = focused instanceof HTMLElement && focused !== document.body ? focused : undefined
      drawerNavigation = false
      void nextTick((): void => {
        if (document.activeElement === query.value) return
        const control: HTMLElement | null | undefined =
          currentDirectoryItem() ?? index.value?.querySelector('.chapter-link')
        control?.focus({ preventScroll: true })
      })
    } else {
      chapterSearch.value = false
      if (!drawerNavigation && !ui.modal)
        void nextTick((): void => {
          const trigger: HTMLElement | null =
            drawerTrigger ?? document.querySelector<HTMLElement>('.mobile-brand .tool')
          trigger?.focus()
        })
    }
  },
  { flush: 'sync' },
)
watch(
  (): typeof view.planTab => view.planTab,
  (): void => {
    planningSelection.value = ''
    void nextTick(refreshPlanning)
  },
)
watch(
  (): typeof ui.modal => ui.modal,
  (modal, previous): void => {
    if (!modal && previous === 'preview' && restoreOnPreviewClose) {
      restoreOnPreviewClose = false
      if (mobile.value) ui.menu = true
      void restoreSearch()
    }
  },
)
onMounted((): void => {
  revealChapter()
  document.addEventListener('keydown', onEscape, true)
  window.addEventListener('popstate', restoreSearchHistory)
  window.visualViewport?.addEventListener('resize', resizeKeyboard)
  const workspace: Element | null = document.querySelector('.workspace')
  if (workspace) {
    observer = new MutationObserver(refreshPlanning)
    observer.observe(workspace, { subtree: true, childList: true, characterData: true })
  }
  refreshPlanning()
})
onUnmounted((): void => {
  document.removeEventListener('keydown', onEscape, true)
  window.removeEventListener('popstate', restoreSearchHistory)
  window.visualViewport?.removeEventListener('resize', resizeKeyboard)
  observer?.disconnect()
})
defineExpose({ focusField, focusChapters })
</script>

<template>
  <aside
    ref="sidebar"
    class="sidebar"
    :class="{ expanded: ui.menu, 'sidebar-typing': mobileTyping }"
    :style="{ maxHeight: keyboardHeight === undefined ? undefined : keyboardHeight + 'px' }"
    :aria-label="t('directory')"
    :inert="(mobile && !ui.menu) || (!mobile && ui.collapsed)"
  >
    <div class="identity">
      <button class="image-brand" @click="returnHome" :aria-label="t('reset')" :title="t('reset')">
        <span class="princess" aria-hidden="true"></span>
        <span class="wordmark">{{ t('title') }}</span>
        <span class="wordmark-sub">
          <span>{{ bi(readText.edition) }}</span>
        </span>
      </button>
      <ToolButton v-if="mobile" :label="t('close')" icon="close" @click="dismiss" />
    </div>
    <div class="search-shell">
      <label class="search-field">
        <Glyph name="search" :size="17" />
        <input
          ref="query"
          v-model="searchQuery"
          :placeholder="bi(chapterSearch ? guideStartText.chapterQuery : searchText.guide)"
          :aria-label="bi(chapterSearch ? guideStartText.chapterQuery : searchText.guide)"
          :title="bi(chapterSearch ? guideStartText.chapterQueryTip : searchText.guideTip)"
          autocomplete="off"
          spellcheck="false"
          @focus="resizeKeyboard"
          @blur="resizeKeyboard"
          @keydown.down.prevent="select(1)"
          @keydown.up.prevent="select(-1)"
          @keydown.enter.prevent="go"
        />
        <button
          v-if="chapterSearch"
          :aria-label="bi(guideStartText.closeChapterSearch)"
          @click.prevent="leaveChapterSearch"
        >
          <Glyph name="close" :size="16" />
        </button>
        <button v-else-if="searching" :aria-label="t('clear')" @click.prevent="leaveSearch(false)">
          <Glyph name="close" :size="16" />
        </button>
        <kbd v-else>/</kbd>
      </label>
      <button
        v-if="view.page === 'guide'"
        type="button"
        class="chapter-link guide-start-link"
        :class="{ active: view.guideStart }"
        :aria-current="view.guideStart ? 'location' : undefined"
        data-guide-start-link
        @click="openGuideStart"
      >
        <Glyph name="guide" :size="15" /><span>{{ bi(guideStartText.start) }}</span>
        <Glyph v-if="view.guideStart" name="right" :size="14" />
      </button>
      <ToolButton
        v-if="following && followingSession?.compact"
        data-sidebar-return-following
        icon="locate"
        :label="bi(searchText.follow)"
        @click="backToFollowing"
      />
      <div v-else-if="following" class="side-notice">
        <button class="side-return" data-sidebar-return-following @click="backToFollowing">
          <Glyph name="back" :size="17" />
          <span>
            <strong>{{ bi(searchText.follow) }}</strong>
            <small
              >{{ followingTitle }} · <span>{{ formatStep(following.step) }}</span></small
            >
          </span>
        </button>
        <ToolButton icon="close" :label="bi(searchText.closeFollow)" @click="dismissFollowing" />
      </div>
      <div v-if="plannerReminder" class="side-notice">
        <button class="side-return" @click="backToPlan">
          <Glyph name="back" :size="17" />{{ bi(searchText.returnPlan) }}
        </button>
        <ToolButton icon="close" :label="bi(searchText.closePlanner)" @click="dismissPlanner" />
      </div>
      <div v-if="previousSearch && !directorySearching" class="side-notice">
        <button class="side-return search-return" @click="restoreSearch">
          <Glyph name="search" :size="16" />{{ bi(searchText.backResults) }}
        </button>
        <ToolButton icon="close" :label="bi(searchText.closeSearch)" @click="dismissSearchReturn" />
      </div>
    </div>
    <nav ref="index" class="catalog" @scroll.passive="rememberDirectoryScroll">
      <template v-if="chapterSearch">
        <p v-if="!matchingChapters.length" class="small-copy" role="status">{{ t('noMatches') }}</p>
        <button
          v-for="(entry, i) in matchingChapters"
          :key="entry.key"
          type="button"
          class="match"
          :class="{ selected: i === picked }"
          :data-chapter-result="entry.key"
          @pointermove="picked = i"
          @keydown.down.prevent="select(1, true)"
          @keydown.up.prevent="select(-1, true)"
          @click="openChapter(entry.key)"
        >
          <small>{{ t(partLabels[chapterTier(entry.key)]) }}</small>
          <span>{{ bi(entry.title) }}</span>
        </button>
      </template>
      <template v-else-if="searching">
        <p v-if="pendingOptions" class="small-copy" role="status">
          {{ bi(searchText.loadingOptions) }}
        </p>
        <p v-else-if="canSearchOptions && optionStatus === 'error'" class="small-copy" role="status">
          {{ bi(searchText.optionsFailed) }}
          <button class="hidden-groups" @click="loadOptions">{{ bi(searchText.retryOptions) }}</button>
        </p>
        <p
          v-if="!list.length && !pendingOptions && (!canSearchOptions || optionStatus === 'ready')"
          class="small-copy"
          role="status"
        >
          {{ t('noMatches') }}
        </p>
        <section
          v-for="{ result, rows: blocks } in searchChapters"
          :key="result.key"
          :data-search-chapter="result.key"
          class="match-chapter"
        >
          <h2 class="match-chapter-title">
            <button
              v-if="result.chapter"
              type="button"
              class="match match-chapter-link"
              :class="{ selected: selectedResult === searchHitId(result.chapter) }"
              :data-search-row="searchHitId(result.chapter)"
              data-search-kind="chapter"
              @click="openHit(result.chapter, searchHitId(result.chapter))"
              @focus="pickedResult = searchHitId(result.chapter)"
              @pointermove="pointAtResult(searchHitId(result.chapter))"
              @keydown.down.prevent="select(1, true)"
              @keydown.up.prevent="select(-1, true)"
            >
              <span class="match-name">{{ chapterTitle(result.key) }}</span>
              <small>{{
                bi(
                  showAll
                    ? searchText.chapterCollection
                    : view.page === 'map'
                      ? searchText.optionOnMap
                      : searchText.chapterGuide,
                )
              }}</small>
            </button>
            <span v-else>{{ chapterTitle(result.key) }}</span>
          </h2>
          <section
            v-for="{ section, rows: matches } in blocks"
            :key="section.kind"
            :data-search-section="section.kind"
          >
            <h3 class="match-section-title">
              {{
                section.kind === 'option'
                  ? bi(searchText.option)
                  : section.kind === 'node'
                    ? bi(searchText.mapPosition)
                    : t(section.kind)
              }}
            </h3>
            <button
              v-for="row in matches"
              :key="row.id"
              type="button"
              class="match"
              :class="{
                selected: selectedResult === row.id,
                'match-group': row.group,
                'match-child': row.child,
              }"
              :data-search-row="row.id"
              :data-search-kind="row.group ? undefined : row.hit.kind"
              :data-search-point="row.group ? undefined : row.hit.point"
              :aria-description="
                row.hit.kind === 'memory' ? [t('memory'), localName(row.hit.key)].join(' · ') : undefined
              "
              :aria-expanded="row.group ? expandedResults.includes(row.group.id) : undefined"
              @click="selectResult(row)"
              @focus="pickedResult = row.id"
              @pointermove="pointAtResult(row.id)"
              @keydown.down.prevent="select(1, true)"
              @keydown.up.prevent="select(-1, true)"
            >
              <span v-if="row.child && row.hit.kind === 'option'" class="match-context">{{
                bi(row.hit.label)
              }}</span>
              <span class="match-name">
                <AchievementIcon v-if="row.hit.kind === 'achievement'" :id="row.hit.id" size="small" />
                {{ resultName(row) }}
              </span>
              <small v-if="row.group" class="match-expand">
                <Glyph :name="expandedResults.includes(row.group.id) ? 'down' : 'right'" :size="13" />
                {{ bi(searchText.locations).replace('{count}', String(row.group.hits.length)) }}
              </small>
              <template v-else>
                <small v-if="sourceFor(row.hit)">{{ sourceFor(row.hit) }}</small>
                <small v-if="description(row)">{{ description(row) }}</small>
                <small v-if="collected(row.hit)">{{ collected(row.hit) }}</small>
                <small v-if="row.occurrence">{{
                  bi(searchText.occurrence).replace('{count}', String(row.occurrence))
                }}</small>
              </template>
            </button>
          </section>
        </section>
      </template>
      <template v-else-if="view.page === 'plan'">
        <button
          v-for="entry in planningSections"
          :key="entry.id"
          class="chapter-link plan-link"
          :class="{ active: entry.id === planningSelection }"
          :aria-current="entry.id === planningSelection ? 'location' : undefined"
          @click="openPlanSection(entry.id)"
        >
          <Glyph name="diamond" :size="14" /><span>{{ entry.label }}</span>
          <Glyph v-if="entry.id === planningSelection" name="right" :size="14" />
        </button>
      </template>
      <template v-else>
        <button
          v-if="showAll"
          class="chapter-link"
          :class="{ active: active === ALL }"
          :aria-current="active === ALL ? 'location' : undefined"
          @click="openChapter(ALL)"
        >
          <Glyph name="gallery" :size="15" /><span>{{ t('chapterAll') }}</span>
        </button>
        <section v-for="id in openTiers" :key="id">
          <button
            class="sidebar-heading"
            :aria-expanded="open.includes(id)"
            :aria-current="foldedChapter === id ? 'location' : undefined"
            @click="toggle(id)"
          >
            <span>{{ t(partLabels[id]) }}</span>
            <small v-if="foldedChapter === id">{{ localName(active) }}</small>
            <i></i><Glyph :name="open.includes(id) ? 'down' : 'right'" :size="14" />
          </button>
          <div v-if="open.includes(id)">
            <button
              v-for="g in sections(id)"
              :key="g.key"
              class="chapter-link"
              :class="{ active: active === g.key }"
              :data-chapter="g.key"
              :aria-current="active === g.key ? 'location' : undefined"
              @click="openChapter(g.key)"
            >
              <Glyph name="diamond" :size="14" />
              <span>{{ bi(g.title) }}</span>
              <small v-if="showAll"
                >{{ chapterCount(g.key)?.confirmed }} / {{ chapterCount(g.key)?.total }}</small
              >
              <Glyph v-else-if="active === g.key && guideDirections.length" name="right" :size="14" />
              <small v-else-if="view.page === 'guide' && active === g.key && view.walkReading?.previewId">{{
                bi(guideStartText.previewing)
              }}</small>
              <small v-else-if="chapterStep(g.key)">{{ formatStep(chapterStep(g.key)!) }}</small>
              <Glyph v-else-if="active === g.key" name="right" :size="14" />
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
        <span><Glyph name="archive" :size="16" />{{ t('progress') }}</span>
        <small v-if="prefs.level < 4">{{ bi(searchText.visible) }}</small>
        <span class="progress-counts">
          <span
            >{{ t('memory') }} {{ counts.total.memories.confirmed }} /
            {{ counts.total.memories.total }}</span
          >
          <span
            >{{ t('achievements') }} {{ counts.total.achievements.confirmed }} /
            {{ counts.total.achievements.total }}</span
          >
        </span>
      </button>
      <div class="side-links">
        <button data-artwork :aria-label="t('artTitle')" :title="t('artTitle')" @click="openModal('art')">
          <Glyph :name="pictures ? 'check' : 'gallery'" :size="15" />{{ t('artwork') }}
        </button>
        <button :aria-label="t('info')" @click="openModal('help')">
          <Glyph name="info" :size="15" />{{ t('aboutShort') }}
        </button>
      </div>
    </div>
  </aside>
  <FollowConflict />
</template>
