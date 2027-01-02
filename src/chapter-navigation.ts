import { nextTick, shallowReactive, shallowRef, watch, watchEffect } from 'vue'
import type { ShallowRef } from 'vue'
import { ALL, START, atTier } from './domain/catalog.ts'
import type { Step, Tier } from './domain/catalog.ts'
import { fromGroup, originAt, vertices, visible } from './domain/navigation.ts'
import type { WalkAction } from './domain/walk-actions.ts'
import { walkContextKey, walkSource } from './domain/walk-progress.ts'
import type { WalkContext, WalkProgress } from './domain/walk-progress.ts'
import { stepChapter } from './domain/walk-section.ts'
import { directionFor } from './domain/chapter-directions.ts'
import type { ChapterDirection } from './domain/chapter-directions.ts'
import type { IndexedOption } from './domain/option-search.ts'
import { captureSource } from './list-return.ts'
import type { ListSource } from './list-return.ts'
import { rememberPlannerReturn, takePlannerReturn } from './chapter-notices.ts'
import {
  bi,
  dismiss,
  goalLabel,
  inspect,
  level,
  mapStepId,
  mobile,
  navigationLifecycle,
  openSharedView,
  page,
  prefs,
  run,
  restorePageSource,
  showGuideStart,
  showGroup,
  stepsFor,
  targetVisible,
  ui,
  view,
} from './state.ts'
import {
  canSeeWalk,
  captureWalkContext,
  endCurrentFollowing,
  followedStepNumber,
  followWalkContext,
  prepareForestWalk,
  followingSession,
  getWalkProgress,
  loadWalkTurn,
  restoreFollowingSession,
  resumeWalkSession,
  saveWalkView,
  walkActionPreview,
  walkNotes,
} from './walk.ts'
import type { WalkTurn } from './walk.ts'
import type { FollowingSession } from './state.ts'
import { selectedWalkContext } from './walk-context.ts'
import { guideChapter } from './guide-reading.ts'

const LEVEL_CHANNEL: string = 'princess-guide.spoiler-range'

export interface FollowingPosition {
  key: string
  step: number
  target?: string
}

interface ChapterNavigation {
  chapter?: () => string | undefined
  openGuideTab?: () => void
  openTrackedGuide?: () => void
  openGuideStart?: () => void
  startForest?: (fromBeginning?: boolean) => Promise<void>
  openChapter?: (key: string) => void
  viewOption?: (option: IndexedOption) => void
  readableOption?: (option: IndexedOption) => boolean
  returnPlan?: () => void
  following?: (includeCameraMove?: boolean) => FollowingPosition | undefined
  resume?: () => void
}

export const chapterNavigation: ChapterNavigation = shallowReactive<ChapterNavigation>({})
const pendingOptions: ShallowRef<ReadonlySet<string>> = shallowRef(new Set())

export function directoryVisible(): boolean {
  return mobile.value ? ui.menu : !ui.collapsed
}

function viewedChapter(): string | undefined {
  if (view.page === 'guide' && view.guideStart) return
  if (view.page === 'map' && view.inspect) return vertices[view.focus]?.key ?? view.key
  if (view.page !== 'guide' || view.checklist) return view.key
  const option: IndexedOption | undefined = view.walkReading?.option
  if (option && canReadIndexedOption(option)) return option.key
  return guideChapter.value.key
}

function activeSession(): FollowingSession | undefined {
  const session: FollowingSession | null = followingSession.value
  if (!session || walkNotes.value[walkContextKey(session.context)]?.cursor === null) return
  return session
}

export function forestRecord(): WalkProgress | undefined {
  if (activeSession()) return
  const context: WalkContext = selectedWalkContext({ key: START, origin: '', track: null })
  if (walkNotes.value[walkContextKey(context)]) return getWalkProgress(context, stepsFor(context))
}

async function startForest(fromBeginning: boolean = false): Promise<void> {
  if (fromBeginning || activeSession()) {
    showGroup(START, 'guide', '', 'chapter')
    if (view.walkReading) view.walkReading.forest = true
    return
  }
  // 先确定开局记录，让第一屏只加载一次对应的菜单。
  const context: WalkContext = selectedWalkContext({ key: START, origin: '', track: null })
  if (!(await prepareForestWalk(context)) || view.page !== 'guide' || !view.guideStart || activeSession())
    return
  showGroup(START, 'guide')
  await followWalkContext(context, context)
}

