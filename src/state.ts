import { reactive, ref, computed, watch, nextTick } from 'vue'
import type { Ref, ComputedRef } from 'vue'
import {
  chapter,
  cell,
  achievements,
  variant,
  chapterKey,
  atTier,
  blankProgress,
  asPair,
  reverse,
  visibleMemory,
  visibleAward,
  detailSteps,
  ordered,
  START,
  BETWEEN,
  ALL,
} from './domain/catalog.ts'
import type {
  Achievement,
  Memory,
  Chapter,
  Checklist,
  Language,
  Pair,
  Progress,
  Step,
  Tier,
  Variant,
} from './domain/catalog.ts'
import {
  vertices,
  facts,
  caption,
  fromGroup,
  pin,
  focusAt,
  mapRoute,
  pathTo,
  visible,
  visibleFact,
  center,
  occurrences,
  originAt,
} from './domain/navigation.ts'
import type { Route, Hit, Fact, Vertex } from './domain/navigation.ts'
import { blankRun } from './domain/planner.ts'
import type { Run } from './domain/planner.ts'
import { messages } from './i18n/messages.ts'
import type { Label } from './i18n/messages.ts'
import { newReading } from './domain/reading.ts'
import type { Reading } from './domain/reading.ts'
import { routeStepPoint } from './domain/sharing.ts'
import { walkContextKey } from './domain/walk-progress.ts'

export type Page = 'map' | 'guide' | 'gallery' | 'achievements' | 'plan'
export type Filter = 'displayAll' | 'available' | 'missing'
export type Modal = 'progress' | 'help' | 'reference' | 'preview' | 'art' | 'shared' | 'reading' | ''
export type Target = { kind: 'memory' | 'achievement' | 'fact'; id: string; origin?: string }
export type PlanTab = 'currentRun' | 'plans' | 'collection'
export interface Camera {
  x: number
  y: number
  scale: number
}
export interface WalkReading {
  previewId?: string
  leaving?: boolean
  back?: { id: string; top: number; leaving: boolean }
}
export interface View {
  walkReading?: WalkReading
  page: Page
  key: string
  origin: string
  focus: number
  track: Target | null
  inspect: boolean
  camera: Camera
  gallery: string
  badges: string
  memoryFilter: Filter
  awardFilter: Filter
  galleryQuery: string
  awardQuery: string
  planTab: PlanTab
  scroll: number
  collect?: boolean
}
interface Preferences {
  reading: Reading
  lang: Language
  dark: boolean
  level: Tier
  mini: boolean
}
interface UserData {
  preferences: Preferences
  progress: Progress
  run: Run
  view: View
}
interface Ui {
  menu: boolean
  collapsed: boolean
  search: string
  modal: Modal
  preview: Target | null
  popover: boolean
  toast: Label | null
  revision: number
  pendingFocus: boolean
  refTab: number
  error: boolean
}
export const BREAKPOINT: number = 820
export const levelLabels: Record<Tier, Label> = { 1: 'upTo1', 2: 'upTo2', 3: 'upTo3', 4: 'allSpoilers' }
export const tiers: Tier[] = [1, 2, 3, 4]
export const partLabels: Record<Tier, Label> = { 1: 'part1', 2: 'part2', 3: 'part3', 4: 'part4' }
const STORE_KEY: string = 'princess-guide.reader'
const FLASH_DURATION: number = 3800
const SAVE_DELAY: number = 160
const MAX_HISTORY: number = 75
export const DESKTOP_SCALE: number = 0.7
const initial = (): View => ({
  page: 'map',
  key: START,
  origin: '',
  focus: -1,
  track: null,
  inspect: false,
  camera: { x: 0, y: 0, scale: 0 },
  gallery: START,
  badges: ALL,
  memoryFilter: 'displayAll',
  awardFilter: 'displayAll',
  galleryQuery: '',
  awardQuery: '',
  planTab: 'currentRun',
  scroll: 0,
  collect: false,
})
const defaults = (): UserData => ({
  preferences: { lang: 'zh', dark: false, level: 1, mini: true, reading: newReading() },
  progress: blankProgress(),
  run: blankRun(),
  view: initial(),
})
const initialData = (): UserData => {
  try {
    const json: string | null = localStorage.getItem(STORE_KEY)
    if (json) return JSON.parse(json) as UserData
  } catch {
    return defaults()
  }
  return defaults()
}
const saved: UserData = initialData()
export const prefs: Preferences = reactive(saved.preferences)
export const view: View = reactive(saved.view)
export const progress: Ref<Progress> = ref(saved.progress)
export const run: Ref<Run> = ref(saved.run)
export const mobile: Ref<boolean> = ref(window.innerWidth <= BREAKPOINT)
export const ui: Ui = reactive({
  menu: false,
  collapsed: false,
  search: '',
  modal: '',
  preview: null,
  popover: false,
  toast: null,
  revision: 0,
  pendingFocus: false,
  refTab: 0,
  error: false,
})
export const t = (k: Label): string => asPair(messages[k], prefs.lang)
export const bi = (pair: Pair): string => asPair(pair, prefs.lang)
export const other = (pair: Pair): string => asPair(pair, reverse(prefs.lang))
export const localName = (key: string): string => (key === ALL ? t('chapterAll') : bi(chapter(key).title))
export const current: ComputedRef<Chapter> = computed((): Chapter => chapter(view.key))
export const activeVariant: ComputedRef<Variant> = computed((): Variant => variant(view.key, view.origin))
export const visibleGroups: ComputedRef<Chapter[]> = computed((): Chapter[] =>
  ordered.filter((g: Chapter): boolean => atTier(g.key, prefs.level)),
)
export const goal = (target: Target): Memory | Achievement | Fact =>
  target.kind === 'achievement'
    ? achievements.get(target.id)!
    : target.kind === 'memory'
      ? cell(target.id)
      : facts[Number(target.id)]!
