import links from '../../tools/route-links.json' with { type: 'json' }
import { stablePosition } from './map-positions.ts'
import { chapterOneBasement, chapterOneBlade } from './menu-opening.ts'
import type { Tier } from './catalog.ts'
import { mapLinksFrom, routeThroughChoice, routeExits, vertices } from './navigation.ts'
import type { MapExit, MapRouteResult, MapStepLocation, MapLink } from './navigation.ts'
import type { PathEdge } from './map-path.ts'
import type { WalkNote } from './walk-progress.ts'
import type { WalkAction, WalkActionIdentity } from './walk-actions.ts'

const operations: Record<string, string | string[]> = links.operations

export function pointOperations(point: number): readonly string[] {
  const position: string | undefined = stablePosition(point)
  const options: string | string[] | undefined = position && operations[position]
  return typeof options === 'string' ? [options] : (options ?? [])
}

function matchesChoice(points: readonly number[], action: WalkActionIdentity): boolean {
  const sequence: (readonly string[])[] = points
    .map(pointOperations)
    .filter((ids: readonly string[]): boolean => ids.length > 0)
  // 同一条连线先拿刀再下楼。回到桌边后，「走进地下室」必须沿已经选过的方向。
  if (action.option === chapterOneBasement && action.before.blade === 'armed') {
    return !!sequence[0]?.includes(chapterOneBlade) && !!sequence[1]?.includes(action.option)
  }
  return sequence[0]?.includes(action.option) ?? false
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
