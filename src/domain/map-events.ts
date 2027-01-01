import eventData from '../data/map-events.json' with { type: 'json' }
import catalogData from '../data/map-events-catalog.json' with { type: 'json' }
import evidenceData from '../data/map-events-evidence.json' with { type: 'json' }
import chart from '../data/chart.json' with { type: 'json' }
import rules from '../data/map-path-rules.json' with { type: 'json' }
import { positionArrow, positionIndex, stablePosition, strokeElement } from './map-positions.ts'
import type { PositionId } from './map-positions.ts'
import { actionPoints, mapActions } from './map-actions.ts'
import type { MapAction } from './map-actions.ts'
import { checkRequirement } from './map-path.ts'
import type { MapConditions, PathRequirement, PathRule } from './map-path.ts'
import {
  achievements,
  awardTier,
  chapterTier,
  memories,
  scriptPath,
  totals,
  variants,
  visibleAward,
  visibleMemory,
} from './catalog.ts'
import type { Achievement, Memory, Pair, Progress, Tier } from './catalog.ts'
import { firstDeliveryComplete } from './planner.ts'
import type { DeliveryKnowledge } from './planner.ts'

export type EventRelation = 'together' | 'route' | 'exclusive' | 'delivery' | 'later' | 'clue'
export type EventKind = 'action' | 'note' | 'delivery' | 'cumulative' | 'global' | 'replay'
export type EventStatus = 'satisfied' | 'conflict' | 'unknown'
export type EventDestination = 'gallery' | 'endings' | 'emptyReturns'
export type EventEdge = readonly [from: number, to: number, graphic: number]
export type EventCondition =
  | 'smitten'
  | 'mirrorBreak'
  | 'mirrorQuestions'
  | 'mirrorIdentity'
  | 'cruelBelowLimit'
  | 'cruelAtLeastLimit'
  | 'normalCredits'
  | 'galleryComplete'
  | 'thornFreedom'
  | 'firstMoundWait'
  | 'emptyReturnEnding'
  | 'denSkeptic'
  | 'cageDiscussedFreedom'
  | 'towerAvailable'
  | 'towerResisted'
  | 'beastRetaliate'
  | 'beastStubborn'
  | 'denConfront'
  | 'denStubborn'
  | 'denHiddenBlade'
  | 'denArmedStubborn'
  | 'denAwaitStarvation'
  | 'damselQuestionDesire'
  | 'beforeFirstDelivery'
  | 'afterFirstDelivery'
  | 'adversaryRise'
  | 'adversaryPacifism'
  | 'adversaryBait'
  | 'routeRequirements'
  | 'hasBlade'
  | 'emptyHands'
  | 'ordinaryFirstVessel'
  | 'strangerFirstVessel'

export interface EventSource {
  script: string
  file: string
  line: number
  scene: string
  branches: readonly number[]
}

export interface EventItem {
  id: string
  kind: 'memory' | 'achievement'
  goal: Pair
  level: Tier
  sources: readonly EventSource[]
}

export interface MapEvent {
  id: string
  locationContext?: Pair
  action?: MapAction
  key: string
  origins: readonly string[]
  kind: EventKind
  verified: boolean
  node?: number
  position?: PositionId
  owner?: number
  edge?: EventEdge
  edges?: readonly EventEdge[]
  marks: readonly number[]
  items: readonly EventItem[]
  individualGoals?: readonly string[]
  conditions: readonly EventCondition[]
  requires?: readonly PathRequirement[]
  exclusiveGroup?: string
  saveAt?: number
  advice?: keyof typeof eventData.saveNotes
  saveNote?: Pair
  count?: number
  deliveryStage?: number
  destination?: EventDestination
}

export interface EventQuery extends DeliveryKnowledge {
  level?: Tier
  origin?: string
  progress?: Pick<Progress, 'images' | 'badges'>
  smitten?: boolean
  mirrorApproach?: 'break' | 'questions'
  cruelReplies?: number
  emptyReturns?: number
  normalCredits?: boolean
  galleryCollected?: number
  delivered?: boolean
  bladeHeld?: boolean
  firstVessel?: string
  facts?: Partial<Record<EventCondition, boolean>>
  siteFacts?: Readonly<Record<string, boolean>>
  path?: MapConditions
}

export interface EventEntry {
  event: MapEvent
  item: EventItem
  relation: EventRelation
  status: EventStatus
  collected: boolean
  simultaneous: boolean
  conditions: readonly Pair[]
}

export interface CreditEnding {
  id: string
  result: string
  script: string
  line: number
  credits: number
}

export interface EventCounter {
  current?: number
  required: number
  remaining?: number
}

type SourceRow = readonly [file: string, line: number, scene: string, branches: readonly number[]]
type GrantRef = readonly [id: string, file: string, line: number]
type StableEdge = readonly [from: PositionId, to: PositionId, stroke: string | null]
type EventLocation =
  | readonly [origin: string, point: PositionId, kind: 'node' | 'note']
  | readonly [origin: string, point: PositionId, kind: 'choice', ...edge: StableEdge]
