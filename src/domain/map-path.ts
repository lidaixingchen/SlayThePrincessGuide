import type { Pair } from './catalog.ts'

export type MapValue = string | boolean | number
export type MapConditions = Readonly<Partial<Record<string, MapValue>>>
export type ConditionResult = 'satisfied' | 'conflict' | 'unknown'

export interface PathRequirement {
  name: string
  value?: MapValue
  min?: number
  max?: number
  label: Pair
}

export interface PathRule {
  requires?: PathRequirement[]
  set?: MapConditions
  count?: { name: string; limit: number }
  ref: string
}

export interface PathEdge {
  from: number
  to: number
  arrow: number
  rule?: PathRule
}

export interface PathWaypoint {
  id: string
  scene: string
  points: readonly number[]
}

export interface PathVisit {
  point: number
  next: number
  conditions: MapConditions
}

export interface PathPlan {
  graph: ReadonlyMap<number, PathEdge[]>
  incoming: ReadonlyMap<number, PathEdge[]>
  waypoints: readonly PathWaypoint[]
  targets: readonly number[]
  allows: (edge: PathEdge) => boolean
}

interface Candidate {
  visit: PathVisit
  previous?: Candidate
  edge?: PathEdge
  uncertain: boolean
}

interface FindOptions {
  partial?: boolean
  allowUnknown?: boolean
  earlyTarget?: boolean
  ignoreConditions?: boolean
}

export interface PathResult {
  visits: PathVisit[]
  segments: PathEdge[]
  complete: boolean
  uncertain: boolean
}

export function checkRequirement(input: MapConditions, requirement: PathRequirement): ConditionResult {
  const found: MapValue | undefined = input[requirement.name]
  if (found === undefined) return 'unknown'
  const matches: boolean =
    requirement.min === undefined && requirement.max === undefined
      ? found === requirement.value
      : typeof found === 'number' &&
        found >= (requirement.min ?? -Infinity) &&
        found <= (requirement.max ?? Infinity)
  return matches ? 'satisfied' : 'conflict'
}

export function applyPathRule(input: MapConditions, rule?: PathRule): MapConditions {
  if (!rule) return input
  const result: Partial<Record<string, MapValue>> = { ...input, ...rule.set }
  if (rule.count) {
    const { name, limit }: { name: string; limit: number } = rule.count
    const count: MapValue | undefined = result[name]
    if (typeof count === 'number') result[name] = Math.min(limit, count + 1)
  }
  return result
}

export function advancePathVisit(plan: PathPlan, visit: PathVisit): PathVisit {
  let next: number = visit.next
  while (plan.waypoints[next]?.points.includes(visit.point)) next++
  return next === visit.next ? visit : { ...visit, next }
}

const visitKey = ({ point, next, conditions }: PathVisit, uncertain: boolean): string =>
  JSON.stringify([point, next, Object.entries(conditions).sort(), uncertain])

function distances(plan: PathPlan, targets: readonly number[]): Map<number, number> {
  const result: Map<number, number> = new Map()
  const queue: number[] = [...new Set(targets)]
  for (const target of queue) result.set(target, 0)
  for (const point of queue) {
    const distance: number = result.get(point)!
    for (const edge of plan.incoming.get(point) ?? []) {
      if (!plan.allows(edge) || result.has(edge.from)) continue
      result.set(edge.from, distance + 1)
      queue.push(edge.from)
    }
  }
  return result
}

function resultFrom(candidate: Candidate, complete: boolean): PathResult {
  const visits: PathVisit[] = []
  const segments: PathEdge[] = []
  for (let cursor: Candidate | undefined = candidate; cursor; cursor = cursor.previous) {
    visits.push(cursor.visit)
    if (cursor.edge) segments.push(cursor.edge)
  }
  return {
    visits: visits.reverse(),
    segments: segments.reverse(),
    complete,
    uncertain: candidate.uncertain,
  }
}

export function findMapPath(
  plan: PathPlan,
  start: PathVisit,
  options: FindOptions = {},
): PathResult | undefined {
  const initial: Candidate = { visit: advancePathVisit(plan, start), uncertain: false }
  const queue: Candidate[] = [initial]
  const seen: Set<string> = new Set([visitKey(initial.visit, false)])
  const distancesByStep: Map<number, Map<number, number>> = new Map()
  let best: Candidate = initial
  let bestDistance: number = Infinity
  let early: Candidate | undefined

  for (const head of queue) {
    const { point, next, conditions }: PathVisit = head.visit
    if (plan.targets.includes(point)) {
      if (next === plan.waypoints.length) return resultFrom(head, true)
      if (options.earlyTarget && (!early || early.visit.next < next)) early = head
    }

    if (options.partial && next >= best.visit.next) {
      let distancesToNext: Map<number, number> | undefined = distancesByStep.get(next)
      if (!distancesToNext) {
        distancesToNext = distances(plan, plan.waypoints[next]?.points ?? plan.targets)
        distancesByStep.set(next, distancesToNext)
      }
      const distance: number = distancesToNext.get(point) ?? Infinity
      if (next > best.visit.next || distance < bestDistance) {
        best = head
        bestDistance = distance
      }
    }

    for (const edge of plan.graph.get(point) ?? []) {
      if (!plan.allows(edge)) continue
      const results: ConditionResult[] =
        edge.rule?.requires?.map(
          (rule: PathRequirement): ConditionResult => checkRequirement(conditions, rule),
        ) ?? []
      if (
        !options.ignoreConditions &&
        (results.includes('conflict') || (!options.allowUnknown && results.includes('unknown')))
      )
        continue
      const uncertain: boolean = head.uncertain || results.includes('unknown')
      const visit: PathVisit = advancePathVisit(plan, {
        point: edge.to,
        next,
        conditions: applyPathRule(conditions, edge.rule),
      })
      const key: string = visitKey(visit, uncertain)
      if (seen.has(key)) continue
      seen.add(key)
      queue.push({ visit, previous: head, edge, uncertain })
    }
  }
  if (early) return resultFrom(early, true)
  if (options.partial) return resultFrom(best, false)
}
