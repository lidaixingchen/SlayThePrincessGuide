import { reactive, ref, computed, watch, nextTick } from 'vue'
import type { Ref, ComputedRef } from 'vue'
import { READER_KEY, readerData } from './journal.ts'
import {
  chapter,
  cell,
  achievements,
  variant,
  variants,
  chapterKey,
  chapterTier,
  atTier,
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
import { deliveryKnowledge, runMapConditions } from './domain/planner.ts'
import { runGoalEvent } from './domain/album.ts'
import { replayMapConditions } from './domain/map-replay.ts'
import { FINALE, BETWEEN } from './domain/catalog.ts'
import type { MapConditions } from './domain/map-path.ts'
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
import { readWalkProgress, walkContextKey, walkSource } from './domain/walk-progress.ts'
import { switchSection } from './domain/walk-section.ts'
import type { SectionReading, WalkSection } from './domain/walk-section.ts'
import { selectedWalkContext } from './walk-context.ts'
import { directionFor } from './domain/chapter-directions.ts'
import { locateMapVisit } from './map/visits.ts'
import type { MapLocation, VisitHint } from './map/visits.ts'
import { alignWalkMenu, confirmedMapRoute } from './domain/walk-map.ts'
import { createWalkRoute, currentWalkActions } from './domain/walk-actions.ts'
import type { WalkAction } from './domain/walk-actions.ts'
import { loadedChoices } from './sections.ts'
import type { ChoiceLookup } from './domain/choices.ts'
import type { WalkContext, WalkNote } from './domain/walk-progress.ts'
import type { IndexedOption } from './domain/option-search.ts'
import { captureSource, applySource, focusSource } from './list-return.ts'
import type { ListSource } from './list-return.ts'
import { isListHash, listHash } from './domain/list-location.ts'
import type { Filter, ListLocation, PlanTab } from './domain/list-location.ts'
import {
  collectionRows,
  commitMark,
  markIsCurrent,
  progress,
  run,
  storageIssue,
  walkIssues,
  storageStatus,
  walkNotes,
} from './progress-store.ts'
import type { MarkRevision } from './progress-store.ts'
export { progress, run } from './progress-store.ts'
export type { Filter, PlanTab } from './domain/list-location.ts'

export type Page = 'map' | 'guide' | 'gallery' | 'achievements' | 'plan'
export type Modal = 'progress' | 'help' | 'reference' | 'preview' | 'art' | 'shared' | 'reading' | ''
export type Target = {
  kind: 'memory' | 'achievement' | 'fact'
  id: string
  origin?: string
  action?: string
}
export interface Camera {
  x: number
  y: number
  scale: number
}
export interface WalkReading extends SectionReading {
  forest?: boolean
  option?: IndexedOption
  leaving?: boolean
  back?: { id: string; top: number; leaving: boolean }
  fromRoute?: {
    context: WalkContext
    reading?: Pick<WalkReading, 'previewId' | 'menu' | 'back' | 'leaving'>
  }
}
export interface MapActionTarget {
  id: string
  origin: string
  action: string
}
export interface MapReading extends VisitHint {
  resumed?: { kind: 'leave' | 'menu' | 'stage'; stops: readonly string[]; facts: MapConditions }
  browsing?: boolean
  scene?: MapActionTarget
  endpoint?: string
  origin?: string
  from?: { visit: number; origin: string }
  back?: { stepId: string; point: number; camera: Camera; key: string; revision?: number }
  manual?: boolean
}
export interface FollowingSession {
  context: WalkContext
  compact: boolean
  revision?: number
  page: 'guide' | 'map'
  source: ListSource | undefined
  scroll: number
  camera: Camera
  mapReading: MapReading
  focus: number
  stepId?: string
}
export interface View {
  mapReading: MapReading
  direction?: string
  guideStart?: boolean
  source?: ListSource
  checklist?: 'gallery' | 'endings'
  walkReading?: WalkReading
  page: Page
  key: string
  origin: string
  focus: number
  track: Target | null
  compactTracking: boolean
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
  languageChosen?: boolean
  dark: boolean
  level: Tier
  mini: boolean
}
interface UserData {
  preferences: Preferences
  view: View
}
type StoredView = Omit<View, 'focus'> & { position: string | null }
interface StoredData extends Omit<UserData, 'view'> {
  view: StoredView
}
export interface CollectionChange extends MarkRevision {
  kind: Checklist
  id: string
  checked: boolean
  reminderDismissed?: boolean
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
  compactTracking: false,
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
  view: initial(),
})
function storeView(frame: View): StoredView {
  const { focus, ...rest }: View = frame
  return { ...rest, position: stablePosition(focus) ?? null }
}
function readView(stored: StoredView): View {
  const { position, ...rest }: StoredView = stored
  const focus: number | undefined = position ? positionIndex(position) : undefined
  return { ...initial(), ...rest, focus: focus ?? -1, inspect: focus !== undefined && rest.inspect }
}
const initialData = (): UserData => {
  try {
    const json: string | null = readerData()
    if (json) {
      const data: StoredData = JSON.parse(json) as StoredData
      if (data.preferences && data.view) return { preferences: data.preferences, view: readView(data.view) }
    }
  } catch {
    return defaults()
  }
  return defaults()
}
const saved: UserData = initialData()
export const prefs: Preferences = reactive(saved.preferences)
export const view: View = reactive(saved.view)
export const hasGameProgress: ComputedRef<boolean> = computed(
  (): boolean => run.value.source !== 'unrecorded',
)
export const mobile: Ref<boolean> = ref(window.innerWidth <= BREAKPOINT)
export const navigationLifecycle: {
  beforeTravel?: () => void
  endFollowing?: () => void
  beforeLevel?: () => void
  afterLevel?: () => void
} = {}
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
export const localName = (key: string): string => (key === ALL ? t('chapterAll') : bi(chapter(key).title))
export const chapterTitle = (key: string): string =>
  t(partLabels[chapterTier(key)]) + ' · ' + localName(key)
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
export function currentGoalEvent(target: Target, origin: string): MapEvent | undefined {
  if (target.kind === 'fact') return
  return runGoalEvent(
    target.id,
    { origin, level: prefs.level, ...deliveryKnowledge(run.value) },
    target.action,
  )
}