type CandidateRow = readonly [
  id: string,
  reason: 'direct' | 'related' | 'event',
  evidence: 'same-block' | 'different-block',
]
interface EventSpec
  extends Omit<
    MapEvent,
    | 'items'
    | 'origins'
    | 'kind'
    | 'conditions'
    | 'marks'
    | 'verified'
    | 'node'
    | 'owner'
    | 'saveAt'
    | 'saveNote'
    | 'edge'
    | 'edges'
    | 'position'
  > {
  items: readonly string[]
  verified?: boolean
  origins?: readonly string[]
  kind?: EventKind
  node?: PositionId
  owner?: PositionId
  saveAt?: PositionId
  edge?: StableEdge
  edges?: readonly StableEdge[]
  marks?: readonly PositionId[]
  conditions?: readonly EventCondition[]
  refs?: Readonly<Record<string, readonly string[]>>
  goalFrom?: string
  goals?: Readonly<Record<string, Pair>>
}

const evidence: Readonly<Record<string, readonly SourceRow[]>> =
  evidenceData.sources as unknown as Readonly<Record<string, readonly SourceRow[]>>
const locations: Readonly<Record<string, readonly EventLocation[]>> =
  catalogData.positions as unknown as Readonly<Record<string, readonly EventLocation[]>>
const auditedPairs: Readonly<Record<string, readonly CandidateRow[]>> =
  catalogData.candidates as unknown as Readonly<Record<string, readonly CandidateRow[]>>
const relationOverrides: Readonly<Record<string, Readonly<Record<string, EventRelation>>>> =
  eventData.relations as unknown as Readonly<Record<string, Readonly<Record<string, EventRelation>>>>
const sameRouteGoals: Readonly<Record<string, readonly string[]>> = eventData.sameRouteGoals

export function shareRouteGoal(first: EventItem, second: EventItem): boolean {
  const achievement: EventItem = first.kind === 'achievement' ? first : second
  const memory: EventItem = first.kind === 'memory' ? first : second
  return first.kind !== second.kind && !!sameRouteGoals[achievement.id]?.includes(memory.id)
}

const siteSpecs: readonly EventSpec[] = eventData.sites as unknown as readonly EventSpec[]
type StarBinding = readonly [badge: string, event: string]
const starSpecs: Readonly<Record<PositionId, readonly StarBinding[]>> =
  eventData.stars as unknown as Readonly<Record<PositionId, readonly StarBinding[]>>
const goalPoints: Map<string, PositionId> = new Map()
for (const goal of rules.goals) {
  if (goal.point !== undefined) for (const id of goal.ids) goalPoints.set(id, goal.point)
}
const FULL: Tier = 4
const TIERS: readonly Tier[] = [1, 2, 3, FULL]
const CRUEL_LIMIT: number = 2

const conditionText: Record<Exclude<EventCondition, 'routeRequirements'>, Pair> = {
  smitten: [
    '需要坠入情网之声同行。女巫追问为何交刀时，称赞她漂亮，或说双方都害怕、都受伤。',
    'Bring the Smitten. When the Witch asks why you gave her the blade, call her beautiful or say you were both scared and hurt.',
  ],
  mirrorBreak: ['一个问题也不问，直接打碎镜子。', 'Break the mirror without asking a question.'],
  mirrorQuestions: [
    '连续向旁白提问，直到问完。',
    'Keep asking the Narrator questions until you exhaust them.',
  ],
  mirrorIdentity: [
    '在开场对话中询问旁白「你是我吗？」',
    'Ask the Narrator “Are you me?” in the opening conversation.',
  ],
  cruelBelowLimit: ['在镜前作出少于两次残酷回应。', 'Make fewer than two cruel replies at the mirror.'],
  cruelAtLeastLimit: ['在镜前作出至少两次残酷回应。', 'Make at least two cruel replies at the mirror.'],
  normalCredits: ['达成会播放正常片尾的结局。', 'Reach an ending with the full credits.'],
  galleryComplete: ['收集全部记忆。', 'Collect every gallery memory.'],
  thornFreedom: [
    '赢得她的信任并割开荆棘。离开前选择「迈向自由」。',
    'Earn her trust and cut her free. Choose to step into freedom before leaving.',
  ],
  firstMoundWait: [
    '在第一次交谈时，选择永远等待。',
    'Choose to wait forever during the first conversation.',
  ],
  emptyReturnEnding: [
    '在第六次空手返回时选择「意识消散」。',
    'Choose to let consciousness fade during the sixth empty return.',
  ],
  denSkeptic: [
    '野兽章连续闪避，带怀疑进入巢穴，再把她引入隧道。',
    'Keep dodging in the Beast to bring the Skeptic into the Den, then lure her into the tunnel.',
  ],
  cageDiscussedFreedom: [
    '在门口抓住锁链，和她谈论自由意志，再选择松手。',
    'Grab the chain at the door, discuss free will, and then drop her.',
  ],
  towerAvailable: [
    '只有在这次游戏中还没进入过「愤怒」，才能选择弑神。',
    'You can choose to slay her only if you haven’t entered the Fury this run.',
  ],
  towerResisted: [
    '持刀进入塔楼，始终拒绝屈服，持续进行反抗选项。',
    'Bring the blade to the Tower, never submit, and keep choosing to resist.',
  ],
  beastRetaliate: [
    '带刀并挡过最初的扑击，反击后继续走到本章结束。',
    'Bring the blade, survive the first attack, retaliate, and continue to the end of the chapter.',
  ],
  beastStubborn: [
    '带刀下楼，等待下一次扑击后选择反击。',
    'Descend with the blade and retaliate when she attacks again.',
  ],
  denConfront: [
    '空手或带怀疑之声进入阴影正面对抗，走到几乎被吞下的段落。',
    'Enter the shadows unarmed or with the Skeptic, and fight until she nearly swallows you.',
  ],
  denStubborn: ['需要固执之声同行。', 'Requires the Stubborn.'],
  denHiddenBlade: [
    '带怀疑进入巢穴，在本章拿刀，引她入隧道，藏刀靠近后刺向心脏。',
    'Enter the Den with the Skeptic, take the blade here, lure her into the tunnel, hide the blade, and strike her heart.',
  ],
  denArmedStubborn: [
    '带固执进入巢穴，在本章再次拿刀，进入阴影迎战。',
    'Enter the Den with the Stubborn, pick up the blade again, and fight in the shadows.',
  ],
  denAwaitStarvation: [
    '让隧道坍塌。被困后选择沉默，等到结尾。',
    'Let the tunnel collapse. Wait in silence once trapped and continue to the end.',
  ],
  damselQuestionDesire: [
    '追问她真正想要什么，直到她完全解构。',
    'Keep asking what she really wants until she fully deconstructs.',
  ],
  beforeFirstDelivery: [
    '首次交付前，拿刀杀死公主，确认她已死并接受旁白的奖励。',
    'Before the first delivery, use the blade to kill the Princess, confirm she is dead, and accept the Narrator’s reward.',
  ],
  afterFirstDelivery: [
    '至少交付一个容器，回到第一章后尝试接受奖励。',
    'Deliver at least one vessel, return to Chapter I, and attempt to accept the reward.',
  ],
  adversaryRise: [
    '徒手迎战，倒地时反复选择重新站起来。',
    'Fight unarmed and keep choosing to get back up whenever you fall.',
  ],
  adversaryPacifism: [
    '空手穷尽探索后靠近，明确拒绝战斗并保持沉默。',
    'Exhaust the exploration options unarmed, step closer, refuse to fight, and stay silent.',
  ],
  adversaryBait: [
    '持刀开战。她让你先出手时，接受诱饵并刺向她。',
    'Fight with the blade. When she offers you the first strike, take the bait and stab her.',
  ],
  hasBlade: ['走到选择时需要持刀。', 'Have the blade when you make this choice.'],
  emptyHands: ['走到选择时需要空手。', 'Be unarmed when you make this choice.'],
  ordinaryFirstVessel: [
    '首次交付的是陌生人以外的容器。',
    'Your first vessel was someone other than the Stranger.',
  ],
  strangerFirstVessel: ['首次交付陌生人。', 'Deliver the Stranger as your first vessel.'],
}

