import { stablePosition } from '../domain/map-positions.ts'
import type { MapRouteResult, MapStepLocation } from '../domain/navigation.ts'

export interface VisitHint {
  stepId?: string
  visit?: number
  trail?: string[]
}

export interface MapLocation {
  point: number
  index: number
  stepId?: string
  stepsAtOtherVisits: readonly string[]
}

// 同一位置可能经过多次。明确选中的到访和实际来路优先于步骤锚点。
export function locateMapVisit(route: MapRouteResult, point: number, hint: VisitHint): MapLocation {
  const { visit, trail, stepId }: VisitHint = hint
  let index: number
  if (visit !== undefined && route.nodes[visit] === point) index = visit
  else if (trail?.length && trail.at(-1) === stablePosition(point)) {
    const matches: boolean = trail.every(
      (id: string, offset: number): boolean => id === stablePosition(route.nodes[offset]!),
    )
    index = matches ? trail.length - 1 : -1
  } else {
    const step: MapStepLocation | undefined = stepId
      ? route.steps.find((item: MapStepLocation): boolean => item.id === stepId && item.point === point)
      : undefined
    index = step?.index ?? route.nodes.lastIndexOf(point)
  }
  const matches: string[] = []
  const stepsAtOtherVisits: string[] = []
  for (const step of route.steps) {
    if (step.point !== point) continue
    if (step.index === index) matches.push(step.id)
    else stepsAtOtherVisits.push(step.id)
  }
  const selected: string | undefined = stepId && !stepsAtOtherVisits.includes(stepId) ? stepId : undefined
  return {
    point,
    index,
    stepId: selected ?? (matches.length === 1 ? matches[0] : undefined),
    stepsAtOtherVisits,
  }
}
