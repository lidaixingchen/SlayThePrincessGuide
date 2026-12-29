import { toRaw } from 'vue'
import { albumNeighbor, canReadAlbumEntry } from './domain/album.ts'
import type { AlbumDirection } from './domain/album.ts'
import { hasProgress, preview, targetVisible, prefs } from './state.ts'
import { solutionInScope } from './domain/navigation.ts'
import type { Filter, Target } from './state.ts'
import { reading } from './reading.ts'

type AlbumKind = 'memory' | 'achievement'
type AlbumTarget = Target & { kind: AlbumKind }
interface AlbumScope {
  ids: readonly string[]
  filter: Filter
}
const scopes: WeakMap<Target, AlbumScope> = new WeakMap()

export function collectionMatches(kind: AlbumKind, id: string, filter: Filter): boolean {
  const collected: boolean = hasProgress(kind === 'memory' ? 'images' : 'badges', id)
  return filter === 'displayAll' || (filter === 'available') === collected
}

export function albumEntryReadable(kind: AlbumKind, id: string, revealed: boolean = false): boolean {
  return (
    solutionInScope(id, prefs.level) &&
    canReadAlbumEntry(reading.mode, hasProgress(kind === 'memory' ? 'images' : 'badges', id), revealed)
  )
}

export function previewAlbumEntry(next: AlbumTarget, scope: AlbumScope): void {
  scopes.set(next, scope)
  preview(next, { ids: scope.ids, adjacent: true })
}

export function albumScope(target: Target): AlbumScope | undefined {
  return scopes.get(toRaw(target))
}

export function albumAdjacent(target: Target, direction: AlbumDirection): AlbumTarget | undefined {
  const scope: AlbumScope | undefined = albumScope(target)
  const kind: Target['kind'] = target.kind
  if (!scope || kind === 'fact') return undefined
  const id: string | undefined = albumNeighbor(
    scope.ids,
    target.id,
    direction,
    (id: string): boolean => collectionMatches(kind, id, scope.filter) && targetVisible({ kind, id }),
  )
  return id === undefined ? undefined : { kind, id }
}
