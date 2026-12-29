import { computed } from 'vue'
import type { ComputedRef } from 'vue'
import { starAwards, starPoints } from '../domain/map-events.ts'
import type { Achievement } from '../domain/catalog.ts'
import { visible, vertices, fromGroup } from '../domain/navigation.ts'
import { mapNote } from '../domain/map-notes.ts'
import { positionArrow, positionStar } from '../domain/map-positions.ts'
import { view, prefs, progress, hasProgress, preview, inspect } from '../state.ts'
import type { Target } from '../state.ts'
import type { StarProgress } from './layout.ts'

export function eventReadable({ kind, id }: Pick<Target, 'kind' | 'id'>): boolean {
  return (
    prefs.reading.mode === 'full' ||
    kind === 'fact' ||
    view.track?.id === id ||
    hasProgress(kind === 'memory' ? 'images' : 'badges', id)
  )
}
function badgesAt(point: number): Achievement[] {
  if (!visible(point, prefs.level)) return []
  return starAwards(point, prefs.level).filter((badge: Achievement): boolean =>
    eventReadable({ kind: 'achievement', id: badge.id }),
  )
}

export const starProgress: ComputedRef<ReadonlyMap<number, StarProgress>> = computed(
  (): ReadonlyMap<number, StarProgress> => {
    const markers: Map<number, StarProgress> = new Map()
    const confirmed: Set<string> = new Set(progress.value.badges)
    for (const point of starPoints) {
      const items: Achievement[] = badgesAt(point)
      if (items.length)
        markers.set(point, {
          total: items.length,
          collected: items.filter((item: Achievement): boolean => confirmed.has(item.id)).length,
        })
    }
    return markers
  },
)
const specialMarks: Set<number> = new Set(
  starPoints.filter(
    (id: number): boolean => id !== fromGroup(vertices[id]!.key) && positionStar(id).length > 0,
  ),
)
export const pointAccess: ComputedRef<(id: number) => boolean> = computed((): ((id: number) => boolean) => {
  const level: typeof prefs.level = prefs.level
  const full: boolean = prefs.reading.mode === 'full'
  const stars: ReadonlyMap<number, StarProgress> = starProgress.value
  const allowed: Uint8Array = new Uint8Array(vertices.length)
  for (let id: number = 0; id < vertices.length; id++) {
    if (visible(id, level) && (specialMarks.has(id) ? stars.has(id) : full || !mapNote(id))) allowed[id] = 1
  }
  return (id: number): boolean => allowed[id] === 1
})
export function readablePoint(id: number): boolean {
  return pointAccess.value(id)
}
export function openStar(point: number): void {
  const badges: Achievement[] = badgesAt(point)
  if (badges.length === 1) preview({ kind: 'achievement', id: badges[0]!.id })
  else if (badges.length) inspect(point)
}

export function readableRoutePoint(point: number): boolean {
  return (
    readablePoint(point) ||
    (visible(point, prefs.level) &&
      mapNote(point)?.kind === 'voice' &&
      !!positionArrow(point)?.edges.length)
  )
}