const byId: Map<string, EventItem> = new Map()
for (const [id, refs] of Object.entries(evidence)) {
  const award: Achievement | undefined = achievements.get(id)
  const memory: Memory | undefined = memories.get(id)
  const entry: Achievement | Memory | undefined = award ?? memory
  if (!entry) continue
  const level: Tier = award
    ? awardTier(award)
    : (TIERS.find((tier: Tier): boolean => visibleMemory(memory!, tier)) ?? FULL)
  const sources: EventSource[] = refs.map(
    ([file, line, scene, branches]: SourceRow): EventSource => ({
      script: file,
      file: scriptPath(file),
      line,
      scene,
      branches,
    }),
  )
  byId.set(id, { id, kind: award ? 'achievement' : 'memory', goal: entry.goal, level, sources })
}

const edgeIndices: Map<string, EventEdge> = new Map()
for (const [from, to, graphic] of chart.edges) {
  const key: string = JSON.stringify([
    stablePosition(from!),
    stablePosition(to!),
    strokeElement(graphic!) ?? null,
  ])
  edgeIndices.set(key, [from!, to!, graphic!])
}

function edgeIndex(edge: StableEdge): EventEdge {
  return edgeIndices.get(JSON.stringify(edge))!
}

function fromSpec(spec: EventSpec): MapEvent {
  const { refs, goals, goalFrom, node, owner, saveAt, advice, edge, edges, marks, ...site }: EventSpec =
    spec
  const shared: Pair | undefined = goalFrom ? (goals?.[goalFrom] ?? byId.get(goalFrom)!.goal) : undefined
  return {
    ...site,
    kind: spec.kind ?? 'action',
    verified: spec.verified ?? true,
    origins: spec.origins?.length
      ? spec.origins
      : variants[spec.key]!.map(({ origin }: { origin: string }): string => origin),
    position: node,
    node: node === undefined ? undefined : positionIndex(node),
    owner: owner === undefined ? undefined : positionIndex(owner),
    saveAt: saveAt === undefined ? undefined : positionIndex(saveAt),
    advice,
    saveNote: advice ? [eventData.saveNotes[advice][0]!, eventData.saveNotes[advice][1]!] : undefined,
    edge: edge === undefined ? undefined : edgeIndex(edge),
    edges: edges?.map(edgeIndex),
    marks: marks?.map((id: PositionId): number => positionIndex(id)!) ?? [],
    conditions: spec.conditions ?? [],
    items: spec.items.map((id: string): EventItem => {
      const item: EventItem = byId.get(id)!
      const selection: readonly string[] | undefined = refs?.[id]
      const sources: readonly EventSource[] = selection
        ? item.sources.filter((source: EventSource): boolean =>
            selection.includes(source.script + ':' + source.line),
          )
        : item.sources
      return { ...item, goal: goals?.[id] ?? shared ?? item.goal, sources }
    }),
  }
}

