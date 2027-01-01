import type { Pair } from './catalog.ts'
import { fightConditions } from './route-stage.ts'
export {
  availableActions,
  chooseAction,
  nextActionContext,
  enterChapter,
  menuContext,
  continueRoute,
} from './route-operations.ts'
export type {
  ActionOutcome,
  ActionSelection,
  AvailableAction,
  RouteContext,
  RouteStop,
} from './route-operations.ts'

export type MapValue = string | boolean | number
export type MapConditions = Readonly<Partial<Record<string, MapValue>>>
export type ConditionResult = 'satisfied' | 'conflict' | 'unknown'

export interface PathRequirement {
  name: string
  value?: MapValue
  min?: number
  max?: number
  preview?: boolean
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
  assumptions?: MapConditions
  beforeChoice?: MapConditions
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

export function requirementInputs(name: string): readonly string[] {
  if (name === 'fightComplete') return ['fightRound', 'firstMound']
  if (name === 'fightWon') return ['fightViolence', 'firstMound']
  if (name === 'deliveries') return ['deliveries', 'deliveryMinimum']
  return [name]
}

export function checkRequirement(
  input: MapConditions,
  requirement: Omit<PathRequirement, 'label'>,
): ConditionResult {
  const { name }: Omit<PathRequirement, 'label'> = requirement
  const found: MapValue | undefined =
    name === 'fightComplete' || name === 'fightWon'
      ? (fightConditions(input)[name] ?? input[name])
      : input[name]
  if (name === 'deliveries' && found === undefined && typeof input.deliveryMinimum === 'number') {
    const upper: MapValue | undefined = requirement.max ?? requirement.value
    if (typeof upper === 'number' && input.deliveryMinimum > upper) return 'conflict'
    if (upper === undefined && requirement.min !== undefined && input.deliveryMinimum >= requirement.min)
      return 'satisfied'
  }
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
    if (name === 'fightRound') delete result.fightComplete
  }
  return result
}

// 为攻略示例补足走这条边需要的事实。保留选择前的记录，分岔卡仍能列出其他可能。
export function assumeRequirements(
  input: MapConditions,
  requirements: readonly PathRequirement[],
): MapConditions {
  const assumptions: Partial<Record<string, MapValue>> = {}
  for (const item of requirements) {
    if (checkRequirement(input, item) !== 'unknown') continue
    const value: MapValue | undefined = item.value ?? item.min ?? item.max
    if (value !== undefined) assumptions[item.name] = value
  }
  return assumptions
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
        (results.includes('conflict') ||
          (!options.allowUnknown &&
            results.some(
              (status: ConditionResult, index: number): boolean =>
                status === 'unknown' && !edge.rule?.requires?.[index]?.preview,
            )))
      )
        continue
      const pending: boolean = results.includes('unknown')
      const uncertain: boolean = head.uncertain || pending
      const assumed: MapConditions = pending
        ? assumeRequirements(conditions, edge.rule?.requires ?? [])
        : {}
      const before: MapConditions = pending ? { ...conditions, ...assumed } : conditions
      const previous: Candidate = pending
        ? {
            ...head,
            visit: { ...head.visit, beforeChoice: conditions, conditions: before, assumptions: assumed },
          }
        : head
      const visit: PathVisit = advancePathVisit(plan, {
        point: edge.to,
        next,
        conditions: applyPathRule(before, edge.rule),
      })
      const key: string = visitKey(visit, uncertain)
      if (seen.has(key)) continue
      seen.add(key)
      queue.push({ visit, previous, edge, uncertain })
    }
  }
  if (early) return resultFrom(early, true)
  if (options.partial) return resultFrom(best, false)
}
