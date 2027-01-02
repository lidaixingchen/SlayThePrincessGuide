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
import type { Achievement, Language, Memory, Pair, Step, Tier, Variant } from './catalog.ts'
import { chapterStart } from './walk-section.ts'
import { directionFor } from './chapter-directions.ts'
import type { WalkSection } from './walk-section.ts'
import {
  facts,
  focusAt,
  fromGroup,
  locateMapGoal,
  mapRoute,
  originAt,
  solutionInScope,
  vertices,
  visible,
  visibleFact,
} from './navigation.ts'
import type { Fact, MapRouteResult, MapStepLocation, Vertex } from './navigation.ts'
import { positionIndex, stablePosition } from './map-positions.ts'
import type { PositionId } from './map-positions.ts'
import { actionFor } from './map-actions.ts'
import type { MapAction } from './map-actions.ts'
import { eventPoint, eventTarget, eventsFor, replayPoint } from './map-events.ts'
import type { MapEvent } from './map-events.ts'
import { albumEventCopy } from './album.ts'

type ShareKind = 'route' | 'memory' | 'achievement' | 'fact'
type ReadingPage = 'map' | 'guide' | 'preview'
export interface StepLocation {
  section?: WalkSection
  menu?: string
}
export interface Destination extends StepLocation {
  kind: ShareKind
  direction?: string
  id: string
  origin: string
  page: ReadingPage
  lang: Language
  point?: number
  stepId?: string
  action?: string
}
export interface MapPositionDestination extends Destination {
  point: number
}
export interface SharedRoute {
  key: string
  direction?: string
  action?: string
  origin: string
  target: Memory | Achievement | Fact | null
  targetId: string
}
const KINDS: ShareKind[] = ['route', 'memory', 'achievement', 'fact']
const FULL_SPOILER_TIER: Tier = 4
const LEVELS: Tier[] = [1, 2, 3, FULL_SPOILER_TIER]
const FACT_INDEX: RegExp = /^(0|[1-9]\d*)$/
const MAP_POSITION_VERSION: string = '2'

export function mapPositionDestination(
  point: number,
  preferred: string,
  lang: Language,
): MapPositionDestination | null {
  const vertex: Vertex | undefined = vertices[point]
  if (!vertex || !chapters.has(vertex.key)) return null
  return { kind: 'route', id: vertex.key, origin: originAt(point, preferred), page: 'map', lang, point }
}

// 只序列化阅读位置。玩家的存档、搜索词、文件名与进度不会进入链接。
export function shareURL(share: Destination, level: Tier = FULL_SPOILER_TIER): string {
  if (!validPosition(share) || unlockTier(share) > level) return ''
  const target: URL = new URL(site.homepage)
  const params: URLSearchParams = new URLSearchParams()
  params.set(share.kind, share.id)
  if (share.origin) params.set('via', share.origin)
  if (share.direction) params.set('direction', share.direction)
  if (share.point !== undefined) {
    const position: PositionId | undefined = stablePosition(share.point)
    if (position === undefined) return ''
    params.set('point', position)
    params.set('v', MAP_POSITION_VERSION)
  }
  if (share.action) params.set('action', share.action)
  if (share.stepId !== undefined) params.set('step', share.stepId)
  if (share.section) params.set('section', share.section)
  if (share.menu) params.set('menu', share.menu)
  if (share.page !== 'preview') params.set('view', share.page)
  params.set('lang', share.lang)
  target.hash = params.toString()
  return target.href
}

export function sharedRoute({
  kind,
  id,
  origin,
  action,
  direction,
  page,
}: Destination): SharedRoute | null {
  const target: Memory | Achievement | Fact | undefined =
    kind === 'memory'
      ? memories.get(id)
      : kind === 'achievement'
        ? achievements.get(id)
        : kind === 'fact' && FACT_INDEX.test(id)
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
  const entry: string = variant(key, fixed || origin).origin
  if (
    direction !== undefined &&
    (kind !== 'route' ||
      page !== 'guide' ||
      !directionFor({ key, origin: entry, direction, track: null }, FULL_SPOILER_TIER))
  )
    return null
  if (action !== undefined && (kind !== 'memory' || !action || !actionFor(id, entry, action))) return null
  return {
    key,
    origin: entry,
    ...(direction && { direction }),
    ...(action && { action }),
    target: target ?? null,
    targetId: target ? id : '',
  }
}

