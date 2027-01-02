import forks from '../data/map-forks.json' with { type: 'json' }
import { chapter } from '../domain/catalog.ts'
import type { Pair, Step, Tier } from '../domain/catalog.ts'
import type { EventEntry, MapEvent } from '../domain/map-events.ts'
import { mapNote } from '../domain/map-notes.ts'
import type { MapNote } from '../domain/map-notes.ts'
import type { PathEdge, PathVisit } from '../domain/map-path.ts'
import { positionArrow, positionIndex, stablePosition } from '../domain/map-positions.ts'
import type { PositionId } from '../domain/map-positions.ts'
import type { MapLocation } from './visits.ts'
import {
  edges,
  mapLinksFrom,
  mapOptionSources,
  originAt,
  routeExits,
  vertices,
  visible,
  voices,
} from '../domain/navigation.ts'
import type {
  Edge,
  MapBranchOptions,
  MapExit,
  MapExitCondition,
  MapLink,
  MapRouteResult,
  Route,
  Vertex,
  Voice,
} from '../domain/navigation.ts'
import { inspectorText } from '../i18n/inspector.ts'
import type { WalkProgress } from '../domain/walk-progress.ts'

export interface ComparisonLocation {
  point: number
  destination: number
  origin: string
}

// 对照关系由具体走法确定，选项和结果沿用原图的连线与双语标题。
export function comparisonLocations(
  point: number,
  level: Tier,
  readable?: (id: number) => boolean,
): ComparisonLocation[] {
  const id: PositionId | undefined = stablePosition(point)
  if (!id) return []
  const group: string[] | undefined = forks.comparisons.find((ids: string[]): boolean => ids.includes(id))
  if (!group) return []
  const inScope = (key: number): boolean => visible(key, level) && (readable?.(key) ?? true)
  const rows: ComparisonLocation[] = []
  for (const key of group) {
    const location: number = positionIndex(key)!
    const destination: number | undefined =
      positionArrow(location)?.edges[0]?.to ?? edges.find(([from]: Edge): boolean => from === location)?.[1]
    if (destination === undefined || !inScope(location) || !inScope(destination)) return []
    rows.push({ point: location, destination, origin: originAt(location) })
  }
  return rows
}

export interface DisplayedStep {
  step: Step
  index: number
  here: boolean
  current: boolean
  following: boolean
  complete: boolean
}

export interface ForkChoice {
  exit: MapExit
  title: Pair
  voice?: Pair
  leadsTo?: Pair
  conditions: MapExitCondition[]
}

export interface ForkChoices {
  choices: ForkChoice[]
  context?: Pair
  hint?: Pair
  shared: MapExitCondition[]
}

type ChoiceInfo = (typeof forks.choices)[keyof typeof forks.choices]
const choiceInfo: ReadonlyMap<string, ChoiceInfo> = new Map(Object.entries(forks.choices))
type ForkContext = (typeof forks.contexts)[keyof typeof forks.contexts]
const contexts: ReadonlyMap<string, ForkContext> = new Map(Object.entries(forks.contexts))
const voiceMarkers: ReadonlyMap<string, string> = new Map(Object.entries(forks.voices.byCondition))
const voiceKeys: ReadonlyMap<string, string> = new Map(Object.entries(forks.voices.byName))

export function choicePrompt(point: number): boolean {
  return vertices[point]?.n === forks.choiceCaption
}

function bilingual(words: readonly string[]): Pair {
  return [words[0]!, words[1]!]
}

function nextVoice(exit: MapExit, level: Tier): Pair | undefined {
  for (const [name, value] of Object.entries(exit.effects)) {
    const marker: string | undefined = voiceMarkers.get(name)
    if (!marker || typeof value !== 'string' || !visible(positionIndex(marker)!, level)) continue
    const key: string | undefined = voiceKeys.get(value)
    return voices.find((voice: Voice): boolean => voice.key === key)?.title
  }
}

