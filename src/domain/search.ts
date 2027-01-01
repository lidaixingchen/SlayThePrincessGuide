import { captions, fold, search, vertices, visible } from './navigation.ts'
import type { Hit, Route, SearchLocation } from './navigation.ts'
import { mapNoteSearchText, visibleMapNote } from './map-notes.ts'
import type { MapNote } from './map-notes.ts'
import { starAwards, starPoints } from './map-events.ts'
import { achievements, memories, visibleAward, visibleMemory } from './catalog.ts'
import type { Language, Tier } from './catalog.ts'
import type { ReadingMode } from './reading.ts'
import type { IndexedOption, OptionHit } from './option-search.ts'

export type SearchHit = Hit | OptionHit

export interface SearchScope {
  level: Tier
  mode: ReadingMode
  key: string
  origin: string
  route?: Route
  readablePoint?: (point: number) => boolean
  options?: readonly IndexedOption[]
  readableOption?: (option: IndexedOption) => boolean
}
const EMPTY_ROUTE: Route = { nodes: [], arrows: [] }
const STAR_POINTS: ReadonlySet<number> = new Set(starPoints)

function optionDestinationVisible(option: IndexedOption, level: Tier): boolean {
  const { kind, id }: IndexedOption['destination'] = option.destination
  if (kind === 'memory') return visibleMemory(memories.get(id)!, level)
  if (kind === 'achievement') return visibleAward(achievements.get(id)!, level)
  return true
}

export function searchGuide(query: string, scope: SearchScope): SearchHit[] {
  const results: Hit[] = search(query, scope.level, {
    mode: scope.mode,
    context: { key: scope.key, origin: scope.origin, route: scope.route ?? EMPTY_ROUTE },
    location: (point: number): SearchLocation | undefined => {
      if (scope.readablePoint && !scope.readablePoint(point)) return undefined
      if (STAR_POINTS.has(point) && starAwards(point, scope.level).length === 0) return undefined
      const note: MapNote | undefined = visibleMapNote(point, scope.level, scope.mode)
      if (!note) return { label: captions[vertices[point]!.n]!, keywords: '' }
      const keywords: string = (['zh', 'en'] as const)
        .map((language: Language): string => mapNoteSearchText(point, scope.level, scope.mode, language))
        .join(' ')
      return { label: note.title, keywords }
    },
  })
  const q: string = fold(query)
  if (!q || !scope.options?.length) return results
  const matches: { option: IndexedOption; rank: number; context: number }[] = []
  const onRoute: Set<number> = new Set(scope.route?.nodes)
  for (const option of scope.options) {
    if (
      option.level > scope.level ||
      !visible(option.point, scope.level) ||
      !optionDestinationVisible(option, scope.level) ||
      scope.readablePoint?.(option.point) === false ||
      (scope.mode === 'full' ? scope.readableOption?.(option) === false : !scope.readableOption?.(option))
    )
      continue
    const labels: string[] = option.label.map(fold)
    const rank: number = labels.includes(q)
      ? 0
      : labels.some((label: string): boolean => label.startsWith(q))
        ? 1
        : labels.some((label: string): boolean => label.includes(q))
          ? 2
          : -1
    if (rank < 0) continue
    const sameEntry: boolean = !option.origin || option.origin === scope.origin
    const context: number =
      onRoute.has(option.point) && sameEntry
        ? 0
        : option.key === scope.key && sameEntry
          ? 1
          : option.key === scope.key
            ? 2
            : 3
    matches.push({ option, rank, context })
  }
  const hits: OptionHit[] = matches
    .sort((a, b): number => a.rank - b.rank || a.context - b.context)
    .map(
      ({ option }): OptionHit => ({
        ...option,
        kind: 'option',
        id: JSON.stringify([
          option.option,
          option.destination.id,
          option.destination.stepId,
          option.destination.action,
          option.origin,
          option.menu,
        ]),
      }),
    )
  const exact: Hit[] = []
  const related: Hit[] = []
  for (const hit of results) {
    const fullMatch: boolean =
      hit.label.some((label: string): boolean => fold(label) === q) || fold(hit.id) === q
    if (fullMatch) exact.push(hit)
    else related.push(hit)
  }
  return [...exact, ...hits, ...related]
}
