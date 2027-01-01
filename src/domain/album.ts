import {
  eventConditions,
  eventPoint,
  eventStatus,
  eventTarget,
  eventsFor,
  relatedEventItems,
  replayPoint,
  shareRouteGoal,
} from './map-events.ts'
import type { PathRequirement } from './map-path.ts'
import type {
  EventCondition,
  EventEntry,
  EventItem,
  EventQuery,
  EventRelation,
  EventStatus,
  MapEvent,
} from './map-events.ts'
import { atTier, awards, ordered, visibleAward, visibleMemory } from './catalog.ts'
import type { Achievement, Chapter, Memory, Pair, Progress, Tier } from './catalog.ts'
import { detailText, replaySceneText } from '../i18n/album.ts'
import { visible } from './navigation.ts'
import { firstDeliveryComplete } from './planner.ts'

type AlbumMode = 'first' | 'collect' | 'full'
export type AlbumDirection = -1 | 1

export interface CollectionCount {
  confirmed: number
  total: number
}

export interface AlbumCount {
  memories: CollectionCount
  achievements: CollectionCount
}

interface CollectionItems {
  cells: Memory[]
  badges: Achievement[]
}

export function albumChapterItems(group: Chapter, level: Tier): CollectionItems {
  if (!atTier(group.key, level)) return { cells: [], badges: [] }
  return {
    cells: group.cells.filter((cell: Memory): boolean => visibleMemory(cell, level)),
    badges: awards.filter(
      (badge: Achievement): boolean => badge.key === group.key && visibleAward(badge, level),
    ),
  }
}

export function albumScopeCounts(
  level: Tier,
  progress: Progress,
): { chapters: ReadonlyMap<string, AlbumCount>; total: AlbumCount } {
  const images: Set<string> = new Set(progress.images)
  const badges: Set<string> = new Set(progress.badges)
  const chapters: Map<string, AlbumCount> = new Map()
  const total: AlbumCount = {
    memories: { confirmed: 0, total: 0 },
    achievements: { confirmed: 0, total: 0 },
  }
  function count(
    items: readonly (Memory | Achievement)[],
    collected: ReadonlySet<string>,
  ): CollectionCount {
    return {
      total: items.length,
      confirmed: items.filter((entry: Memory | Achievement): boolean => collected.has(entry.id)).length,
    }
  }
  for (const group of ordered) {
    if (!atTier(group.key, level)) continue
    const items: CollectionItems = albumChapterItems(group, level)
    const entry: AlbumCount = {
      memories: count(items.cells, images),
      achievements: count(items.badges, badges),
    }
    chapters.set(group.key, entry)
    total.memories.confirmed += entry.memories.confirmed
    total.memories.total += entry.memories.total
    total.achievements.confirmed += entry.achievements.confirmed
    total.achievements.total += entry.achievements.total
  }
  return { chapters, total }
}

interface AlbumRelation {
  relation: EventRelation
  fork?: string
  items: EventEntry[]
}

const relationOrder: readonly EventRelation[] = [
  'together',
  'delivery',
  'later',
  'route',
  'exclusive',
  'clue',
]

function eventInScope(event: MapEvent, level: Tier | undefined): boolean {
  const point: number | undefined = eventPoint(event)
  return level === undefined || (atTier(event.key, level) && (point === undefined || visible(point, level)))
}

export interface AlbumPreviewEvents {
  sites: MapEvent[]
  primary?: MapEvent
  hasSites: boolean
}

export function runGoalEvent(id: string, query: EventQuery, action?: string): MapEvent | undefined {
  const preferred: MapEvent | undefined = eventTarget(id, query.origin, query.level, action)
  if (!preferred?.conditions.includes('beforeFirstDelivery') || firstDeliveryComplete(query) !== true)
    return preferred
  return (
    eventsFor(id, query).find(
      (event: MapEvent): boolean =>
        event.conditions.includes('afterFirstDelivery') && eventInScope(event, query.level),
    ) ?? preferred
  )
}

export function albumPreviewEvents(id: string, query: EventQuery, action?: string): AlbumPreviewEvents {
  const candidates: MapEvent[] = eventsFor(id, query)
  const sites: MapEvent[] = candidates.filter((event: MapEvent): boolean =>
    eventInScope(event, query.level),
  )
  const preferred: MapEvent | undefined = runGoalEvent(id, query, action)
  const primary: MapEvent | undefined =
    sites.find((event: MapEvent): boolean => event.id === preferred?.id) ?? sites[0]
  const ordered: MapEvent[] =
    primary?.conditions.includes('afterFirstDelivery') && sites[0] !== primary
      ? [primary, ...sites.filter((site: MapEvent): boolean => site !== primary)]
      : sites
  return { sites: ordered, primary, hasSites: candidates.length > 0 }
}