function actionEvent(action: MapAction): MapEvent {
  const memory: Memory = memories.get(action.items[0]!)!
  const origin: string = action.origin || memory.origin
  const event: MapEvent = fromSpec({
    id: action.id,
    key: memory.target,
    items: action.items,
    origins: origin ? [origin] : undefined,
    kind: action.mode === 'replay' ? 'replay' : 'action',
    node: actionPoints[action.id]!,
    conditions: action.conditions,
    refs: Object.fromEntries(
      action.items.map((id: string): [string, readonly string[]] => [id, action.grants]),
    ),
    goals: Object.fromEntries(action.items.map((id: string): [string, Pair] => [id, action.detail])),
  })
  return { ...event, action }
}

const authored: MapEvent[] = [...siteSpecs.map(fromSpec), ...mapActions.map(actionEvent)]
const overrides: Set<string> = new Set(
  authored.flatMap((site: MapEvent): string[] => site.items.map((item: EventItem): string => item.id)),
)

function timing(item: EventItem, mode: EventLocation[2]): EventKind {
  const memory: Memory | undefined = memories.get(item.id)
  if (memory?.replay) return 'replay'
  if (
    item.sources.every(
      (ref: EventSource): boolean => ref.scene === 'restart_start' || ref.scene === 'felina_start_join',
    ) &&
    item.sources.some((ref: EventSource): boolean => ref.scene === 'felina_start_join')
  )
    return 'delivery'
  return mode === 'note' ? 'note' : 'action'
}

function locationEvent(item: EventItem, location: EventLocation): MapEvent {
  const [origin, position, binding]: EventLocation = location
  const point: number = positionIndex(position)!
  const key: string = achievements.get(item.id)?.key ?? memories.get(item.id)!.target
  const edge: EventEdge | undefined =
    location[2] === 'choice' ? edgeIndex([location[3], location[4], location[5]]) : undefined
  const kind: EventKind = timing(item, binding)
  return {
    id: [item.id, origin].filter(Boolean).join('/'),
    key,
    origins: [origin],
    kind,
    verified:
      kind !== 'replay' &&
      binding !== 'note' &&
      (kind === 'delivery' || goalPoints.get(item.id) === position),
    position,
    node: binding === 'note' ? undefined : point,
    edge,
    marks: binding === 'note' ? [point] : [],
    items: [item],
    conditions: [],
  }
}

const catalogEvents: MapEvent[] = Object.entries(locations).flatMap(
  ([id, bindings]: [string, readonly EventLocation[]]): MapEvent[] =>
    overrides.has(id)
      ? []
      : bindings.map((binding: EventLocation): MapEvent => locationEvent(byId.get(id)!, binding)),
)

const authoredBlocks: readonly (readonly GrantRef[])[] =
  evidenceData.together as unknown as readonly (readonly GrantRef[])[]

function sourceKey(ref: EventSource): string {
  return ref.script + ':' + ref.line
}

const locationsById: Map<string, MapEvent[]> = new Map()
for (const event of catalogEvents) {
  const id: string = event.items[0]!.id
  index(locationsById, id, event)
}

const groupedEvents: Map<string, MapEvent> = new Map()
const groupedSources: Map<string, Set<string>> = new Map()
for (const block of authoredBlocks) {
  const sharedBindings: Map<string, { at: MapEvent; item: EventItem }[]> = new Map()
  for (const [id, script, line] of block) {
    for (const at of locationsById.get(id) ?? []) {
      const item: EventItem = at.items[0]!
      const sources: EventSource[] = item.sources.filter(
        (ref: EventSource): boolean => ref.script === script && ref.line === line,
      )
      if (!sources.length || at.node === undefined) continue
      const key: string = [at.key, at.origins[0], at.node, at.kind].join('/')
      const members: { at: MapEvent; item: EventItem }[] = sharedBindings.get(key) ?? []
      members.push({ at, item: { ...item, sources } })
      sharedBindings.set(key, members)
    }
  }
  for (const members of sharedBindings.values()) {
    const ids: string[] = [
      ...new Set(members.map(({ item }: { item: EventItem }): string => item.id)),
    ].sort()
    if (ids.length < 2) continue
    const first: { at: MapEvent; item: EventItem } = members[0]!
    const eventKey: string = [first.at.key, first.at.origins[0], first.item.sources[0]!.scene, ...ids].join(
      '/',
    )
    const prior: MapEvent | undefined = groupedEvents.get(eventKey)
    const items: EventItem[] = ids.map((id: string): EventItem => {
      const matches: { at: MapEvent; item: EventItem }[] = members.filter(
        ({ item }: { item: EventItem }): boolean => item.id === id,
      )
      const sources: EventSource[] = matches.flatMap(
        ({ at, item }: { at: MapEvent; item: EventItem }): readonly EventSource[] => {
          const known: Set<string> = groupedSources.get(at.id) ?? new Set()
          for (const ref of item.sources) known.add(sourceKey(ref))
          groupedSources.set(at.id, known)
          return item.sources
        },
      )
      const previous: readonly EventSource[] =
        prior?.items.find((item: EventItem): boolean => item.id === id)?.sources ?? []
      return { ...matches[0]!.item, sources: [...previous, ...sources] }
    })
    const verified: boolean = members.every(({ at }: { at: MapEvent }): boolean => at.verified)
    groupedEvents.set(eventKey, { ...first.at, id: eventKey, items, verified })
  }
}

