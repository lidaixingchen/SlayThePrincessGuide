import rawChart from '../data/chart.json' with { type: 'json' }
import rawNames from '../data/captions.json' with { type: 'json' }
import rawFacts from '../data/facts.json' with { type: 'json' }
import mapRules from '../data/map-path-rules.json' with { type: 'json' }
import verifiedMenus from '../data/walk-menu.json' with { type: 'json' }
import { alternativeActions, eventPoint, eventTarget } from './map-events.ts'
import { positionIndex } from './map-positions.ts'
import type { MapEvent } from './map-events.ts'
import {
  atTier,
  START,
  BETWEEN,
  FINALE,
  asPair,
  chapter,
  chapterTier,
  ordered,
  achievements,
  memories,
  variant,
  variants,
  awards,
  visibleMemory,
  awardTier,
  detailSteps,
} from './catalog.ts'
import type { Language, Pair, Tier, Chapter, Achievement, Memory, Step, Variant } from './catalog.ts'
import type { ReadingMode } from './reading.ts'
import { advancePathConditions, advancePathVisit, checkRequirement, findMapPath } from './map-path.ts'
import { leaveExit } from './leave.ts'
import type { LeaveExit } from './leave.ts'
import { historyExit } from './map-history.ts'
import type { HistoryExit } from './map-history.ts'
import type {
  ConditionResult,
  MapConditions,
  MapValue,
  PathAdvance,
  PathEdge,
  PathPlan,
  PathRequirement,
  PathResult,
  PathRule,
  PathState,
  PathVisit,
  PathWaypoint,
} from './map-path.ts'
export interface Box {
  x: number
  y: number
  w: number
  h: number
}
export interface Vertex extends Box {
  id: string
  revealWith?: string
  n: number
  key: string
  size: number
  ink: string
  box?: Box
  cover?: boolean
  image?: string
}
export interface Route {
  nodes: number[]
  arrows: number[]
}
export interface MapStepLocation {
  id: string
  scene: string
  point: number
  index: number
}
export interface MapRouteResult extends Route {
  key: string
  origin: string
  goal: string
  target: number
  visits: PathVisit[]
  segments: PathEdge[]
  steps: MapStepLocation[]
  status: 'complete' | 'partial' | 'note' | 'collection'
  clue: boolean
  action?: string
  issue?: 'conflict' | 'unknown' | 'disconnected' | 'range'
  blocked?: MapRouteBlock
  nextStep?: string
  plan: PathPlan
}
export interface MapRouteOptions {
  action?: string
  conditions?: MapConditions
}
export interface MapRouteBlock {
  from: number
  point: number
  conditions: MapExitCondition[]
}
export type Edge = readonly [number, number, number, ...number[]]
export interface Fact {
  key: string
  anchor: number
  title: Pair
  body: Pair
  section: number
  ref: string
  revealWith?: string
}
export interface Voice {
  anchor: number
  key: string
  title: Pair
  alias: string
}
export interface Hit {
  kind: 'chapter' | 'node' | 'memory' | 'achievement' | 'voice' | 'fact'
  id: string
  label: Pair
  key: string
  anchor: number
  level: Tier
  keywords: string
  sub?: Pair
  point?: number
  origin?: string
}
export const area: { width: number; height: number } = { width: rawChart.width, height: rawChart.height }
export const vertices: Vertex[] = rawChart.vertices
function mapPoint(id: string): number {
  return positionIndex(id)!
}
export const edges: Edge[] = rawChart.edges as unknown as Edge[]
export const captions: Pair[] = rawNames as unknown as Pair[]
export const facts: Fact[] = rawFacts as unknown as Fact[]
export const marks: Map<number, number[]> = new Map()
const DROWNED_GREY: number = 248
const LATER_TITLES: Set<number> = new Set([539, 540])
const FINAL_NOTES: Set<number> = new Set([31, 322, 448, 550, 551])
const VOICE_NAMES: number = 553
export const center = (box: Box): [number, number] => [box.x + box.w / 2, box.y + box.h / 2]
const links: Map<number, Edge[]> = new Map()
vertices.forEach((v: Vertex, i: number): void => {
  if (!marks.has(v.n)) marks.set(v.n, [])
  marks.get(v.n)!.push(i)
})
edges.forEach((e: Edge): void => {
  const [source, dest, stroke, ...tags]: Edge = e
  let previous: number = source
  for (const stop of [...tags, dest]) {
    if (!links.has(previous)) links.set(previous, [])
    links.get(previous)!.push([previous, stop, stroke])
    previous = stop
  }
})
export const caption = (n: number, l: Language): string => asPair(captions[n]!, l)
export const voices: Voice[] = [
  { anchor: 127, key: START, title: ['英雄的声音', 'Voice of the Hero'], alias: '英雄之声' },
  { anchor: 41, key: 'stranger', title: ['逆反的声音', 'Voice of the Contrarian'], alias: '逆反之声' },
  { anchor: 34, key: 'razor', title: ['受骗者的声音', 'Voice of the Cheated'], alias: '受骗之声' },
  { anchor: 35, key: 'prisoner', title: ['怀疑的声音', 'Voice of the Skeptic'], alias: '怀疑之声' },
  { anchor: 38, key: 'nightmare', title: ['偏执的声音', 'Voice of the Paranoid'], alias: '偏执之声' },
  { anchor: 49, key: 'damsel', title: ['坠入情网的声音', 'Voice of the Smitten'], alias: '痴情之声 痴情' },
  { anchor: 80, key: 'tower', title: ['崩坏的声音', 'Voice of the Broken'], alias: '崩坏之声' },
  { anchor: 115, key: 'spectre', title: ['冷淡的声音', 'Voice of the Cold'], alias: '冷淡之声' },
  { anchor: 254, key: 'witch', title: ['投机者的声音', 'Voice of the Opportunist'], alias: '投机之声' },
  { anchor: 230, key: 'adversary', title: ['固执的声音', 'Voice of the Stubborn'], alias: '固执之声' },
  {
    anchor: 135,
    key: 'beast',
    title: ['被害者的声音', 'Voice of the Hunted'],
    alias: '被害之声 被害者之声',
  },
]
export const pin = (n: number, key?: string): number => {
  const ids: number[] = marks.get(n) ?? []
  return ids.find((i: number): boolean => vertices[i]!.key === key) ?? ids[0] ?? 0
}
export const fromGroup = (key: string, origin: string = ''): number =>
  pin(key === 'grey' && origin === 'prisoner' ? DROWNED_GREY : chapter(key).anchor, key)
