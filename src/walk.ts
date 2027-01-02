import { computed, shallowReactive, shallowRef, watchEffect } from 'vue'
import type { ComputedRef, ShallowRef } from 'vue'
import { atTier, START, STRANGER, variant } from './domain/catalog.ts'
import type { Step } from './domain/catalog.ts'
import { actionFor } from './domain/map-actions.ts'
import { directionFor } from './domain/chapter-directions.ts'
import type { ChapterDirection } from './domain/chapter-directions.ts'
import type { DirectionMatch } from './domain/direction-choices.ts'
import type { MapAction } from './domain/map-actions.ts'
import { replayConfirmationText } from './i18n/album.ts'
import { canConfirmReplay } from './domain/map-replay.ts'
import { walkGuidance } from './domain/walk-guidance.ts'
import type { WalkGuidance } from './domain/walk-guidance.ts'
import { knownFacts } from './domain/route-session.ts'
import { solutionInScope, visible } from './domain/navigation.ts'
import { routeStepPoint } from './domain/sharing.ts'
import { followingSection, sectionWindow } from './domain/walk-section.ts'
import type { WalkSection } from './domain/walk-section.ts'
import { getChoices } from './sections.ts'
import type { ChoiceLookup, Alternative } from './domain/choices.ts'
import {
  chapterConditions,
  followMapStep,
  followingMapStep,
  routeContext,
  moveToStep,
  openDirection,
  prefs,
  restoreFollowingPosition,
  run,
  showGroup,
  stepsFor,
  targetVisible,
  trace,
  ui,
  view,
} from './state.ts'
import type { FollowingSession, Target, WalkReading } from './state.ts'
import { branchBase, selectBranch, selectedWalkContext, walkBranches } from './walk-context.ts'
import type { SavedWalk } from './walk-context.ts'
import {
  commitWalk,
  isLatestConfirmation,
  runRevision,
  storageStatus,
  walkNotes,
} from './progress-store.ts'
import {
  beginForestWalk,
  branchAtMenu,
  createWalkRoute,
  walkStepState,
  currentWalkActions,
  confirmWalkAction,
  copyWalkPrefix,
} from './domain/walk-actions.ts'
import type {
  WalkAction,
  WalkActionIdentity,
  WalkConditions,
  WalkMenuStart,
  WalkRoute,
  WalkStepState,
} from './domain/walk-actions.ts'
import { woodsLeave } from './domain/menu-opening.ts'
import {
  previousWalkNote,
  readWalkProgress,
  startWalkAt,
  walkContextKey,
  walkSource,
} from './domain/walk-progress.ts'
import type { WalkContext, WalkProgress, WalkNote, WalkSource } from './domain/walk-progress.ts'

export { walkNotes }
const DISPLAY_STORAGE_PREFIX: string = 'princess-guide.walk-display.'
const FOLLOW_STORAGE_KEY: string = 'princess-guide.following-view'
const displayByMode: Map<string, WalkDisplay> = shallowReactive(new Map<string, WalkDisplay>())

export type WalkDisplay = 'all' | 'step'
export interface CompanionSession {
  context: WalkContext
  steps: Step[]
  reading?: WalkReading
}
export const companionSession: ShallowRef<CompanionSession | null> = shallowRef(null)

function pinnedCompanion(context: WalkContext, reading?: WalkReading): CompanionSession {
  const steps: ComputedRef<Step[]> = computed((): Step[] => stepsFor(context))
  return {
    context,
    reading,
    get steps(): Step[] {
      return steps.value
    },
  }
}

export const followingSession: ShallowRef<FollowingSession | null> = shallowRef(null)
export const walkActionPreview: ShallowRef<WalkAction | undefined> = shallowRef()
interface FollowRequest {
  target: WalkContext
  source: WalkContext
}
const followConflict: ShallowRef<FollowRequest | undefined> = shallowRef()

function inFollowScope(): boolean {
  return (view.page === 'guide' || view.page === 'map') && !view.guideStart && !view.checklist
}

watchEffect((): void => {
  const request: FollowRequest | undefined = followConflict.value
  if (
    request &&
    (!inFollowScope() ||
      branchBase(captureWalkContext()) !== branchBase(request.target) ||
      !canSeeWalk(request.target) ||
      !canSeeWalk(request.source))
  )
    dismissFollowConflict()
})

