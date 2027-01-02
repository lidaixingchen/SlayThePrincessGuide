import type { Pair } from './catalog.ts'
import { fightConditions } from './route-stage.ts'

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

interface PathBound {
  name: string
  min?: number
  max?: number
}

export interface PathState {
  conditions: MapConditions
  inferred?: MapConditions
  constraints?: readonly PathBound[]
}

export interface PathVisit extends PathState {
  point: number
  next: number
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

export function overwritesPathField(rule: PathRule | undefined, name: string): boolean {
  return (
    (rule?.set !== undefined && Object.hasOwn(rule.set, name)) ||
    (name === 'fightComplete' && rule?.count?.name === 'fightRound')
  )
}

function incrementPathCount(value: number, limit: number): number {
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

export function advancePathVisit(plan: PathPlan, visit: PathVisit): PathVisit {
  let next: number = visit.next
  while (plan.waypoints[next]?.points.includes(visit.point)) next++
  return next === visit.next ? visit : { ...visit, next }
}

function candidateKey({ visit, uncertain }: Candidate): string {
  const { point, next, conditions, inferred, constraints }: PathVisit = visit
  return JSON.stringify([
    point,
    next,
    Object.entries(conditions).sort(),
    uncertain,
    inferred && Object.entries(inferred).sort(),
    constraints,
  ])
}

function clampToRange(value: number, { min, max }: PathBound): number {
  return Math.min(max ?? Infinity, Math.max(min ?? -Infinity, value))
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

// 每个计数只保留一个交集。预览可以在其中选择示例值，重放时整个区间都仍然有效。
function intersectBound(
  input: MapConditions,
  previous: PathBound | undefined,
  test: PathRequirement,
): PathBound | undefined {
  const { name, min, max, value }: PathRequirement = test
  const exact: number | undefined =
    typeof value === 'number' && min === undefined && max === undefined ? value : undefined
  const minimum: MapValue | undefined = name === 'deliveries' ? input.deliveryMinimum : undefined
  const lower: number = Math.max(
    previous?.min ?? -Infinity,
    min ?? exact ?? -Infinity,
    typeof minimum === 'number' ? minimum : -Infinity,
  )
  const upper: number = Math.min(previous?.max ?? Infinity, max ?? exact ?? Infinity)
  if (lower > upper) return
  return {
    name,
    min: Number.isFinite(lower) ? lower : undefined,
    max: Number.isFinite(upper) ? upper : undefined,
  }
}

function carryBounds(
  conditions: MapConditions,
  bounds: Map<string, PathBound>,
  rule: PathRule,
): PathBound[] | undefined {
  for (const name of bounds.keys()) if (overwritesPathField(rule, name)) bounds.delete(name)
  if (rule.count) {
    const { name, limit }: { name: string; limit: number } = rule.count
    const bound: PathBound | undefined = bounds.get(name)
    // 初值未知也至少增加一次，达到上限后两端同时封顶。
    if (bound || conditions[name] === undefined)
      bounds.set(name, {
        name,
        min: incrementPathCount(Math.max(0, bound?.min ?? 0), limit),
        max: incrementPathCount(bound?.max ?? limit, limit),
      })
  }
  for (const { name, min, max } of bounds.values())
    if (min === max && conditions[name] !== undefined) bounds.delete(name)
  if (bounds.size)
    return [...bounds.values()].sort((a: PathBound, b: PathBound): number => a.name.localeCompare(b.name))
}

interface PathRetry {
  name: string
  value: number
}

export interface PathAdvance {
  statuses: ConditionResult[]
  next?: PathState
  assumptions?: MapConditions
  retries?: PathRetry[]
}

function pathStatus(input: MapConditions, test: PathRequirement, prior?: PathBound): ConditionResult {
  const status: ConditionResult = checkRequirement(input, test)
  if (!prior || status !== 'unknown') return status
  if (test.min === undefined && test.max === undefined && typeof test.value !== 'number') return 'conflict'
  const narrowed: PathBound | undefined = intersectBound(input, prior, test)
  if (!narrowed) return 'conflict'
  // 只要当前区间的每个值都满足门槛，就无需为它猜一个初始次数。
  return narrowed.min === prior.min && narrowed.max === prior.max ? 'satisfied' : 'unknown'
}

function carryInferred(
  rule: PathRule,
  prior: MapConditions | undefined,
  assumed: MapConditions | undefined,
): MapConditions | undefined {
  if (!prior && !assumed) return
  const after: MapConditions = applyPathRule({ ...prior, ...assumed }, rule)
  const remaining: Partial<Record<string, MapValue>> = {}
  for (const name of Object.keys(after)) if (!overwritesPathField(rule, name)) remaining[name] = after[name]
  return Object.keys(remaining).length ? remaining : undefined
}

// 先同时满足一条图线上的全部门槛，再赋值、累加。来路推定只限制后续分岔，不写入玩家记录。
export function advancePathConditions(
  state: PathState,
  rule?: PathRule,
  mode: 'trace' | 'example' | 'ignore' = 'trace',
): PathAdvance {
  const { conditions, inferred, constraints }: PathState = state
  if (!rule) return { statuses: [], next: { conditions, inferred, constraints } }
  const input: MapConditions = inferred ? { ...inferred, ...conditions } : conditions
  const requirements: readonly PathRequirement[] = rule.requires ?? []
  const bounds: Map<string, PathBound> = new Map(
    constraints?.map((item: PathBound): [string, PathBound] => [item.name, item]),
  )
  const statuses: ConditionResult[] = requirements.map(
    (test: PathRequirement): ConditionResult => pathStatus(input, test, bounds.get(test.name)),
  )
  const assumed: Partial<Record<string, MapValue>> = {}
  for (const [index, test] of requirements.entries()) {
    const { name, value, min, max }: PathRequirement = test
    const sample: MapValue | undefined = value ?? min ?? max
    const unknown: boolean = statuses[index] === 'unknown'
    if (mode === 'ignore') {
      if (unknown) assumed[name] = sample
      continue
    }
    const prior: PathBound | undefined = bounds.get(name)
    if (typeof sample === 'number') {
      if (!prior && !unknown) continue
      if (assumed[name] !== undefined && typeof assumed[name] !== 'number') return { statuses }
      const bound: PathBound | undefined = intersectBound(input, prior, test)
      if (!bound) return { statuses }
      bounds.set(name, bound)
      if (unknown && (mode === 'example' || value !== undefined))
        assumed[name] = clampToRange(sample, bound)
    } else if (unknown) {
      if (prior || (assumed[name] !== undefined && assumed[name] !== sample)) return { statuses }
      assumed[name] = sample
    }
  }
  if (mode !== 'ignore' && statuses.includes('conflict')) {
    const retries: PathRetry[] = []
    for (const [index, status] of statuses.entries()) {
      if (status !== 'conflict') continue
      const { name }: PathRequirement = requirements[index]!
      const actual: MapValue | undefined = conditions[name]
      const bound: PathBound | undefined = bounds.get(name)
      if (!bound || typeof actual !== 'number') continue
      const value: number = clampToRange(actual, bound)
      if (value !== actual) retries.push({ name, value })
    }
    return { statuses, retries }
  }

  const pending: boolean = statuses.includes('unknown')
  const assumptions: MapConditions | undefined = mode !== 'trace' && pending ? assumed : undefined
  const after: MapConditions = applyPathRule(
    assumptions ? { ...conditions, ...assumptions } : conditions,
    rule,
  )
  return {
    statuses,
    assumptions,
    next: {
      conditions: after,
      inferred: carryInferred(rule, inferred, mode === 'trace' && pending ? assumed : undefined),
      constraints: mode === 'ignore' ? undefined : carryBounds(after, bounds, rule),
    },
  }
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
    if (checkRequirement(visit.beforeChoice, { name, value }) === 'conflict') return
    const move: PathAdvance = advancePathConditions({ ...visit, conditions }, rule)
    if (!move.next || move.statuses.includes('unknown')) return
    return {
      ...cursor,
      visit: {
        ...cursor.visit,
        conditions: move.next.conditions,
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
      const move: PathAdvance = advancePathConditions(
        head.visit,
        edge.rule,
        options.ignoreConditions ? 'ignore' : 'example',
      )
      if (!move.next) {
        if (head.uncertain)
          for (const { name, value } of move.retries ?? []) {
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
        move.statuses.some(
          (status: ConditionResult, offset: number): boolean =>
            status === 'unknown' && !edge.rule?.requires?.[offset]?.preview,
        )
      )
        continue
      const assumed: MapConditions | undefined = move.assumptions
      const previous: Candidate = assumed
        ? {
            ...head,
            visit: {
              ...head.visit,
              beforeChoice: conditions,
              conditions: { ...conditions, ...assumed },
              assumptions: assumed,
            },
          }
        : head
      const visit: PathVisit = advancePathVisit(plan, { ...move.next, point: edge.to, next })
      const candidate: Candidate = { visit, previous, edge, uncertain: head.uncertain || !!assumed }
      const key: string = candidateKey(candidate)
      if (seen.has(key)) continue
      seen.add(key)
      queue.push(candidate)
    }
  }
  if (early) return resultFrom(early, true)
  if (options.partial) return resultFrom(best, false)
}
