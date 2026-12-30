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
  ordered,
  START,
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
  walkMapRoute,
  locateMapGoal,
  rankRouteOccurrences,
  visible,
  visibleFact,
  center,
  originAt,
  solutionInScope,
} from './domain/navigation.ts'
import type { Route, Hit, Fact, Vertex, MapRouteResult, MapStepLocation } from './domain/navigation.ts'
import { blankRun, encountered } from './domain/planner.ts'
import type { MapConditions } from './domain/map-path.ts'
import type { Run } from './domain/planner.ts'
import { messages } from './i18n/messages.ts'
import type { Label } from './i18n/messages.ts'
import { newReading } from './domain/reading.ts'
import type { Reading } from './domain/reading.ts'
import { routeStepPoint, sharedSteps, sharedRoute, unlockTier } from './domain/sharing.ts'
import type { Destination, SharedRoute } from './domain/sharing.ts'
import { stablePosition, positionIndex } from './domain/map-positions.ts'
import { eventPoint, eventTarget, replayPoint } from './domain/map-events.ts'
import type { EventDestination, MapEvent } from './domain/map-events.ts'
import { actionFor } from './domain/map-actions.ts'
import type { MapAction } from './domain/map-actions.ts'
import { walkContextKey } from './domain/walk-progress.ts'
import type { WalkContext } from './domain/walk-progress.ts'
import { captureSource, applySource, focusSource } from './list-return.ts'
import type { ListSource } from './list-return.ts'