function groupAlbumRelations(entries: readonly EventEntry[]): AlbumRelation[] {
  const groups: AlbumRelation[] = []
  for (const relation of relationOrder) {
    const items: EventEntry[] = entries.filter((entry: EventEntry): boolean => entry.relation === relation)
    if (!items.length) continue
    if (relation !== 'route') {
      groups.push({ relation, items })
      continue
    }
    // 记忆可先于分岔获得，互斥关系只落在分岔的不同结果之间。
    const forks: Map<string, EventEntry[]> = new Map()
    for (const entry of items) {
      const fork: string | undefined = entry.event.exclusiveGroup
      if (!fork) continue
      if (!forks.has(fork)) forks.set(fork, [])
      forks.get(fork)!.push(entry)
    }
    const grouped: Set<EventEntry> = new Set()
    for (const [fork, options] of forks) {
      if (new Set(options.map((entry: EventEntry): string => entry.event.id)).size < 2) continue
      groups.push({ relation, fork, items: options })
      for (const entry of options) grouped.add(entry)
    }
    const others: EventEntry[] = items.filter((entry: EventEntry): boolean => !grouped.has(entry))
    if (others.length) groups.push({ relation, items: others })
  }
  return groups
}

export interface AlbumEventCopy {
  goal?: Pair
  conditions: readonly Pair[]
  saveNote?: Pair
}

interface SceneCopy {
  goal?: Pair
  condition?: EventCondition
  requirement?: string
  timing?: Pair
  saveNote?: Pair
}

const sceneCopy: Readonly<Partial<Record<string, SceneCopy>>> = {
  'opening-good-ending': {
    goal: detailText.goodEnding,
    condition: 'beforeFirstDelivery',
    timing: detailText.beforeDelivery,
  },
  'opening-eternity-rejected': {
    goal: detailText.rewardRejected,
    condition: 'afterFirstDelivery',
    timing: detailText.afterDelivery,
  },
  'thorn-step-into-freedom': {
    goal: detailText.thornFreedom,
    condition: 'thornFreedom',
    saveNote: detailText.thornSave,
  },
  'mirror-break': { condition: 'mirrorBreak' },
  'mirror-questions': { condition: 'mirrorQuestions' },
  'mirror-final-introduction': { condition: 'mirrorIdentity' },
  'happy-game-with-opportunist': { goal: detailText.gameScene, requirement: 'happyVoice' },
  'happy-finish-game': {
    goal: [
      detailText.gameScene[0] + detailText.gameMemory[0],
      detailText.gameScene[1] + ' ' + detailText.gameMemory[1],
    ],
    requirement: 'happyVoice',
  },
}

const gameAwardEvent: string = 'happy-game-with-opportunist'
const gameMemoryEvent: string = 'happy-finish-game'

function sameRequirement(a: PathRequirement, b: PathRequirement): boolean {
  return (
    a.name === b.name &&
    a.value === b.value &&
    a.min === b.min &&
    a.max === b.max &&
    a.preview === b.preview
  )
}

export function albumEventCopy(
  event: MapEvent,
  id: string,
  covered: readonly MapEvent[] = [],
): AlbumEventCopy {
  const copy: SceneCopy | undefined = sceneCopy[event.id]
  const item: EventItem | undefined = event.items.find((entry: EventItem): boolean => entry.id === id)
  return {
    goal: copy?.goal ?? item?.goal,
    conditions: eventConditions({
      ...event,
      conditions: event.conditions.filter(
        (key: EventCondition): boolean =>
          key !== copy?.condition &&
          (!covered.length || !covered.every((site: MapEvent): boolean => site.conditions.includes(key))),
      ),
      requires: event.requires?.filter(
        (requirement: PathRequirement): boolean =>
          requirement.name !== copy?.requirement &&
          (!covered.length ||
            !covered.every(
              (site: MapEvent): boolean =>
                !!site.requires?.some((prior: PathRequirement): boolean =>
                  sameRequirement(prior, requirement),
                ),
            )),
      ),
    }),
    saveNote: event.advice === 'narrator' ? detailText.mirrorSave : (copy?.saveNote ?? event.saveNote),
  }
}

type AlbumDetailRelation = EventRelation | 'earlier' | 'variant'

interface AlbumDetailItem extends EventEntry {
  detail?: Pair
}

export interface AlbumRelationEvent {
  event: MapEvent
  items: AlbumDetailItem[]
  status?: EventStatus
  shared?: Pair
  conditions: readonly Pair[]
  points: number[]
  finale?: number
  origins: readonly string[]
  saveAt?: number
  saveNote?: Pair
}

