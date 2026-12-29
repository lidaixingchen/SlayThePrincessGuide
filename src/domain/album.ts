import { relatedEventItems } from './map-events.ts'
import type { EventEntry, EventQuery, EventRelation } from './map-events.ts'

type AlbumMode = 'first' | 'collect' | 'full'
export type AlbumDirection = -1 | 1

export interface AlbumRelation {
  relation: EventRelation
  fork?: string
  items: EventEntry[]
}

const relationOrder: readonly EventRelation[] = ['together', 'route', 'exclusive', 'delivery', 'clue']

export function albumRelations(id: string, query: EventQuery): AlbumRelation[] {
  const entries: EventEntry[] = relatedEventItems(id, query)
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
