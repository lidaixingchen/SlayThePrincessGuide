import { branchOperations } from './route-bindings.ts'
import type { RouteOperation } from './route-bindings.ts'
import { availableActions, chooseAction, encounterInputs, phaseFor } from './route-operations.ts'
import type { ActionOutcome, AvailableAction, RouteContext } from './route-operations.ts'
import type { MapConditions, MapValue } from './map-path.ts'

export interface HistoryExit {
  field: string
  kind: 'menu' | 'stage' | 'unknown' | 'hidden'
  destination: string
  stops: readonly string[]
  after: MapConditions
}

interface Detour {
  field: string
  operation: RouteOperation
}

function execute(action: RouteOperation, position: string, facts: MapConditions): ActionOutcome[] {
  const context: RouteContext = {
    position: action.from,
    menu: action.menu,
    origin: action.origin,
    occurrence: 1,
    phase: phaseFor(action.origin),
    facts,
  }
  const choice: AvailableAction | undefined = availableActions(context, position).find(
    (item: AvailableAction): boolean => item.operationId === action.id,
  )
  return choice ? chooseAction(context, choice) : []
}

const detours: Map<string, readonly Detour[]> = new Map()

// 图上按通常来路画了一条线。仅当已有经历使该次选择改回本地菜单或直接结算，才替换图线。
export function historyDetoursAt(position: string): readonly Detour[] {
  const cached: readonly Detour[] | undefined = detours.get(position)
  if (cached) return cached
  const found: Detour[] = []
  for (const operation of branchOperations(position)) {
    for (const field of encounterInputs(operation.id)) {
      const fresh: ActionOutcome[] = execute(operation, position, { [field]: false })
      const changed: ActionOutcome[] = execute(operation, position, { [field]: true })
      if (!fresh.length || !changed.length) continue
      if (
        changed.every(
          (result: ActionOutcome): boolean =>
            (result.stop.kind === 'stage' ||
              (result.stop.kind === 'menu' && result.destination === operation.from)) &&
            fresh.every((other: ActionOutcome): boolean => other.stop.ref !== result.stop.ref),
        )
      )
        found.push({ operation, field })
    }
  }
  detours.set(position, found)
  return found
}

export function historyExit(from: string, position: string, facts: MapConditions): HistoryExit | undefined {
  const candidates: Detour[] = historyDetoursAt(position).filter(
    (item: Detour): boolean => item.operation.from === from,
  )
  const field: string | undefined = candidates[0]?.field
  if (!field || facts[field] === false) return
  const base: HistoryExit = { field, kind: 'unknown', destination: from, stops: [], after: facts }
  if (facts[field] !== true) return base
  const results: ActionOutcome[] = candidates.flatMap(({ operation }: Detour): ActionOutcome[] =>
    execute(operation, position, facts),
  )
  const first: ActionOutcome | undefined = results[0]
  if (!first) return { ...base, kind: 'hidden' }
  const kind: string = first.stop.kind
  if (
    (kind !== 'menu' && kind !== 'stage') ||
    results.some(
      (result: ActionOutcome): boolean =>
        result.stop.kind !== kind || result.destination !== first.destination,
    )
  )
    return base
  const stops: string[] = [...new Set(results.map((result: ActionOutcome): string => result.stop.ref))]
  // 同一图线概括多种回答时，只带入所有可见回答都会留下的事实。
  const after: Partial<Record<string, MapValue>> = {}
  for (const [name, value] of Object.entries(first.after))
    if (
      value !== undefined &&
      results.every((result: ActionOutcome): boolean => result.after[name] === value)
    )
      after[name] = value
  return { field, kind, destination: first.destination, stops, after }
}