export function originAt(id: number, preferred: string = ''): string {
  const key: string = vertices[id]!.key
  const choices: Variant[] = variants[key]!
  if (choices.length === 1) return choices[0]!.origin
  const reachable: Variant[] = choices.filter(
    (v: Variant): boolean => arcPath(fromGroup(key, v.origin), id).nodes.length > 0,
  )
  if (reachable.length === 1) return reachable[0]!.origin
  if (reachable.length > 1) {
    // 共享章节的两条线可能先汇合，再按入口条件分开。
    const possible: Variant[] = reachable.filter((v: Variant): boolean =>
      mapRoute(key, v.origin, id).nodes.includes(id),
    )
    if (possible.length === 1) return possible[0]!.origin
  }
  const evidence: Achievement | undefined = awards.find(
    (a: Achievement): boolean => a.key === key && a.anchor === vertices[id]!.n && !!a.origin,
  )
  return evidence?.origin || variant(key, preferred).origin
}
const voiceAnchors: Set<number> = new Set(voices.slice(1).map((v: Voice): number => v.anchor))
// 剃刀的第二章与后两章共用一个章节键。沿箭头走到两道第三章标题前，保留第二章的小屋和地下室。
const RAZOR_THIRD_TITLES: Set<number> = new Set([86, 87])
function razorCabinNodes(): Set<number> {
  const nodes: Set<number> = new Set([fromGroup('razor')])
  for (const id of nodes) {
    for (const [, next] of links.get(id) ?? []) {
      const node: Vertex = vertices[next]!
      if (node.key === 'razor' && !RAZOR_THIRD_TITLES.has(node.n)) nodes.add(next)
    }
  }
  return nodes
}
const razorCabin: Set<number> = razorCabinNodes()
const achievementOnly: Map<number, Tier> = new Map(
  awards
    .filter(
      (award: Achievement): boolean => award.key !== 'razor' && awardTier(award) > chapterTier(award.key),
    )
    .flatMap((award: Achievement): [number, Tier][] =>
      (marks.get(award.anchor) ?? [])
        .filter((point: number): boolean => vertices[point]!.key === award.key)
        .map((point: number): [number, Tier] => [point, awardTier(award)]),
    ),
)
function minLevel(v: Vertex, id: number): Tier {
  if (v.revealWith) return chapterTier(v.revealWith)
  const tier: Tier | undefined = achievementOnly.get(id)
  if (tier !== undefined) return tier
  if (FINAL_NOTES.has(v.n)) return 4
  if (LATER_TITLES.has(v.n) || (v.key === 'razor' && !razorCabin.has(id))) return 3
  if ((voiceAnchors.has(v.n) || v.n === VOICE_NAMES) && v.key === START) return 2
  return chapterTier(v.key)
}
const levels: Tier[] = vertices.map(minLevel)
export const visible = (id: number, level: Tier): boolean => levels[id]! <= level
export const occurrences = (n: number, level: Tier): number[] =>
  (marks.get(n) ?? []).filter((id: number): boolean => visible(id, level))
export const factTier = (f: Fact): Tier =>
  f.section < 2 ? 4 : f.key === 'razor' ? 3 : chapterTier(f.revealWith ?? f.key)
export const visibleFact = (f: Fact, level: Tier): boolean => factTier(f) <= level
export const OPENING: number = fromGroup(START)
const ORIGIN: number = fromGroup(BETWEEN)
const anchorPoints: Readonly<Record<string, string | undefined>> = mapRules.anchorPoints
export const focusAt = (key: string, origin: string, anchor: number): number => {
  if (anchor === chapter(key).anchor) return fromGroup(key, origin)
  const operation: string | undefined = anchorPoints[key + '/' + anchor]
  if (operation !== undefined) return mapPoint(operation)
  const ids: number[] = marks.get(anchor) ?? []
  if (ids.length > 1) {
    const local: boolean = ids.some((id: number): boolean => vertices[id]!.key === key)
    const onRoute: number | undefined = mapRoute(key, origin).nodes.find(
      (id: number): boolean => ids.includes(id) && (!local || vertices[id]!.key === key),
    )
    if (onRoute !== undefined) return onRoute
    const gate: number = fromGroup(key, origin)
    const reachable: number | undefined = ids.find(
      (id: number): boolean => vertices[id]!.key === key && arcPath(gate, id).nodes.length > 0,
    )
    if (reachable !== undefined) return reachable
  }
  return (
    ids.find((v: number): boolean => vertices[v]!.key === key) ??
    ids.find((v: number): boolean => vertices[v]!.key === origin) ??
    pin(anchor)
  )
}
const one = (id: number): Route => ({ nodes: [id], arrows: [] })
const paths: Map<string, Route> = new Map()
const PATH_CACHE: number = 1000
export function arcPath(start: number, end: number): Route {
  if (start === end) return one(start)
  const address: string = start + '-' + end
  const cached: Route | undefined = paths.get(address)
  if (cached) return cached
  const queue: number[] = [start]
  const seen: Set<number> = new Set(queue)
  const prev: Map<number, Edge> = new Map()
  let at: number = 0
  while (at < queue.length && !seen.has(end)) {
    const head: number = queue[at++]!
    links.get(head)?.forEach((edge: Edge): void => {
      const dest: number = edge[1]
      if (!seen.has(dest)) {
        prev.set(dest, edge)
        seen.add(dest)
        queue.push(dest)
      }
    })
  }
  if (!seen.has(end)) return { nodes: [], arrows: [] }
  const route: Route = one(end)
  let cursor: number = end
  while (cursor !== start) {
    const [from, , graphic]: Edge = prev.get(cursor)!
    if (graphic >= 0 && route.arrows[0] !== graphic) route.arrows.unshift(graphic)
    route.nodes.unshift(from)
    cursor = from
  }
  if (paths.size >= PATH_CACHE) paths.clear()
  paths.set(address, route)
  return route
}