export function currentFollowConflict(): FollowRequest | undefined {
  const request: FollowRequest | undefined = followConflict.value
  if (
    request &&
    inFollowScope() &&
    walkContextKey(captureWalkContext()) === walkContextKey(request.target) &&
    canSeeWalk(request.target) &&
    canSeeWalk(request.source)
  )
    return request
}

export function dismissFollowConflict(): void {
  followConflict.value = undefined
}

export function captureWalkContext(): WalkContext {
  const context: WalkContext = routeContext.value
  return { ...context, track: context.track ? { ...context.track } : null }
}

export function canSeeWalk(context: WalkContext): boolean {
  return (
    atTier(context.key, prefs.level) &&
    (!context.direction || !!directionFor(context, prefs.level)) &&
    (!context.origin || atTier(context.origin, prefs.level)) &&
    (!context.track || targetVisible(context.track))
  )
}

export function getWalkProgress(context: WalkContext, steps: readonly Step[]): WalkProgress {
  return readWalkProgress(walkNotes.value[walkContextKey(context)], steps)
}

export function followedSection(context: WalkContext, steps: readonly Step[]): WalkSection | undefined {
  if (!context.track) return followingSection(context.key, steps, walkNotes.value[walkContextKey(context)])
}

export function followedStepNumber(context: WalkContext, steps: Step[]): number {
  const selected: WalkSection | undefined = followedSection(context, steps)
  const progress: WalkProgress = getWalkProgress(context, steps)
  return sectionWindow(context.key, steps, progress, selected).progress.index + 1
}

export function savedWalkChoices(context: WalkContext, steps: readonly Step[]): SavedWalk[] {
  const target: Target | null = context.track
  if (
    !canSeeWalk(context) ||
    (target && !solutionInScope(target.id, prefs.level, context.origin, target.action))
  )
    return []
  return walkBranches(context, steps, walkNotes.value, (step: Step, index: number): boolean =>
    visible(
      routeStepPoint(context.key, context.origin, target?.id ?? '', step, index, target?.action),
      prefs.level,
    ),
  )
}

export function resumeSavedWalk(context: WalkContext): boolean {
  const current: WalkContext = captureWalkContext()
  if (view.page !== 'guide' || view.checklist || branchBase(current) !== branchBase(context)) return false
  const name: string = walkContextKey(context)
  const choice: SavedWalk | undefined = savedWalkChoices(current, stepsFor(current)).find(
    (entry: SavedWalk): boolean => walkContextKey(entry.context) === name,
  )
  if (!choice) return false
  saveWalkView()
  selectBranch(choice.context)
  followConflict.value = undefined
  walkActionPreview.value = undefined
  view.walkReading = undefined
  rememberFollowing(choice.context)
  return true
}

function rememberFollowing(context: WalkContext): void {
  if (walkContextKey(captureWalkContext()) !== walkContextKey(context)) return
  if (view.page !== 'map' && view.page !== 'guide') return
  const steps: Step[] = stepsFor(context)
  const previous: FollowingSession | null = followingSession.value
  const compact: boolean =
    !!previous?.compact && walkContextKey(previous.context) === walkContextKey(context)
  setFollowingSession({
    context,
    compact,
    revision: walkNotes.value[walkContextKey(context)]?.revision,
    page: view.page,
    source: view.source,
    scroll: document.querySelector<HTMLElement>('.paper-scroll')?.scrollTop ?? view.scroll,
    camera: { ...view.camera },
    mapReading: { ...view.mapReading },
    focus: view.focus,
    stepId: steps[getWalkProgress(context, steps).index]?.id,
  })
}

function setFollowingSession(session: FollowingSession | null): void {
  followingSession.value = session
  try {
    if (session) sessionStorage.setItem(FOLLOW_STORAGE_KEY, JSON.stringify(session))
    else sessionStorage.removeItem(FOLLOW_STORAGE_KEY)
  } catch {
    // 当前标签页仍可恢复正在跟随的路线。
  }
}

export function restoreFollowingSession(): void {
  try {
    const saved: string | null = sessionStorage.getItem(FOLLOW_STORAGE_KEY)
    if (saved) followingSession.value = JSON.parse(saved) as FollowingSession
  } catch {
    followingSession.value = null
  }
}

export function collapseFollowing(): void {
  const session: FollowingSession | null = followingSession.value
  if (session) setFollowingSession({ ...session, compact: true })
}

export function endFollowing(): void {
  followConflict.value = undefined
  setFollowingSession(null)
}

