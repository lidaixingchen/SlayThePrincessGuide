import galleryData from '../data/gallery.json' with { type: 'json' }
import achievementData from '../data/achievements.json' with { type: 'json' }
import routeData from '../data/routes.json' with { type: 'json' }
import approachData from '../data/approaches.json' with { type: 'json' }
import entryMenus from '../data/map-entry-menus.json' with { type: 'json' }
import outcomeData from '../data/outcomes.json' with { type: 'json' }
import sources from '../data/scripts.json' with { type: 'json' }
import pathRules from '../data/map-path-rules.json' with { type: 'json' }
import { walkLabels } from '../i18n/walk.ts'
import { actionFor } from './map-actions.ts'
import type { MapAction } from './map-actions.ts'
import type { PositionId } from './map-positions.ts'

export type Language = 'zh' | 'en'
export type Pair = readonly [string, string]
export type Tier = 1 | 2 | 3 | 4
export type Checklist = 'images' | 'badges' | 'vessels'
export interface Progress {
  images: string[]
  badges: string[]
  vessels: string[]
}
export interface Step {
  id?: string
  action?: string
  choice?: string
  mapPosition?: PositionId
  items?: readonly string[]
  resultItems?: readonly string[]
  title?: Pair
  scene?: string
  saveBefore?: Pair
  anchor: number
  text: Pair
}
export interface Variant {
  origin: string
  steps: Step[]
  cabinGoals?: string[]
  forestGoals?: string[]
  save: Step
  cover?: string
  companions?: Pair
}
interface Approach {
  cells: string[]
  steps: Step[]
}
interface Evidence {
  id: string
  anchor: number
  hint: Pair
  goal: Pair
  grants: string
  origin: string
}
export interface Memory extends Evidence {
  pos: string
  source: number
  translation: number
  target: string
  together: string[]
  replay: boolean
}
export interface Chapter {
  key: string
  title: Pair
  cover: string
  anchor: number
  clue: Pair
  cells: Memory[]
}
export interface Achievement extends Evidence {
  key: string
  title: Pair
  cell: string
}
export interface Outcome {
  id: string
  key: string
  state: string
  origins: string[]
  achievement: string
  cell: string
  title: Pair
  flag: string
  value: string
  red: boolean
  ref: string
}
export const START: string = 'zch1'
export const TURN_AWAY: string = START + '-turn-away'
export const STRANGER: string = 'stranger'
export const BETWEEN: string = 'ztlq'
export const FINALE: string = 'zfinale'
export const ALL: string = '*'
export const COLUMNS: number = 5
export const CHAPTERS: Chapter[] = galleryData as unknown as Chapter[]
export const variants: Record<string, Variant[]> = routeData as unknown as Record<string, Variant[]>
const approaches: Approach[] = approachData as unknown as Approach[]
export const branches: Outcome[] = outcomeData as unknown as Outcome[]
export const awards: Achievement[] = achievementData as unknown as Achievement[]
export const states: Outcome[] = branches.filter(
  (o: Outcome, i: number): boolean =>
    branches.findIndex((b: Outcome): boolean => b.state === o.state) === i,
)
export const chapters: Map<string, Chapter> = new Map(
  CHAPTERS.map((c: Chapter): [string, Chapter] => [c.key, c]),
)
export const achievements: Map<string, Achievement> = new Map(
  awards.map((a: Achievement): [string, Achievement] => [a.id, a]),
)
export const memories: Map<string, Memory> = new Map(
  CHAPTERS.flatMap((g: Chapter): [string, Memory][] =>
    g.cells.map((c: Memory): [string, Memory] => [c.id, c]),
  ),
)
export const outcomes: Map<string, Outcome> = new Map(
  branches.map((o: Outcome): [string, Outcome] => [o.id, o]),
)
export const chapterKey = (id: string): string => id.split('_')[0]!
export const chapter = (key: string): Chapter => chapters.get(key)!
export const cell = (id: string): Memory => memories.get(id)!
export const variant = (key: string, origin: string = ''): Variant =>
  variants[key]!.find((v: Variant): boolean => v.origin === origin) ?? variants[key]![0]!
export const isStory = (key: string): boolean => [START, BETWEEN, FINALE].includes(key)
export const roots: Chapter[] = CHAPTERS.filter(
  (g: Chapter): boolean => !isStory(g.key) && !variant(g.key).origin,
)
export const chapterTier = (key: string): Tier =>
  key === START ? 1 : isStory(key) ? 4 : variant(key).origin ? 3 : 2
export const ordered: Chapter[] = [...CHAPTERS].sort(
  (a: Chapter, b: Chapter): number => chapterTier(a.key) - chapterTier(b.key),
)
export const atTier = (key: string, level: Tier): boolean => chapterTier(key) <= level
const awardTiers: Record<string, Tier> = {
  ACH_GOOD2: 4,
  ACH_SPECTRE_EXORCIST: 3,
  ACH_TOWER_SLAY: 3,
  ACH_NIGHT_MONOLITH: 3,
}
const RAZOR_III: number = 6
export const awardTier = (a: Achievement): Tier =>
  awardTiers[a.id] ?? (a.key === 'razor' ? 3 : chapterTier(a.key))