export function pathTo(end: number): Route {
  return mapRoute(vertices[end]!.key, originAt(end), end)
}

interface GoalPath {
  ids: string[]
  point?: string
  stepPoints?: Readonly<Record<string, string[] | undefined>>
  through?: string[]
  menuEnd?: string
  ref: string
}

export interface MapLink {
  option: number
  destination: number
  segments: PathEdge[]
}

const pointRules: Map<number, PathRule> = new Map(
  Object.entries(mapRules.points as unknown as Record<string, PathRule>).map(
    ([id, rule]: [string, PathRule]): [number, PathRule] => [mapPoint(id), rule],
  ),
)
const stepPoints: Readonly<Record<string, string[] | undefined>> = mapRules.stepPoints
const stepConsequences: Readonly<Record<string, string | undefined>> = mapRules.stepConsequences
const corridorPoints: Readonly<Record<string, string[] | undefined>> = mapRules.corridorPoints
const menuPoints: Readonly<Record<string, string | undefined>> = mapRules.menuPoints
const menuByEnd: Map<string, string[]> = new Map(
  verifiedMenus.map((sequence: string[]): [string, string[]] => [sequence.at(-1)!, sequence]),
)
const goalPaths: readonly GoalPath[] = mapRules.goals
const goalPathById: Map<string, GoalPath> = new Map(
  goalPaths.flatMap((rule: GoalPath): [string, GoalPath][] =>
    rule.ids.map((id: string): [string, GoalPath] => [id, rule]),
  ),
)
const repeated: Set<number> = new Set(mapRules.repeatPoints.map(mapPoint))
const saveHints: Map<number, Pair> = new Map(
  Object.entries(mapRules.saveHints as unknown as Record<string, Pair>).map(
    ([id, label]: [string, Pair]): [number, Pair] => [mapPoint(id), label],
  ),
)
const semanticLinks: Set<string> = new Set(
  mapRules.semanticLinks.map((edge: string[]): string => edge.map(mapPoint).join('/')),
)
const connections: Readonly<Record<string, Record<string, PathRule>>> =
  mapRules.connections as unknown as Record<string, Record<string, PathRule>>
const gameplay: Map<number, PathEdge[]> = new Map()
const incoming: Map<number, PathEdge[]> = new Map()
const exits: Map<number, MapLink[]> = new Map()
const annotations: Map<number, number[]> = new Map()
export function mapLinksFrom(point: number): readonly MapLink[] {
  return exits.get(point) ?? []
}

// 同一段选项文字可以连接多个分岔，沿可行走的入边确定它属于哪些选择。
export function mapOptionSources(point: number): number[] {
  const sources: number[] = []
  for (const { from } of incoming.get(point) ?? []) {
    if (
      mapLinksFrom(from).some(
        (link: MapLink): boolean => link.option === point && link.destination !== point,
      )
    )
      sources.push(from)
  }
  return sources
}

function addMapLink(source: number, destination: number, arrow: number, labels: number[]): void {
  const tags: number[] = labels.filter(
    (point: number): boolean => point !== source && point !== destination,
  )
  if (arrow < 0 && !semanticLinks.has([source, destination].join('/'))) {
    for (const point of [...tags, destination]) {
      const attached: number[] = annotations.get(point) ?? []
      attached.push(source)
      annotations.set(point, attached)
    }
    return
  }
  const segments: PathEdge[] = []
  let from: number = source
  for (const to of [...tags, destination]) {
    const rule: PathRule | undefined =
      connections[vertices[from]!.id]?.[vertices[to]!.id] ?? pointRules.get(to)
    const segment: PathEdge = { from, to, arrow, rule }
    const forward: PathEdge[] = gameplay.get(from) ?? []
    forward.push(segment)
    gameplay.set(from, forward)
    const backward: PathEdge[] = incoming.get(to) ?? []
    backward.push(segment)
    incoming.set(to, backward)
    segments.push(segment)
    from = to
  }
  const options: MapLink[] = exits.get(source) ?? []
  options.push({ option: tags[0] ?? destination, destination, segments })
  exits.set(source, options)
}
for (const [source, destination, arrow, ...tags] of edges) addMapLink(source, destination, arrow, tags)
for (const point of repeated) {
  const replay: PathEdge = { from: point, to: point, arrow: -1, rule: pointRules.get(point) }
  gameplay.get(point)?.push(replay)
  incoming.get(point)?.push(replay)
}

