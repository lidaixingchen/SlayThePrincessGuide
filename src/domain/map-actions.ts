import definitions from '../data/map-actions.json' with { type: 'json' }
import bindings from '../data/map-events-catalog.json' with { type: 'json' }
import type { Pair } from './catalog.ts'
import type { EventCondition } from './map-events.ts'
import type { PositionId } from './map-positions.ts'

export interface MapAction {
  id: string
  items: readonly string[]
  origin?: string
  secondary?: boolean
  title: Pair
  scene?: Pair
  detail: Pair
  mode: 'choice' | 'auto' | 'replay'
  steps: readonly (readonly string[])[]
  grants: readonly string[]
  fromEntry?: boolean
  entryStep?: string
  through?: readonly PositionId[]
  conditions?: readonly EventCondition[]
  delivery?: string
  deliveryHint?: Pair
  deliverySteps?: Readonly<Record<string, readonly string[]>>
  outcomes?: readonly string[]
  cue?: string
}

export const mapActions: readonly MapAction[] = definitions as unknown as readonly MapAction[]
export const actionPoints: Readonly<Record<string, PositionId>> = bindings.actionPoints
export const actionLabels: Readonly<Record<string, Pair>> = bindings.actionLabels as unknown as Readonly<
  Record<string, Pair>
>

const actionsByItem: Map<string, MapAction[]> = new Map()
for (const action of mapActions) {
  for (const id of action.items) {
    const list: MapAction[] = actionsByItem.get(id) ?? []
    list.push(action)
    actionsByItem.set(id, list)
  }
}

export function actionFor(id: string, origin: string, selected?: string): MapAction | undefined {
  return actionsByItem
    .get(id)
    ?.find(
      (action: MapAction): boolean =>
        (selected ? selected === action.id : !action.secondary) &&
        (!action.origin || action.origin === origin),
    )
}

export function visibleChoices(group: readonly string[]): string[] {
  const seen: Set<string> = new Set()
  return group.filter((ref: string): boolean => {
    const key: string = JSON.stringify(actionLabels[ref])
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}
