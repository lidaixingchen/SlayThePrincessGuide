import { computed, shallowRef, watch, watchEffect } from 'vue'
import type { ComputedRef, ShallowRef } from 'vue'
import { readableRoutePoint } from './access.ts'
import { branchTrail, exitAtPoint } from './inspector.ts'
import type { ExitReading } from './inspector.ts'
import type { MapConditions, PathVisit } from '../domain/map-path.ts'
import type { HistoryExit } from '../domain/map-history.ts'
import { readWalkProgress, walkContextKey } from '../domain/walk-progress.ts'
import type { WalkProgress, WalkNote } from '../domain/walk-progress.ts'
import type { Step, Pair } from '../domain/catalog.ts'
import {
  mapRoute,
  mapOptionSources,
  walkMapRoute,
  nextRouteBranch,
  routeExits,
  mapSaveBefore,
  originAt,
  vertices,
  fromGroup,
  visible,
} from '../domain/navigation.ts'
import type { MapRouteResult, MapBranch, MapExit, MapStepLocation, Route } from '../domain/navigation.ts'
import { stablePosition } from '../domain/map-positions.ts'
import {
  captureWalkContext,
  canSeeWalk,
  confirmCurrentWalkAction,
  followingSession,
  getWalkProgress,
  loadWalkTurn,
  startFollowingAt,
  saveWalkView,
  undoWalk,
  walkNotes,
} from '../walk.ts'
import type { WalkTurn } from '../walk.ts'
import type { WalkContext } from '../domain/walk-progress.ts'
import type { WalkAction } from '../domain/walk-actions.ts'
import { resolvedWalkActions } from '../domain/walk-actions.ts'
import { actionForExit, exitForAction } from '../domain/walk-map.ts'
import {
  view,
  steps,
  prefs,
  routePlan,
  mapStepId,
  inspect,
  followMapStep,
  focusLoadedMenu,
  focusedStepPoint,
  selected,
  chapterConditions,
  runConditions,
  hasMapSelection,
} from '../state.ts'

