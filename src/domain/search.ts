import { captions, search, vertices } from './navigation.ts'
import type { Hit, Route, SearchLocation } from './navigation.ts'
import { mapNoteSearchText, visibleMapNote } from './map-notes.ts'
import type { MapNote } from './map-notes.ts'
import { starAwards, starPoints } from './map-events.ts'
import type { Language, Tier } from './catalog.ts'
import type { ReadingMode } from './reading.ts'

export interface SearchScope {
  level: Tier
  mode: ReadingMode
  key: string
  origin: string
  route?: Route
  readablePoint?: (point: number) => boolean
}
const EMPTY_ROUTE: Route = { nodes: [], arrows: [] }
const STAR_POINTS: ReadonlySet<number> = new Set(starPoints)

export function searchGuide(query: string, scope: SearchScope): Hit[] {
  return search(query, scope.level, {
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
}