function nextChapter(exit: MapExit, level: Tier): Pair | undefined {
  const destination: number = exit.destination
  const next: readonly MapLink[] = mapLinksFrom(destination)
  if (next.length !== 1 || vertices[destination]!.key !== vertices[exit.source]!.key) return
  const link: MapLink = next[0]!
  if (
    !link.segments.every(
      (edge: PathEdge): boolean => visible(edge.to, level) && !edge.rule?.requires?.length,
    )
  )
    return
  const { key, n }: Vertex = vertices[link.destination]!
  if (key !== vertices[destination]!.key && chapter(key).anchor === n) return chapter(key).title
}

export function describeChoice(exit: MapExit, level: Tier): ForkChoice {
  const info: ChoiceInfo | undefined = choiceInfo.get(stablePosition(exit.option)!)
  return {
    exit,
    title: info
      ? bilingual(info.title)
      : choicePrompt(exit.option)
        ? inspectorText.nextChoices
        : exit.label,
    voice:
      exit.history?.kind === 'menu' || exit.history?.kind === 'stage' ? undefined : nextVoice(exit, level),
    leadsTo:
      exit.history?.kind === 'menu' || exit.history?.kind === 'stage'
        ? undefined
        : nextChapter(exit, level),
    conditions: exit.conditions,
  }
}

function sameCondition(a: MapExitCondition, b: MapExitCondition): boolean {
  return (
    a.name === b.name &&
    a.value === b.value &&
    a.min === b.min &&
    a.max === b.max &&
    a.status === b.status &&
    a.recorded === b.recorded
  )
}

export function forkChoices(exits: readonly MapExit[], level: Tier): ForkChoices {
  const choices: ForkChoice[] = exits.map((exit: MapExit): ForkChoice => describeChoice(exit, level))
  const [first, ...rest]: ForkChoice[] = choices
  if (!first) return { choices, shared: [] }
  const info: ForkContext | undefined = contexts.get(stablePosition(first.exit.source)!)
  const hint: Pair | undefined = info && 'hint' in info ? bilingual(info.hint) : undefined
  let context: Pair | undefined = info && 'title' in info ? bilingual(info.title) : undefined
  let explained: string | undefined
  if (info && 'condition' in info) {
    const value: unknown = first.exit.outcome[info.condition]
    if (
      typeof value === 'boolean' &&
      rest.every(({ exit }: ForkChoice): boolean => exit.outcome[info.condition] === value)
    ) {
      context = bilingual(value ? info.on : info.off)
      explained = info.condition
    }
  }
  const shared: MapExitCondition[] = first.conditions.filter(
    (condition: MapExitCondition): boolean =>
      rest.length > 0 &&
      condition.name !== explained &&
      rest.every(({ conditions }: ForkChoice): boolean =>
        conditions.some((item: MapExitCondition): boolean => sameCondition(condition, item)),
      ),
  )
  for (const choice of choices) {
    choice.conditions = choice.conditions.filter(
      (condition: MapExitCondition): boolean =>
        !(
          condition.name === explained &&
          condition.status === 'satisfied' &&
          condition.recorded !== 'conflict'
        ) && !shared.some((item: MapExitCondition): boolean => sameCondition(item, condition)),
    )
  }
  return { choices, context, shared, hint }
}

export function displayedSteps(
  steps: readonly Step[],
  locate: (step: Step, index: number) => number | undefined,
  visit: MapLocation,
  following: WalkProgress,
): DisplayedStep[] {
  const result: DisplayedStep[] = []
  for (const [index, step] of steps.entries()) {
    const location: number | undefined = locate(step, index)
    if (location === undefined) continue
    const here: boolean = location === visit.point && !visit.stepsAtOtherVisits.includes(step.id ?? '')
    result.push({
      step,
      index,
      here,
      current: here && visit.stepId !== undefined && step.id === visit.stepId,
      following: following.index === index,
      complete: following.complete.includes(index),
    })
  }
  return result
}

interface MapItems {
  current?: EventEntry
  related: EventEntry[]
}

export function groupMapItems(items: readonly EventEntry[], targetId?: string): MapItems {
  return {
    current: items.find((entry: EventEntry): boolean => entry.item.id === targetId),
    related: items.filter((entry: EventEntry): boolean => entry.item.id !== targetId),
  }
}