export function endCurrentFollowing(): void {
  const session: FollowingSession | null = followingSession.value
  if (session && walkContextKey(session.context) === walkContextKey(captureWalkContext())) endFollowing()
}

export function saveWalkView(): void {
  const context: WalkContext | undefined = followingSession.value?.context
  if (
    context &&
    canSeeWalk(context) &&
    (view.page === 'guide' ? !view.walkReading?.previewId : !!followingMapStep.value)
  )
    rememberFollowing(context)
}

export function resumeWalkSession(scope?: 'guide' | 'map'): void {
  const session: FollowingSession | null = followingSession.value
  if (!session || !canSeeWalk(session.context)) return
  const destination: 'map' | 'guide' = scope ?? session.page
  selectBranch(session.context)
  const steps: Step[] = stepsFor(session.context)
  const index: number = getWalkProgress(session.context, steps).index
  restoreFollowingPosition(session, destination, steps[index], index)
  if (destination === 'guide') {
    window.requestAnimationFrame((): void => {
      document.querySelector<HTMLElement>('.walk-current-heading h3')?.focus({ preventScroll: true })
    })
  }
  rememberFollowing(session.context)
}

export interface WalkTurn {
  needsDelivery: boolean
  blocked: boolean
  guidance: WalkGuidance
  replay?: MapAction
  runRevision: number
  expected: WalkNote | undefined
  route: WalkRoute
  actions: WalkAction[]
}

export async function loadWalkTurn(
  context: WalkContext,
  steps: readonly Step[],
  index?: number,
  preview: boolean = false,
): Promise<WalkTurn> {
  const expected: WalkNote | undefined = walkNotes.value[walkContextKey(context)]
  const position: number = index ?? readWalkProgress(expected, steps).index
  const target: Target | null = context.track
  const actionId: string | undefined = steps[position]?.action
  const action: MapAction | undefined =
    target && actionId ? actionFor(target.id, context.origin, actionId) : undefined
  const replay: MapAction | undefined = action?.mode === 'replay' ? action : undefined
  const needsDelivery: boolean = !!replay && !canConfirmReplay(run.value, replay)
  const atRevision: number = runRevision.value
  const source: WalkSource = walkSource(context, position)
  const lookup: ChoiceLookup = await getChoices(source.key)
  const route: WalkRoute = createWalkRoute(
    context,
    steps,
    (): ChoiceLookup => lookup,
    chapterConditions(context.key),
  )
  const current: WalkNote | undefined = preview ? startWalkAt(undefined, steps, position) : expected
  const step: WalkStepState = needsDelivery ? { actions: [], blocked: [] } : walkStepState(route, current)
  const { actions, blocked }: WalkStepState = step
  if (replay) {
    for (const choice of actions) {
      if (choice.option === 'continue')
        choice.item = { ...choice.item, label: replayConfirmationText(replay) }
    }
  }
  return {
    route,
    expected,
    actions,
    blocked: !!blocked.length,
    guidance: walkGuidance(route, current, position, step),
    runRevision: atRevision,
    needsDelivery,
    replay,
  }
}

async function loadRoute(context: WalkContext, steps: readonly Step[]): Promise<WalkRoute> {
  const sources: Set<string> = new Set(
    steps.map((_: Step, index: number): string => walkSource(context, index).key),
  )
  const pairs: [string, ChoiceLookup][] = await Promise.all(
    [...sources].map(async (key: string): Promise<[string, ChoiceLookup]> => [key, await getChoices(key)]),
  )
  const catalogs: Map<string, ChoiceLookup> = new Map(pairs)
  return createWalkRoute(
    context,
    steps,
    (source: WalkSource): ChoiceLookup | undefined => catalogs.get(source.key),
    chapterConditions(context.key),
  )
}

export interface WalkDiversion {
  context: WalkContext
  note: WalkNote
}
export async function walkDiversions(
  turn: WalkTurn,
  options: readonly Alternative[],
): Promise<Map<string, WalkDiversion>> {
  const result: Map<string, WalkDiversion> = new Map()
  const current: WalkAction | undefined = turn.actions[0]
  if (!current || !turn.route.context.track) return result
  const routes: Map<string, WalkRoute> = new Map()
  for (const item of options) {
    const key: string = item.key ?? current.scene
    if (!atTier(key, prefs.level) || (item.tier !== undefined && item.tier > prefs.level)) continue
    const origin: string = variant(key, current.origin).origin
    const context: WalkContext = { key, origin, track: null }
    if (!canSeeWalk(context)) continue
    let route: WalkRoute | undefined = routes.get(key)
    if (!route) {
      route = await loadRoute(context, stepsFor(context))
      routes.set(key, route)
    }
    const note: WalkNote | undefined = branchAtMenu(route, turn.actions, item.option)
    if (note) result.set(item.option, { context, note })
  }
  return result
}