const otherEvents: MapEvent[] = catalogEvents.flatMap((event: MapEvent): MapEvent[] => {
  const known: Set<string> | undefined = groupedSources.get(event.id)
  if (!known) return [event]
  const item: EventItem = event.items[0]!
  const sources: EventSource[] = item.sources.filter(
    (ref: EventSource): boolean => !known.has(sourceKey(ref)),
  )
  return sources.length ? [{ ...event, items: [{ ...item, sources }] }] : []
})

const compiled: MapEvent[] = [...authored, ...groupedEvents.values(), ...otherEvents]
const compiledById: Map<string, MapEvent> = new Map(
  compiled.map((event: MapEvent): [string, MapEvent] => [event.id, event]),
)
for (const [id, badges] of Object.entries(starSpecs)) {
  const point: number = positionIndex(id)!
  for (const [, eventId] of badges) {
    const event: MapEvent = compiledById.get(eventId)!
    if (!event.marks.includes(point)) event.marks = [...event.marks, point]
  }
}

export const mapEvents: readonly MapEvent[] = compiled

const byItem: Map<string, MapEvent[]> = new Map()
const byPoint: Map<number, MapEvent[]> = new Map()
const byOwner: Map<number, MapEvent[]> = new Map()

function index<K>(table: Map<K, MapEvent[]>, key: K, event: MapEvent): void {
  const current: MapEvent[] | undefined = table.get(key)
  if (current) current.push(event)
  else table.set(key, [event])
}

const byEdge: Map<string, MapEvent[]> = new Map()
for (const event of mapEvents) {
  for (const item of event.items) index(byItem, item.id, event)
  const points: Set<number> = new Set(event.marks)
  if (event.node !== undefined) points.add(event.node)
  for (const point of points) index(byPoint, point, event)
  if (event.owner !== undefined) index(byOwner, event.owner, event)
  const edges: readonly EventEdge[] = event.edges ?? (event.edge ? [event.edge] : [])
  for (const edge of edges) index(byEdge, edge.join('/'), event)
}

function itemVisible(item: EventItem, level: Tier): boolean {
  return item.kind === 'achievement'
    ? visibleAward(achievements.get(item.id)!, level)
    : visibleMemory(memories.get(item.id)!, level)
}

function eventVisible(event: MapEvent, query: EventQuery): boolean {
  const scope: Tier = query.level ?? FULL
  if (
    chapterTier(event.key) > scope &&
    !event.items.some((item: EventItem): boolean => itemVisible(item, scope))
  )
    return false
  return query.origin === undefined || !event.origins.length || event.origins.includes(query.origin)
}

function actionVisible(point: number, query: EventQuery): boolean {
  const chapter: string | undefined = chart.vertices[point]?.revealWith
  return !chapter || chapterTier(chapter) <= (query.level ?? FULL)
}

function eventView(event: MapEvent, query: EventQuery): MapEvent {
  const items: EventItem[] = event.items.filter((item: EventItem): boolean =>
    itemVisible(item, query.level ?? FULL),
  )
  const badge: boolean = event.items.some((item: EventItem): boolean => item.kind === 'achievement')
  const marks: readonly number[] =
    badge && !items.some((item: EventItem): boolean => item.kind === 'achievement')
      ? []
      : event.marks.filter((point: number): boolean => actionVisible(point, query))
  return { ...event, items, marks }
}

function galleryCount(query: EventQuery): number | undefined {
  return (
    query.galleryCollected ??
    (query.progress
      ? new Set(query.progress.images.filter((id: string): boolean => memories.has(id))).size
      : undefined)
  )
}

function both(a: boolean | undefined, b: boolean | undefined): boolean | undefined {
  if (a === false || b === false) return false
  return a === undefined || b === undefined ? undefined : true
}

function checkCondition(key: EventCondition, event: MapEvent, query: EventQuery): boolean | undefined {
  if (key === 'routeRequirements') return query.siteFacts?.[event.id]
  const known: boolean | undefined = query.facts?.[key]
  if (known !== undefined) return known
  switch (key) {
    case 'smitten':
      return query.smitten
    case 'mirrorBreak':
      return query.mirrorApproach === undefined ? undefined : query.mirrorApproach === 'break'
    case 'mirrorQuestions':
      return query.mirrorApproach === undefined ? undefined : query.mirrorApproach === 'questions'
    case 'cruelBelowLimit':
      return query.cruelReplies === undefined ? undefined : query.cruelReplies < CRUEL_LIMIT
    case 'cruelAtLeastLimit':
      return query.cruelReplies === undefined ? undefined : query.cruelReplies >= CRUEL_LIMIT
    case 'normalCredits':
      return query.normalCredits
    case 'galleryComplete': {
      const count: number | undefined = galleryCount(query)
      return count === undefined ? undefined : count >= totals.images
    }
    case 'beforeFirstDelivery':
    case 'afterFirstDelivery': {
      const delivered: boolean | undefined = firstDeliveryComplete(query)
      return delivered === undefined ? undefined : delivered === (key === 'afterFirstDelivery')
    }
    case 'hasBlade':
    case 'beastStubborn':
      return query.bladeHeld
    case 'emptyHands':
      return query.bladeHeld === undefined ? undefined : !query.bladeHeld
    case 'denArmedStubborn':
      return both(query.bladeHeld, query.facts?.denStubborn)
    case 'denHiddenBlade':
      return both(query.bladeHeld, query.facts?.denSkeptic)
    case 'denConfront': {
      const alternative: boolean | undefined = both(query.bladeHeld, query.facts?.denStubborn)
      return alternative === undefined ? undefined : !alternative
    }
    case 'ordinaryFirstVessel':
      return query.firstVessel === undefined ? undefined : query.firstVessel !== 'stranger'
    case 'strangerFirstVessel':
      return query.firstVessel === undefined ? undefined : query.firstVessel === 'stranger'
    default:
      return undefined
  }
}