export interface AlbumRelationDetail {
  relation: AlbumDetailRelation
  fork?: string
  events: AlbumRelationEvent[]
  point?: number
  saveAt?: number
  count: number
}

function relationGroup(
  relation: AlbumDetailRelation,
  fork: string | undefined,
  events: AlbumRelationEvent[],
): AlbumRelationDetail {
  const count: number = events.reduce(
    (sum: number, event: AlbumRelationEvent): number => sum + event.items.length,
    0,
  )
  const group: AlbumRelationDetail = { relation, fork, events, count }
  if (events.length < 2) return group
  const first: AlbumRelationEvent = events[0]!
  const point: number | undefined = first.points[0]
  if (
    point !== undefined &&
    events.every(
      (block: AlbumRelationEvent): boolean => block.points.length === 1 && block.points[0] === point,
    )
  ) {
    group.point = point
    for (const block of events) block.points = []
  }
  if (
    first.saveAt !== undefined &&
    events.every((block: AlbumRelationEvent): boolean => block.saveAt === first.saveAt && !block.saveNote)
  ) {
    group.saveAt = first.saveAt
    for (const block of events) block.saveAt = undefined
  }
  return group
}

function sharedGoal(event: MapEvent, first: EventItem, second: EventItem): boolean {
  // 同一事件中，独有的操作要求留在对应条目下。
  return (
    event.verified &&
    (first.id === second.id ||
      (!event.individualGoals?.includes(first.id) && !event.individualGoals?.includes(second.id)))
  )
}

function entryAt(entry: EventEntry, current: readonly MapEvent[], query: EventQuery): EventEntry {
  const selected: MapEvent | undefined = current.find((site: MapEvent): boolean =>
    site.items.some((item: EventItem): boolean => item.id === entry.item.id),
  )
  if (!entry.simultaneous || !selected || selected.id === entry.event.id) return entry
  return {
    ...entry,
    item: selected.items.find((item: EventItem): boolean => item.id === entry.item.id)!,
    event: selected,
    relation: selected.kind === 'delivery' ? 'delivery' : 'together',
    status: eventStatus(selected, query),
  }
}

function relationEvent(
  entries: EventEntry[],
  current: readonly MapEvent[],
  id: string,
  relation: AlbumDetailRelation,
  query: EventQuery,
): AlbumRelationEvent {
  const { event, status }: EventEntry = entries[0]!
  const sameEvent: boolean = current.some((site: MapEvent): boolean => site.id === event.id)
  const sameRoute: boolean =
    (relation === 'route' || relation === 'delivery') &&
    event.verified &&
    current.length > 0 &&
    current.every(
      (site: MapEvent): boolean =>
        site.verified &&
        site.key === event.key &&
        !site.action &&
        !site.destination &&
        site.origins.some(
          (origin: string): boolean =>
            event.origins.includes(origin) && (query.origin === undefined || origin === query.origin),
        ),
    )
  const mainItem: EventItem | undefined = (
    sameEvent ? event : sameRoute ? current[0] : undefined
  )?.items.find((entry: EventItem): boolean => entry.id === id)
  const copy: AlbumEventCopy = albumEventCopy(event, entries[0]!.item.id, sameRoute ? current : [])
  const priorSaveNote: boolean = current.some(
    (site: MapEvent): boolean => site.id === event.id || (!!event.advice && site.advice === event.advice),
  )
  const priorSavePoint: boolean =
    priorSaveNote || current.some((site: MapEvent): boolean => site.saveAt === event.saveAt)
  const clue: boolean = relation === 'clue'
  const timing: Pair | undefined = relation === 'variant' ? sceneCopy[event.id]?.timing : undefined
  const conditions: readonly Pair[] = timing ? [timing] : sameEvent || clue ? [] : copy.conditions
  const points: number[] = []
  if (relation === 'variant' && !timing) {
    for (const site of current) {
      const point: number | undefined = eventPoint(site)
      if (
        point !== undefined &&
        !points.includes(point) &&
        site.items.some((item: EventItem): boolean => item.id === entries[0]!.item.id)
      )
        points.push(point)
    }
  } else if (!sameEvent && !clue && event.verified && event.kind !== 'note') {
    const point: number | undefined = eventPoint(event)
    if (point !== undefined && !current.some((site: MapEvent): boolean => eventPoint(site) === point))
      points.push(point)
  }
  const items: AlbumDetailItem[] = entries.map((entry: EventEntry): AlbumDetailItem => {
    let detail: Pair | undefined
    const covered: boolean =
      !!mainItem &&
      (sameEvent ? sharedGoal(event, mainItem, entry.item) : shareRouteGoal(mainItem, entry.item))
    if (!clue && !covered) {
      if (relation === 'earlier') detail = detailText.gameAward
      else if (relation === 'later' && event.id === gameMemoryEvent) detail = detailText.gameMemory
      else if (relation === 'later' && event.action?.mode === 'replay')
        detail = replaySceneText(event.action)
      else detail = albumEventCopy(event, entry.item.id).goal
    }
    return { ...entry, detail }
  })
  const shared: Pair | undefined =
    items.length > 1 &&
    items.every((entry: AlbumDetailItem): boolean => sharedGoal(event, items[0]!.item, entry.item))
      ? items[0]!.detail
      : undefined
  return {
    event,
    items: shared
      ? items.map((entry: AlbumDetailItem): AlbumDetailItem => ({ ...entry, detail: undefined }))
      : items,
    status: sameEvent || clue || (!event.conditions.length && !event.requires?.length) ? undefined : status,
    shared,
    conditions,
    points,
    finale: relation === 'later' && query.level !== undefined ? replayPoint(event, query.level) : undefined,
    origins:
      sameEvent || clue
        ? []
        : event.origins.filter((origin: string): boolean => !!origin && origin !== query.origin),
    saveAt: priorSavePoint || clue ? undefined : event.saveAt,
    saveNote: priorSaveNote || clue ? undefined : copy.saveNote,
  }
}

