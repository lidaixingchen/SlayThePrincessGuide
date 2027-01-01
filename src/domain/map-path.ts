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

type NumericRange = readonly [minimum: number, maximum: number]
type PathRanges = ReadonlyMap<string, NumericRange>

interface Candidate {
  visit: PathVisit
  previous?: Candidate
  edge?: PathEdge
  uncertain: boolean
  ranges?: PathRanges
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

export function incrementPathCount(value: number, limit: number): number {
  return Math.min(limit, value + 1)
}

export function applyPathRule(input: MapConditions, rule?: PathRule): MapConditions {
  if (!rule) return input
  const result: Partial<Record<string, MapValue>> = { ...input, ...rule.set }
  if (rule.count) {
    const { name, limit }: { name: string; limit: number } = rule.count
    const count: MapValue | undefined = result[name]
    if (typeof count === 'number') result[name] = incrementPathCount(count, limit)
    if (name === 'fightRound') delete result.fightComplete
  }
  return result
}

// 为攻略示例补足走这条边需要的事实。保留选择前的记录，分岔卡仍能列出其他可能。
export function assumeRequirements(
  input: MapConditions,
  requirements: readonly PathRequirement[],
  ranges?: PathRanges,
): MapConditions {
  const assumptions: Partial<Record<string, MapValue>> = {}
  for (const item of requirements) {
    if (checkRequirement(input, item) !== 'unknown') continue
    const value: MapValue | undefined = item.value ?? item.min ?? item.max
    if (value === undefined) continue
    const range: NumericRange | undefined = ranges?.get(item.name)
    assumptions[item.name] = range && typeof value === 'number' ? clampToRange(value, range) : value
  }
  return assumptions
}

export function advancePathVisit(plan: PathPlan, visit: PathVisit): PathVisit {
  let next: number = visit.next
  while (plan.waypoints[next]?.points.includes(visit.point)) next++
  return next === visit.next ? visit : { ...visit, next }
}

function candidateKey({ visit, uncertain, ranges }: Candidate): string {
  const { point, next, conditions }: PathVisit = visit
  return JSON.stringify([
    point,
    next,
    Object.entries(conditions).sort(),
    uncertain,
    ranges && [...ranges].sort(),
  ])
}

function clampToRange(value: number, [minimum, maximum]: NumericRange): number {
  return Math.min(maximum, Math.max(minimum, value))
}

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

// 已推定的次数仍有可行区间。记录完整交集，汇合时才能区分可重新推定的来路。
function constrainRanges(
  head: Candidate,
  requirements: readonly PathRequirement[],
  statuses: readonly ConditionResult[],
): PathRanges | undefined | false {
  if (!head.ranges && !statuses.includes('unknown')) return
  let changed: Map<string, NumericRange> | undefined
  for (const [index, { name, min, max, value }] of requirements.entries()) {
    const prior: NumericRange | undefined = (changed ?? head.ranges)?.get(name)
    if (!prior && statuses[index] !== 'unknown') continue
    if (min === undefined && max === undefined && typeof value !== 'number') continue
    const exact: number | undefined =
      typeof value === 'number' && min === undefined && max === undefined ? value : undefined
    const recorded: MapValue | undefined =
      name === 'deliveries' ? head.visit.conditions.deliveryMinimum : undefined
    const lower: number = Math.max(
      prior?.[0] ?? -Infinity,
      min ?? exact ?? -Infinity,
      typeof recorded === 'number' ? recorded : -Infinity,
    )
    const upper: number = Math.min(prior?.[1] ?? Infinity, max ?? exact ?? Infinity)
    if (lower > upper) return false
    if (prior?.[0] === lower && prior[1] === upper) continue
    changed ??= new Map(head.ranges)
    changed.set(name, [lower, upper])
  }
  return changed ?? head.ranges
}

function carryRanges(
  conditions: MapConditions,
  ranges?: PathRanges,
  rule?: PathRule,
): PathRanges | undefined {
  if (!rule) return ranges
  let changed: Map<string, NumericRange> | undefined
  // 未知的初始次数也受累加和封顶限制，即使这条边此前没有次数门槛。
  if (rule.count && conditions[rule.count.name] === undefined && !ranges?.has(rule.count.name)) {
    const { name, limit }: { name: string; limit: number } = rule.count
    changed = new Map(ranges)
    changed.set(name, [incrementPathCount(0, limit), limit])
  }
  for (const [name, [min, max]] of ranges ?? []) {
    const limit: number | undefined = rule.count?.name === name ? rule.count.limit : undefined
    const lower: number = limit === undefined ? min : incrementPathCount(Math.max(0, min), limit)
    const upper: number = limit === undefined ? max : incrementPathCount(max, limit)
    if (
      (lower === upper && conditions[name] !== undefined) ||
      (rule.set && Object.hasOwn(rule.set, name))
    ) {
      changed ??= new Map(ranges)
      changed.delete(name)
    } else if (lower !== min || upper !== max) {
      changed ??= new Map(ranges)
      changed.set(name, [lower, upper])
    }
  }
  return changed ? (changed.size ? changed : undefined) : ranges
}

// 把后续门槛沿途倒推到最初推定次数的位置，再按原始顺序核对中间条件。
function retryAssumption(head: Candidate, name: string, bound: number): Candidate | undefined {
  let value: number = bound
  for (let cursor: Candidate = head; cursor.previous; cursor = cursor.previous) {
    const rule: PathRule | undefined = cursor.edge?.rule
    if (rule?.set && Object.hasOwn(rule.set, name)) return
    if (rule?.count?.name === name) {
      if (value <= 0 || value > rule.count.limit) return
      value--
    }
    const previous: Candidate = cursor.previous
    const { visit }: Candidate = previous
    const assumption: MapValue | undefined = visit.assumptions?.[name]
    if (!visit.beforeChoice || typeof assumption !== 'number') continue
    if (value === assumption) return
    const conditions: MapConditions = { ...visit.conditions, [name]: value }
    if (
      checkRequirement(visit.beforeChoice, { name, value }) === 'conflict' ||
      rule?.requires?.some(
        (item: PathRequirement): boolean => checkRequirement(conditions, item) !== 'satisfied',
      )
    )
      return
    return {
      ...cursor,
      visit: {
        point: cursor.visit.point,
        next: cursor.visit.next,
        conditions: applyPathRule(conditions, rule),
      },
      previous: {
        ...previous,
        visit: { ...visit, conditions, assumptions: { ...visit.assumptions, [name]: value } },
      },
    }
  }
}

export function findMapPath(
  plan: PathPlan,
  start: PathVisit,
  options: FindOptions = {},
): PathResult | undefined {
  const initial: Candidate = { visit: advancePathVisit(plan, start), uncertain: false }
  const queue: Candidate[] = [initial]
  const seen: Set<string> = new Set([candidateKey(initial)])
  const retries: Map<string, Candidate> = new Map()
  const distancesByStep: Map<number, Map<number, number>> = new Map()
  let best: Candidate = initial
  let bestDistance: number = Infinity
  let early: Candidate | undefined

  for (let index: number = 0; index < queue.length || retries.size > 0; index++) {
    if (index === queue.length) {
      for (const [key, retry] of retries) {
        if (seen.has(key)) continue
        seen.add(key)
        queue.push(retry)
      }
      retries.clear()
      if (index === queue.length) break
    }
    const head: Candidate = queue[index]!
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
      const requirements: PathRequirement[] = edge.rule?.requires ?? []
      const results: ConditionResult[] = requirements.map(
        (rule: PathRequirement): ConditionResult => checkRequirement(conditions, rule),
      )
      const ranges: PathRanges | undefined | false = options.ignoreConditions
        ? undefined
        : constrainRanges(head, requirements, results)
      if (ranges === false) continue
      if (!options.ignoreConditions && results.includes('conflict')) {
        if (head.uncertain)
          for (const [offset, result] of results.entries()) {
            if (result !== 'conflict') continue
            const { name }: PathRequirement = requirements[offset]!
            if (!head.ranges?.has(name)) continue
            const range: NumericRange | undefined = ranges?.get(name)
            const actual: MapValue | undefined = conditions[name]
            if (!range || typeof actual !== 'number') continue
            const value: number = clampToRange(actual, range)
            if (actual === value) continue
            const retry: Candidate | undefined = retryAssumption(head, name, value)
            if (!retry) continue
            const key: string = candidateKey(retry)
            if (!seen.has(key)) retries.set(key, retry)
          }
        continue
      }
      if (
        !options.ignoreConditions &&
        !options.allowUnknown &&
        results.some(
          (status: ConditionResult, offset: number): boolean =>
            status === 'unknown' && !requirements[offset]?.preview,
        )
      )
        continue
      const pending: boolean = results.includes('unknown')
      const uncertain: boolean = head.uncertain || pending
      const assumed: MapConditions = pending ? assumeRequirements(conditions, requirements, ranges) : {}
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
      const candidate: Candidate = {
        visit,
        previous,
        edge,
        uncertain,
        ranges: options.ignoreConditions ? undefined : carryRanges(visit.conditions, ranges, edge.rule),
      }
      const key: string = candidateKey(candidate)
      if (seen.has(key)) continue
      seen.add(key)
      queue.push(candidate)
    }
  }
  if (early) return resultFrom(early, true)
  if (options.partial) return resultFrom(best, false)
}