function waypoint(step: Step, key: string, goal?: GoalPath): PathWaypoint {
  const id: string = step.id ?? ''
  const scene: string = step.scene ?? key
  const options: number[] =
    (goal?.stepPoints?.[id] ?? stepPoints[id])?.map(mapPoint) ??
    (marks.get(step.anchor) ?? []).filter((point: number): boolean => vertices[point]!.key === scene)
  return { id, scene, points: options }
}

function goalEvidence(id: string): Memory | Achievement | undefined {
  return memories.get(id) ?? achievements.get(id)
}

function routeSteps(waypoints: readonly PathWaypoint[], visits: readonly PathVisit[]): MapStepLocation[] {
  const steps: MapStepLocation[] = []
  let previous: number = 0
  visits.forEach(({ point, next }: PathVisit, index: number): void => {
    for (let reached: number = previous; reached < next; reached++) {
      const step: PathWaypoint = waypoints[reached]!
      if (step.id) steps.push({ id: step.id, scene: vertices[point]!.key, point, index })
    }
    previous = next
  })
  return steps
}

function firstRouteBlock(path: PathResult | undefined): MapRouteBlock | undefined {
  if (!path) return
  for (let index: number = 0; index < path.segments.length; index++) {
    const edge: PathEdge = path.segments[index]!
    const visit: PathVisit = path.visits[index]!
    const available: MapConditions = visit.beforeChoice ?? visit.conditions
    const { statuses }: PathAdvance = advancePathConditions({ ...visit, conditions: available }, edge.rule)
    const conditions: MapExitCondition[] = (edge.rule?.requires ?? [])
      .map(
        (rule: PathRequirement, offset: number): MapExitCondition => ({
          ...rule,
          status: statuses[offset]!,
        }),
      )
      .filter(
        (condition: MapExitCondition): boolean =>
          condition.status === 'conflict' || (condition.status === 'unknown' && !condition.preview),
      )
    if (conditions.length) return { from: edge.from, point: edge.to, conditions }
  }
}

const chapterPaths: Map<string, MapRouteResult> = new Map()

function routeStart(key: string, target: number | undefined, goal: string): number {
  if (target !== undefined && !goal && gameplay.has(target)) {
    const inbound: PathEdge[] | undefined = incoming.get(target)
    // 独立场景从自身展开。重开后的第一章从长终之寂接入。
    if (!inbound) return target
    if (key === START && inbound.every((edge: PathEdge): boolean => vertices[edge.from]!.key === BETWEEN))
      return ORIGIN
  }
  return key === BETWEEN || key === FINALE ? ORIGIN : OPENING
}
export function mapRoute(
  key: string,
  origin: string = '',
  target?: number,
  goal: string = '',
  options: MapRouteOptions = {},
): MapRouteResult {
  const evidence: Memory | Achievement | undefined = goalEvidence(goal)
  const entry: Variant = variant(key, evidence?.origin || origin)
  const address: string = JSON.stringify([
    key,
    entry.origin,
    target,
    goal,
    options.conditions,
    options.action,
  ])
  const cached: MapRouteResult | undefined = chapterPaths.get(address)
  if (cached) return cached

  const gate: number = fromGroup(key, entry.origin)
  const from: number = routeStart(key, target, goal)
  const site: MapEvent | undefined = eventTarget(goal, entry.origin, undefined, options.action)
  const picked: number | undefined = target ?? eventPoint(site)
  const stages: Set<string> = new Set([vertices[from]!.key, key, entry.origin])
  if (picked !== undefined && vertices[picked]) stages.add(vertices[picked]!.key)
  if (key === BETWEEN) stages.add(FINALE)
  const corridor: number[] = corridorPoints[key + '/' + entry.origin]?.map(mapPoint) ?? []
  const goalPath: GoalPath | undefined = goalPathById.get(goal)
  const collection: boolean = site?.kind === 'global'
  const replay: boolean = !!evidence && 'replay' in evidence && evidence.replay
  const clue: boolean = site?.verified === false
  const waypoints: PathWaypoint[] = []
  function addCheckpoint(id?: string): void {
    if (!id) return
    const point: number = mapPoint(id)
    waypoints.push({ id: '', scene: vertices[point]!.key, points: [point] })
  }
  if (!collection && !(goal && (key === START || key === BETWEEN))) {
    for (const step of detailSteps(key, entry.origin, goal, site?.action?.id)) {
      waypoints.push(waypoint(step, key, goalPath))
      addCheckpoint(stepConsequences[step.id ?? ''])
    }
  }
  const menu: string[] = menuByEnd.get(goalPath?.menuEnd ?? '') ?? []
  const menuStops: string[] = menu.flatMap((choice: string): string[] =>
    menuPoints[choice] === undefined ? [] : [menuPoints[choice]!],
  )
  for (const id of [...menuStops, ...(site?.action?.through ?? goalPath?.through ?? [])]) addCheckpoint(id)

  const last: PathWaypoint | undefined = waypoints.at(-1)
  const endsAtStep: boolean =
    key === START ||
    key === BETWEEN ||
    key === FINALE ||
    (!goal && last?.scene === key && last.points.length === 1)
  const dest: number = picked ?? (endsAtStep ? last?.points[0] : undefined) ?? gate
  const detached: boolean = dest !== from && !incoming.has(dest) && !gameplay.has(dest)
  const isNote: boolean = !collection && (detached || site?.kind === 'note')
  const owner: number | undefined = site?.kind === 'note' ? site.owner : undefined
  const destinations: number[] = collection
    ? []
    : owner !== undefined
      ? [owner]
      : detached
        ? (annotations.get(dest) ?? [])
        : [dest]
  const plan: PathPlan = {
    graph: gameplay,
    incoming,
    waypoints,
    targets: destinations,
    allows: ({ to }: PathEdge): boolean => stages.has(vertices[to]!.key) || corridor.includes(to),
  }
  const initial: PathVisit = { point: from, next: 0, conditions: options.conditions ?? {} }
  const earlyTarget: boolean = !goal && target !== undefined
  const solved: PathResult = collection
    ? { visits: [], segments: [], complete: false, uncertain: false }
    : findMapPath(plan, initial, { partial: true, earlyTarget })!
  const status: MapRouteResult['status'] = collection
    ? 'collection'
    : isNote
      ? 'note'
      : solved.complete && !clue
        ? 'complete'
        : 'partial'
  const potential: PathResult | undefined =
    status === 'partial' && !solved.complete
      ? findMapPath(plan, initial, { allowUnknown: true, earlyTarget })
      : undefined
  const unrestricted: PathResult | undefined =
    status === 'partial' && !solved.complete && !potential
      ? findMapPath(plan, initial, { ignoreConditions: true, earlyTarget })
      : undefined
  const issue: MapRouteResult['issue'] =
    status !== 'partial'
      ? undefined
      : potential || (clue && solved.complete)
        ? 'unknown'
        : unrestricted
          ? 'conflict'
          : 'disconnected'
  const steps: MapStepLocation[] = routeSteps(waypoints, solved.visits)
  const matched: number = solved.visits.at(-1)?.next ?? 0
  if (goal && !collection && !replay && vertices[dest]) {
    const index: number = solved.visits.findLastIndex((visit: PathVisit): boolean => visit.point === dest)
    if (index >= 0 || isNote)
      steps.push({ id: 'goal-' + goal, scene: vertices[dest]!.key, point: dest, index })
  }
  const result: MapRouteResult = {
    key,
    origin: entry.origin,
    goal,
    action: site?.action?.id,
    clue,
    target: dest,
    nodes: solved.visits.map((visit: PathVisit): number => visit.point),
    arrows: solved.segments
      .map((edge: PathEdge): number => edge.arrow)
      .filter(
        (arrow: number, index: number, all: number[]): boolean => arrow >= 0 && arrow !== all[index - 1],
      ),
    visits: solved.visits,
    segments: solved.segments,
    steps,
    status,
    issue,
    blocked: firstRouteBlock(potential ?? unrestricted),
    nextStep: solved.complete ? undefined : waypoints[matched]?.id || undefined,
    plan: solved.complete && earlyTarget ? { ...plan, waypoints: waypoints.slice(0, matched) } : plan,
  }
  if (chapterPaths.size >= PATH_CACHE) chapterPaths.clear()
  chapterPaths.set(address, result)
  return result
}

