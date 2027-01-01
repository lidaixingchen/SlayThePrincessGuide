import { ALL, START, atTier, chapters } from './catalog.ts'
import type { Tier } from './catalog.ts'

export type Filter = 'displayAll' | 'available' | 'missing'
export type PlanTab = 'currentRun' | 'plans' | 'collection'

export type ListLocation =
  | { page: 'gallery' | 'achievements'; chapter: string; filter: Filter; query: string }
  | { page: 'plan'; tab: PlanTab }

export const isListHash = (hash: string): boolean => hash.startsWith('#list=')

export function readListLocation(hash: string, tier: Tier): ListLocation | null {
  if (!isListHash(hash)) return null
  const params: URLSearchParams = new URLSearchParams(hash.slice(1))
  const page: string | null = params.get('list')
  if (page === 'plan') {
    const tab: string | null = params.get('tab')
    return { page, tab: tab === 'plans' || tab === 'collection' ? tab : 'currentRun' }
  }
  if (page !== 'gallery' && page !== 'achievements') return null
  const chapter: string | null = params.get('chapter')
  const filter: string | null = params.get('filter')
  return {
    page,
    chapter:
      chapter === ALL || (chapter && chapters.has(chapter) && atTier(chapter, tier))
        ? chapter
        : page === 'gallery'
          ? START
          : ALL,
    filter: filter === 'missing' || filter === 'available' ? filter : 'displayAll',
    query: params.get('q') ?? '',
  }
}

export function listHash(destination: ListLocation): string {
  const params: URLSearchParams = new URLSearchParams({ list: destination.page })
  if (destination.page === 'plan') params.set('tab', destination.tab)
  else {
    params.set('chapter', destination.chapter)
    params.set('filter', destination.filter)
    if (destination.query) params.set('q', destination.query)
  }
  return '#' + params.toString()
}
