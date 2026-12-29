import type { Pair, Step, Tier } from '../domain/catalog.ts'
import type { ReadingMode } from '../domain/reading.ts'
import { mapSaveBefore, nextRouteBranch, routeExits, visible } from '../domain/navigation.ts'
import type { MapBranch, MapExit, MapRouteResult } from '../domain/navigation.ts'

interface OverviewOptions {
  level: Tier
  mode: ReadingMode
  steps: readonly Step[]
  following: number
  complete: readonly number[]
  allowed?: (point: number) => boolean
}

export interface OverviewStep {
  step: Step
  index: number
  following: boolean
  complete: boolean
}

export interface OverviewStop {
  index: number
  point: number
  branch?: MapBranch
  save: boolean
  saveBefore?: Pair
  steps: OverviewStep[]
}

export function routeOverviewStops(route: MapRouteResult, options: OverviewOptions): OverviewStop[] {
  if (route.status === 'collection') return []
  const { level, mode, steps, following, complete, allowed }: OverviewOptions = options
  const full: boolean = mode === 'full'
  const known: Set<number> = new Set(complete)
  const guideSteps: Map<string, OverviewStep> = new Map()
  for (const [index, step] of steps.entries()) {
    if (step.id && (full || index === following || known.has(index)))
      guideSteps.set(step.id, { step, index, following: index === following, complete: known.has(index) })
  }
  const visits: Map<number, OverviewStep[]> = new Map()
  for (const { id, index, point } of route.steps) {
    const row: OverviewStep | undefined = guideSteps.get(id)
    if (!row || route.nodes[index] !== point) continue
    const list: OverviewStep[] = visits.get(index) ?? []
    if (!visits.has(index)) visits.set(index, list)
    list.push(row)
  }

  const result: OverviewStop[] = []
  let next: MapBranch | undefined = full ? nextRouteBranch(route, -1, 1, level, { allowed }) : undefined
  for (const [index, point] of route.nodes.entries()) {
    const at: OverviewStep[] = visits.get(index) ?? []
    let branch: MapBranch | undefined
    if (next?.index === index) {
      branch = next
      next = nextRouteBranch(route, index, 1, level, { allowed })
    }
    if ((!full && !at.length) || !visible(point, level) || allowed?.(point) === false) continue
    const save: Pair | undefined = branch?.saveBefore ?? mapSaveBefore(route, index)
    if (!full) {
      const exits: MapExit[] = routeExits(route, index, level, { allowed })
      if (exits.length > 1) branch = { index, point, exits }
    }
    if (at.length || save || branch) {
      at.sort((a: OverviewStep, b: OverviewStep): number => a.index - b.index)
      result.push({ index, point, branch, save: !!save, saveBefore: full ? save : undefined, steps: at })
    }
  }
  return result
}