export function locateRouteStep(
  key: string,
  origin: string,
  goal: string,
  stepId: string,
  target?: number,
): number | undefined {
  return mapRoute(key, origin, target, goal).steps.find(
    (step: MapStepLocation): boolean => step.id === stepId,
  )?.point
}

export function locateMapGoal(
  key: string,
  origin: string,
  goal: string,
  action?: string,
): number | undefined {
  const entry: Variant = variant(key, goalEvidence(goal)?.origin || origin)
  return eventPoint(eventTarget(goal, entry.origin, undefined, action))
}

export function solutionInScope(id: string, level: Tier, origin: string = '', action?: string): boolean {
  if (level === 4) return true
  const item: Memory | Achievement | undefined = goalEvidence(id)
  if (!item) return true
  const key: string = 'target' in item ? item.target : item.key
  const point: number | undefined = locateMapGoal(key, origin, id, action)
  return point === undefined || visible(point, level)
}

export interface MapExitCondition extends PathRequirement {
  status: ConditionResult
  recorded?: ConditionResult
}

// 汇合点有多种来路。按实际经过的稳定位置重放条件，沿用此处对应的章节和步骤。
export function walkMapRoute(route: MapRouteResult, trail?: readonly string[]): MapRouteResult {
  if (!trail?.length || trail.at(-1) !== vertices[route.target]?.id) return route
  const { plan }: MapRouteResult = route
  const nodes: number[] = trail.map(mapPoint)
  const segments: PathEdge[] = []
  const visits: PathVisit[] = [
    advancePathVisit(plan, {
      point: nodes[0]!,
      next: 0,
      conditions: route.visits[0]?.beforeChoice ?? route.visits[0]?.conditions ?? {},
    }),
  ]
  for (const point of nodes.slice(1)) {
    const visit: PathVisit = visits.at(-1)!
    let match: { edge: PathEdge; next: PathState } | undefined
    for (const edge of plan.graph.get(visit.point) ?? []) {
      if (edge.to !== point) continue
      const { next }: PathAdvance = advancePathConditions(visit, edge.rule)
      if (!next) continue
      if (match) return route
      match = { edge, next }
    }
    if (!match) return route
    segments.push(match.edge)
    visits.push(advancePathVisit(plan, { ...match.next, point, next: visit.next }))
  }
  const waypoints: PathWaypoint[] = plan.waypoints.slice(0, visits.at(-1)!.next)
  return {
    ...route,
    nodes,
    visits,
    segments,
    plan: { ...plan, waypoints },
    arrows: segments
      .map((edge: PathEdge): number => edge.arrow)
      .filter(
        (arrow: number, index: number, all: number[]): boolean => arrow >= 0 && arrow !== all[index - 1],
      ),
    steps: routeSteps(waypoints, visits),
  }
}

export interface MapExit {
  leave?: LeaveExit
  history?: HistoryExit
  segments: readonly PathEdge[]
  source: number
  option: number
  destination: number
  via: number[]
  arrows: number[]
  label: Pair
  conditions: MapExitCondition[]
  outcome: MapConditions
  effects: MapConditions
  recommended: boolean
  returnsToTarget: 'yes' | 'no' | 'unknown'
}