function openGuideTab(): void {
  const session: FollowingSession | undefined = activeSession()
  if (session && canSeeWalk(session.context)) {
    if (view.page !== 'guide' || returnPosition() || view.checklist) resumeWalkSession('guide')
    else dismiss()
    return
  }
  showGuideStart()
}

export function trackedGuideStep(): string | undefined {
  if (!view.guideStart || activeSession() || !view.track || !targetVisible(view.track)) return
  const steps: Step[] = stepsFor(view)
  const progress: WalkProgress = getWalkProgress(view, steps)
  if (progress.finished) return
  const selected: Step | undefined = steps.find((step: Step): boolean => step.id === mapStepId.value)
  return (selected ?? steps[progress.index])?.id
}

function openTrackedGuide(): void {
  const step: string | undefined = trackedGuideStep()
  if (step) page('guide', step)
}

function saveChapterReading(): void {
  if (!(view.page === 'guide' && view.guideStart)) saveWalkView()
}

function viewedOrigin(key: string): string {
  const context: WalkContext | undefined = followingSession.value?.context
  if (view.page === 'map' && view.focus >= 0 && vertices[view.focus]?.key === key)
    return originAt(view.focus, view.mapReading.origin ?? view.origin)
  const played: string = run.value.active?.key === key ? run.value.active.origin : ''
  const preferred: string =
    key === view.key && !view.guideStart && !view.walkReading?.pickOrigin
      ? view.origin
      : context?.key === key
        ? context.origin
        : played
  return preferred && atTier(preferred, prefs.level) ? preferred : ''
}

function recordPlannerSource(): void {
  if (view.page !== 'plan') return
  const source: ListSource | undefined = captureSource(view, document.querySelector('.paper-scroll'), '')
  if (source) rememberPlannerReturn(source)
}

function browseChapter(key: string): void {
  if (key !== ALL && !atTier(key, prefs.level)) return
  recordPlannerSource()
  const origin: string = key === ALL ? '' : viewedOrigin(key)
  if (view.page === 'map') {
    const point: number = fromGroup(key, origin)
    inspect(point, { origin })
    return
  }
  const current: WalkContext | undefined = activeSession()?.context
  if (view.page === 'guide' && current?.key === key && current.origin === origin && canSeeWalk(current)) {
    resumeWalkSession('guide')
    return
  }
  showGroup(key, view.page, origin, 'chapter')
}

function returnPlanner(): void {
  const source: ListSource | undefined = takePlannerReturn()
  if (source) restorePageSource(source)
}

export function canReadIndexedOption(option: IndexedOption): boolean {
  if (option.level > prefs.level || !visible(option.point, prefs.level)) return false
  const { kind, id }: IndexedOption['destination'] = option.destination
  if (kind !== 'route' && !targetVisible({ kind, id })) return false
  if (prefs.reading.mode === 'full') return true
  return prefs.reading.mode === 'first' && pendingOptions.value.has(optionKey(option))
}

function optionKey(option: Pick<IndexedOption, 'option' | 'key' | 'origin'>): string {
  return JSON.stringify([option.option, option.key, option.origin])
}

function viewOption(option: IndexedOption): void {
  if (!canReadIndexedOption(option)) return
  recordPlannerSource()
  openSharedView({ ...option.destination, page: 'guide', lang: prefs.lang }, false, option)
}

function mapReadingAway(
  session: FollowingSession,
  step: Step | undefined,
  includeCameraMove: boolean,
): boolean {
  if (view.mapReading.browsing || view.mapReading.back) return true
  if (view.focus !== session.focus || session.page !== 'map') return true
  if (view.mapReading.stepId && view.mapReading.stepId !== step?.id) return true
  return (
    includeCameraMove &&
    session.page === 'map' &&
    view.mapReading.manual === true &&
    (view.camera.x !== session.camera.x ||
      view.camera.y !== session.camera.y ||
      view.camera.scale !== session.camera.scale)
  )
}

function returnPosition(includeCameraMove: boolean = false): FollowingPosition | undefined {
  const session: FollowingSession | undefined = activeSession()
  if (!session || !canSeeWalk(session.context)) return
  const { context }: FollowingSession = session
  const steps: Step[] = stepsFor(context)
  const position: WalkProgress = getWalkProgress(context, steps)
  const step: Step | undefined = steps[position.index]
  const current: boolean = walkContextKey(context) === walkContextKey(captureWalkContext())
  if (
    current &&
    view.page === 'guide' &&
    !view.guideStart &&
    !view.checklist &&
    !view.walkReading?.previewId
  )
    return
  if (current && view.page === 'map' && !mapReadingAway(session, step, includeCameraMove)) return
  const source: string = context.track
    ? stepChapter(context, step).key
    : (step?.scene ?? walkSource(context, position.index).key)
  if (!atTier(source, prefs.level)) return
  const path: ChapterDirection | undefined = directionFor(context, prefs.level)
  return {
    key: context.track ? source : context.key,
    step: followedStepNumber(context, steps),
    target: context.track ? goalLabel(context.track) : path ? bi(path.title) : undefined,
  }
}

