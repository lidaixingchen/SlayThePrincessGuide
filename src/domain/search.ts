import { captions, fold, rankedSearch, textMatchRank, vertices, visible, voices } from './navigation.ts'
import type { Hit, RankedHit, Route, SearchLocation } from './navigation.ts'
import { mapNoteSearchText, visibleMapNote } from './map-notes.ts'
import type { MapNote } from './map-notes.ts'
import { starAwards, starPoints } from './map-events.ts'
import {
  achievements,
  atTier,
  chapter,
  chapterTier,
  memories,
  ordered,
  visibleAward,
  visibleMemory,
} from './catalog.ts'
import type { Achievement, Chapter, Language, Memory, Tier } from './catalog.ts'
import { chapterMatchRank } from './chapter-search.ts'
import { voiceAliases } from '../i18n/map-notes.ts'
import type { ReadingMode } from './reading.ts'
import type { IndexedOption, OptionHit } from './option-search.ts'

export type SearchHit = Hit | OptionHit
type SearchKind = SearchHit['kind']

export interface SearchEntry {
  id: string
  first: SearchHit
  hits: SearchHit[]
}

export interface SearchSection {
  kind: Exclude<SearchKind, 'chapter'>
  entries: SearchEntry[]
}

export interface ChapterResults {
  key: string
  chapter?: SearchHit
  sections: SearchSection[]
}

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
const genericMapLabels: ReadonlySet<string> = new Set(
  ['选择', 'Choice', 'Choose', '是', 'Yes', '否', 'No', '交谈／探索', 'Talk / Explore'].map(fold),
)

export function genericMapHit(hit: SearchHit): boolean {
  return (
    hit.kind === 'node' && hit.label.some((label: string): boolean => genericMapLabels.has(fold(label)))
  )
}

export function searchHitId(hit: SearchHit): string {
  return JSON.stringify([hit.kind, hit.id, hit.key, hit.origin, hit.point])
}

export function groupSearchHits(hits: readonly SearchHit[]): ChapterResults[] {
  const chapters: Map<string, ChapterResults> = new Map()
  const sections: Map<string, SearchSection> = new Map()
  const entries: Map<string, SearchEntry> = new Map()
  const seen: Set<string> = new Set()
  for (const hit of hits) {
    const id: string = searchHitId(hit)
    if (seen.has(id)) continue
    seen.add(id)

    let group: ChapterResults | undefined = chapters.get(hit.key)
    if (!group) {
      group = { key: hit.key, sections: [] }
      chapters.set(hit.key, group)
    }
    if (hit.kind === 'chapter') {
      group.chapter = hit
      continue
    }

    const sectionId: string = JSON.stringify([hit.key, hit.kind])
    let section: SearchSection | undefined = sections.get(sectionId)
    if (!section) {
      section = { kind: hit.kind, entries: [] }
      sections.set(sectionId, section)
      group.sections.push(section)
    }

    const entryId: string =
      genericMapHit(hit) || hit.kind === 'option' ? JSON.stringify([sectionId, hit.label.map(fold)]) : id
    const entry: SearchEntry | undefined = entries.get(entryId)
    if (entry) entry.hits.push(hit)
    else {
      const next: SearchEntry = { id: entryId, first: hit, hits: [hit] }
      entries.set(entryId, next)
      section.entries.push(next)
    }
  }

  for (const group of chapters.values()) {
    const memorySection: SearchSection | undefined = group.sections.find(
      (section: SearchSection): boolean => section.kind === 'memory',
    )
    if (!memorySection) continue
    const positions: Map<string, number> = new Map(
      chapter(group.key).cells.map((memory: Memory, index: number): [string, number] => [memory.id, index]),
    )
    memorySection.entries.sort(
      (a: SearchEntry, b: SearchEntry): number => positions.get(a.first.id)! - positions.get(b.first.id)!,
    )
  }
  return [...chapters.values()]
}

function aliasMatches(query: string, scope: SearchScope): RankedHit[] {
  const matches: RankedHit[] = []
  for (const entry of ordered) {
    const level: Tier = chapterTier(entry.key)
    if (level > scope.level) continue
    const textRank: number | undefined = chapterMatchRank(entry, query)
    if (textRank === undefined) continue
    const { key, anchor, title }: Chapter = entry
    matches.push({
      item: { kind: 'chapter', id: key, key, anchor, label: title, level, keywords: key },
      textRank,
      routeRank: 0,
    })
  }
  if (scope.mode !== 'full') return matches
  for (const { key, title, anchor, alias } of voices) {
    const level: Tier = chapterTier(key)
    if (level > scope.level) continue
    const labels: string[] = [
      ...title,
      ...voiceAliases[key]!.flatMap((name: string): string[] => name.split('／')),
      ...alias.split(' '),
    ].map(fold)
    const textRank: number | undefined = textMatchRank(labels, query, fold(key), fold(alias))
    if (textRank === undefined) continue
    matches.push({
      item: { kind: 'voice', id: key, key, anchor, label: title, level, keywords: alias },
      textRank,
      routeRank: 0,
    })
  }
  return matches
}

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
  const q: string = fold(query)
  if (!q) return []
  const results: RankedHit<SearchHit>[] = aliasMatches(q, scope)
  const catalog: RankedHit[] = rankedSearch(query, scope.level, {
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
  results.push(
    ...catalog.filter(({ item }: RankedHit): boolean => item.kind !== 'chapter' && item.kind !== 'voice'),
  )
  const onRoute: Set<number> = new Set(scope.route?.nodes)
  for (const option of scope.options ?? []) {
    if (
      option.level > scope.level ||
      !atTier(option.key, scope.level) ||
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
          option.destination.kind,
          option.destination.id,
          option.destination.origin,
          option.destination.stepId,
          option.destination.action,
          option.destination.section,
          option.destination.menu,
          option.destination.point,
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
  return results.map(({ item }: RankedHit<SearchHit>): SearchHit => item)
}