export const trackingKey: ComputedRef<string> = computed((): string => walkContextKey(captureWalkContext()))
export const following: ComputedRef<WalkProgress> = computed(
  (): WalkProgress => getWalkProgress(captureWalkContext(), steps.value),
)
export const viewedStep: ComputedRef<number> = computed((): number =>
  steps.value.findIndex((step: Step): boolean => !!step.id && step.id === mapStepId.value),
)
export const focusKey: ComputedRef<string> = computed((): string => selected.value?.key ?? view.key)
export const focusOrigin: ComputedRef<string> = computed((): string =>
  view.focus < 0
    ? view.origin
    : originAt(
        view.focus,
        view.mapReading.origin ?? (focusKey.value === view.key ? view.origin : view.key),
      ),
)
export const visitIndex: ComputedRef<number> = computed((): number => {
  const route: MapRouteResult = routePlan.value
  const visit: number | undefined = view.mapReading.visit
  if (visit !== undefined && route.nodes[visit] === view.focus) return visit
  const trail: string[] | undefined = view.mapReading.trail
  if (view.track && trail && trail.at(-1) === stablePosition(view.focus)) {
    // 徒手搏斗会反复经过同一分岔，返回时按已经走过的节点数定位这一次选择。
    const matches: boolean = trail.every(
      (id: string, index: number): boolean => id === stablePosition(route.nodes[index]!),
    )
    return matches ? trail.length - 1 : -1
  }
  const at: MapStepLocation | undefined = route.steps.find(
    (step: MapStepLocation): boolean => step.id === mapStepId.value && step.point === view.focus,
  )
  return at?.index ?? route.nodes.lastIndexOf(view.focus)
})
function localPlan(point: number): MapRouteResult {
  const key: string = vertices[point]!.key
  const origin: string = originAt(point, view.mapReading.origin ?? focusOrigin.value)
  return walkMapRoute(
    mapRoute(key, origin, point, '', { conditions: chapterConditions(key) }),
    view.mapReading.trail,
  )
}
const workingPlan: ComputedRef<MapRouteResult> = computed(
  (): MapRouteResult => (visitIndex.value >= 0 || view.focus < 0 ? routePlan.value : localPlan(view.focus)),
)
const localVisit: ComputedRef<number> = computed((): number =>
  visitIndex.value < 0 ? workingPlan.value.nodes.lastIndexOf(view.focus) : visitIndex.value,
)
export const exits: ComputedRef<MapExit[]> = computed((): MapExit[] => {
  const plan: MapRouteResult = workingPlan.value
  const resumed: MapConditions | undefined = view.mapReading.resumed?.facts
  const current: MapRouteResult = resumed
    ? {
        ...plan,
        visits: plan.visits.map(
          (visit: PathVisit, index: number): PathVisit =>
            index === localVisit.value ? { ...visit, conditions: resumed, beforeChoice: resumed } : visit,
        ),
      }
    : plan
  return routeExits(current, localVisit.value, prefs.level, {
    allowed: readableRoutePoint,
    recorded: runConditions.value,
  })
})
export const saveHere: ComputedRef<Pair | undefined> = computed((): Pair | undefined =>
  mapSaveBefore(workingPlan.value, localVisit.value),
)
// 同一地点可能经过多次，按这次出发的序号还原来路和分岔上的收集项。
export const arrival: ComputedRef<ExitReading | undefined> = computed((): ExitReading | undefined => {
  const index: number | undefined = view.mapReading.from?.visit
  if (index === undefined) return
  const route: MapRouteResult = workingPlan.value
  const option: number | undefined = route.nodes[index + 1]
  const exit: MapExit | undefined = routeExits(route, index, prefs.level, {
    allowed: readableRoutePoint,
    recorded: runConditions.value,
  }).find(
    (candidate: MapExit): boolean => candidate.option === option && candidate.destination === view.focus,
  )
  if (exit) return { route, index, source: route.visits[index]!, exit }
})
export const arrowChoice: ComputedRef<ExitReading | undefined> = computed((): ExitReading | undefined => {
  if (arrival.value || view.focus < 0) return
  const sources: number[] = mapOptionSources(view.focus)
  if (!sources.length) return
  const read: (route: MapRouteResult) => ExitReading | undefined = (
    route: MapRouteResult,
  ): ExitReading | undefined =>
    exitAtPoint(route, view.focus, prefs.level, {
      allowed: readableRoutePoint,
      recorded: runConditions.value,
    })
  const traced: ExitReading | undefined = read(routePlan.value)
  if (traced) return traced
  for (const source of sources) {
    const choice: ExitReading | undefined = read(localPlan(source))
    if (choice) return choice
  }
})
export const currentConditions: ComputedRef<MapConditions | undefined> = computed(
  (): MapConditions | undefined =>
    view.mapReading.resumed?.facts ??
    arrowChoice.value?.exit.outcome ??
    workingPlan.value.visits[localVisit.value]?.conditions,
)
export interface BranchHighlight {
  route: Route
  exit: MapExit
}

export function branchHighlight(option: number | undefined): BranchHighlight | undefined {
  if (option !== undefined) {
    const arrow: ExitReading | undefined = arrowChoice.value
    if (arrow?.exit.option === option)
      return { route: branchTrail(arrow.route, arrow.index, arrow.exit), exit: arrow.exit }
    const exit: MapExit | undefined = exits.value.find((item: MapExit): boolean => item.option === option)
    if (exit) return { route: branchTrail(workingPlan.value, localVisit.value, exit), exit }
  }
  const chosen: ExitReading | undefined = arrival.value
  if (chosen && visitIndex.value < 0 && prefs.reading.mode === 'full')
    return { route: branchTrail(chosen.route, chosen.index, chosen.exit), exit: chosen.exit }
}