function resume(): void {
  const scope: 'map' | 'guide' | undefined =
    view.page === 'map' || view.page === 'guide' ? view.page : undefined
  resumeWalkSession(scope)
}

function installReadingVisibility(): void {
  let hidden: string | undefined
  const channel: BroadcastChannel | undefined =
    'BroadcastChannel' in window ? new window.BroadcastChannel(LEVEL_CHANNEL) : undefined
  let received: Tier | undefined
  let previous: Tier = prefs.level
  channel?.addEventListener('message', (event: MessageEvent): void => {
    const tier: Tier = event.data as Tier
    if (tier === prefs.level || ![1, 2, 3, 4].includes(tier)) return
    received = tier
    level(tier)
  })
  const reconcileLevel = (): void => {
    const current: Tier = prefs.level
    if (current !== previous) {
      if (received !== current) channel?.postMessage(current)
      received = undefined
      previous = current
      walkActionPreview.value = undefined
    }
    const session: FollowingSession | null = followingSession.value
    if (!session) {
      hidden = undefined
      return
    }
    const key: string = walkContextKey(session.context)
    if (!canSeeWalk(session.context)) {
      hidden = key
      return
    }
    if (hidden === key) {
      hidden = undefined
      resumeWalkSession()
    } else hidden = undefined
  }
  navigationLifecycle.afterLevel = reconcileLevel
  reconcileLevel()
  watch(
    (): Tier => prefs.level,
    (): void => {
      void nextTick((): void => {
        const active: Element | null = document.activeElement
        if (active && active !== document.body && active.isConnected) return
        document
          .querySelector<HTMLElement>('.sidebar:not([inert]) [aria-current="location"]')
          ?.focus({ preventScroll: true })
      })
    },
    { flush: 'post' },
  )
  window.addEventListener('pagehide', saveChapterReading)
  watch(
    (): typeof prefs.reading.mode => prefs.reading.mode,
    (): void => {
      walkActionPreview.value = undefined
    },
  )
}

export function installChapterNavigation(): void {
  restoreFollowingSession()
  navigationLifecycle.beforeTravel = saveChapterReading
  navigationLifecycle.beforeLevel = saveChapterReading
  navigationLifecycle.endFollowing = endCurrentFollowing
  chapterNavigation.chapter = viewedChapter
  chapterNavigation.openGuideTab = openGuideTab
  chapterNavigation.openTrackedGuide = openTrackedGuide
  chapterNavigation.openGuideStart = showGuideStart
  chapterNavigation.startForest = startForest
  chapterNavigation.openChapter = browseChapter
  chapterNavigation.viewOption = viewOption
  chapterNavigation.readableOption = canReadIndexedOption
  chapterNavigation.returnPlan = returnPlanner
  chapterNavigation.following = returnPosition
  chapterNavigation.resume = resume
  installReadingVisibility()
  watch(
    (): boolean => view.page === 'plan',
    (planning: boolean): void => {
      if (planning) takePlannerReturn()
    },
    { immediate: true, flush: 'sync' },
  )
  watchEffect((onCleanup: (callback: () => void) => void): void => {
    pendingOptions.value = new Set()
    const session: FollowingSession | null = followingSession.value
    if (!session || prefs.reading.mode !== 'first' || !canSeeWalk(session.context)) return
    const key: string = walkContextKey(session.context)
    const steps: Step[] = stepsFor(session.context)
    const index: number = getWalkProgress(session.context, steps).index
    const revision: number | undefined = walkNotes.value[key]?.revision
    let active: boolean = true
    onCleanup((): void => {
      active = false
    })
    void loadWalkTurn(session.context, steps, index)
      .then((turn: WalkTurn): void => {
        if (!active || turn.expected?.revision !== revision) return
        pendingOptions.value = new Set(
          turn.actions.map((action: WalkAction): string =>
            optionKey({ option: action.option, key: action.scene, origin: action.origin }),
          ),
        )
      })
      .catch((): void => {})
  })
}
