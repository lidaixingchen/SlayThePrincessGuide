import site from '../data/site.json' with { type: 'json' }
import {
  chapters,
  memories,
  achievements,
  variant,
  atTier,
  visibleAward,
  visibleMemory,
  detailSteps,
  START,
  TURN_AWAY,
  BETWEEN,
  variants,
} from './catalog.ts'
import type { Achievement, Language, Memory, Step, Tier, Variant } from './catalog.ts'
import {
  arcPath,
  facts,
  focusAt,
  fromGroup,
  mapRoute,
  vertices,
  visible,
  visibleFact,
} from './navigation.ts'
import type { Fact } from './navigation.ts'

type ShareKind = 'route' | 'memory' | 'achievement' | 'fact'
type ReadingPage = 'map' | 'guide' | 'preview'
export interface Destination {
  kind: ShareKind
  id: string
  origin: string
  page: ReadingPage
  lang: Language
  point?: number
  stepId?: string
}
export interface SharedRoute {
  key: string
  origin: string
  target: Memory | Achievement | Fact | null
  targetId: string
}
const KINDS: ShareKind[] = ['route', 'memory', 'achievement', 'fact']
const FULL_SPOILER_TIER: Tier = 4
const LEVELS: Tier[] = [1, 2, 3, FULL_SPOILER_TIER]
const INTEGER: RegExp = /^(0|[1-9]\d*)$/

// 只序列化阅读位置。玩家的存档、搜索词、文件名与进度不会进入链接。
export function shareURL(share: Destination, level: Tier = FULL_SPOILER_TIER): string {
  if (!validPosition(share) || unlockTier(share) > level) return ''
  const target: URL = new URL(site.homepage)
  const params: URLSearchParams = new URLSearchParams()
  params.set(share.kind, share.id)
  if (share.origin) params.set('via', share.origin)
  if (share.point !== undefined) params.set('point', String(share.point))
  if (share.stepId !== undefined) params.set('step', share.stepId)
  if (share.page !== 'preview') params.set('view', share.page)
  params.set('lang', share.lang)
  target.hash = params.toString()
  return target.href
}

export function sharedRoute({ kind, id, origin }: Destination): SharedRoute | null {
  const target: Memory | Achievement | Fact | undefined =
    kind === 'memory'
      ? memories.get(id)
      : kind === 'achievement'
        ? achievements.get(id)
        : kind === 'fact' && INTEGER.test(id)
          ? facts[Number(id)]
          : undefined
  const key: string | undefined =
    kind === 'route' ? id : target && ('target' in target ? target.target : target.key)
  if (!key || !chapters.has(key)) return null
  const fixed: string = target && 'origin' in target ? target.origin : ''
  if (
    origin &&
    ((fixed && origin !== fixed) || !variants[key]!.some((v: Variant): boolean => v.origin === origin))
  )
    return null
  return {
    key,
    origin: variant(key, fixed || origin).origin,
    target: target ?? null,
    targetId: target ? id : '',
  }
}

export function sharedSteps({ key, origin, target, targetId }: SharedRoute): Step[] {
  const part: Step[] = detailSteps(key, origin, targetId)
  if (!target) return part
  const finish: Step = {
    id: 'goal-' + targetId,
    anchor: target.anchor,
    text: 'body' in target ? target.body : target.goal,
  }
  if (key === START || key === BETWEEN) return [finish]
  return [...part, finish]
}

export function routeStepPoint(
  key: string,
  origin: string,
  targetId: string,
  step: Step,
  index: number,
): number {
  const parent: string = variant(key, origin).origin
  const source: string = parent && index < variant(parent).steps.length ? parent : key
  return (
    mapRoute(key, origin, undefined, targetId).nodes.find(
      (id: number): boolean => vertices[id]!.n === step.anchor,
    ) ?? focusAt(source, origin, step.anchor)
  )
}

function pointOnRoute(route: SharedRoute, point: number): boolean {
  if (!vertices[point]) return false
  const { key, origin, target, targetId }: SharedRoute = route
  if (
    sharedSteps(route).some(
      (step: Step, index: number): boolean => routeStepPoint(key, origin, targetId, step, index) === point,
    )
  )
    return true
  if (target)
    return mapRoute(key, origin, focusAt(key, origin, target.anchor), targetId).nodes.includes(point)
  return (
    mapRoute(key, origin).nodes.includes(point) ||
    (vertices[point]!.key === key && arcPath(fromGroup(key, origin), point).nodes.length > 0)
  )
}

function validPosition(link: Destination): boolean {
  const route: SharedRoute | null = sharedRoute(link)
  if (!route || (link.kind === 'route' && link.page === 'preview')) return false
  if (link.point !== undefined && (link.page !== 'map' || !pointOnRoute(route, link.point))) return false
  if (link.stepId === TURN_AWAY)
    return link.page === 'guide' && link.kind === 'route' && route.key === START
  return (
    link.stepId === undefined ||
    (link.page === 'guide' && sharedSteps(route).some((step: Step): boolean => step.id === link.stepId))
  )
}

export function readShare(hash: string, preferred: Language = 'zh'): Destination | null {
  const params: URLSearchParams = new URLSearchParams(hash.replace(/^#/, ''))
  const choices: ShareKind[] = KINDS.filter((kind: ShareKind): boolean => params.has(kind))
  if (choices.length !== 1) return null
  const kind: ShareKind = choices[0]!
  const id: string = params.get(kind)!
  const origin: string = params.get('via') ?? ''
  const language: string | null = params.get('lang')
  const lang: Language = language === 'en' || language === 'zh' ? language : preferred
  const view: string | null = params.get('view')
  const page: ReadingPage =
    view === 'map' || view === 'guide' ? view : kind === 'route' ? 'guide' : 'preview'
  const result: Destination = { kind, id, origin, page, lang }
  const point: string | null = params.get('point')
  if (point !== null) {
    if (!INTEGER.test(point)) return null
    result.point = Number(point)
  }
  const step: string | null = params.get('step')
  if (step !== null) result.stepId = step
  return validPosition(result) ? result : null
}

export function unlockTier(link: Destination): Tier {
  const route: SharedRoute | null = sharedRoute(link)
  if (!route) return FULL_SPOILER_TIER
  const { key, origin, target, targetId }: SharedRoute = route
  const steps: Step[] = link.stepId === undefined ? [] : sharedSteps(route)
  const position: number = steps.findIndex((step: Step): boolean => step.id === link.stepId)
  const point: number | undefined =
    position < 0 ? link.point : routeStepPoint(key, origin, targetId, steps[position]!, position)
  for (const tier of LEVELS) {
    if (!atTier(key, tier) || (point !== undefined && !visible(point, tier))) continue
    if (
      !target ||
      ('body' in target
        ? visibleFact(target, tier)
        : 'cell' in target
          ? visibleAward(target, tier)
          : visibleMemory(target, tier))
    )
      return tier
  }
  return FULL_SPOILER_TIER
}