function branch(direction: -1 | 1): MapBranch | undefined {
  if (!hasMapSelection.value) return
  const route: MapRouteResult = routePlan.value
  const last: number = route.nodes.length
  const previous: ExitReading | undefined = arrival.value
  const at: number =
    visitIndex.value >= 0
      ? visitIndex.value
      : previous && route.nodes[previous.index] === previous.source.point
        ? previous.index + (direction < 0 ? 1 : 0)
        : last
  return nextRouteBranch(route, at, direction, prefs.level, { allowed: readableRoutePoint })
}
export const beforeBranch: ComputedRef<MapBranch | undefined> = computed((): MapBranch | undefined =>
  branch(-1),
)
export const afterBranch: ComputedRef<MapBranch | undefined> = computed((): MapBranch | undefined =>
  branch(1),
)
export function visitBranch(item: MapBranch): void {
  inspect(item.point, { visit: item.index })
}
export function enterBranch(exit: MapExit): void {
  const arrow: ExitReading | undefined = arrowChoice.value
  const route: MapRouteResult = arrow?.route ?? workingPlan.value
  const from: { visit: number; origin: string } = {
    visit: arrow?.index ?? localVisit.value,
    origin: arrow ? originAt(exit.source, arrow.route.origin) : focusOrigin.value,
  }
  const redirect: HistoryExit | undefined = exit.history
  if (redirect?.kind === 'menu' || redirect?.kind === 'stage') {
    inspect(exit.destination, {
      origin: from.origin,
      trail:
        redirect.kind === 'menu'
          ? route.nodes.slice(0, from.visit + 1).map((point: number): string => vertices[point]!.id)
          : undefined,
      resumed: { kind: redirect.kind, stops: redirect.stops, facts: exit.outcome },
    })
    return
  }
  if (exit.leave?.result === 'blocked') {
    inspect(exit.source, {
      origin: from.origin,
      trail: route.nodes.slice(0, from.visit + 1).map((point: number): string => vertices[point]!.id),
      resumed: { kind: 'leave', stops: [exit.leave.menu], facts: exit.outcome },
    })
    return
  }
  const { nodes }: Route = branchTrail(route, from.visit, exit)
  const visit: number = nodes.length - 1
  if (route === routePlan.value && exit.recommended && route.nodes[visit] === exit.destination) {
    inspect(exit.destination, { visit, from })
    return
  }
  inspect(exit.destination, {
    from,
    trail: nodes.map((node: number): string => vertices[node]!.id),
    origin: originAt(
      exit.destination,
      vertices[exit.source]!.key === vertices[exit.destination]!.key
        ? from.origin
        : vertices[exit.source]!.key,
    ),
  })
}
export function backToChoice(read: ExitReading): void {
  // 沿目标路线回看时保留终点。自由选路时截去最后一步，保持分岔原来的顺序。
  if (read.route === routePlan.value && (view.mapReading.visit !== undefined || !view.mapReading.trail)) {
    inspect(read.source.point, { visit: read.index })
    return
  }
  inspect(read.source.point, {
    trail: read.route.nodes.slice(0, read.index + 1).map((node: number): string => vertices[node]!.id),
    origin: view.mapReading.from?.origin ?? read.route.origin,
  })
}
export function stepPoint(index: number): number | undefined {
  if (!hasMapSelection.value) return
  const step: Step | undefined = steps.value[index]
  if (!step || routePlan.value.status === 'collection') return
  const point: number = focusedStepPoint(step, index)
  if (visible(point, prefs.level)) return point
}
export const followingPoint: ComputedRef<number | undefined> = computed((): number | undefined =>
  stepPoint(following.value.index),
)
export const nextPoint: ComputedRef<number | undefined> = computed((): number | undefined =>
  stepPoint((viewedStep.value < 0 ? following.value.index : viewedStep.value) + 1),
)
export function locateTarget(): void {
  const route: MapRouteResult = routePlan.value
  const point: number = view.track ? route.target : fromGroup(view.key, view.origin)
  if (route.status !== 'collection' && vertices[point]) inspect(point)
}
export function resumeRoute(): void {
  const index: number = following.value.index
  const step: Step | undefined = steps.value[index]
  if (step && followingPoint.value !== undefined) followMapStep(step, index)
}
export const mapTurn: ShallowRef<WalkTurn | undefined> = shallowRef()
export const mapTurnFailed: ShallowRef<boolean> = shallowRef(false)
export const mapSaving: ShallowRef<boolean> = shallowRef(false)
export const mapSaveFailed: ShallowRef<boolean> = shallowRef(false)
const reload: ShallowRef<number> = shallowRef(0)
export function retryMapTurn(): void {
  reload.value++
}

