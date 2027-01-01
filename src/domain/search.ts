import { captions, fold, rankedSearch, textMatchRank, vertices, visible } from './navigation.ts'
import type { Hit, RankedHit, Route, SearchLocation } from './navigation.ts'
import { mapNoteSearchText, visibleMapNote } from './map-notes.ts'
import type { MapNote } from './map-notes.ts'
import { starAwards, starPoints } from './map-events.ts'
import { achievements, memories, visibleAward, visibleMemory } from './catalog.ts'
import type { Achievement, Language, Memory, Tier } from './catalog.ts'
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
  if (kind === 'memory') {
    const target: Memory | undefined = memories.get(id)
    return !!target && visibleMemory(target, level)
  }
  if (kind === 'achievement') {
    const target: Achievement | undefined = achievements.get(id)
    return !!target && visibleAward(target, level)
  }
  return kind === 'route'
}

export function searchGuide(query: string, scope: SearchScope): SearchHit[] {
  const results: RankedHit<SearchHit>[] = rankedSearch(query, scope.level, {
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
  const hits = (): SearchHit[] => results.map(({ item }: RankedHit<SearchHit>): SearchHit => item)
  if (!q || !scope.options?.length) return hits()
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
    const textRank: number | undefined = textMatchRank(option.label.map(fold), q)
    if (textRank === undefined) continue
    const sameEntry: boolean = !option.origin || option.origin === scope.origin
    const context: number =
      onRoute.has(option.point) && sameEntry
        ? 0
        : option.key === scope.key && sameEntry
          ? 1
          : option.key === scope.key
            ? 2
            : 3
    results.push({
      textRank,
      routeRank: context,
      item: {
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
      },
    })
  }
  // 同级先保留地图和目录原有的次序，再按当前路线排列选项。
  results.sort((a: RankedHit<SearchHit>, b: RankedHit<SearchHit>): number => {
    if (a.textRank !== b.textRank) return a.textRank - b.textRank
    if (a.item.kind !== 'option') return b.item.kind === 'option' ? -1 : 0
    if (b.item.kind !== 'option') return 1
    return a.routeRank - b.routeRank
  })
  return hits()
}