export const goalLabel = (target: Target): string =>
  target.kind === 'memory'
    ? localName(chapterKey(target.id)) + ' ' + cell(target.id).pos
    : bi((goal(target) as Achievement | Fact).title)
export const goalGroup = (target: Target): string =>
  target.kind === 'memory' ? cell(target.id).target : (goal(target) as Achievement | Fact).key
export function goalOrigin(target: Target): string {
  const detail: Memory | Achievement | Fact = goal(target)
  const key: string = goalGroup(target)
  const fixed: string = 'origin' in detail ? detail.origin : ''
  const previous: string = view.key === key ? view.origin : ''
  return variant(key, fixed || target.origin || previous).origin
}
export const targetVisible = (target: Target): boolean =>
  target.kind === 'memory'
    ? visibleMemory(cell(target.id), prefs.level)
    : target.kind === 'achievement'
      ? visibleAward(achievements.get(target.id)!, prefs.level)
      : visibleFact(facts[Number(target.id)]!, prefs.level)
export const trackText: ComputedRef<string> = computed((): string =>
  view.track ? goalLabel(view.track) : localName(view.key),
)
export const currentTrail: ComputedRef<Route> = computed((): Route => {
  if (view.focus < 0) return { nodes: [], arrows: [] }
  const idx: number = view.track ? focusAt(view.key, view.origin, goal(view.track).anchor) : view.focus
  if (view.key === START && !view.track) return pathTo(idx)
  const main: Route = mapRoute(view.key, view.origin, idx, view.track?.id)
  if (!main.nodes.includes(view.focus)) return { ...main, nodes: [...main.nodes, view.focus] }
  return main
})
export const steps: ComputedRef<Step[]> = computed((): Step[] => {
  const part: Step[] = detailSteps(view.key, view.origin, view.track?.id)
  if (!view.track) return part
  const detail: Memory | Achievement | Fact = goal(view.track)
  const finish: Step = {
    id: 'goal-' + view.track.id,
    anchor: detail.anchor,
    text: 'body' in detail ? detail.body : detail.goal,
  }
  if (view.key === START || view.key === BETWEEN) return [finish]
  return [...part, finish]
})
export const selected: ComputedRef<Vertex | undefined> = computed(
  (): Vertex | undefined => vertices[view.focus],
)
export const nodeTitle = (id: number): string =>
  caption(vertices[id]!.n, prefs.lang).replace(/\n/g, prefs.lang === 'zh' ? '' : ' ')