export interface MapBranch {
  point: number
  index: number
  exits: MapExit[]
  saveBefore?: Pair
}

export interface MapBranchOptions {
  allowed?: (point: number) => boolean
  recorded?: MapConditions
}

interface ExitState {
  visit: PathVisit
  via: number[]
  conditions: MapExitCondition[]
  segments: PathEdge[]
  reachedTarget: boolean
}

function exitState(
  plan: PathPlan,
  visit: PathVisit,
  link: MapLink,
  recorded?: MapConditions,
): ExitState | undefined {
  let state: PathVisit = visit.beforeChoice ? { ...visit, conditions: visit.beforeChoice } : visit
  let reachedTarget: boolean = false
  const via: number[] = []
  const conditions: MapExitCondition[] = []
  const reported: Map<PathRequirement, ConditionResult> = new Map()
  const segments: PathEdge[] = []
  function advance(segment: PathEdge): boolean {
    const move: PathAdvance = advancePathConditions(state, segment.rule)
    if (!move.next) return false
    for (const [index, requirement] of (segment.rule?.requires ?? []).entries()) {
      const status: ConditionResult = move.statuses[index]!
      if (reported.get(requirement) === status) continue
      reported.set(requirement, status)
      conditions.push({
        ...requirement,
        status,
        recorded: recorded === undefined ? undefined : checkRequirement(recorded, requirement),
      })
    }
    segments.push(segment)
    state = advancePathVisit(plan, { ...move.next, point: segment.to, next: state.next })
    reachedTarget ||= plan.targets.includes(state.point) && state.next === plan.waypoints.length
    if (state.point !== link.destination) via.push(state.point)
    return true
  }
  for (const segment of link.segments) {
    if (!advance(segment)) return
    if (state.point === link.destination || !repeated.has(state.point) || !segment.rule?.count) continue
    // 一张选项卡包含多次追问时，来路和分岔枚举都使用图中实际的计数自环。
    const { name, limit }: { name: string; limit: number } = segment.rule.count
    const current: MapValue | undefined = state.conditions[name] ?? state.inferred?.[name]
    if (typeof current !== 'number' || current >= limit) continue
    const repeats: PathEdge[] = (plan.graph.get(state.point) ?? []).filter(
      (edge: PathEdge): boolean => edge.to === state.point && edge.rule?.count?.name === name,
    )
    if (repeats.length !== 1) return
    for (let count: number = current; count < limit; count++) if (!advance(repeats[0]!)) return
  }
  return { visit: state, via, conditions, segments, reachedTarget }
}

// 在已经确认的分岔后接续寻路，保留这一次来路、循环计数与后续的必经步骤。
export function routeThroughChoice(route: MapRouteResult, index: number, link: MapLink): MapRouteResult {
  const start: PathVisit | undefined = route.visits[index]
  if (!start || route.status !== 'complete') return route
  const final: PathWaypoint | undefined = route.plan.waypoints.at(-1)
  const targets: readonly number[] =
    !route.goal && final?.points.includes(route.target) ? final.points : route.plan.targets
  const plan: PathPlan = { ...route.plan, targets }
  const state: ExitState | undefined = exitState(plan, start, link)
  if (!state || !state.segments.every(plan.allows)) return route
  const { visit, via, conditions }: ExitState = state
  if (conditions.some((condition: MapExitCondition): boolean => condition.status !== 'satisfied'))
    return route
  const tail: PathResult | undefined = findMapPath(plan, visit)
  if (!tail?.complete) return route
  const trail: number[] = [
    ...route.nodes.slice(0, index + 1),
    ...via,
    ...tail.visits.map((step: PathVisit): number => step.point),
  ]
  const target: number = trail.at(-1)!
  const candidate: MapRouteResult = { ...route, target, plan: { ...plan, targets: [target] } }
  const next: MapRouteResult = walkMapRoute(
    candidate,
    trail.map((point: number): string => vertices[point]!.id),
  )
  if (next === candidate) return route
  if (route.goal) {
    const goal: MapStepLocation | undefined = route.steps.find(
      (step: MapStepLocation): boolean => step.id === 'goal-' + route.goal,
    )
    if (goal) next.steps.push({ ...goal, index: next.nodes.lastIndexOf(goal.point) })
  }
  return next
}

function returnToTarget(
  route: MapRouteResult,
  plan: PathPlan,
  next: PathVisit,
  conditions: MapExitCondition[],
  segments: readonly PathEdge[],
  reachedTarget: boolean,
): MapExit['returnsToTarget'] {
  if (route.clue || route.status === 'note' || route.status === 'collection') return 'unknown'
  const known: boolean = conditions.every(
    (condition: MapExitCondition): boolean => condition.status === 'satisfied',
  )
  if (reachedTarget) return known ? 'yes' : 'unknown'
  if (!segments.every(plan.allows)) return 'no'
  if (known && findMapPath(plan, next)) return 'yes'
  if (findMapPath(plan, next, { allowUnknown: true })) return 'unknown'
  return route.issue === 'disconnected' ? 'unknown' : 'no'
}