export function stepsFor(context: WalkContext): Step[] {
  const { key, origin, track }: WalkContext = context
  return sharedSteps(
    {
      key,
      origin,
      direction: track ? undefined : context.direction,
      target: track ? goal(track) : null,
      targetId: track?.id ?? '',
      action: track?.action,
    },
    prefs.level,
    track ? currentGoalEvent(track, origin) : undefined,
  )
}
export const steps: ComputedRef<Step[]> = computed((): Step[] => stepsFor(view))
function targetPoint(target: Target): number | undefined {
  const key: string = goalGroup(target)
  const origin: string = goalOrigin(target)
  if (target.kind === 'fact') return focusAt(key, origin, goal(target).anchor)
  const point: number | undefined =
    eventPoint(currentGoalEvent(target, origin)) ?? locateMapGoal(key, origin, target.id, target.action)
  if (point === undefined || visible(point, prefs.level)) return point
  return mapRoute(key, origin, point, target.id, { action: target.action }).nodes.findLast(
    (id: number): boolean => visible(id, prefs.level),
  )
}
export function chapterConditions(key: string): MapConditions {
  if (key === FINALE || key === BETWEEN) return replayMapConditions(run.value)
  const record: MapConditions = runMapConditions(run.value, 'beforeActive')
  if (run.value.active?.key !== key) return record
  // 改道取决于进章前的经历，本章能否离开或继续等待则取决于存档中的菜单状态。
  const current: MapConditions = runMapConditions(run.value)
  return {
    ...record,
    canAttemptFlee: current.canAttemptFlee,
    wraithExplored: current.wraithExplored,
    clarityWaited: current.clarityWaited,
  }
}
export const runConditions: ComputedRef<MapConditions> = computed(
  (): MapConditions =>
    chapterConditions(view.page === 'map' ? (vertices[view.focus]?.key ?? view.key) : view.key),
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
export const routeContext: ComputedRef<WalkContext> = computed(
  (): WalkContext =>
    selectedWalkContext({
      key: view.key,
      origin: view.origin,
      track: view.track,
      ...(view.direction && { direction: view.direction }),
    }),
)

function followedPlan(plan: MapRouteResult): MapRouteResult {
  const context: WalkContext = routeContext.value
  const note: WalkNote | undefined = walkNotes.value[walkContextKey(context)]
  const route: MapRouteResult = confirmedMapRoute(plan, note)
  if (note?.cursor === null || !route.steps.length) return route
  const available: Step[] = steps.value
  const { index }: { index: number } = readWalkProgress(note, available)
  const choices: ChoiceLookup | undefined = loadedChoices(walkSource(context, index).key)
  if (!choices) return route
  const actions: WalkAction[] = currentWalkActions(
    createWalkRoute(context, available, (): ChoiceLookup => choices, chapterConditions(context.key)),
    note,
  )
  return alignWalkMenu(route, actions, prefs.level)
}

// 跟随位置与地图上的目标路线，共用可见范围、已确认选择和本步原文。
const followedRoute: ComputedRef<MapRouteResult> = computed((): MapRouteResult => {
  const target: number | undefined = view.track
    ? targetPoint(view.track)
    : view.direction && view.mapReading.stepId && view.focus >= 0
      ? view.focus
      : undefined
  const goalId: string | undefined = view.track?.id
  const plan: MapRouteResult = mapRoute(view.key, view.origin, target, goalId, {
    conditions: chapterConditions(view.key),
    action: view.track?.action,
  })
  if (!goalId) return followedPlan(plan)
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
  return followedPlan(plan)
})
export const routePlan: ComputedRef<MapRouteResult> = computed((): MapRouteResult => {
  if (view.track || view.mapReading.stepId) return followedRoute.value
  const scene: FocusedAction | undefined = sceneAction.value
  const endpoint: number | undefined = view.mapReading.endpoint
    ? positionIndex(view.mapReading.endpoint)
    : view.focus
  if (scene && endpoint === scene.point) {
    return mapRoute(scene.site.key, scene.target.origin, scene.point, scene.target.id, {
      action: scene.action.id,
      conditions: chapterConditions(scene.site.key),
    })
  }
  const target: number | undefined = view.focus < 0 ? undefined : endpoint
  return walkMapRoute(
    mapRoute(view.key, view.origin, target, '', { conditions: chapterConditions(view.key) }),
    view.mapReading.trail,
  )
})
export const hasMapSelection: ComputedRef<boolean> = computed(
  (): boolean => view.page === 'map' && (view.focus >= 0 || !!view.track),
)
export const currentTrail: ComputedRef<Route> = computed((): Route => {
  if (view.focus < 0 && !view.track) return { nodes: [], arrows: [] }
  const { nodes, arrows }: MapRouteResult = routePlan.value
  return { nodes, arrows }
})
export const mapLocation: ComputedRef<MapLocation> = computed((): MapLocation => {
  const location: MapLocation = locateMapVisit(routePlan.value, view.focus, view.mapReading)
  return previewingAction.value ? { ...location, stepId: undefined } : location
})
export const mapStepId: ComputedRef<string | undefined> = computed(
  (): string | undefined => mapLocation.value.stepId,
)
export const followingMapStep: ComputedRef<string | undefined> = computed((): string | undefined => {
  if (view.page !== 'map' || !view.inspect || view.mapReading.browsing || view.mapReading.back) return
  return view.mapReading.stepId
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
export async function mark(kind: Checklist, id: string): Promise<void> {
  const checked: boolean = !hasProgress(kind, id)
  const result: Awaited<ReturnType<typeof commitMark>> = await commitMark(
    kind,
    id,
    checked,
    collectionRows.value[kind].cleared,
  )
  if (result.status !== 'saved' || !result.value || !markIsCurrent(kind, id, result.value)) return
  const earlier: number = ui.changes.findIndex(
    (item: CollectionChange): boolean => item.kind === kind && item.id === id,
  )
  if (earlier >= 0) ui.changes.splice(earlier, 1)
  ui.changes.unshift({ kind, id, checked, ...result.value })
}
export async function undoMark(previous: CollectionChange | undefined = ui.changes[0]): Promise<void> {
  if (!previous) return
  await commitMark(previous.kind, previous.id, !previous.checked, previous.cleared, previous.item)
}
watch(
  collectionRows,
  (): void => {
    ui.changes = ui.changes.filter((item: CollectionChange): boolean =>
      markIsCurrent(item.kind, item.id, item),
    )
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
watch(storageIssue, (issue: typeof storageIssue.value): void => {
  if (issue) flash(issue.status === 'conflict' ? 'progressConflict' : 'progressWriteFailed')
})
watch(walkIssues, (issues: typeof walkIssues.value, before: typeof walkIssues.value): void => {
  if (Object.keys(issues).some((key: string): boolean => issues[key]?.revision !== before[key]?.revision))
    flash('walkReview')
})
watch(storageStatus, (status: typeof storageStatus.value): void => {
  ui.error = status === 'unavailable'
})
function persist(): void {
  try {
    const reading: WalkReading | undefined = view.walkReading
    const payload: StoredData = {
      view: storeView({
        ...view,
        walkReading: reading?.previewId || reading?.option ? reading : undefined,
      }),
      preferences: prefs,
    }
    localStorage.setItem(READER_KEY, JSON.stringify(payload))
  } catch {
    ui.error = true
  }
}
watch(
  [view, prefs],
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
  prefs.languageChosen = true
  prefs.lang = lang
}
export const suggestWelcomeLanguage = (lang: Language): void => {
  if (!prefs.languageChosen) prefs.lang = lang
}
export const changeLanguage = (): void => setLanguage(reverse(prefs.lang))
const copyView = (): View => JSON.parse(JSON.stringify(view)) as View
export type PreviewControl = 'delivery' | 'entry'
interface PreviewReturn {
  target: Target
  parents: Target[]
  list?: ListSource
  top: number
  control: PreviewControl
}
interface Visit extends View {
  detail?: PreviewReturn
}
const timeline: Visit[] = [copyView()]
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
let listLocationInstalled: boolean = false
export const hasBack: ComputedRef<boolean> = computed((): boolean => pointer.value > 0)
export const hasNext: ComputedRef<boolean> = computed((): boolean => pointer.value < maximum.value)
const docArea = (): HTMLElement | null => document.querySelector<HTMLElement>('.paper-scroll')
function storeFrame(): void {
  const region: HTMLElement | null = docArea()
  if (region) view.scroll = region.scrollTop
  const detail: PreviewReturn | undefined = timeline[pointer.value]?.detail
  const frame: Visit = copyView()
  if (
    detail &&
    ui.modal === 'preview' &&
    detail.target.kind === ui.preview?.kind &&
    detail.target.id === ui.preview.id
  )
    frame.detail = detail
  timeline[pointer.value] = frame
}
function savePosition(push: boolean): void {
  if (!nativeNavigation) return
  const snapshot: HistoryFrame = {
    guide: firstFrame + pointer.value,
    frame: storeView(timeline[pointer.value]!),
    share: historyShare,
  }
  try {
    const url: string | undefined = listLocationInstalled ? listAddress(currentListHash()) : undefined
    if (push) history.pushState(snapshot, '', url)
    else history.replaceState(snapshot, '', url)
  } catch {
    nativeNavigation = false
  }
}
savePosition(false)

function currentListHash(): string {
  if (!prefs.reading.chosen || view.checklist) return ''
  if (view.page === 'plan') return listHash({ page: view.page, tab: view.planTab })
  if (view.page === 'gallery') {
    return listHash({
      page: view.page,
      chapter: view.gallery,
      filter: view.memoryFilter,
      query: view.galleryQuery,
    })
  }
  if (view.page === 'achievements') {
    return listHash({
      page: view.page,
      chapter: view.badges,
      filter: view.awardFilter,
      query: view.awardQuery,
    })
  }
  return ''
}
function listAddress(hash: string): string | undefined {
  if (!prefs.reading.chosen || hash === location.hash || (location.hash && !isListHash(location.hash)))
    return
  const url: URL = new URL(location.href)
  url.hash = hash
  return url.href
}
export function installListLocation(): void {
  listLocationInstalled = true
  watch(
    currentListHash,
    (hash: string): void => {
      if (!listAddress(hash)) return
      storeFrame()
      savePosition(false)
    },
    { immediate: true },
  )
}
export function restoreListLocation(destination: ListLocation, newEntry: boolean): void {
  if (!newEntry && listHash(destination) === currentListHash()) {
    if (listLocationInstalled && listAddress(currentListHash())) savePosition(false)
    return
  }
  const apply = (): void => {
    view.page = destination.page
    view.checklist = undefined
    if (destination.page === 'plan') view.planTab = destination.tab
    else if (destination.page === 'gallery') {
      view.gallery = destination.chapter
      view.memoryFilter = destination.filter
      view.galleryQuery = destination.query
    } else {
      view.badges = destination.chapter
      view.awardFilter = destination.filter
      view.awardQuery = destination.query
    }
  }
  if (newEntry) travel(apply, true)
  else {
    apply()
    view.scroll = 0
    view.walkReading = undefined
    view.guideStart = undefined
    timeline[pointer.value] = copyView()
    savePosition(false)
    restoreScroll()
  }
}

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
function travel(change: () => void, replace: boolean = false, detail?: PreviewReturn): void {
  navigationLifecycle.beforeTravel?.()
  storeFrame()
  if (detail) timeline[pointer.value]!.detail = JSON.parse(JSON.stringify(detail)) as PreviewReturn
  if (!replace) savePosition(false)
  const reuse: boolean = replace && !!historyShare && history.state?.share === historyShare
  historyShare = undefined
  dismiss()
  view.scroll = 0
  view.walkReading = undefined
  view.guideStart = undefined
  const previousTrack: Target | null = view.track
  const previousSource: ListSource | undefined = view.source
  change()
  if ((view.track && view.track !== previousTrack) || view.source !== previousSource)
    view.compactTracking = false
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
  const guideStart: boolean | undefined = view.guideStart
  travel((): void => {
    historyShare = hash
    view.scroll = scroll
    view.walkReading = reading
    view.guideStart = guideStart
  }, replace)
}
export function historyStep(direction: -1 | 1): void {
  if ((direction < 0 && !hasBack.value) || (direction > 0 && !hasNext.value)) return
  if (nativeNavigation) history.go(direction)
  else moveFrame(pointer.value + direction)
}
function moveFrame(target: number): void {
  const fromMap: boolean = view.page === 'map'
  const source: ListSource | undefined = view.source
  storeFrame()
  dismiss()
  ui.pendingFocus = false
  pointer.value = target
  view.walkReading = undefined
  view.guideStart = undefined
  view.source = undefined
  view.checklist = undefined
  const { detail, ...destination }: Visit = timeline[pointer.value]!
  Object.assign(view, structuralCopy(destination))
  guardLevel()
  restoreScroll(source)
  if (detail && targetVisible(detail.target) && (!detail.target.origin || enough(detail.target.origin))) {
    ui.list = detail.list
    ui.parents = detail.parents.filter(targetVisible)
    ui.preview = detail.target
    ui.modal = 'preview'
    void nextTick((): void => {
      if (ui.modal !== 'preview' || ui.preview?.id !== detail.target.id) return
      const dialog: HTMLElement | null = document.querySelector('dialog.modal-preview')
      const body: HTMLElement | null | undefined = dialog?.querySelector('.detail-scroll')
      if (body) body.scrollTop = detail.top
      const action: HTMLElement | null | undefined = dialog?.querySelector(
        `[data-preview-progress="${detail.control}"]`,
      )
      const focus: HTMLElement | null | undefined =
        action ??
        dialog?.querySelector('[data-preview-path], [data-preview-entry]') ??
        dialog?.querySelector('#dialog-title')
      focus?.focus()
    })
  } else if (fromMap && view.page === 'guide' && !view.checklist && !view.guideStart) {
    void nextTick((): void => {
      document.querySelector<HTMLElement>('.walk-locate')?.focus({ preventScroll: true })
    })
  }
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
document.addEventListener('visibilitychange', (): void => {
  if (document.visibilityState !== 'hidden') return
  storeFrame()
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
  if (view.mapReading.back || view.mapReading.browsing) return view.mapReading.back
  const id: string | undefined = mapStepId.value
  if (!id) return
  const key: string = walkContextKey(routeContext.value)
  return {
    stepId: id,
    point: view.focus,
    camera: { ...view.camera },
    key,
    revision: walkNotes.value[key]?.revision,
  }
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
function showGameProgress(): void {
  view.page = 'plan'
  view.planTab = 'currentRun'
  view.checklist = undefined
}
export function openGameProgress(): void {
  travel(showGameProgress)
}
export function reviewFromPreview(target: Target, control: PreviewControl, top: number): void {
  travel(showGameProgress, false, { target, control, top, parents: ui.parents, list: ui.list })
}
export function showGuideStart(): void {
  if (view.page === 'guide' && view.guideStart) {
    dismiss()
    return
  }
  travel((): void => {
    view.page = 'guide'
    view.guideStart = true
    view.checklist = undefined
  })
}
export function page(p: Page, previewStep?: string): void {
  if (p === view.page && !previewStep) {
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
export function openDirection(context: WalkContext): void {
  travel((): void => {
    view.page = 'guide'
    view.checklist = undefined
    view.key = context.key
    view.origin = context.origin
    view.direction = context.direction
    view.track = null
    view.source = undefined
    view.mapReading = {}
    resetCamera()
  })
}

export function showGroup(
  key: string,
  scope: Page = view.page,
  origin: string = '',
  section?: WalkSection,
  fromRoute?: WalkReading['fromRoute'],
): void {
  if (key !== ALL && !enough(key)) return
  const finishTracking: boolean =
    !section &&
    scope === 'guide' &&
    view.page === 'guide' &&
    key === view.key &&
    origin === view.origin &&
    !!view.track
  if (finishTracking) navigationLifecycle.endFollowing?.()
  const previousOrigin: string = view.origin
  const chapterCollection: boolean = view.page === 'guide'
  const reading: WalkReading | undefined =
    view.page === 'guide' && view.key === key && !view.track ? view.walkReading : undefined
  travel((): void => {
    view.page = scope === 'plan' ? 'guide' : scope
    view.checklist = undefined
    if (scope === 'achievements') {
      view.badges = key
      if (chapterCollection) {
        view.awardFilter = 'displayAll'
        view.awardQuery = ''
      }
      return
    }
    if (scope === 'gallery') {
      view.gallery = key
      if (chapterCollection) {
        view.memoryFilter = 'displayAll'
        view.galleryQuery = ''
      }
      return
    }
    view.mapReading = {}
    if (!section) view.source = undefined
    view.key = key
    view.origin = variant(key, origin).origin
    view.direction = undefined
    view.track = null
    view.inspect = scope === 'map'
    if ((section || finishTracking) && view.page === 'guide') {
      view.walkReading = switchSection(
        key,
        stepsFor(view),
        section ?? 'chapter',
        view.origin,
        previousOrigin,
        reading,
      )
      if (view.walkReading) view.walkReading.fromRoute = fromRoute ?? reading?.fromRoute
      if (
        !origin &&
        view.walkReading &&
        variants[key]!.filter((v: Variant): boolean => !!v.origin && enough(v.origin)).length > 1
      )
        view.walkReading.pickOrigin = true
    }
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
    } else {
      view.badges = ALL
    }
  })
}
export function trace(request: Target, scope: Page = 'map', reading?: WalkReading): void {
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
    view.direction = undefined
    view.track = { ...target, origin }
    view.walkReading = reading
    view.source = source
    view.checklist = undefined
    if (scope === 'guide' && (destination === 'gallery' || destination === 'endings')) {
      view.checklist = destination
    } else if (destination === 'gallery') {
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
  if (source) restorePageSource(source)
}
export function restorePageSource(source: ListSource): void {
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
      view.direction = undefined
      const via: string = nextKey === view.key ? view.origin : view.key
      view.origin = originAt(id, reading.origin ?? via)
      view.key = nextKey
    }
    const scene: MapActionTarget | undefined =
      browsingRoute && !view.track ? view.mapReading.scene : undefined
    const trail: string[] | undefined = browsingRoute ? view.mapReading.trail : undefined
    view.mapReading = { back, endpoint, trail, ...(scene && { scene }), ...reading, browsing: true }
    view.source = source
    view.checklist = undefined
    view.page = 'map'
    view.inspect = true
    centerAt(id)
  })
}
export function focusedStepPoint(step: Step, index: number): number {
  const plan: MapRouteResult = followedRoute.value
  return (
    plan.steps.find((entry: MapStepLocation): boolean => entry.id === step.id)?.point ??
    routeStepPoint(view.key, view.origin, view.track?.id ?? '', step, index, view.track?.action)
  )
}

export function restoreFollowingPosition(
  session: FollowingSession,
  destination: 'guide' | 'map',
  step: Step | undefined,
  index: number,
): void {
  travel((): void => {
    const { key, origin, track }: WalkContext = session.context
    view.page = destination
    view.key = key
    view.origin = origin
    view.direction = session.context.direction
    view.track = track ? { ...track, origin } : null
    view.source = session.source
    view.checklist = undefined
    view.mapReading = {}
    const sameStep: boolean = !!step && step.id === session.stepId && destination === session.page
    if (destination === 'guide') {
      view.scroll = sameStep ? session.scroll : 0
      resetCamera()
      return
    }
    if (!step) {
      resetCamera()
      return
    }
    // 刷新后章节原文可能仍在加载。相同操作沿用保存时的视角，待菜单可读后再对齐位置。
    const sameMenu: boolean =
      sameStep &&
      session.mapReading.stepId === step.id &&
      session.revision === walkNotes.value[walkContextKey(session.context)]?.revision
    const restoreMenu: boolean =
      sameMenu &&
      !loadedChoices(walkSource(session.context, index).key) &&
      visible(session.focus, prefs.level)
    const point: number = restoreMenu ? session.focus : focusedStepPoint(step, index)
    if (!visible(point, prefs.level)) {
      resetCamera()
      return
    }
    view.inspect = true
    if (sameMenu && point === session.focus) {
      view.camera = { ...session.camera }
      view.focus = point
      view.mapReading = { ...session.mapReading, stepId: step.id, manual: true }
      ui.pendingFocus = false
      ui.revision++
    } else {
      view.mapReading = { stepId: step.id }
      centerAt(point)
    }
  })
}

export function moveToStep(step: Step, index: number): void {
  inspect(focusedStepPoint(step, index), { stepId: step.id })
}
export function focusLoadedMenu(point: number): boolean {
  if (view.focus === point || !followingMapStep.value) return false
  if (view.mapReading.manual) view.focus = point
  else centerAt(point)
  storeFrame()
  savePosition(false)
  return true
}
export function followMapStep(step: Step, index: number): void {
  const point: number = focusedStepPoint(step, index)
  if (!visible(point, prefs.level)) return
  const savedCamera: MapReading['back'] = view.mapReading.back
  const key: string = walkContextKey(routeContext.value)
  travel((): void => {
    view.page = 'map'
    view.inspect = true
    view.mapReading = { stepId: step.id }
    if (
      savedCamera &&
      savedCamera.key === key &&
      savedCamera.stepId === step.id &&
      savedCamera.point === point &&
      savedCamera.revision === walkNotes.value[key]?.revision
    ) {
      ui.pendingFocus = false
      view.focus = point
      view.camera = savedCamera.camera
      view.mapReading.manual = true
    } else centerAt(point)
  })
}
export function openSharedView(link: Destination, replace: boolean = false, option?: IndexedOption): void {
  const route: SharedRoute | null = sharedRoute(link)
  if (!route || unlockTier(link) > prefs.level) return
  const target: Target | null =
    link.kind === 'route'
      ? null
      : { kind: link.kind, id: link.id, origin: route.origin, action: link.action }
  if (link.page === 'preview' && target) {
    preview(target)
    return
  }
  const map: boolean = link.page === 'map'
  const checklist: EventDestination | undefined =
    !map && target && !link.stepId
      ? eventTarget(target.id, route.origin, prefs.level, target.action)?.destination
      : undefined
  const point: number | undefined =
    link.point ?? (target ? targetPoint(target) : fromGroup(route.key, route.origin))
  travel((): void => {
    const retain: boolean = map && !!view.track
    view.mapReading = retain
      ? { back: saveCamera(), origin: route.origin, browsing: true }
      : { browsing: map }
    if (map && link.action)
      view.mapReading.scene = { id: link.id, origin: route.origin, action: link.action }
    if (!retain) {
      view.direction = route.direction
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
    view.checklist = checklist === 'gallery' || checklist === 'endings' ? checklist : undefined
    if (point === undefined) resetCamera()
    else {
      centerAt(point)
      view.inspect = map
    }
    if (!map && !view.checklist) {
      const previewId: string | undefined = link.stepId ?? stepsFor(view)[0]?.id
      view.walkReading = { previewId, option, section: link.section, menu: link.menu }
    }
  }, replace)
}
export function closeTrace(): void {
  view.checklist = undefined
  view.direction = undefined
  view.inspect = false
  view.track = null
  view.focus = -1
  view.mapReading = {}
  view.source = undefined
}
export function clearMapSelection(camera: Camera = view.camera, stopFollowing: boolean = false): void {
  if (!hasMapSelection.value) return
  if (stopFollowing) navigationLifecycle.endFollowing?.()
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
type ReferenceSection = 'endingRules' | 'redRules' | 'cross'
export const referenceTabs: ReferenceSection[] = ['endingRules', 'redRules', 'cross']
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
  if (view.direction && !directionFor(view, prefs.level)) {
    view.direction = undefined
    view.walkReading = switchSection(view.key, stepsFor(view), 'chapter', view.origin, view.origin)
    view.mapReading = {}
  }
  if (!enough(view.key) || (view.track && !targetVisible(view.track))) {
    view.key = START
    view.origin = ''
    view.walkReading = undefined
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
  navigationLifecycle.beforeLevel?.()
  if (value < prefs.level) view.mapReading = {}
  prefs.level = value
  clearOverlay()
  ui.changes = []
  guardLevel()
  navigationLifecycle.afterLevel?.()
}
export function groupMatches(key: string): boolean {
  return view.page === 'gallery'
    ? view.gallery === key
    : view.page === 'achievements'
      ? view.badges === key
      : view.key === key
}
