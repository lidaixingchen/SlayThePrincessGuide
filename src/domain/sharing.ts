import site from '../data/site.json' with { type: 'json' }
import {
  chapters,
  memories,
  achievements,
  variants,
  atTier,
  visibleAward,
  visibleMemory,
} from './catalog.ts'
import type { Language, Tier, Variant } from './catalog.ts'
import { facts, vertices, visible, visibleFact } from './navigation.ts'

type ShareKind = 'route' | 'memory' | 'achievement' | 'fact'
type ReadingPage = 'map' | 'guide' | 'preview'
export interface Destination {
  kind: ShareKind
  id: string
  origin: string
  page: ReadingPage
  lang: Language
  point?: number
}
const KINDS: ShareKind[] = ['route', 'memory', 'achievement', 'fact']
const LEVELS: Tier[] = [1, 2, 3, 4]
const INTEGER: RegExp = /^(0|[1-9]\d*)$/

// 只序列化阅读位置。玩家的存档、搜索词、文件名与进度不会进入链接。
export function shareURL(share: Destination): string {
  const target: URL = new URL(site.homepage)
  const params: URLSearchParams = new URLSearchParams()
  params.set(share.kind, share.id)
  if (share.origin) params.set('via', share.origin)
  if (share.point !== undefined) params.set('point', String(share.point))
  if (share.page !== 'preview') params.set('view', share.page)
  params.set('lang', share.lang)
  target.hash = params.toString()
  return target.href
}

function routeKey(kind: ShareKind, id: string): string | undefined {
  switch (kind) {
    case 'route':
      return chapters.has(id) ? id : undefined
    case 'memory':
      return memories.get(id)?.target
    case 'achievement':
      return achievements.get(id)?.key
    case 'fact':
      return INTEGER.test(id) ? facts[Number(id)]?.key : undefined
  }
}
export function readShare(hash: string, preferred: Language = 'zh'): Destination | null {
  const params: URLSearchParams = new URLSearchParams(hash.replace(/^#/, ''))
  const choices: ShareKind[] = KINDS.filter((kind: ShareKind): boolean => params.has(kind))
  if (choices.length !== 1) return null
  const kind: ShareKind = choices[0]!
  const id: string = params.get(kind)!
  const group: string | undefined = routeKey(kind, id)
  if (!group) return null
  const origin: string = params.get('via') ?? ''
  const fixed: string | undefined =
    kind === 'memory'
      ? memories.get(id)?.origin
      : kind === 'achievement'
        ? achievements.get(id)?.origin
        : undefined
  if (
    origin &&
    ((fixed && origin !== fixed) || !variants[group]!.some((v: Variant): boolean => v.origin === origin))
  )
    return null
  const language: string | null = params.get('lang')
  const lang: Language = language === 'en' || language === 'zh' ? language : preferred
  const view: string | null = params.get('view')
  const page: ReadingPage =
    view === 'map' || view === 'guide' ? view : kind === 'route' ? 'guide' : 'preview'
  const result: Destination = { kind, id, origin, page, lang }
  const point: string | null = params.get('point')
  if (point !== null) {
    if (
      page !== 'map' ||
      kind !== 'route' ||
      !INTEGER.test(point) ||
      vertices[Number(point)]?.key !== group
    )
      return null
    result.point = Number(point)
  }
  return result
}
export function unlockTier(link: Destination): Tier {
  for (const tier of LEVELS) {
    if (link.kind === 'memory' && visibleMemory(memories.get(link.id)!, tier)) return tier
    if (link.kind === 'achievement' && visibleAward(achievements.get(link.id)!, tier)) return tier
    if (link.kind === 'fact' && visibleFact(facts[Number(link.id)]!, tier)) return tier
    if (
      link.kind === 'route' &&
      atTier(link.id, tier) &&
      (link.point === undefined || visible(link.point, tier))
    )
      return tier
  }
  return 4
}