export function eventStatus(event: MapEvent, query: EventQuery = {}): EventStatus {
  const requirements: (boolean | undefined)[] = event.conditions.map(
    (key: EventCondition): boolean | undefined => checkCondition(key, event, query),
  )
  for (const requirement of event.requires ?? []) {
    const status: EventStatus = checkRequirement(query.path ?? {}, requirement)
    requirements.push(status === 'unknown' ? undefined : status === 'satisfied')
  }
  if (event.kind === 'delivery') requirements.push(query.delivered)
  if (event.deliveryStage !== undefined) {
    if (query.deliveries !== undefined) requirements.push(query.deliveries + 1 === event.deliveryStage)
    else if (query.deliveryMinimum !== undefined && query.deliveryMinimum >= event.deliveryStage)
      requirements.push(false)
    else requirements.push(undefined)
  }
  if (event.count !== undefined) {
    requirements.push(query.emptyReturns === undefined ? undefined : query.emptyReturns >= event.count)
  }
  if (requirements.includes(false)) return 'conflict'
  if (event.kind === 'replay') return 'unknown'
  return event.verified && !requirements.includes(undefined) && event.kind !== 'note'
    ? 'satisfied'
    : 'unknown'
}

export function eventConditions(event: MapEvent): readonly Pair[] {
  const labels: Pair[] = []
  for (const key of event.conditions) {
    if (key !== 'routeRequirements') labels.push(conditionText[key])
  }
  for (const requirement of event.requires ?? []) labels.push(requirement.label)
  if (event.count !== undefined) {
    const count: number = event.count
    labels.push([`累计 ${count} 次空手返回。`, `Return empty-handed ${count} times.`])
  }
  if (event.deliveryStage !== undefined) {
    const stage: number = event.deliveryStage
    labels.push([`第 ${stage} 次交付前的镜前阶段。`, `At the mirror before delivery ${stage}.`])
  }
  return labels
}

export function eventCounter(event: MapEvent, query: EventQuery = {}): EventCounter | undefined {
  const gallery: boolean = event.destination === 'gallery'
  const required: number | undefined = gallery ? totals.images : event.count
  if (required === undefined) return undefined
  const current: number | undefined = gallery ? galleryCount(query) : query.emptyReturns
  return {
    current,
    required,
    remaining: current === undefined ? undefined : Math.max(0, required - current),
  }
}

export function eventsFor(id: string, query: EventQuery = {}): MapEvent[] {
  const item: EventItem | undefined = byId.get(id)
  if (!item || !itemVisible(item, query.level ?? FULL)) return []
  const memory: Memory | undefined = memories.get(id)
  const award: Achievement | undefined = achievements.get(id)
  const key: string = memory?.target ?? award!.key
  const selectedOrigin: string | undefined = query.origin
  const fromGuide: boolean =
    selectedOrigin !== undefined &&
    ((memory ?? award)?.origin === selectedOrigin ||
      (!(memory ?? award)?.origin &&
        variants[key]!.some(({ origin }: { origin: string }): boolean => origin === selectedOrigin)))
  return (byItem.get(id) ?? [])
    .filter((event: MapEvent): boolean =>
      eventVisible(event, event.key !== key && fromGuide ? { ...query, origin: undefined } : query),
    )
    .map((event: MapEvent): MapEvent => eventView(event, query))
}

export function eventTarget(
  id: string,
  origin?: string,
  level: Tier = FULL,
  action?: string,
): MapEvent | undefined {
  const events: MapEvent[] = eventsFor(id, { origin, level })
  if (action) return events.find((site: MapEvent): boolean => site.action?.id === action)
  const point: PositionId | undefined = goalPoints.get(id)
  const selected: MapEvent | undefined =
    point === undefined ? events[0] : events.find((event: MapEvent): boolean => event.position === point)
  if (!selected || selected.node !== undefined || selected.marks.length < 2) return selected
  const anchor: number | undefined = (memories.get(id) ?? achievements.get(id))?.anchor
  const preferred: number | undefined = selected.marks.find(
    (mark: number): boolean => chart.vertices[mark]?.n === anchor,
  )
  return preferred === undefined
    ? selected
    : {
        ...selected,
        marks: [preferred, ...selected.marks.filter((mark: number): boolean => mark !== preferred)],
      }
}

export function replayPoint(event: MapEvent | undefined, level: Tier): number | undefined {
  if (event?.kind === 'replay' && event.items.some((item: EventItem): boolean => itemVisible(item, level)))
    return positionIndex(eventData.replay.position)
}