export function sharedSteps(
  { key, origin, target, targetId, action: selected, direction }: SharedRoute,
  level: Tier = FULL_SPOILER_TIER,
  site?: MapEvent,
): Step[] {
  if (direction) return directionFor({ key, origin, direction, track: null }, level)?.steps ?? []
  if (target && 'body' in target && !visibleFact(target, level)) return []
  const part: Step[] = detailSteps(key, origin, targetId, selected)
  if (!target || !solutionInScope(targetId, level, origin, selected)) return part
  const action: MapAction | undefined = actionFor(targetId, origin, selected)
  const point: number | undefined = eventPoint(site)
  const localGoal: Pair | undefined =
    site?.conditions.includes('afterFirstDelivery') && point !== undefined && visible(point, level)
      ? albumEventCopy(site, targetId).goal
      : undefined
  const finish: Step = {
    id: 'goal-' + targetId,
    ...(action && { title: action.title, action: action.id }),
    anchor: localGoal && point !== undefined ? vertices[point]!.n : target.anchor,
    text: action?.detail ?? localGoal ?? ('body' in target ? target.body : target.goal),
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
  action: string | undefined = step.action,
): number {
  if (step.mapPosition) return positionIndex(step.mapPosition)!
  const path: MapRouteResult = mapRoute(key, origin, undefined, targetId, { action })
  const located: MapStepLocation | undefined = path.steps.find(
    (location: MapStepLocation): boolean => location.id === step.id,
  )
  if (located) return located.point
  if (targetId && step.id === 'goal-' + targetId) {
    const operation: number | undefined = locateMapGoal(key, origin, targetId, action)
    if (operation !== undefined) return operation
  }
  const parent: string = variant(key, origin).origin
  const scene: string = step.scene ?? (parent && index < variant(parent).steps.length ? parent : key)
  const preferred: string = scene === key ? origin : ''
  const point: number = focusAt(scene, preferred, step.anchor)
  return vertices[point]?.key === scene ? point : fromGroup(scene, preferred)
}

function pointOnRoute(route: SharedRoute, point: number): boolean {
  const vertex: Vertex | undefined = vertices[point]
  if (!vertex) return false
  const { key, origin, target, targetId }: SharedRoute = route
  if (!target) return vertex.key === key && originAt(point, origin) === origin
  if ('body' in target)
    return vertex.key === key && vertex.n === target.anchor && originAt(point, origin) === origin
  if (route.action) {
    const event: MapEvent | undefined = eventTarget(targetId, origin, FULL_SPOILER_TIER, route.action)
    return point === eventPoint(event) || point === replayPoint(event, FULL_SPOILER_TIER)
  }
  if (
    eventsFor(targetId, { origin }).some(
      (event: MapEvent): boolean =>
        event.verified && event.conditions.includes('afterFirstDelivery') && eventPoint(event) === point,
    )
  )
    return true
  const path: MapRouteResult = mapRoute(key, origin, undefined, targetId)
  return (
    path.nodes.includes(point) || path.steps.some((step: MapStepLocation): boolean => step.point === point)
  )
}

function validPosition(link: Destination): boolean {
  const route: SharedRoute | null = sharedRoute(link)
  if (!route || (link.kind === 'route' && link.page === 'preview')) return false
  if (link.action && link.page === 'map' && link.point === undefined) return false
  if (link.point !== undefined && (link.page !== 'map' || !pointOnRoute(route, link.point))) return false
  if (link.section || link.menu) {
    if (!link.stepId || link.page !== 'guide' || link.stepId === TURN_AWAY) return false
    if (link.section) {
      if (route.target) return false
      const steps: Step[] = sharedSteps(route)
      const at: number = steps.findIndex((step: Step): boolean => step.id === link.stepId)
      const first: number = chapterStart(route.key, steps)
      if (at < 0 || first < 0 || (at < first ? 'entry' : 'chapter') !== link.section) return false
    }
  }
  if (link.stepId === TURN_AWAY)
    return link.page === 'guide' && link.kind === 'route' && route.key === START && !link.direction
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
  if (params.getAll('direction').length > 1) return null
  if (params.has('direction')) result.direction = params.get('direction')!
  if (params.getAll('action').length > 1) return null
  if (params.has('action')) result.action = params.get('action')!
  const point: string | null = params.get('point')
  if (point !== null) {
    if (params.get('v') !== MAP_POSITION_VERSION) return null
    const index: number | undefined = positionIndex(point)
    if (index === undefined) return null
    result.point = index
  }
  const step: string | null = params.get('step')
  if (step !== null) result.stepId = step
  const section: string | null = params.get('section')
  if (section !== null) {
    if (section !== 'chapter' && section !== 'entry') return null
    result.section = section
  }
  const menu: string | null = params.get('menu')
  if (menu) result.menu = menu
  return validPosition(result) ? result : null
}

export function unlockTier(link: Destination): Tier {
  const route: SharedRoute | null = sharedRoute(link)
  if (!route) return FULL_SPOILER_TIER
  const { key, origin, target, targetId }: SharedRoute = route
  const steps: Step[] = link.stepId === undefined ? [] : sharedSteps(route)
  const position: number = steps.findIndex((step: Step): boolean => step.id === link.stepId)
  const point: number | undefined =
    position < 0
      ? link.point
      : routeStepPoint(key, origin, targetId, steps[position]!, position, route.action)
  for (const tier of LEVELS) {
    if (!atTier(key, tier) || (point !== undefined && !visible(point, tier))) continue
    if (route.direction && !sharedSteps(route, tier).length) continue
    if (route.action && !solutionInScope(targetId, tier, origin, route.action)) continue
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