export async function followDiversion(
  turn: WalkTurn,
  choice: WalkDiversion,
  pin: boolean,
): Promise<boolean> {
  const source: WalkContext = turn.route.context
  const visible = (): boolean =>
    canSeeWalk(source) &&
    canSeeWalk(choice.context) &&
    (pin
      ? !!companionSession.value &&
        walkContextKey(companionSession.value.context) === walkContextKey(source)
      : view.page === 'guide' &&
        !view.guideStart &&
        !view.walkReading?.previewId &&
        walkContextKey(captureWalkContext()) === walkContextKey(source))
  if (!visible()) return false
  const context: WalkContext = { ...choice.context, branch: crypto.randomUUID() }
  const key: string = walkContextKey(context)
  if (
    !(await commitWalk(
      key,
      undefined,
      choice.note,
      { key: walkContextKey(source), expected: turn.expected },
      turn.runRevision,
      'confirm',
    ))
  )
    return false
  const recorded: WalkNote | undefined = walkNotes.value[key]
  if (!recorded || !visible()) return false
  if (pin) companionSession.value = pinnedCompanion(context)
  else {
    showGroup(context.key, 'guide', context.origin)
    selectBranch(context)
    rememberFollowing(context)
  }
  return true
}

export async function confirmCurrentWalkAction(
  turn: WalkTurn,
  action: WalkActionIdentity,
  pin: boolean = false,
): Promise<boolean> {
  const { context }: WalkRoute = turn.route
  if (turn.needsDelivery || !canSeeWalk(context) || storageStatus.value === 'loading') return false
  if (turn.runRevision !== runRevision.value || (turn.replay && !canConfirmReplay(run.value, turn.replay)))
    return false
  const visible: () => boolean = (): boolean =>
    walkContextKey(captureWalkContext()) === walkContextKey(context) &&
    ((view.page === 'map' && !view.mapReading.browsing) ||
      (view.page === 'guide' && !view.guideStart && !view.walkReading?.previewId))
  if (!pin && !visible()) return false
  const key: string = walkContextKey(context)
  if (
    context.key === START &&
    !context.direction &&
    context.track === null &&
    action.option === woodsLeave
  ) {
    const departure: WalkContext = { key: STRANGER, origin: '', track: null }
    if (!canSeeWalk(departure)) return false
    const target: WalkTurn = await loadWalkTurn(departure, stepsFor(departure))
    const start: WalkNote | undefined =
      turn.expected?.start.at?.opening && !target.expected
        ? beginForestWalk(target.route.steps)
        : target.expected
    const first: WalkAction | undefined = currentWalkActions(target.route, start).find(
      (item: WalkAction): boolean => item.option === woodsLeave,
    )
    if (!first) return false
    const next: WalkNote | undefined = confirmWalkAction(target.route, start, first)
    if (!next || next === start) return false
    const departureKey: string = walkContextKey(departure)
    if (
      !(await commitWalk(
        departureKey,
        target.expected,
        next,
        { key, expected: turn.expected },
        turn.runRevision,
        'confirm',
      ))
    )
      return false
    if (pin) {
      if (companionSession.value && walkContextKey(companionSession.value.context) === key)
        companionSession.value = pinnedCompanion(departure)
    } else if (visible()) {
      showGroup(departure.key, view.page)
      rememberFollowing(departure)
    }
    return true
  }
  const next: WalkNote | undefined = confirmWalkAction(turn.route, turn.expected, action)
  if (
    !next ||
    next === turn.expected ||
    !(await commitWalk(key, turn.expected, next, undefined, turn.runRevision, 'confirm'))
  )
    return false
  if (!pin && visible()) rememberFollowing(context)
  return true
}

