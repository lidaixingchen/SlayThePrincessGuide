import { operationsAt, optionOperations, pointOperations } from './route-bindings.ts'
import type { RouteOperation } from './route-bindings.ts'
import type { Tier } from './catalog.ts'
import { arcPath, fromGroup, mapLinksFrom, routeThroughChoice, routeExits, vertices } from './navigation.ts'
import { positionIndex } from './map-positions.ts'
import type { MapExit, MapRouteResult, MapStepLocation, MapLink } from './navigation.ts'
import type { PathEdge } from './map-path.ts'
import type { WalkNote } from './walk-progress.ts'
import type { WalkAction, WalkActionIdentity } from './walk-actions.ts'

export { pointOperations } from './route-bindings.ts'

interface OperationPoint {
  from: number
  position: number
  origin: string
}

// 同一句原文可能标在几条不同的图线上。图线只用来定位，不能据此替玩家确认操作结果。
export function directionPoints(key: string, origin: string, options: readonly string[]): number[] {
  const entry: number = fromGroup(key, origin)
  function reaches(from: number, to: number): boolean {
    const path: number[] = arcPath(from, to).nodes
    return path.length > 0 && path.every((point: number): boolean => vertices[point]!.key === key)
  }
  function local(point: number | undefined): point is number {
    return point !== undefined && vertices[point]?.key === key && (!origin || reaches(entry, point))
  }
  const groups: OperationPoint[][] = options.map((choice: string): OperationPoint[] => {
    const points: OperationPoint[] = []
    for (const operation of optionOperations(choice)) {
      const start: number | undefined = positionIndex(operation.from)
      const position: number | undefined = positionIndex(operation.position)
      const from: number | undefined = local(start) ? start : local(position) ? position : undefined
      if (from !== undefined && position !== undefined)
        points.push({ from, position, origin: operation.origin })
    }
    const exact: OperationPoint[] = points.filter(
      (op: OperationPoint): boolean => op.origin === (origin || key),
    )
    return exact.length ? exact : points
  })
  return groups.map((points: OperationPoint[], index: number): number => {
    // 操作只在前一章或另一入口有标注时，停留在本章的正确入口。
    if (points.length < 2) return points[0]?.from ?? entry
    const previous: OperationPoint[] = groups[index - 1] ?? []
    const start: number | undefined = previous[0]?.position
    let candidates: OperationPoint[] = points
    if (start !== undefined && previous.every((op: OperationPoint): boolean => op.position === start)) {
      if (points.some((op: OperationPoint): boolean => op.from === start)) return start
      const reachable: OperationPoint[] = points.filter((op: OperationPoint): boolean =>
        reaches(start, op.from),
      )
      if (reachable.length) candidates = reachable
    }
    const next: OperationPoint[] = groups[index + 1] ?? []
    const onward: OperationPoint | undefined = candidates.find((op: OperationPoint): boolean =>
      next.some((target: OperationPoint): boolean => reaches(op.position, target.from)),
    )
    return (onward ?? candidates[0]!).from
  })
}

function matchesChoice(points: readonly number[], action: WalkActionIdentity): boolean {
  const move: WalkActionIdentity['transition'] = action.transition
  if (!move?.operationId) return false
  return points.some(
    (point: number): boolean =>
      vertices[point]!.id === move.position &&
      operationsAt(move.position).some(
        (item: RouteOperation): boolean =>
          item.id === move.operationId &&
          item.from === move.from &&
          item.menu === move.menu &&
          item.origin === move.origin &&
          item.options.includes(action.option),
      ),
  )
}

export function actionForExit(exit: MapExit, actions: readonly WalkAction[]): WalkAction | undefined {
  const matches: WalkAction[] = actions.filter((action: WalkAction): boolean =>
    matchesChoice([...exit.via, exit.destination], action),
  )
  return matches.length === 1 ? matches[0] : undefined
}

export function exitForAction(exits: readonly MapExit[], action: WalkActionIdentity): MapExit | undefined {
  const matches: MapExit[] = exits.filter((exit: MapExit): boolean =>
    matchesChoice([...exit.via, exit.destination], action),
  )
  return matches.length === 1 ? matches[0] : undefined
}

export function confirmedMapRoute(plan: MapRouteResult, note?: WalkNote): MapRouteResult {
  if (!note?.history.length || plan.status !== 'complete') return plan
  let route: MapRouteResult = plan
  let cursor: number = 0
  for (const action of note.history) {
    const step: number = route.steps.findIndex(
      (entry: MapStepLocation): boolean => entry.id === action.stepId,
    )
    if (step < 0) continue
    const from: number = Math.max(cursor, step > 0 ? route.steps[step - 1]!.index : 0)
    const to: number = route.steps[step + 1]?.index ?? route.nodes.length - 1
    for (let index: number = from; index <= to; index++) {
      const options: readonly MapLink[] = mapLinksFrom(route.nodes[index]!)
      if (options.length < 2) continue
      const candidates: MapLink[] = options.filter((link: MapLink): boolean =>
        matchesChoice(
          link.segments.map((edge: PathEdge): number => edge.to),
          action,
        ),
      )
      if (candidates.length !== 1) continue
      const choice: MapLink = candidates[0]!
      if (!choice.segments.includes(route.segments[index]!))
        route = routeThroughChoice(route, index, choice)
      cursor = index + 1
      break
    }
  }
  return route
}

// 一步攻略可能跨过几个菜单。只有待选操作能唯一指向前面的菜单时，才把跟随位置移到那里。
export function alignWalkMenu(
  plan: MapRouteResult,
  actions: readonly WalkAction[],
  level: Tier,
): MapRouteResult {
  const active: WalkAction | undefined = actions[0]
  if (!active || plan.status === 'collection' || plan.issue === 'range') return plan
  const step: number = plan.steps.findIndex((entry: MapStepLocation): boolean => entry.id === active.stepId)
  const anchor: MapStepLocation | undefined = plan.steps[step]
  if (!anchor) return plan
  if (
    mapLinksFrom(anchor.point).length > 1 &&
    actions.some((action: WalkAction): boolean => pointOperations(anchor.point).includes(action.option))
  )
    return plan
  const start: number = plan.steps[step - 1]?.index ?? 0
  let menu: MapStepLocation | undefined
  for (let index: number = start; index <= anchor.index; index++) {
    const point: number = plan.nodes[index]!
    const exits: MapExit[] = routeExits(plan, index, level)
    if (!actions.some((action: WalkAction): boolean => !!exitForAction(exits, action))) continue
    if (menu || index === anchor.index) return plan
    menu = { id: anchor.id, point, index, scene: vertices[point]!.key }
  }
  if (!menu) return plan
  return { ...plan, steps: plan.steps.with(step, menu) }
}