export function routeExits(
  route: MapRouteResult,
  index: number,
  level: Tier,
  options: MapBranchOptions = {},
): MapExit[] {
  const visit: PathVisit | undefined = route.visits[index]
  function allowed(point: number): boolean {
    return visible(point, level) && (options.allowed?.(point) ?? true)
  }
  if (!visit || !allowed(visit.point)) return []
  const event: MapEvent | undefined = route.goal ? eventTarget(route.goal, route.origin) : undefined
  const alternatives: number[] =
    event && event.node === route.target ? alternativeActions(event).filter(allowed) : []
  const plan: PathPlan = {
    ...route.plan,
    targets: [...route.plan.targets, ...alternatives],
    allows: (edge: PathEdge): boolean => route.plan.allows(edge) && allowed(edge.to),
  }
  const list: Map<string, MapExit> = new Map()
  for (const link of mapLinksFrom(visit.point)) {
    if (!link.segments.every((segment: PathEdge): boolean => allowed(segment.to))) continue
    const state: ExitState | undefined = exitState(plan, visit, link, options.recorded)
    if (!state) continue
    const option: number = link.option
    const before: MapConditions = visit.beforeChoice ?? visit.conditions
    const leave: LeaveExit | undefined = leaveExit(vertices[visit.point]!.id, vertices[option]!.id, before)
    if (leave?.visibility === 'hidden') continue
    const history: HistoryExit | undefined = historyExit(
      vertices[visit.point]!.id,
      vertices[option]!.id,
      before,
    )
    if (history?.kind === 'hidden') continue
    const redirect: HistoryExit | undefined =
      history?.kind === 'menu' || history?.kind === 'stage' ? history : undefined
    const blocked: boolean = leave?.result === 'blocked' || !!redirect
    const destination: number = redirect
      ? mapPoint(redirect.destination)
      : blocked
        ? visit.point
        : link.destination
    if (!allowed(destination)) continue
    const position: number = vertices[option]!.n
    const recommended: boolean = !route.clue && link.segments.includes(route.segments[index]!)
    const effects: [string, unknown][] = Object.entries(state.visit.conditions).sort()
    const signature: string = JSON.stringify([
      option,
      link.destination,
      state.via,
      state.conditions,
      effects,
    ])
    const existing: MapExit | undefined = list.get(signature)
    const arrows: number[] = [...new Set(link.segments.map((edge: PathEdge): number => edge.arrow))].filter(
      (arrow: number): boolean => arrow >= 0,
    )
    if (existing) {
      existing.recommended ||= recommended
      for (const arrow of arrows) if (!existing.arrows.includes(arrow)) existing.arrows.push(arrow)
      continue
    }
    list.set(signature, {
      leave,
      history,
      segments: blocked ? [] : state.segments,
      source: visit.point,
      option,
      destination,
      via: blocked ? [] : state.via,
      arrows: blocked ? [] : arrows,
      label: captions[position]!,
      conditions: state.conditions,
      outcome: redirect?.after ?? (blocked ? { ...before, canAttemptFlee: false } : state.visit.conditions),
      effects: redirect
        ? Object.fromEntries(
            Object.entries(redirect.after).filter(
              ([key, value]: [string, MapValue | undefined]): boolean => value !== before[key],
            ),
          )
        : blocked
          ? { canAttemptFlee: false }
          : (pointRules.get(option)?.set ?? {}),
      recommended:
        recommended &&
        !history &&
        (!leave || (leave.result === 'emptyReturn' && leave.visibility === 'visible')),
      returnsToTarget:
        history || (leave && leave.result !== 'emptyReturn')
          ? 'unknown'
          : returnToTarget(route, plan, state.visit, state.conditions, state.segments, state.reachedTarget),
    })
  }
  return [...list.values()].sort(
    (a: MapExit, b: MapExit): number => Number(b.recommended) - Number(a.recommended),
  )
}

export function mapSaveBefore(route: MapRouteResult, index: number): Pair | undefined {
  const point: number | undefined = route.nodes[index]
  if (point === undefined) return
  return (
    saveHints.get(point) ??
    detailSteps(route.key, route.origin, route.goal, route.action).find(
      (step: Step): boolean =>
        !!step.saveBefore &&
        route.steps.some(
          (located: MapStepLocation): boolean => located.id === step.id && located.index === index,
        ),
    )?.saveBefore
  )
}

export function nextRouteBranch(
  route: MapRouteResult,
  from: number,
  direction: -1 | 1,
  level: Tier,
  options: MapBranchOptions = {},
): MapBranch | undefined {
  for (
    let index: number = from + direction;
    index >= 0 && index < route.visits.length;
    index += direction
  ) {
    const branches: MapExit[] = routeExits(route, index, level, options)
    if (branches.length > 1)
      return {
        point: route.visits[index]!.point,
        index,
        exits: branches,
        saveBefore: mapSaveBefore(route, index),
      }
  }
}

export function rankRouteOccurrences(
  anchor: number,
  key: string,
  origin: string,
  level: Tier,
  route: Route = mapRoute(key, origin),
): number[] {
  const rank: (point: number) => number = routeOccurrenceRank(key, origin, route)
  return occurrences(anchor, level).sort((a: number, b: number): number => rank(a) - rank(b))
}

function routeOccurrenceRank(key: string, origin: string, route: Route): (point: number) => number {
  const entry: string = variant(key, origin).origin
  const gate: number = fromGroup(key, entry)
  const routePoints: Set<number> = new Set(route.nodes)
  const OTHER_CHAPTERS: number = 3
  return (point: number): number => {
    const { key: group }: Vertex = vertices[point]!
    const local: boolean =
      group === key &&
      (variants[key]!.length === 1 || point === gate || arcPath(gate, point).nodes.length > 0)
    if (local) return routePoints.has(point) ? 0 : 1
    if (group === entry || (group !== key && routePoints.has(point))) return 2
    const chapterOrder: number = ordered.findIndex((chapter: Chapter): boolean => chapter.key === group)
    return OTHER_CHAPTERS + chapterOrder
  }
}

