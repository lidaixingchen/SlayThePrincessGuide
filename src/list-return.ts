import { albumNeighbor } from './domain/album.ts'
import { ALL } from './domain/catalog.ts'
import type { Filter, PlanTab, View } from './state.ts'

export interface ListSource {
  noticeId: string
  page: 'gallery' | 'achievements' | 'plan'
  id: string
  ids: readonly string[]
  filter: Filter
  chapter: string
  query: string
  tab: PlanTab
  collect?: boolean
  origin?: string
  scroll: number
}

export function captureSource(
  view: View,
  container: HTMLElement | null,
  id: string,
  ids?: readonly string[],
): ListSource | undefined {
  const { page }: View = view
  if (page !== 'gallery' && page !== 'achievements' && page !== 'plan') return
  const gallery: boolean = page === 'gallery'
  const order: readonly string[] =
    ids ??
    (page === 'plan' && container
      ? Array.from(
          container.querySelectorAll<HTMLElement>('[data-goal]'),
          (node: HTMLElement): string => node.dataset.goal!,
        )
      : [id])
  return {
    noticeId: crypto.randomUUID(),
    page,
    id,
    ids: order,
    filter: gallery ? view.memoryFilter : view.awardFilter,
    chapter: page === 'plan' ? ALL : gallery ? view.gallery : view.badges,
    query: gallery ? view.galleryQuery : view.awardQuery,
    tab: view.planTab,
    collect: page === 'plan' ? view.collect : undefined,
    origin: page === 'plan' ? view.planOrigins[id] : undefined,
    scroll: container?.scrollTop ?? view.scroll,
  }
}

export function applySource(view: View, source: ListSource): void {
  view.page = source.page
  view.scroll = source.scroll
  if (source.page === 'plan') {
    view.planTab = source.tab
    view.collect = source.collect
    if (source.origin) view.planOrigins[source.id] = source.origin
  } else if (source.page === 'gallery') {
    view.gallery = source.chapter
    view.memoryFilter = source.filter
    view.galleryQuery = source.query
  } else {
    view.badges = source.chapter
    view.awardFilter = source.filter
    view.awardQuery = source.query
  }
}

export function focusSource(container: HTMLElement, source: ListSource): void {
  if (source.page === 'plan' && !source.id) {
    container
      .querySelector<HTMLElement>('[data-plan-tab][aria-pressed=true]')
      ?.focus({ preventScroll: true })
    return
  }
  const selector: string =
    source.page === 'plan' ? '[data-goal]' : source.page === 'gallery' ? '[data-memory]' : '[data-award]'
  const items: Map<string, HTMLElement> = new Map()
  for (const item of container.querySelectorAll<HTMLElement>(selector)) {
    const data: DOMStringMap = item.dataset
    const id: string | undefined = data.memory ?? data.award ?? data.goal
    if (id) items.set(id, item)
  }
  const shown = (id: string): boolean => items.has(id)
  const match: string | undefined = shown(source.id)
    ? source.id
    : (albumNeighbor(source.ids, source.id, 1, shown) ??
      albumNeighbor(source.ids, source.id, -1, shown) ??
      items.keys().next().value)
  const element: HTMLElement | undefined | null = match
    ? items.get(match)
    : (container.querySelector<HTMLElement>(
        source.page === 'plan' ? '[data-plan-tab][aria-pressed=true]' : '[data-list-empty]',
      ) ??
      container.querySelector<HTMLElement>('[data-filter][aria-pressed=true]') ??
      container.querySelector<HTMLElement>('button'))
  if (!element) return
  const group: HTMLDetailsElement | null = element.closest('details')
  if (group) group.open = true
  element.focus({ preventScroll: true })
  const bounds: DOMRect = element.getBoundingClientRect()
  const area: DOMRect = container.getBoundingClientRect()
  if (bounds.top < area.top || bounds.bottom > area.bottom) element.scrollIntoView({ block: 'nearest' })
}
