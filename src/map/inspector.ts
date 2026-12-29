import type { Pair, Step, Tier } from '../domain/catalog.ts'
import type { EventEntry, MapEvent } from '../domain/map-events.ts'
import { mapNote } from '../domain/map-notes.ts'
import type { MapNote } from '../domain/map-notes.ts'
import type { PathVisit } from '../domain/map-path.ts'
import { positionArrow, positionIndex } from '../domain/map-positions.ts'
import type { PositionArrow, PositionBranch, PositionId } from '../domain/map-positions.ts'
import { routeExits, visible } from '../domain/navigation.ts'
import type { MapBranchOptions, MapExit, MapRouteResult } from '../domain/navigation.ts'
import type { WalkProgress } from '../domain/walk-progress.ts'

export interface DisplayedStep {
  step: Step
  index: number
  here: boolean
  current: boolean
  following: boolean
  complete: boolean
}

export function displayedSteps(
  steps: readonly Step[],
  locate: (step: Step, index: number) => number | undefined,
  point: number,
  viewedId: string | undefined,
  following: WalkProgress,
): DisplayedStep[] {
  const result: DisplayedStep[] = []
  for (const [index, step] of steps.entries()) {
    const location: number | undefined = locate(step, index)
    if (location === undefined) continue
    const here: boolean = location === point
    result.push({
      step,
      index,
      here,
      current: here && viewedId !== undefined && step.id === viewedId,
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
  if (note?.kind === 'voice' && !positionArrow(point)?.edges.length) return 'voice'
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

export interface ExitPreview {
  exit: MapExit
  source: PathVisit
  index: number
}

export function exitAtPoint(
  route: MapRouteResult,
  point: number,
  level: Tier,
  options: MapBranchOptions = {},
): ExitPreview | undefined {
  const arrow: PositionArrow | undefined = positionArrow(point)
  if (!arrow || !visible(point, level)) return
  const sources: Set<number> = new Set(arrow.edges.map((edge: PositionBranch): number => edge.from))
  for (let index: number = route.visits.length - 1; index >= 0; index--) {
    const source: PathVisit = route.visits[index]!
    if (!sources.has(source.point)) continue
    const exit: MapExit | undefined = routeExits(route, index, level, options).find(
      (candidate: MapExit): boolean =>
        candidate.option === point && exitInScope(source.point, candidate, level),
    )
    if (exit) return { exit, source, index }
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