export function inspectorItems(
  items: EventEntry[],
  targetId: string | undefined,
  event: Pick<MapEvent, 'verified'> | undefined,
): EventEntry[] {
  if (event?.verified !== false) return items
  return items.map(
    (entry: EventEntry): EventEntry =>
      entry.item.id === targetId
        ? { ...entry, relation: 'clue', status: 'unknown', simultaneous: false }
        : entry,
  )
}

export function inspectorNoteRole(point: number, level: Tier): 'legend' | 'voice' | 'location' | undefined {
  if (!visible(point, level)) return
  const note: MapNote | undefined = mapNote(point)
  if (note?.kind === 'legend') return 'legend'
  if (note?.kind === 'voice' && !mapOptionSources(point).length) return 'voice'
  return 'location'
}

export function exitInScope(
  source: number,
  exit: Pick<MapExit, 'option' | 'destination'>,
  level: Tier,
): boolean {
  return visible(source, level) && visible(exit.option, level) && visible(exit.destination, level)
}

export function currentActionLabel(exit: MapExit | undefined): Pair | undefined {
  if (!exit || exit.option === exit.destination) return
  const [zh, en]: Pair = exit.label
  const followUp: RegExp = /\n\s*[(（][\s\S]*$/u
  return [
    zh.replace(followUp, '').replace(/\s*\n\s*/g, ''),
    en.replace(followUp, '').replace(/\s*\n\s*/g, ' '),
  ]
}

export interface ExitReading {
  route: MapRouteResult
  exit: MapExit
  source: PathVisit
  index: number
}

export function branchTrail(route: MapRouteResult, index: number, exit: MapExit): Route {
  // 同一根箭头可能被选项文字拆成两段，按经过分岔的次数取前缀。
  const arrows: Set<number> = new Set(
    route.segments.slice(0, index).map((edge: PathEdge): number => edge.arrow),
  )
  for (const arrow of exit.arrows) arrows.add(arrow)
  const nodes: number[] = route.nodes.slice(0, index + 1)
  nodes.push(...exit.via, exit.destination)
  return { nodes, arrows: [...arrows].filter((arrow: number): boolean => arrow >= 0) }
}

export function exitAtPoint(
  route: MapRouteResult,
  point: number,
  level: Tier,
  options: MapBranchOptions = {},
  visit?: number,
): ExitReading | undefined {
  if (!visible(point, level)) return
  const sources: number[] = mapOptionSources(point)
  if (!sources.length) return
  const end: number = visit !== undefined && route.nodes[visit] === point ? visit : route.visits.length
  for (let index: number = end - 1; index >= 0; index--) {
    const source: PathVisit = route.visits[index]!
    if (!sources.includes(source.point)) continue
    const exit: MapExit | undefined = routeExits(route, index, level, options).find(
      (candidate: MapExit): boolean =>
        candidate.option === point && exitInScope(source.point, candidate, level),
    )
    if (exit) return { route, exit, source, index }
  }
}

const thornPositions: Record<'release' | 'plain' | 'withSmitten' | 'kiss' | 'answer', PositionId> = {
  release: 'EE-Um3bCGJwUiubB1bwZF',
  plain: 'XysPB1NpRwL64ZI9hpt7K',
  withSmitten: '6Fk6DZZukReBjumuYtBLw',
  kiss: 's_Znwq_NqWIQ2rQNTEEXG',
  answer: '4kD7FY-Cc4pnElbS7CH4N',
}
export const thornAnswerStep: string = 'thorn-answer-witch'

interface ThornReleaseContext {
  kiss: number
  review: number
  skipsKiss: boolean
}

export function thornReleaseContext(
  point: number,
  exit: Pick<MapExit, 'option'>,
  level: Tier,
): ThornReleaseContext | undefined {
  const skipsKiss: boolean = exit.option === positionIndex(thornPositions.plain)
  const kiss: number = positionIndex(thornPositions.kiss)!
  const review: number = positionIndex(thornPositions.answer)!
  if (
    point === positionIndex(thornPositions.release) &&
    (skipsKiss || exit.option === positionIndex(thornPositions.withSmitten)) &&
    visible(kiss, level) &&
    visible(review, level)
  )
    return { kiss, review, skipsKiss }
}
