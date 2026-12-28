type AlbumMode = 'first' | 'collect' | 'full'
export type AlbumDirection = -1 | 1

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