function walkPositionGuard(context: WalkContext, pin: boolean): () => boolean {
  const key: string = walkContextKey(context)
  if (pin) {
    const session: CompanionSession | null = companionSession.value
    return (): boolean =>
      !!session &&
      companionSession.value === session &&
      walkContextKey(session.context) === key &&
      canSeeWalk(context)
  }
  const page: typeof view.page = view.page
  const reading: typeof view.walkReading = view.walkReading
  const map: typeof view.mapReading = view.mapReading
  return (): boolean =>
    view.page === page &&
    !view.guideStart &&
    !view.checklist &&
    (page === 'guide' ? view.walkReading === reading : page === 'map' && view.mapReading === map) &&
    walkContextKey(captureWalkContext()) === key &&
    canSeeWalk(context)
}

export async function prepareForestWalk(context: WalkContext): Promise<boolean> {
  const key: string = walkContextKey(context)
  if (walkNotes.value[key]) return true
  return commitWalk(key, undefined, beginForestWalk(stepsFor(context)), undefined, runRevision.value)
}

async function storeStartingPosition(
  context: WalkContext,
  before: WalkNote | undefined,
  start: WalkNote | undefined,
  next: WalkNote | undefined,
  revision?: number,
): Promise<WalkContext | undefined> {
  if (next === before) return context
  const key: string = walkContextKey(context)
  const fork: boolean = !!before?.history.length && start !== before
  const destination: WalkContext = fork ? { ...context, branch: crypto.randomUUID() } : context
  const updated: boolean = await commitWalk(
    walkContextKey(destination),
    fork ? undefined : before,
    next,
    fork ? { key, expected: before } : undefined,
    revision,
    start === next ? 'position' : 'confirm',
  )
  return updated ? destination : undefined
}

export async function followDirection(
  direction: string,
  match?: Pick<DirectionMatch, 'start' | 'index'>,
): Promise<boolean> {
  const context: WalkContext = selectedWalkContext({
    key: view.key,
    origin: view.origin,
    track: null,
    direction,
  })
  const path: ChapterDirection | undefined = directionFor(context, prefs.level)
  if (!path || view.page !== 'guide' || view.track || view.checklist || view.guideStart) return false
  const current: () => boolean = walkPositionGuard(captureWalkContext(), false)
  const before: WalkNote | undefined = walkNotes.value[walkContextKey(context)]
  const progress: WalkProgress = readWalkProgress(before, path.steps)
  const index: number = match?.start ?? (progress.finished ? 0 : progress.index)
  if (!path.steps[index]) return false
  const start: WalkNote | undefined = startWalkAt(before, path.steps, index)
  if (!start) return false
  if (start !== before) start.start.facts = knownFacts(chapterConditions(context.key))
  const revision: number = runRevision.value
  let next: WalkNote = start
  if (match) {
    const route: WalkRoute = await loadRoute(context, path.steps)
    for (let position: number = index; position <= match.index; position++) {
      const step: Step | undefined = path.steps[position]
      const action: WalkAction | undefined = currentWalkActions(route, next).find(
        (choice: WalkAction): boolean => choice.stepId === step?.id && choice.option === step.choice,
      )
      if (!action) return false
      const advanced: WalkNote | undefined = confirmWalkAction(route, next, action)
      if (!advanced || advanced === next) return false
      next = advanced
    }
  }
  if (!current() || !canSeeWalk(context)) return false
  const destination: WalkContext | undefined = await storeStartingPosition(
    context,
    before,
    start,
    next,
    revision,
  )
  if (!destination || !current()) return false
  openDirection(destination)
  selectBranch(destination)
  rememberFollowing(destination)
  return true
}

export async function startFollowingAt(
  context: WalkContext,
  steps: readonly Step[],
  index: number,
  pin: boolean = false,
  anchor?: WalkMenuStart,
  fromStepStart: boolean = false,
): Promise<boolean> {
  const current: () => boolean = walkPositionGuard(context, pin)
  if (!current()) return false
  const key: string = walkContextKey(context)
  const before: WalkNote | undefined = walkNotes.value[key]
  const restart: boolean = fromStepStart && (!!before?.history.length || !!before?.start.anchor)
  const next: WalkNote | undefined = startWalkAt(restart ? undefined : before, steps, index, anchor)
  if (next && next !== before) next.start.facts = knownFacts(chapterConditions(context.key))
  if (anchor && (!currentWalkActions(await loadRoute(context, steps), next).length || !current()))
    return false
  const destination: WalkContext | undefined = await storeStartingPosition(context, before, next, next)
  if (!destination || !current()) return false
  if (pin && companionSession.value) companionSession.value = pinnedCompanion(destination)
  else if (!pin) {
    selectBranch(destination)
    rememberFollowing(destination)
  }
  return true
}