export const enough = (key: string): boolean => atTier(key, prefs.level)
export const uiText = (number: number, total: number): string => number + ' / ' + total
export const hasProgress = (kind: Checklist, id: string): boolean => progress.value[kind].includes(id)
export const revealedCells = (g: Chapter): Memory[] =>
  g.cells.filter((m: Memory): boolean => visibleMemory(m, prefs.level))
export const tally = (g: Chapter): number =>
  revealedCells(g).filter((m: Memory): boolean => hasProgress('images', m.id)).length
export function mark(kind: Checklist, id: string): void {
  const list: string[] = progress.value[kind]
  progress.value[kind] = list.includes(id) ? list.filter((x: string): boolean => x !== id) : [...list, id]
}

let saveTimer: number | undefined
let toastTimer: number | undefined
export function flash(label: Label): void {
  ui.toast = label
  window.clearTimeout(toastTimer)
  toastTimer = window.setTimeout((): void => {
    ui.toast = null
  }, FLASH_DURATION)
}
function persist(): void {
  try {
    const lastView: View = { ...view, walkReading: undefined }
    if (view.walkReading?.previewId) lastView.scroll = view.walkReading.back?.top ?? 0
    const payload: UserData = {
      view: lastView,
      preferences: prefs,
      progress: progress.value,
      run: run.value,
    }
    localStorage.setItem(STORE_KEY, JSON.stringify(payload))
  } catch {
    ui.error = true
  }
}
watch(
  [view, prefs, progress, run],
  (): void => {
    window.clearTimeout(saveTimer)
    saveTimer = window.setTimeout(persist, SAVE_DELAY)
  },
  { deep: true },
)
watch(
  prefs,
  (): void => {
    document.documentElement.lang = prefs.lang === 'zh' ? 'zh-CN' : 'en'
    document.documentElement.dataset.theme = prefs.dark ? 'dark' : 'light'
    document.title = t('document')
  },
  { immediate: true },
)
export const setLanguage = (lang: Language): void => {
  prefs.lang = lang
}
export const changeLanguage = (): void => setLanguage(reverse(prefs.lang))
const copyView = (): View => JSON.parse(JSON.stringify(view)) as View
const timeline: View[] = [copyView()]
const pointer: Ref<number> = ref(0)
const maximum: Ref<number> = ref(0)
interface HistoryFrame {
  guide: number
  frame: View
}
let firstFrame: number = (history.state as HistoryFrame | null)?.guide ?? 0
let nativeNavigation: boolean = true
export const hasBack: ComputedRef<boolean> = computed((): boolean => pointer.value > 0)
export const hasNext: ComputedRef<boolean> = computed((): boolean => pointer.value < maximum.value)
const docArea = (): HTMLElement | null => document.querySelector<HTMLElement>('.paper-scroll')
function storeFrame(): void {
  const region: HTMLElement | null = docArea()
  if (region) view.scroll = region.scrollTop
  timeline[pointer.value] = copyView()
}
function savePosition(push: boolean): void {
  if (!nativeNavigation) return
  const snapshot: HistoryFrame = { guide: firstFrame + pointer.value, frame: timeline[pointer.value]! }
  try {
    if (push) history.pushState(snapshot, '')
    else history.replaceState(snapshot, '')
  } catch {
    nativeNavigation = false
  }
}
savePosition(false)
export function restoreScroll(): void {
  const top: number = view.scroll
  void nextTick((): void => {
    const el: HTMLElement | null = docArea()
    if (el) el.scrollTop = top
  })
}
export function closeOverlay(): void {
  ui.modal = ''
  ui.preview = null
  ui.popover = false
}
export function dismiss(): void {
  closeOverlay()
  ui.menu = false
  ui.search = ''
}
function travel(change: () => void): void {
  storeFrame()
  savePosition(false)
  dismiss()
  view.scroll = 0
  view.walkReading = undefined
  change()
  timeline.splice(pointer.value + 1)
  timeline.push(copyView())
  if (timeline.length > MAX_HISTORY) {
    timeline.shift()
    firstFrame++
  }
  pointer.value = timeline.length - 1
  maximum.value = pointer.value
  savePosition(true)
  restoreScroll()
}
export function historyStep(direction: -1 | 1): void {
  if ((direction < 0 && !hasBack.value) || (direction > 0 && !hasNext.value)) return
  if (nativeNavigation) history.go(direction)
  else moveFrame(pointer.value + direction)
}
function moveFrame(target: number): void {
  storeFrame()
  dismiss()
  ui.pendingFocus = false
  pointer.value = target
  view.walkReading = undefined
  Object.assign(view, structuralCopy(timeline[pointer.value]!))
  guardLevel()
  restoreScroll()
}
const structuralCopy = (frame: View): View => JSON.parse(JSON.stringify(frame)) as View
window.addEventListener('popstate', (event: PopStateEvent): void => {
  const snapshot: HistoryFrame | null = event.state as HistoryFrame | null
  if (!snapshot?.frame) return
  const target: number = snapshot.guide - firstFrame
  if (target === pointer.value) return
  if (timeline[target]) {
    moveFrame(target)
    return
  }
  storeFrame()
  if (target === -1) {
    firstFrame--
    timeline.unshift(snapshot.frame)
    pointer.value++
  } else if (target === timeline.length) timeline.push(snapshot.frame)
  else {
    firstFrame = snapshot.guide
    timeline.splice(0, timeline.length, snapshot.frame, copyView())
    pointer.value = 1
  }
  maximum.value = timeline.length - 1
  moveFrame(snapshot.guide - firstFrame)
})
window.addEventListener('pagehide', (): void => {
  storeFrame()
  savePosition(false)
  persist()
})
window.addEventListener('resize', (): void => {
  mobile.value = window.innerWidth <= BREAKPOINT
})
function centerAt(id: number): void {
  const v: Vertex = vertices[id]!
  const [x, y]: [number, number] = center(v)
  view.camera = { x, y, scale: DESKTOP_SCALE }
  view.focus = id
  ui.pendingFocus = true
  ui.revision++
}
export function home(): void {
  travel((): void => {
    Object.assign(view, { ...initial(), gallery: view.gallery, badges: view.badges })
  })
}
export function page(p: Page): void {
  if (p === view.page) {
    dismiss()
    return
  }
  const previous: View | undefined = timeline[pointer.value - 1]
  const savedGuide: View | undefined =
    view.page === 'map' &&
    p === 'guide' &&
    previous?.page === 'guide' &&
    walkContextKey(previous) === walkContextKey(view)
      ? previous
      : undefined
  travel((): void => {
    view.page = p
    view.scroll = savedGuide?.scroll ?? 0
    view.walkReading = savedGuide?.walkReading
    if (p === 'map' && view.focus < 0 && view.key !== START) centerAt(fromGroup(view.key, view.origin))
  })
}
export function showGroup(key: string, scope: Page = view.page, origin: string = ''): void {
  if (!enough(key)) return
  travel((): void => {
    view.page = scope === 'plan' ? 'guide' : scope
    if (scope === 'achievements') {
      view.badges = key
      view.awardQuery = ''
      return
    }
    if (scope === 'gallery') {
      view.gallery = key
      view.galleryQuery = ''
      return
    }
    view.key = key
    view.origin = variant(key, origin).origin
    view.track = null
    view.inspect = scope === 'map'
    if (key === START && scope === 'map') {
      view.camera = { x: 0, y: 0, scale: 0 }
      view.focus = -1
      view.inspect = false
    } else centerAt(fromGroup(key, view.origin))
  })
}
export function browseAll(): void {
  travel((): void => {
    if (view.page === 'gallery') {
      view.gallery = ALL
      view.galleryQuery = ''
    } else {
      view.badges = ALL
      view.awardQuery = ''
    }
  })
}
export function trace(target: Target, scope: Page = 'map'): void {
  if (!targetVisible(target)) return
  travel((): void => {
    const detail: Memory | Achievement | Fact = goal(target)
    const key: string = goalGroup(target)
    const origin: string = goalOrigin(target)
    view.page = scope
    view.key = key
    view.track = target
    view.origin = origin
    view.inspect = true
    centerAt(focusAt(key, view.origin, detail.anchor))
  })
}
export function inspect(id: number, retain: boolean = false): void {
  if (!visible(id, prefs.level)) {
    flash('protected')
    return
  }
  travel((): void => {
    if (!retain) {
      const nextKey: string = vertices[id]!.key
      const via: string = nextKey === view.key ? view.origin : view.key
      view.origin = originAt(id, via)
      view.key = nextKey
      view.track = null
    }
    view.page = 'map'
    view.inspect = true
    centerAt(id)
  })
}
export function moveToStep(step: Step, index: number): void {
  inspect(routeStepPoint(view.key, view.origin, view.track?.id ?? '', step, index), true)
}
export function closeTrace(): void {
  view.inspect = false
  view.track = null
  view.focus = -1
}
export function preview(target: Target): void {
  if (!targetVisible(target)) {
    flash('protected')
    return
  }
  ui.menu = false
  ui.search = ''
  ui.popover = false
  ui.preview = target
  ui.modal = 'preview'
}
type ReferenceSection = 'endingRules' | 'redRules' | 'cross' | 'correction'
export const referenceTabs: ReferenceSection[] = ['endingRules', 'redRules', 'cross', 'correction']
export function openReference(section: ReferenceSection): void {
  ui.refTab = referenceTabs.indexOf(section)
  openModal('reference')
}
export function openModal(modal: Modal): void {
  ui.popover = false
  ui.menu = false
  ui.search = ''
  ui.modal = modal
}
export function fromHit(hit: Hit): void {
  switch (hit.kind) {
    case 'chapter':
      showGroup(hit.key, 'map')
      break
    case 'node': {
      const choices: number[] = occurrences(hit.anchor, prefs.level)
      const match: number | undefined = choices.find(
        (id: number): boolean => vertices[id]!.key === view.key,
      )
      inspect(match ?? choices[0]!)
      break
    }
    case 'voice':
      inspect(pin(hit.anchor, hit.key))
      break
    default:
      preview({ kind: hit.kind, id: hit.id })
  }
}
function guardLevel(): void {
  if (
    !enough(view.key) ||
    (view.focus >= 0 && !visible(view.focus, prefs.level)) ||
    (view.track && !targetVisible(view.track))
  ) {
    view.key = START
    view.origin = ''
    closeTrace()
    view.camera = { x: 0, y: 0, scale: 0 }
  }
  if (view.gallery !== ALL && !enough(view.gallery)) view.gallery = START
  if (view.badges !== ALL && !enough(view.badges)) view.badges = ALL
}
export function level(value: Tier): void {
  prefs.level = value
  closeOverlay()
  guardLevel()
}
export function groupMatches(key: string): boolean {
  return view.page === 'gallery'
    ? view.gallery === key
    : view.page === 'achievements'
      ? view.badges === key
      : view.key === key
}