export const visibleAward = (a: Achievement, level: Tier): boolean => awardTier(a) <= level
export const blankProgress = (): Progress => ({ images: [], badges: [], vessels: [] })
export const progressKinds: Checklist[] = ['images', 'badges', 'vessels']
export const totals: Record<Checklist, number> = {
  images: memories.size,
  badges: awards.length,
  vessels: states.length,
}
export const asPair = (value: Pair, lang: Language): string => value[lang === 'zh' ? 0 : 1]
export const reverse = (lang: Language): Language => (lang === 'zh' ? 'en' : 'zh')
export const scriptPath = (name: string): string =>
  (sources as Record<string, string>)[name] ?? name + '.rpy'
export function entrySteps(key: string, origin: string = '', id: string = ''): Step[] {
  const memory: string = achievements.get(id)?.cell || id
  const special: Approach | undefined = approaches.find((a: Approach): boolean => a.cells.includes(memory))
  return special?.steps ?? variant(key, origin).steps
}
// 进入后续章节时，桌边及地下室里的决定由具体目标给出。
function toCabin(key: string, next?: Step): Step[] {
  const section: Variant = variant(key)
  const arrive: Step = {
    id: key + '-cabin-arrival',
    scene: key,
    title: walkLabels.cabinArrival,
    anchor: chapter(key).anchor,
    text: next?.title
      ? [
          walkLabels.cabinNext[0].replace('{step}', next.title[0]),
          walkLabels.cabinNext[1].replace('{step}', next.title[1]),
        ]
      : walkLabels.cabinGoal,
    saveBefore: next?.saveBefore ? undefined : walkLabels.beforeBlade,
  }
  return [...section.steps.slice(0, -1), arrive]
}
const goalCutoffs: Map<string, string> = new Map(
  pathRules.goals.flatMap(({ ids, stopBefore }): [string, string][] =>
    stopBefore ? ids.map((id: string): [string, string] => [id, stopBefore]) : [],
  ),
)

export function detailSteps(key: string, origin: string = '', id: string = '', selected?: string): Step[] {
  const part: Variant = variant(key, origin)
  const action: MapAction | undefined = actionFor(id, part.origin, selected)
  if (part.cabinGoals?.includes(id)) return toCabin(key)
  const steps: Step[] = action?.entryStep
    ? approaches.find((path: Approach): boolean => path.steps[0]?.id === action.entryStep)!.steps
    : part.forestGoals?.includes(id)
      ? part.steps.slice(0, -1)
      : entrySteps(key, origin, id)
  const route: Step[] = part.origin ? [...toCabin(part.origin, steps[0]), ...steps] : steps
  if (action?.fromEntry || action?.mode === 'replay') {
    const enter: number = route.findIndex((step: Step): boolean => step.scene === key)
    if (enter >= 0) return route.slice(0, enter)
  }
  const stop: string | undefined = goalCutoffs.get(id)
  const end: number = stop ? route.findIndex((step: Step): boolean => step.id === stop) : -1
  return end < 0 ? route : route.slice(0, end)
}
const examples: Readonly<Record<string, readonly string[]>> = entryMenus
export function entryExample(key: string, origin: string, action: MapAction): readonly string[] {
  if (!action.fromEntry && action.mode !== 'replay') return []
  const entry: Step | undefined = detailSteps(key, origin, action.items[0]!, action.id).at(-1)
  return entry?.id ? (examples[entry.id] ?? []) : []
}
export function visibleMemory(mem: Memory, level: Tier): boolean {
  if (chapterKey(mem.id) === 'razor' && Number(mem.id.split('_')[1]) >= RAZOR_III && level < 3) return false
  return atTier(chapterKey(mem.id), level) && atTier(mem.target, level) && (!mem.replay || level === 4)
}
const earlySaves: Record<string, Pair> = {
  razor: [
    '在小屋拿刀前存档，两种选择会改变后续章节。',
    'Save before taking the blade. Both choices lead to different later chapters.',
  ],
  stranger: ['在选择三道楼梯前存档。', 'Save before choosing one of the three stairs.'],
  beast: [
    '在林中和第一次躲避前各存档，分别尝试反击和躲避。',
    'Save in the woods and again before the first dodge. Try dodging and counterattacking separately.',
  ],
}
export const saveText = (key: string, origin: string, level: Tier): Pair => {
  const text: Pair | undefined = earlySaves[key]
  return text && level < (key === 'stranger' ? 4 : 3) ? text : variant(key, origin).save.text
}
export const chapterCover = (key: string, origin: string, level: Tier): string => {
  const group: Chapter = chapter(key)
  const entry: Variant = variant(key, origin)
  const hero: string = entry.cover ?? group.cover
  if (level === 4 && visibleMemory(cell(hero), level)) return hero
  return group.cells.find(
    (m: Memory): boolean => visibleMemory(m, level) && (!m.origin || m.origin === entry.origin),
  )!.id
}
