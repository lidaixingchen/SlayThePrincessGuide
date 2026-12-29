import { computed } from 'vue'
import type { ComputedRef } from 'vue'
import { readableRoutePoint } from './access.ts'
import { walkContextKey } from '../domain/walk-progress.ts'
import type { WalkProgress } from '../domain/walk-progress.ts'
import type { Step, Pair } from '../domain/catalog.ts'
import {
  mapRoute,
  nextRouteBranch,
  routeExits,
  mapSaveBefore,
  originAt,
  vertices,
  fromGroup,
  visible,
} from '../domain/navigation.ts'
import type { MapRouteResult, MapBranch, MapExit, MapStepLocation } from '../domain/navigation.ts'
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
  const at: MapStepLocation | undefined = route.steps.find(
    (step: MapStepLocation): boolean => step.id === mapStepId.value && step.point === view.focus,
  )
  return at?.index ?? route.nodes.lastIndexOf(view.focus)
})
const workingPlan: ComputedRef<MapRouteResult> = computed(
  (): MapRouteResult =>
    visitIndex.value >= 0 || view.focus < 0
      ? routePlan.value
      : mapRoute(focusKey.value, focusOrigin.value, view.focus, '', { conditions: runConditions.value }),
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
export const previewedExit: ComputedRef<MapExit | undefined> = computed((): MapExit | undefined => {
  const { branch, option }: typeof view.mapReading = view.mapReading
  if (branch === undefined || !option) return
  return routeExits(routePlan.value, branch, prefs.level, { allowed: readableRoutePoint }).find(
    (exit: MapExit): boolean => stablePosition(exit.option) === option,
  )
})
function branch(direction: -1 | 1): MapBranch | undefined {
  if (!hasMapSelection.value) return
  const route: MapRouteResult = routePlan.value
  const last: number = route.nodes.length
  const source: number | undefined = view.mapReading.branch
  if (source !== undefined && direction < 0 && previewedExit.value) {
    return nextRouteBranch(route, source + 1, direction, prefs.level, { allowed: readableRoutePoint })
  }
  const at: number = source ?? (visitIndex.value < 0 ? last : visitIndex.value)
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
export function previewExit(exit: MapExit): void {
  const index: number = visitIndex.value
  inspect(
    exit.option,
    index < 0
      ? {}
      : {
          branch: index,
          option: stablePosition(exit.option),
        },
  )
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