export type Page = 'map' | 'guide' | 'gallery' | 'achievements' | 'plan'
export type Filter = 'displayAll' | 'available' | 'missing'
export type Modal = 'progress' | 'help' | 'reference' | 'preview' | 'art' | 'shared' | 'reading' | ''
export type Target = {
  kind: 'memory' | 'achievement' | 'fact'
  id: string
  origin?: string
  action?: string
}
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
export interface MapActionTarget {
  id: string
  origin: string
  action: string
}
export interface MapReading {
  scene?: MapActionTarget
  endpoint?: string
  origin?: string
  stepId?: string
  visit?: number
  from?: { visit: number; origin: string }
  trail?: string[]
  back?: { stepId: string; camera: Camera }
  manual?: boolean
}
export interface View {
  mapReading: MapReading
  source?: ListSource
  checklist?: 'gallery' | 'endings'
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
  planOrigins: Record<string, string>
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
type StoredView = Omit<View, 'focus'> & { position: string | null }
interface StoredData extends Omit<UserData, 'view'> {
  view: StoredView
}
export interface CollectionChange {
  kind: Checklist
  id: string
  checked: boolean
}
interface Ui {
  menu: boolean
  collapsed: boolean
  search: string
  modal: Modal
  preview: Target | null
  parents: Target[]
  list?: ListSource
  changes: CollectionChange[]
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
const STORE_KEY: string = 'princess-guide.journal'
const FLASH_DURATION: number = 3800
const SAVE_DELAY: number = 160
const MAX_HISTORY: number = 75
export const DESKTOP_SCALE: number = 0.7
const initial = (): View => ({
  page: 'map',
  mapReading: {},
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
  planOrigins: {},
  scroll: 0,
  collect: false,
})
const defaults = (): UserData => ({
  preferences: { lang: 'zh', dark: false, level: 1, mini: true, reading: newReading() },
  progress: blankProgress(),
  run: blankRun(),
  view: initial(),
})
function storeView(frame: View): StoredView {
  const { focus, ...rest }: View = frame
  return { ...rest, position: stablePosition(focus) ?? null }
}
function readView(stored: StoredView): View {
  const { position, ...rest }: StoredView = stored
  const focus: number | undefined = position ? positionIndex(position) : undefined
  return { ...rest, focus: focus ?? -1, inspect: focus !== undefined && rest.inspect }
}
const initialData = (): UserData => {
  try {
    const json: string | null = localStorage.getItem(STORE_KEY)
    if (json) {
      const data: StoredData = JSON.parse(json) as StoredData
      return { ...data, view: readView(data.view) }
    }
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
export const hasGameProgress: ComputedRef<boolean> = computed(
  (): boolean => run.value.source !== 'unrecorded',
)
export const mobile: Ref<boolean> = ref(window.innerWidth <= BREAKPOINT)
export const ui: Ui = reactive({
  menu: false,
  collapsed: false,
  search: '',
  modal: '',
  preview: null,
  parents: [],
  changes: [],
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
export function stepsFor({ key, origin, track }: WalkContext): Step[] {
  return sharedSteps(
    { key, origin, target: track ? goal(track) : null, targetId: track?.id ?? '', action: track?.action },
    prefs.level,
  )
}
export const steps: ComputedRef<Step[]> = computed((): Step[] => stepsFor(view))
function targetPoint(target: Target): number | undefined {
  const key: string = goalGroup(target)
  const origin: string = goalOrigin(target)
  if (target.kind === 'fact') return focusAt(key, origin, goal(target).anchor)
  const point: number | undefined = locateMapGoal(key, origin, target.id, target.action)
  if (point === undefined || visible(point, prefs.level)) return point
  return mapRoute(key, origin, point, target.id, { action: target.action }).nodes.findLast(
    (id: number): boolean => visible(id, prefs.level),
  )
}
export const runConditions: ComputedRef<MapConditions> = computed(
  (): MapConditions => ({
    cruelMirrorReplies: run.value.cruel ?? undefined,
    emptyReturns: run.value.empty ?? undefined,
    wildEncountered: encountered(run.value, 'wild'),
  }),
)
export interface FocusedAction {
  target: MapActionTarget
  site: MapEvent
  action: MapAction
  point: number
  finale?: number
}
const sceneAction: ComputedRef<FocusedAction | undefined> = computed((): FocusedAction | undefined => {
  if (view.focus < 0) return
  const target: MapActionTarget | Target | undefined =
    view.mapReading.scene ?? (view.track?.kind === 'memory' ? view.track : undefined)
  if (!target) return
  const origin: string = target.origin ?? view.origin
  const site: MapEvent | undefined = eventTarget(target.id, origin, prefs.level, target.action)
  const point: number | undefined = eventPoint(site)
  const finale: number | undefined = replayPoint(site, prefs.level)
  if (!site?.action || point === undefined || !visible(point, prefs.level)) return
  return {
    target: { id: target.id, origin, action: site.action.id },
    site,
    action: site.action,
    point,
    finale,
  }
})
export const focusedAction: ComputedRef<FocusedAction | undefined> = computed(
  (): FocusedAction | undefined => {
    const scene: FocusedAction | undefined = sceneAction.value
    return scene && (view.focus === scene.point || view.focus === scene.finale) ? scene : undefined
  },
)
export const previewingAction: ComputedRef<boolean> = computed((): boolean => {
  const scene: FocusedAction | undefined = focusedAction.value
  if (!scene) return false
  return (
    scene.target.id !== view.track?.id ||
    scene.target.origin !== view.origin ||
    scene.action.id !== actionFor(view.track.id, view.origin, view.track.action)?.id
  )
})
export const routePlan: ComputedRef<MapRouteResult> = computed((): MapRouteResult => {
  const scene: FocusedAction | undefined = view.track ? undefined : sceneAction.value
  const endpoint: number | undefined = view.mapReading.endpoint
    ? positionIndex(view.mapReading.endpoint)
    : view.focus
  if (scene && endpoint === scene.point) {
    return mapRoute(scene.site.key, scene.target.origin, scene.point, scene.target.id, {
      action: scene.action.id,
      conditions: runConditions.value,
    })
  }
  const target: number | undefined = view.track
    ? targetPoint(view.track)
    : view.focus < 0 || view.mapReading.stepId
      ? undefined
      : endpoint
  const plan: MapRouteResult = mapRoute(view.key, view.origin, target, view.track?.id, {
    conditions: runConditions.value,
    action: view.track?.action,
  })
  const goalId: string | undefined = view.track?.id
  if (!goalId) return walkMapRoute(plan, view.mapReading.trail)
  if (!solutionInScope(goalId, prefs.level, view.origin, view.track?.action)) {
    const finishId: string = 'goal-' + goalId
    return {
      ...plan,
      status: 'partial',
      issue: 'range',
      steps: plan.steps.filter((step: MapStepLocation): boolean => step.id !== finishId),
    }
  }
  if (plan.issue === 'conflict') {
    const general: MapRouteResult = mapRoute(view.key, view.origin, target, goalId, {
      action: view.track?.action,
    })
    return { ...general, issue: plan.issue, blocked: plan.blocked }
  }
  return plan
})
export const hasMapSelection: ComputedRef<boolean> = computed(
  (): boolean => view.page === 'map' && (view.focus >= 0 || !!view.track),
)
export const currentTrail: ComputedRef<Route> = computed((): Route => {
  if (view.focus < 0 && !view.track) return { nodes: [], arrows: [] }
  const { nodes, arrows }: MapRouteResult = routePlan.value
  return { nodes, arrows }
})
export const mapStepId: ComputedRef<string | undefined> = computed((): string | undefined => {
  if (previewingAction.value) return
  if (view.mapReading.stepId) return view.mapReading.stepId
  const matching: MapStepLocation[] = routePlan.value.steps.filter(
    (location: MapStepLocation): boolean => location.point === view.focus,
  )
  return matching.length === 1 ? matching[0]!.id : undefined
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
function toggleMark(kind: Checklist, id: string): void {
  const list: string[] = progress.value[kind]
  progress.value[kind] = list.includes(id) ? list.filter((x: string): boolean => x !== id) : [...list, id]
}
export function mark(kind: Checklist, id: string): void {
  toggleMark(kind, id)
  const earlier: number = ui.changes.findIndex(
    (item: CollectionChange): boolean => item.kind === kind && item.id === id,
  )
  if (earlier >= 0) ui.changes.splice(earlier, 1)
  ui.changes.unshift({ kind, id, checked: hasProgress(kind, id) })
}
export function undoMark(previous: CollectionChange | undefined = ui.changes[0]): void {
  if (!previous) return
  const index: number = ui.changes.indexOf(previous)
  if (index < 0) return
  if (hasProgress(previous.kind, previous.id) === previous.checked) toggleMark(previous.kind, previous.id)
  ui.changes.splice(index, 1)
}
watch(
  progress,
  (): void => {
    ui.changes = []
  },
  { flush: 'sync' },
)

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
    const payload: StoredData = {
      view: storeView(lastView),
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
  frame: StoredView
  share?: string
}
let historyShare: string | undefined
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
  const snapshot: HistoryFrame = {
    guide: firstFrame + pointer.value,
    frame: storeView(timeline[pointer.value]!),
    share: historyShare,
  }
  try {
    if (push) history.pushState(snapshot, '')
    else history.replaceState(snapshot, '')
  } catch {
    nativeNavigation = false
  }
}
savePosition(false)
export function restoreScroll(source?: ListSource): void {
  const top: number = view.scroll
  void nextTick((): void => {
    const el: HTMLElement | null = docArea()
    if (!el) return
    el.scrollTop = top
    if (source && view.page === source.page) focusSource(el, source)
  })
}
export function closeOverlay(): void {
  const parent: Target | undefined = ui.parents.pop()
  if (ui.modal === 'preview' && parent && targetVisible(parent)) {
    ui.preview = parent
    return
  }
  clearOverlay()
}
function clearOverlay(): void {
  ui.parents = []
  ui.list = undefined
  ui.modal = ''
  ui.preview = null
  ui.popover = false
}
export function dismiss(): void {
  clearOverlay()
  ui.menu = false
  ui.search = ''
}
function travel(change: () => void, replace: boolean = false): void {
  storeFrame()
  if (!replace) savePosition(false)
  const reuse: boolean = replace && !!historyShare && history.state?.share === historyShare
  historyShare = undefined
  dismiss()
  view.scroll = 0
  view.walkReading = undefined
  change()
  if (reuse) {
    timeline[pointer.value] = copyView()
    savePosition(false)
    restoreScroll()
    return
  }
  timeline.splice(pointer.value + 1)
  timeline.push(copyView())
  if (timeline.length > MAX_HISTORY) {
    timeline.shift()
    firstFrame++
  }
  pointer.value = timeline.length - 1
  maximum.value = pointer.value
  savePosition(!replace)
  restoreScroll()
}
// 分享预览占一个历史位置。前进时再解析公开链接，单次查看权限只存在于弹窗中。
export function rememberSharedPreview(hash: string, replace: boolean): void {
  const scroll: number = docArea()?.scrollTop ?? view.scroll
  const reading: WalkReading | undefined = view.walkReading
  travel((): void => {
    historyShare = hash
    view.scroll = scroll
    view.walkReading = reading
  }, replace)
}
export function historyStep(direction: -1 | 1): void {
  if ((direction < 0 && !hasBack.value) || (direction > 0 && !hasNext.value)) return
  if (nativeNavigation) history.go(direction)
  else moveFrame(pointer.value + direction)
}
function moveFrame(target: number): void {
  const source: ListSource | undefined = view.source
  storeFrame()
  dismiss()
  ui.pendingFocus = false
  pointer.value = target
  view.walkReading = undefined
  view.source = undefined
  view.checklist = undefined
  Object.assign(view, structuralCopy(timeline[pointer.value]!))
  guardLevel()
  restoreScroll(source)
}
const structuralCopy = (frame: View): View => JSON.parse(JSON.stringify(frame)) as View
window.addEventListener('popstate', (event: PopStateEvent): void => {
  const snapshot: HistoryFrame | null = event.state as HistoryFrame | null
  if (!snapshot?.frame) return
  historyShare = snapshot.share
  const target: number = snapshot.guide - firstFrame
  if (target === pointer.value) return
  if (timeline[target]) {
    moveFrame(target)
    return
  }
  storeFrame()
  if (target === -1) {
    firstFrame--
    timeline.unshift(readView(snapshot.frame))
    pointer.value++
  } else if (target === timeline.length) timeline.push(readView(snapshot.frame))
  else {
    firstFrame = snapshot.guide
    timeline.splice(0, timeline.length, readView(snapshot.frame), copyView())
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
function saveCamera(): MapReading['back'] {
  const id: string | undefined = mapStepId.value
  return view.mapReading.back ?? (id ? { stepId: id, camera: { ...view.camera } } : undefined)
}
function resetCamera(): void {
  ui.pendingFocus = false
  view.focus = -1
  view.inspect = false
  view.camera = { x: 0, y: 0, scale: 0 }
}
export function home(): void {
  travel((): void => {
    view.checklist = undefined
    view.page = 'map'
    view.mapReading = { back: saveCamera() }
    resetCamera()
  })
}
export function openGameProgress(): void {
  travel((): void => {
    view.page = 'plan'
    view.planTab = 'currentRun'
    view.checklist = undefined
  })
}
export function page(p: Page, previewStep?: string): void {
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
  const stepId: string | undefined =
    previewStep ??
    (!savedGuide && view.page === 'map' && p === 'guide' ? view.mapReading.stepId : undefined)
  travel((): void => {
    view.page = p
    view.checklist = undefined
    view.scroll = stepId ? 0 : (savedGuide?.scroll ?? 0)
    view.walkReading = stepId ? { previewId: stepId } : savedGuide?.walkReading
    if (p === 'map' && view.focus < 0 && view.key !== START && !view.camera.scale)
      centerAt(fromGroup(view.key, view.origin))
  })
}
export function showGroup(key: string, scope: Page = view.page, origin: string = ''): void {
  if (!enough(key)) return
  travel((): void => {
    view.page = scope === 'plan' ? 'guide' : scope
    view.checklist = undefined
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
    view.mapReading = {}
    view.source = undefined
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
export function trace(request: Target, scope: Page = 'map'): void {
  if (!targetVisible(request)) return
  const origin: string = goalOrigin(request)
  const target: Target =
    request.action && !actionFor(request.id, origin, request.action)
      ? { ...request, action: actionFor(request.id, origin)?.id }
      : request
  const source: ListSource | undefined = ui.list ?? captureSource(view, docArea(), target.id) ?? view.source
  const point: number | undefined = targetPoint(target)
  const key: string = goalGroup(target)
  const destination: EventDestination | undefined = eventTarget(
    target.id,
    origin,
    prefs.level,
    target.action,
  )?.destination
  travel((): void => {
    view.page = scope
    view.key = key
    view.track = { ...target, origin }
    view.source = source
    view.checklist = undefined
    if (destination === 'gallery') {
      view.checklist = destination
      view.page = 'gallery'
      view.memoryFilter = 'missing'
      view.galleryQuery = ''
      view.gallery = ALL
    } else if (destination === 'endings') {
      view.checklist = destination
      view.page = 'achievements'
    }
    view.origin = origin
    view.mapReading = {}
    view.inspect = true
    if (point !== undefined) centerAt(point)
    else resetCamera()
  })
}
export function returnToSource(): void {
  const source: ListSource | undefined = ui.list ?? view.source
  if (!source) return
  travel((): void => {
    view.checklist = undefined
    applySource(view, source)
    guardLevel()
  })
  restoreScroll(source)
}
export function inspectAction(id: string, origin: string, action: string, point?: number): void {
  const site: MapEvent | undefined = eventTarget(id, origin, prefs.level, action)
  const owner: number | undefined = eventPoint(site)
  const focus: number | undefined = point ?? owner
  if (!site?.action || focus === undefined || (focus !== owner && focus !== replayPoint(site, prefs.level)))
    return
  inspect(focus, { origin, scene: { id, origin, action } })
}
export function inspect(id: number, reading: MapReading = {}): void {
  if (!visible(id, prefs.level)) {
    flash('protected')
    return
  }
  const source: ListSource | undefined = ui.list ?? view.source
  travel((): void => {
    const browsingRoute: boolean = reading.visit !== undefined
    const keep: boolean = !!view.track || !!reading.stepId || browsingRoute
    const endpoint: string | undefined =
      !view.track && browsingRoute ? stablePosition(routePlan.value.target) : undefined
    const back: MapReading['back'] = keep ? saveCamera() : undefined
    if (!keep) {
      const nextKey: string = vertices[id]!.key
      const via: string = nextKey === view.key ? view.origin : view.key
      view.origin = originAt(id, reading.origin ?? via)
      view.key = nextKey
    }
    const scene: MapActionTarget | undefined =
      browsingRoute && !view.track ? view.mapReading.scene : undefined
    const trail: string[] | undefined = browsingRoute ? view.mapReading.trail : undefined
    view.mapReading = { back, endpoint, trail, ...(scene && { scene }), ...reading }
    view.source = source
    view.checklist = undefined
    view.page = 'map'
    view.inspect = true
    centerAt(id)
  })
}
export function moveToStep(step: Step, index: number): void {
  const point: number = routeStepPoint(
    view.key,
    view.origin,
    view.track?.id ?? '',
    step,
    index,
    view.track?.action,
  )
  inspect(point, { stepId: step.id })
}
export function followMapStep(step: Step, index: number): void {
  const point: number = routeStepPoint(
    view.key,
    view.origin,
    view.track?.id ?? '',
    step,
    index,
    view.track?.action,
  )
  if (!visible(point, prefs.level)) return
  const savedCamera: MapReading['back'] = view.mapReading.back
  travel((): void => {
    view.page = 'map'
    view.inspect = true
    view.mapReading = { stepId: step.id }
    if (savedCamera && savedCamera.stepId === step.id) {
      ui.pendingFocus = false
      view.focus = point
      view.camera = savedCamera.camera
      view.mapReading.manual = true
    } else centerAt(point)
  })
}
export function openSharedView(link: Destination, replace: boolean = false): void {
  const route: SharedRoute | null = sharedRoute(link)
  if (!route || unlockTier(link) > prefs.level) return
  const target: Target | null =
    link.kind === 'route'
      ? null
      : { kind: link.kind, id: link.id, origin: route.origin, action: link.action }
  prefs.lang = link.lang
  if (link.page === 'preview' && target) {
    preview(target)
    return
  }
  const map: boolean = link.page === 'map'
  const point: number | undefined =
    link.point ?? (target ? targetPoint(target) : fromGroup(route.key, route.origin))
  travel((): void => {
    const retain: boolean = map && !!view.track
    view.mapReading = retain ? { back: saveCamera(), origin: route.origin } : {}
    if (map && link.action)
      view.mapReading.scene = { id: link.id, origin: route.origin, action: link.action }
    if (!retain) {
      if (view.track?.id !== target?.id || view.key !== route.key || view.origin !== route.origin)
        view.source = undefined
      if (view.mapReading.scene && point !== undefined) {
        view.key = vertices[point]!.key
        view.origin = originAt(point, route.origin)
        view.track = null
      } else {
        view.key = route.key
        view.origin = route.origin
        view.track = target
      }
    }
    view.page = map ? 'map' : 'guide'
    view.checklist = undefined
    if (point === undefined) resetCamera()
    else {
      centerAt(point)
      view.inspect = map
    }
    if (!map && link.stepId) view.walkReading = { previewId: link.stepId }
  }, replace)
}
export function closeTrace(): void {
  view.checklist = undefined
  view.inspect = false
  view.track = null
  view.focus = -1
  view.mapReading = {}
  view.source = undefined
}
export function clearMapSelection(camera: Camera = view.camera): void {
  if (!hasMapSelection.value) return
  const source: View['source'] = view.track ? undefined : view.source
  travel((): void => {
    closeTrace()
    view.source = source
    view.camera = { ...camera }
    ui.pendingFocus = false
  })
}
export function dismissMapSelection(camera: Camera): void {
  if (!hasMapSelection.value) return
  if (view.track) view.inspect = false
  else clearMapSelection(camera)
}
export function preview(
  target: Target,
  options: { ids?: readonly string[]; adjacent?: boolean } = {},
): void {
  if (!targetVisible(target)) {
    flash('protected')
    return
  }
  if (ui.modal !== 'preview' || !ui.preview) {
    ui.parents = []
    ui.list = captureSource(view, docArea(), target.id, options.ids)
  } else if (!options.adjacent) {
    const existing: number = ui.parents.findIndex(
      (prior: Target): boolean => prior.kind === target.kind && prior.id === target.id,
    )
    if (existing < 0) ui.parents.push(ui.preview)
    else {
      target = ui.parents[existing]!
      ui.parents.splice(existing)
    }
  } else if (ui.list && !ui.parents.length && options.ids) {
    ui.list.id = target.id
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
      if (view.track) inspect(fromGroup(hit.key, hit.key === view.key ? view.origin : ''))
      else showGroup(hit.key, 'map')
      break
    case 'node': {
      const [first]: number[] = rankRouteOccurrences(
        hit.anchor,
        view.key,
        view.origin,
        prefs.level,
        currentTrail.value,
      )
      if (first !== undefined) inspect(first)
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
  if (!enough(view.key) || (view.track && !targetVisible(view.track))) {
    view.key = START
    view.origin = ''
    closeTrace()
    resetCamera()
  } else if (view.focus >= 0 && !visible(view.focus, prefs.level)) {
    const point: number | undefined = view.track ? targetPoint(view.track) : undefined
    view.mapReading = {}
    if (point !== undefined) centerAt(point)
    else resetCamera()
  }
  if (view.source && view.source.chapter !== ALL && !enough(view.source.chapter)) view.source = undefined
  if (view.gallery !== ALL && !enough(view.gallery)) view.gallery = START
  if (view.badges !== ALL && !enough(view.badges)) view.badges = ALL
}
export function level(value: Tier): void {
  if (value < prefs.level) view.mapReading = {}
  prefs.level = value
  clearOverlay()
  ui.changes = []
  guardLevel()
}
export function groupMatches(key: string): boolean {
  return view.page === 'gallery'
    ? view.gallery === key
    : view.page === 'achievements'
      ? view.badges === key
      : view.key === key
}