export type FollowSwitch = 'followed' | 'conflict' | 'stale'

export async function followTarget(
  target: Target,
  scope: 'guide' | 'map' = 'guide',
): Promise<FollowSwitch> {
  if (!targetVisible(target)) return 'stale'
  saveWalkView()
  trace(target, scope)
  return followOpenedRoute(scope)
}

export async function followOpenedRoute(scope: 'guide' | 'map'): Promise<FollowSwitch> {
  const source: WalkContext | undefined = followingSession.value?.context
  followConflict.value = undefined
  if (view.checklist) return 'followed'
  const context: WalkContext = captureWalkContext()
  const reading: typeof view.walkReading = view.walkReading
  const result: FollowSwitch = await followWalkContext(context, source)
  if (
    view.page !== scope ||
    view.walkReading !== reading ||
    branchBase(captureWalkContext()) !== branchBase(context) ||
    !canSeeWalk(context)
  )
    return 'stale'
  if (result === 'conflict' && source) {
    followConflict.value = { target: context, source }
    if (scope === 'map') view.mapReading = { ...view.mapReading, browsing: true }
  } else if (result === 'followed' && scope === 'guide') {
    view.walkReading = undefined
  } else if (result === 'followed' && scope === 'map') {
    const steps: Step[] = stepsFor(context)
    const index: number = getWalkProgress(captureWalkContext(), steps).index
    const step: Step | undefined = steps[index]
    if (step) followMapStep(step, index)
    rememberFollowing(captureWalkContext())
  }
  return result
}

export async function resolveFollowConflict(choice: 'keep-target' | 'use-source'): Promise<boolean> {
  const request: FollowRequest | undefined = currentFollowConflict()
  if (!request) return false
  const result: FollowSwitch = await followWalkContext(request.target, request.source, choice)
  if (followConflict.value !== request || result !== 'followed') return false
  view.walkReading = undefined
  if (view.page === 'map') {
    const context: WalkContext = captureWalkContext()
    const steps: Step[] = stepsFor(context)
    const index: number = getWalkProgress(context, steps).index
    const step: Step | undefined = steps[index]
    if (step) followMapStep(step, index)
  }
  dismissFollowConflict()
  return true
}

function sameWalkConditions(a: WalkConditions, b: WalkConditions): boolean {
  return a.blade === b.blade && a.hospitality === b.hospitality && a.voice === b.voice
}

function sameWalkAnchor(a: WalkMenuStart | undefined, b: WalkMenuStart | undefined): boolean {
  if (!a || !b) return a === b
  return a.menu === b.menu && a.option === b.option && sameWalkConditions(a.conditions, b.conditions)
}

export async function followWalkContext(
  context: WalkContext,
  source: WalkContext | undefined = followingSession.value?.context,
  conflict?: 'keep-target' | 'use-source',
): Promise<FollowSwitch> {
  if (!canSeeWalk(context) || storageStatus.value === 'loading') return 'stale'
  const stillVisible: () => boolean = walkPositionGuard(captureWalkContext(), false)
  if (branchBase(captureWalkContext()) !== branchBase(context) || !stillVisible()) return 'stale'
  const key: string = walkContextKey(context)
  const sourceKey: string = source ? walkContextKey(source) : key
  const before: WalkNote | undefined = walkNotes.value[key]
  const incoming: WalkNote | undefined = walkNotes.value[sourceKey]
  let destination: WalkContext = context
  // 同一句选项在不同去向里的前置选择可能不同，固定走法只接续自身的记录。
  if (
    source &&
    !source.direction &&
    !context.direction &&
    sourceKey !== key &&
    incoming?.history.length &&
    canSeeWalk(source)
  ) {
    try {
      const [from, to]: [WalkRoute, WalkRoute] = await Promise.all([
        loadRoute(source, stepsFor(source)),
        loadRoute(context, stepsFor(context)),
      ])
      if (!stillVisible()) return 'stale'
      const next: WalkNote | undefined = copyWalkPrefix(from, incoming, to)
      if (next) {
        const sameStart: boolean =
          !before ||
          (before.start.stepId === next.start.stepId &&
            before.start.kind === next.start.kind &&
            sameWalkAnchor(before.start.anchor, next.start.anchor))
        const common: boolean =
          sameStart &&
          next.history.slice(0, before?.history.length).every((entry, index: number): boolean => {
            const other: WalkNote['history'][number] | undefined = before?.history[index]
            return (
              !other ||
              (entry.menu === other.menu &&
                entry.option === other.option &&
                entry.scene === other.scene &&
                entry.origin === other.origin &&
                entry.occurrence === other.occurrence &&
                sameWalkConditions(entry.before, other.before) &&
                sameWalkConditions(entry.after, other.after))
            )
          })
        if (!common && !conflict) return 'conflict'
        const copy: boolean = common
          ? next.history.length > (before?.history.length ?? 0)
          : conflict === 'use-source'
        if (copy) {
          if (!common && before) destination = { ...context, branch: crypto.randomUUID() }
          const current: WalkNote | undefined = destination === context ? before : undefined
          if (
            !(await commitWalk(walkContextKey(destination), current, next, {
              key: sourceKey,
              expected: incoming,
            }))
          )
            return 'stale'
        }
      }
    } catch {
      ui.error = true
      return 'stale'
    }
  }
  if (!stillVisible()) return 'stale'
  selectBranch(destination)
  rememberFollowing(destination)
  return 'followed'
}