export function alternativeActions(event: MapEvent | undefined): number[] {
  if (!event?.verified || event.kind !== 'action' || !event.edges) return []
  const actions: Set<number> = new Set(event.edges.map((edge: EventEdge): number => edge[2]))
  return event.marks.filter((point: number): boolean => {
    const stroke: number | undefined = positionArrow(point)?.stroke
    return point !== event.node && stroke !== undefined && actions.has(stroke)
  })
}

export function eventPoint(event: MapEvent | undefined): number | undefined {
  return event?.node ?? event?.marks[0]
}

export function actionsAt(id: string, point: number, query: EventQuery): MapAction[] {
  return eventsFor(id, query).flatMap((event: MapEvent): MapAction[] =>
    event.action && (eventPoint(event) === point || replayPoint(event, query.level ?? FULL) === point)
      ? [event.action]
      : [],
  )
}

function entry(
  event: MapEvent,
  item: EventItem,
  relation: EventRelation,
  query: EventQuery,
  simultaneous: boolean = false,
): EventEntry {
  const items: readonly string[] | undefined =
    item.kind === 'achievement' ? query.progress?.badges : query.progress?.images
  return {
    event,
    item,
    relation,
    status: relation === 'clue' ? 'unknown' : eventStatus(event, query),
    collected: items?.includes(item.id) ?? false,
    simultaneous,
    conditions: [item.goal, ...eventConditions(event)],
  }
}

const eventStatusOrder: Record<EventStatus, number> = { conflict: 0, unknown: 1, satisfied: 2 }

function recordEntry(entries: Map<string, EventEntry>, candidate: EventEntry): void {
  const current: EventEntry | undefined = entries.get(candidate.item.id)
  if (
    !current ||
    eventStatusOrder[candidate.status] > eventStatusOrder[current.status] ||
    (candidate.status === current.status && candidate.event.verified && !current.event.verified)
  ) {
    entries.set(candidate.item.id, candidate)
  }
}

const actionRules: Readonly<Record<PositionId, PathRule>> = rules.points as unknown as Record<
  PositionId,
  PathRule
>
export function actionRequirements(event: MapEvent, point: number): PathRequirement[] {
  if (!alternativeActions(event).includes(point)) return []
  const rule: PathRule | undefined = actionRules[stablePosition(point)!]
  const common: PathRequirement[] = event.position ? (actionRules[event.position]?.requires ?? []) : []
  return (rule?.requires ?? []).filter(
    (item: PathRequirement): boolean =>
      !common.some(
        (condition: PathRequirement): boolean =>
          condition.name === item.name &&
          condition.value === item.value &&
          condition.min === item.min &&
          condition.max === item.max,
      ),
  )
}

function atAction(event: MapEvent, point: number | undefined): MapEvent {
  const extra: PathRequirement[] = point === undefined ? [] : actionRequirements(event, point)
  return extra.length ? { ...event, requires: [...(event.requires ?? []), ...extra] } : event
}

export function eventSitesAt(point: number, query: EventQuery = {}): MapEvent[] {
  const id: PositionId | undefined = stablePosition(point)
  const marker: boolean = id !== undefined && Object.hasOwn(starSpecs, id)
  const markerVisible: boolean = !marker || eventStarVisible(point, query.level ?? FULL)
  return (byPoint.get(point) ?? [])
    .filter((event: MapEvent): boolean => eventVisible(event, query))
    .map((event: MapEvent): MapEvent => atAction(eventView(event, query), point))
    .filter(
      (event: MapEvent): boolean => event.node === point || (markerVisible && event.marks.includes(point)),
    )
}

export function eventStarVisible(point: number, level: Tier = FULL): boolean {
  const id: PositionId | undefined = stablePosition(point)
  const badges: readonly StarBinding[] = id === undefined ? [] : (starSpecs[id] ?? [])
  return badges.some(([badge]: StarBinding): boolean => visibleAward(achievements.get(badge)!, level))
}
export const starPoints: readonly number[] = Object.keys(starSpecs).map(
  (id: string): number => positionIndex(id)!,
)

export function starAwards(point: number, level: Tier): Achievement[] {
  const id: PositionId | undefined = stablePosition(point)
  const badges: readonly StarBinding[] = id === undefined ? [] : (starSpecs[id] ?? [])
  return badges
    .map(([badge]: StarBinding): Achievement => achievements.get(badge)!)
    .filter((badge: Achievement): boolean => visibleAward(badge, level))
}

export function eventNotesAt(point: number, query: EventQuery = {}): MapEvent[] {
  return (byOwner.get(point) ?? [])
    .filter((event: MapEvent): boolean => eventVisible(event, query))
    .map((event: MapEvent): MapEvent => eventView(event, query))
    .filter((event: MapEvent): boolean => event.marks.length > 0)
}

function entriesAt(sites: readonly MapEvent[], query: EventQuery): EventEntry[] {
  const entries: Map<string, EventEntry> = new Map()
  for (const view of sites) {
    for (const item of view.items) {
      const relation: EventRelation =
        view.kind === 'delivery' || view.kind === 'replay'
          ? 'delivery'
          : view.verified && view.kind !== 'note'
            ? 'together'
            : 'clue'
      recordEntry(entries, entry(view, item, relation, query, view.verified && view.items.length > 1))
    }
  }
  return [...entries.values()]
}

