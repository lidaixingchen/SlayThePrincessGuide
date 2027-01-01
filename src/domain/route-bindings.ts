import links from '../../tools/route-links.json' with { type: 'json' }
import { stablePosition } from './map-positions.ts'
import type { RouteGuard } from './route-conditions.ts'

export interface RouteOperation {
  id: string
  origin: string
  from: string
  menu: string
  options: readonly string[]
  role: 'route' | 'branch' | 'follow' | 'guide'
  order?: number
  locate?: RouteGuard
}
export interface LocatedOperation extends RouteOperation {
  position: string
}

const groups: Readonly<Record<string, readonly RouteOperation[]>> = links.operations as Readonly<
  Record<string, readonly RouteOperation[]>
>
const byMenu: Map<string, LocatedOperation[]> = new Map()
const byOption: Map<string, LocatedOperation[]> = new Map()
const byStart: Map<string, LocatedOperation[]> = new Map()

function addOperation(index: Map<string, LocatedOperation[]>, key: string, action: LocatedOperation): void {
  const items: LocatedOperation[] = index.get(key) ?? []
  items.push(action)
  index.set(key, items)
}

for (const [position, group] of Object.entries(groups)) {
  for (const operation of group) {
    const action: LocatedOperation = { ...operation, position }
    addOperation(byMenu, action.menu, action)
    addOperation(byStart, action.from, action)
    for (const ref of action.options) addOperation(byOption, ref, action)
  }
}

export function operationsAt(position: string): readonly RouteOperation[] {
  return groups[position] ?? []
}

export function menuOperations(menu: string): readonly LocatedOperation[] {
  return byMenu.get(menu) ?? []
}

export function departingOperations(position: string): readonly LocatedOperation[] {
  return byStart.get(position) ?? []
}

export function optionOperations(option: string): readonly LocatedOperation[] {
  return byOption.get(option) ?? []
}

export function pointOperations(point: number): readonly string[] {
  const position: string | undefined = stablePosition(point)
  return position
    ? operationsAt(position).flatMap((action: RouteOperation): readonly string[] => action.options)
    : []
}

// 一条图线可以横跨多个菜单。分岔卡只把线起点的操作当成候选。
export function branchOperations(position: string, from?: string): readonly RouteOperation[] {
  return operationsAt(position).filter(
    (action: RouteOperation): boolean =>
      (action.role === 'route' || action.role === 'branch') &&
      (from === undefined || action.from === position || action.from === from),
  )
}