export function canUndoWalk(context: WalkContext): boolean {
  const key: string = walkContextKey(context)
  const current: WalkNote | undefined = walkNotes.value[key]
  return !!current?.history.length && canSeeWalk(context) && isLatestConfirmation(key, current.revision)
}

export async function undoWalk(context: WalkContext, _steps?: readonly Step[]): Promise<boolean> {
  if (!canUndoWalk(context)) return false
  const key: string = walkContextKey(context)
  const current: WalkNote = walkNotes.value[key]!
  return commitWalk(key, current, previousWalkNote(current))
}

function isWalkDisplay(value: string | null): value is WalkDisplay {
  return value === 'all' || value === 'step'
}

window.addEventListener('storage', (event: StorageEvent): void => {
  if (event.key === null) displayByMode.clear()
  else if (event.key.startsWith(DISPLAY_STORAGE_PREFIX)) {
    const mode: string = event.key.slice(DISPLAY_STORAGE_PREFIX.length)
    if (isWalkDisplay(event.newValue)) displayByMode.set(mode, event.newValue)
    else displayByMode.delete(mode)
  }
})

export function getWalkDisplay(context: WalkContext, readingMode: string): WalkDisplay {
  const display: WalkDisplay | undefined = displayByMode.get(readingMode)
  if (display) return display
  try {
    const saved: string | null = localStorage.getItem(DISPLAY_STORAGE_PREFIX + readingMode)
    if (isWalkDisplay(saved)) return saved
  } catch {
    // 无法访问存储时沿用当前阅读方式的默认显示。
  }
  return readingMode === 'full' && !context.direction ? 'all' : 'step'
}

export function setWalkDisplay(_context: WalkContext, readingMode: string, display: WalkDisplay): void {
  displayByMode.set(readingMode, display)
  try {
    localStorage.setItem(DISPLAY_STORAGE_PREFIX + readingMode, display)
  } catch {
    ui.error = true
  }
}

export function openCompanion(): void {
  const context: WalkContext = captureWalkContext()
  companionSession.value = pinnedCompanion(
    context,
    view.page === 'guide' && view.walkReading?.section ? { ...view.walkReading } : undefined,
  )
}

export function returnToWalkGuide(context: WalkContext): void {
  if (!canSeeWalk(context)) return
  if (view.page === 'guide' && walkContextKey(captureWalkContext()) === walkContextKey(context)) return
  selectBranch(context)
  const track: Target | null = context.track
  if (track) trace({ ...track, origin: context.origin }, 'guide')
  else if (context.direction) openDirection(context)
  else showGroup(context.key, 'guide', context.origin)
}

export function locateWalkStep(context: WalkContext, step: Step, index: number): void {
  if (!canSeeWalk(context)) return
  if (walkContextKey(captureWalkContext()) !== walkContextKey(context)) returnToWalkGuide(context)
  const progress: WalkProgress = getWalkProgress(context, stepsFor(context))
  const session: WalkContext | undefined = followingSession.value?.context
  const same: boolean = !session || walkContextKey(context) === walkContextKey(session)
  if (same && index === progress.index && !view.walkReading?.previewId && !view.walkReading?.option) {
    followMapStep(step, index)
    rememberFollowing(context)
  } else moveToStep(step, index)
}