export function eventsAt(point: number, query: EventQuery = {}): EventEntry[] {
  return entriesAt(eventSitesAt(point, query), query)
}

export function eventsForExit(edge: EventEdge, query: EventQuery = {}): EventEntry[] {
  const sites: MapEvent[] = (byEdge.get(edge.join('/')) ?? [])
    .filter((event: MapEvent): boolean => eventVisible(event, query))
    .flatMap((event: MapEvent): MapEvent[] => {
      const point: number | undefined = alternativeActions(event).find(
        (id: number): boolean => positionArrow(id)?.stroke === edge[2],
      )
      if (point !== undefined && !actionVisible(point, query)) return []
      return [atAction(eventView(event, query), point)]
    })
  return entriesAt(sites, query)
}

const linked: Map<string, Map<string, EventRelation>> = new Map()
function setRelation(from: string, to: string, relation: EventRelation): void {
  const related: Map<string, EventRelation> = linked.get(from) ?? new Map()
  related.set(to, relation)
  linked.set(from, related)
}

function relate(from: string, to: string, relation: EventRelation): void {
  setRelation(from, to, relation)
  setRelation(to, from, relation)
}

for (const [memory, candidates] of Object.entries(auditedPairs)) {
  for (const [id, , verdict] of candidates) {
    const delivery: boolean = (byItem.get(id) ?? []).some(
      (event: MapEvent): boolean => event.kind === 'delivery',
    )
    relate(memory, id, delivery ? 'delivery' : verdict === 'same-block' ? 'route' : 'clue')
  }
}

for (const group of authoredBlocks) {
  for (const [id] of group) {
    for (const [other] of group) {
      if (id !== other && !linked.get(id)?.has(other)) relate(id, other, 'route')
    }
  }
}

for (const [id, related] of Object.entries(relationOverrides)) {
  for (const [other, relation] of Object.entries(related)) relate(id, other, relation)
}

const exclusive: Map<string, MapEvent[]> = new Map()
for (const event of authored) {
  if (event.exclusiveGroup) index(exclusive, event.exclusiveGroup, event)
}
for (const alternatives of exclusive.values()) {
  for (const event of alternatives) {
    for (const other of alternatives) {
      if (event.id === other.id) continue
      for (const item of event.items) {
        for (const candidate of other.items) {
          if (item.id !== candidate.id) relate(item.id, candidate.id, 'exclusive')
        }
      }
    }
  }
}

for (const replay of authored) {
  if (replay.kind !== 'replay' || replay.node === undefined) continue
  for (const delivery of byPoint.get(replay.node) ?? []) {
    if (delivery.kind !== 'delivery' || delivery.key !== replay.key) continue
    for (const award of delivery.items) {
      if (award.kind !== 'achievement') continue
      for (const memory of replay.items) setRelation(award.id, memory.id, 'later')
    }
  }
}

export function relatedEventItems(id: string, query: EventQuery = {}): EventEntry[] {
  const accepted: MapEvent[] = eventsFor(id, query)
  if (!accepted.length) return []
  const entries: Map<string, EventEntry> = new Map()
  for (const current of accepted) {
    for (const item of current.items) {
      if (item.id !== id) {
        const relation: EventRelation = current.kind === 'delivery' ? 'delivery' : 'together'
        recordEntry(entries, entry(current, item, relation, query, true))
      }
    }
  }
  for (const [other, relation] of linked.get(id) ?? []) {
    if (entries.has(other)) continue
    const scope: MapEvent[] = byItem.get(other) ?? []
    const sameChapter: boolean = scope.some((candidate: MapEvent): boolean =>
      accepted.some((current: MapEvent): boolean => current.key === candidate.key),
    )
    const candidates: MapEvent[] = eventsFor(other, sameChapter ? query : { ...query, origin: undefined })
    const events: MapEvent[] =
      relation === 'later'
        ? candidates.filter(
            (site: MapEvent): boolean =>
              site.kind === 'replay' &&
              accepted.some(
                (current: MapEvent): boolean =>
                  current.key === site.key && eventPoint(current) === eventPoint(site),
              ),
          )
        : candidates
    const event: MapEvent | undefined = events[0]
    const item: EventItem | undefined = event?.items.find(
      (candidate: EventItem): boolean => candidate.id === other,
    )
    if (!event || !item) continue
    const branch: MapEvent | undefined = event.exclusiveGroup
      ? event
      : accepted.find((site: MapEvent): boolean => !!site.exclusiveGroup)
    const conditional: boolean =
      relation === 'together' && !!branch && eventStatus(branch, query) !== 'satisfied'
    const timing: EventRelation = conditional ? 'route' : relation
    entries.set(other, entry(event, item, timing, query, timing === 'together'))
  }
  return [...entries.values()]
}

export function globalEvents(query: EventQuery = {}): MapEvent[] {
  return authored
    .filter(
      (event: MapEvent): boolean =>
        !!event.destination && eventVisible(event, { ...query, origin: undefined }),
    )
    .map((event: MapEvent): MapEvent => eventView(event, query))
    .filter((event: MapEvent): boolean => event.items.length > 0)
}

export function creditEndings(level: Tier = FULL): CreditEnding[] {
  return (eventData.creditEndings as readonly CreditEnding[]).filter((ending: CreditEnding): boolean =>
    visibleAward(achievements.get(ending.id)!, level),
  )
}