export function albumRelationDetails(
  id: string,
  query: EventQuery,
  current: readonly MapEvent[],
  readable: (entry: EventEntry) => boolean,
): AlbumRelationDetail[] {
  const entries: EventEntry[] = []
  for (const candidate of relatedEventItems(id, query)) {
    const entry: EventEntry = entryAt(candidate, current, query)
    if (!eventInScope(entry.event, query.level) || !readable(entry)) continue
    const site: MapEvent = entry.event
    const sameEvent: boolean = current.some((shown: MapEvent): boolean => shown.id === site.id)
    if (!sameEvent && site.action && site.items.some((item: EventItem): boolean => item.id === id)) continue
    if (sameEvent && entry.simultaneous && site.verified && site.kind !== 'note')
      entries.push({ ...entry, relation: 'together' })
    else if (entry.relation === 'together' && (!sameEvent || !site.verified || site.kind === 'note'))
      entries.push({ ...entry, relation: site.verified ? 'route' : 'clue' })
    else entries.push(entry)
  }

  const details: AlbumRelationDetail[] = []
  for (const { relation, fork, items } of groupAlbumRelations(entries)) {
    const groups: Map<AlbumDetailRelation, Map<string, EventEntry[]>> = new Map()
    for (const item of items) {
      let timing: AlbumDetailRelation = relation
      // 同一格记忆可经不同选择触发，只在部分走法出现的奖励要标明对应位置。
      const paths: readonly MapEvent[] =
        relation === 'together'
          ? current.filter((site: MapEvent): boolean =>
              site.items.some((candidate: EventItem): boolean => candidate.id === item.item.id),
            )
          : []
      if (relation === 'together' && paths.length < current.length) timing = 'variant'
      if (
        current.some((site: MapEvent): boolean => site.id === gameAwardEvent) &&
        item.event.id === gameMemoryEvent
      )
        timing = 'later'
      if (
        current.some((site: MapEvent): boolean => site.id === gameMemoryEvent) &&
        item.event.id === gameAwardEvent
      )
        timing = 'earlier'
      const events: Map<string, EventEntry[]> = groups.get(timing) ?? new Map()
      // 只有在相同的走法集合中一起获得，才可以共用一份位置与条件。
      const key: string =
        timing === 'variant'
          ? JSON.stringify(paths.map((site: MapEvent): string => site.id))
          : item.event.id
      const cluster: EventEntry[] = events.get(key) ?? []
      cluster.push(item)
      events.set(key, cluster)
      groups.set(timing, events)
    }
    for (const [timing, events] of groups) {
      const blocks: AlbumRelationEvent[] = [...events.values()].map(
        (related: EventEntry[]): AlbumRelationEvent => relationEvent(related, current, id, timing, query),
      )
      details.push(relationGroup(timing, fork, blocks))
    }
  }
  return details
}

export function canReadAlbumEntry(mode: AlbumMode, collected: boolean, revealed: boolean = false): boolean {
  return mode === 'full' || collected || revealed
}

export function albumNeighbor(
  ids: readonly string[],
  current: string,
  direction: AlbumDirection,
  accepts: (id: string) => boolean,
): string | undefined {
  const position: number = ids.indexOf(current)
  if (position < 0) return undefined
  for (let next: number = position + direction; next >= 0 && next < ids.length; next += direction) {
    const id: string = ids[next]!
    if (accepts(id)) return id
  }
  return undefined
}