export const fold = (s: string): string =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s·.,!?！？、，。“”"'‘’_（）()\[\]【】\-/—]+/gu, '')
export const textMatches = (value: string, query: string): boolean => fold(value).includes(fold(query))
function indexCatalog(): Hit[] {
  const result: Hit[] = []
  ordered.forEach((g: Chapter): void => {
    const tier: Tier = chapterTier(g.key)
    result.push({
      kind: 'chapter',
      id: g.key,
      key: g.key,
      label: g.title,
      anchor: g.anchor,
      level: tier,
      keywords: g.key,
    })
    g.cells.forEach((m: Memory): void => {
      const level: Tier = m.replay ? 4 : chapterTier(m.target)
      const label: Pair = [g.title[0] + ' ' + m.pos, g.title[1] + ' ' + m.pos]
      result.push({
        kind: 'memory',
        id: m.id,
        key: g.key,
        label,
        sub: m.hint,
        anchor: m.anchor,
        level,
        keywords: [g.key + m.pos, m.id, ...m.hint, ...m.goal].join(' '),
      })
    })
  })
  awards.forEach((a: Achievement): void => {
    result.push({
      kind: 'achievement',
      id: a.id,
      key: a.key,
      label: a.title,
      sub: a.hint,
      anchor: a.anchor,
      level: awardTier(a),
      keywords: [a.id, ...a.hint, ...a.goal].join(' '),
    })
  })
  voices.forEach((v: Voice): void => {
    result.push({
      kind: 'voice',
      id: v.key,
      key: v.key,
      label: v.title,
      anchor: v.anchor,
      level: chapterTier(v.key),
      keywords: v.alias,
    })
  })
  facts.forEach((f: Fact, i: number): void => {
    result.push({
      kind: 'fact',
      id: String(i),
      key: f.key,
      label: f.title,
      anchor: f.anchor,
      level: factTier(f),
      keywords: f.body.join(' '),
    })
  })
  return result
}
interface Indexed {
  item: Hit
  tokens: string[]
  deep: string
}
const searchData: Indexed[] = indexCatalog().map(
  (item: Hit): Indexed => ({ item, tokens: item.label.map(fold), deep: fold(item.keywords) }),
)
const WEIGHT: Record<Hit['kind'], number> = {
  chapter: 0,
  voice: 1,
  achievement: 2,
  memory: 3,
  node: 4,
  fact: 5,
}
export interface SearchLocation {
  label: Pair
  keywords: string
}
interface SearchRoute {
  key: string
  origin: string
  route: Route
}
interface SearchOptions {
  mode: ReadingMode
  context?: SearchRoute
  location?: (point: number) => SearchLocation | undefined
}
export interface RankedHit<T = Hit> {
  item: T
  textRank: number
  routeRank: number
}

const rank: Readonly<Record<'exact' | 'prefix' | 'contains' | 'detail', number>> = {
  exact: 0,
  prefix: 1,
  contains: 2,
  detail: 3,
}

export function textMatchRank(
  tokens: readonly string[],
  query: string,
  id: string = '',
  deep: string = '',
): number | undefined {
  if (id === query || tokens.includes(query)) return rank.exact
  if (tokens.some((token: string): boolean => token.startsWith(query))) return rank.prefix
  if (tokens.some((token: string): boolean => token.includes(query))) return rank.contains
  if (deep.includes(query)) return rank.detail
}

export function search(query: string, level: Tier, options: SearchOptions = { mode: 'full' }): Hit[] {
  return rankedSearch(query, level, options).map(({ item }: RankedHit): Hit => item)
}

export function rankedSearch(query: string, level: Tier, options: SearchOptions): RankedHit[] {
  const q: string = fold(query)
  if (!q) return []
  const matches: RankedHit[] = []
  const full: boolean = options.mode === 'full'
  const context: SearchRoute | undefined = options.context
  const routeRank: ((point: number) => number) | undefined =
    context && routeOccurrenceRank(context.key, context.origin, context.route)

  function add(
    item: Hit,
    tokens: readonly string[],
    deep: string,
    id: string = '',
    readable: boolean = full,
  ): void {
    const textRank: number | undefined = textMatchRank(tokens, q, id, deep)
    if (textRank === undefined) return
    if (item.point !== undefined) {
      item.origin = originAt(item.point, context?.key === item.key ? context.origin : undefined)
    }
    matches.push({
      item: readable ? item : { ...item, sub: undefined, keywords: '' },
      textRank,
      routeRank: item.point === undefined ? 0 : (routeRank?.(item.point) ?? 0),
    })
  }

  searchData.forEach(({ item, tokens, deep }: Indexed): void => {
    if (item.level > level || !atTier(item.key, level)) return
    if (item.kind === 'memory' && !visibleMemory(memories.get(item.id)!, level)) return
    if (!full && (item.kind === 'voice' || item.kind === 'fact')) return
    const readable: boolean =
      full && ((item.kind !== 'memory' && item.kind !== 'achievement') || solutionInScope(item.id, level))
    add(item, tokens, readable ? deep : '', item.kind === 'fact' ? '' : fold(item.id), readable)
  })
  if (full) {
    vertices.forEach(({ id, key, n }: Vertex, point: number): void => {
      if (!visible(point, level) || !atTier(key, level)) return
      const location: SearchLocation | undefined = options.location
        ? options.location(point)
        : { label: captions[n]!, keywords: '' }
      if (location === undefined) return
      const { label, keywords }: SearchLocation = location
      add(
        { kind: 'node', id, key, label, anchor: n, point, level: levels[point]!, keywords },
        label.map(fold),
        fold(keywords),
      )
    })
  }
  return matches.sort(
    (a: RankedHit, b: RankedHit): number =>
      a.textRank - b.textRank || WEIGHT[a.item.kind] - WEIGHT[b.item.kind] || a.routeRank - b.routeRank,
  )
}
