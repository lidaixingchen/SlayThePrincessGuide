import { computed } from 'vue'
import type { ComputedRef } from 'vue'
import { readableRoutePoint } from './access.ts'
import { branchTrail, exitAtPoint } from './inspector.ts'
import type { ExitReading } from './inspector.ts'
import type { MapConditions } from '../domain/map-path.ts'
import { walkContextKey } from '../domain/walk-progress.ts'
import type { WalkProgress } from '../domain/walk-progress.ts'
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
import { routeStepPoint } from '../domain/sharing.ts'
import { captureWalkContext, getWalkProgress, updateWalkProgress, undoWalk } from '../walk.ts'
import {
  view,
  steps,
  prefs,
  routePlan,
  mapStepId,
  inspect,
  followMapStep,
  selected,
  runConditions,
  hasMapSelection,
} from '../state.ts'

export const trackingKey: ComputedRef<string> = computed((): string => walkContextKey(view))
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
    mapRoute(key, origin, point, '', { conditions: runConditions.value }),
    view.mapReading.trail,
  )
}
const workingPlan: ComputedRef<MapRouteResult> = computed(
  (): MapRouteResult => (visitIndex.value >= 0 || view.focus < 0 ? routePlan.value : localPlan(view.focus)),
)
const localVisit: ComputedRef<number> = computed((): number =>
  visitIndex.value < 0 ? workingPlan.value.nodes.lastIndexOf(view.focus) : visitIndex.value,
)
export const exits: ComputedRef<MapExit[]> = computed((): MapExit[] =>
  routeExits(workingPlan.value, localVisit.value, prefs.level, {
    allowed: readableRoutePoint,
    recorded: runConditions.value,
  }),
)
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
    arrowChoice.value?.exit.outcome ?? workingPlan.value.visits[localVisit.value]?.conditions,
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
  const point: number = routeStepPoint(
    view.key,
    view.origin,
    view.track?.id ?? '',
    step,
    index,
    view.track?.action,
  )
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
export function continueFromMap(): void {
  const index: number = viewedStep.value
  if (index < 0 || stepPoint(index) !== view.focus) return
  updateWalkProgress(captureWalkContext(), steps.value, { type: 'go', index })
  view.mapReading = { stepId: steps.value[index]?.id }
}
export function finishOnMap(): void {
  const index: number = following.value.index
  if (viewedStep.value !== index) return
  updateWalkProgress(captureWalkContext(), steps.value, { type: 'finish', index })
  resumeRoute()
}
export function undoOnMap(): void {
  undoWalk(captureWalkContext(), steps.value)
  resumeRoute()
}