// 伴随窗口和其他标签页可推进同一走法。仅当地图仍停在原操作时，才跟到新的位置。
watch(
  [trackingKey, (): WalkNote | undefined => walkNotes.value[trackingKey.value]],
  ([key, note], [lastKey, previous]): void => {
    const session: WalkContext | undefined = followingSession.value?.context
    if (
      key !== lastKey ||
      !session ||
      walkContextKey(session) !== key ||
      note?.revision === previous?.revision ||
      view.page !== 'map' ||
      !view.inspect ||
      view.mapReading.browsing ||
      !view.mapReading.stepId ||
      mapSaving.value ||
      !canSeeWalk(session)
    )
      return
    const oldIndex: number = readWalkProgress(previous, steps.value).index
    if (view.mapReading.stepId !== steps.value[oldIndex]?.id) return
    if (oldIndex !== following.value.index || followingPoint.value !== view.focus) resumeRoute()
    saveWalkView()
  },
)

watchEffect((onCleanup: (cleanup: () => void) => void): void => {
  mapTurn.value = undefined
  mapTurnFailed.value = false
  mapSaveFailed.value = false
  if (
    view.page !== 'map' ||
    !view.inspect ||
    !hasMapSelection.value ||
    view.mapReading.browsing ||
    following.value.finished
  )
    return
  const context: WalkContext = captureWalkContext()
  const session: WalkContext | undefined = followingSession.value?.context
  if (!canSeeWalk(context) || (session && walkContextKey(session) !== trackingKey.value)) return
  if (viewedStep.value !== following.value.index || (view.mapReading.back && !view.mapReading.stepId))
    return
  const attempt: number = reload.value
  let active: boolean = true
  onCleanup((): void => {
    active = false
  })
  void loadWalkTurn(context, steps.value)
    .then((turn: WalkTurn): void => {
      if (!active || attempt !== reload.value) return
      mapTurn.value = turn
      const point: number | undefined = followingPoint.value
      if (point !== undefined && focusLoadedMenu(point)) saveWalkView()
    })
    .catch((): void => {
      if (active && attempt === reload.value) mapTurnFailed.value = true
    })
})

export function exitAction(exit: MapExit): WalkAction | undefined {
  if (!mapTurn.value || (!view.mapReading.stepId && !followingSession.value)) return
  const action: WalkAction | undefined = actionForExit(exit, mapTurn.value.actions)
  return action && exitForAction(exits.value, action)?.option === exit.option ? action : undefined
}

async function recordMapAction(save: () => Promise<boolean>, after: () => void): Promise<void> {
  if (mapSaving.value) return
  const key: string = trackingKey.value
  const point: number = view.focus
  const reading: typeof view.mapReading = view.mapReading
  const stillHere = (): boolean =>
    view.page === 'map' && view.focus === point && view.mapReading === reading
  mapSaving.value = true
  mapSaveFailed.value = false
  try {
    const saved: boolean = await save()
    if (!stillHere()) return
    if (saved) after()
    else if (key === trackingKey.value) mapSaveFailed.value = true
  } catch {
    if (stillHere() && key === trackingKey.value) mapSaveFailed.value = true
  } finally {
    mapSaving.value = false
  }
}

export async function continueFromMap(): Promise<void> {
  const index: number = viewedStep.value
  if (index < 0 || stepPoint(index) !== view.focus) return
  const context: WalkContext = captureWalkContext()
  await recordMapAction(
    (): Promise<boolean> => startFollowingAt(context, steps.value, index),
    (): void => {
      view.mapReading = { stepId: steps.value[index]?.id }
      saveWalkView()
    },
  )
}

export async function finishOnMap(action: WalkAction): Promise<void> {
  const turn: WalkTurn | undefined = mapTurn.value
  if (!turn || !resolvedWalkActions(turn.actions).includes(action) || view.mapReading.browsing) return
  await recordMapAction(
    (): Promise<boolean> => confirmCurrentWalkAction(turn, action),
    (): void => {
      if (trackingKey.value === walkContextKey(turn.route.context)) resumeRoute()
    },
  )
}

export async function undoOnMap(): Promise<void> {
  const key: string = trackingKey.value
  if (view.mapReading.browsing) return
  await recordMapAction(
    (): Promise<boolean> => undoWalk(captureWalkContext(), steps.value),
    (): void => {
      if (trackingKey.value === key) resumeRoute()
    },
  )
}
