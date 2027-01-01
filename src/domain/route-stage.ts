import type { MapConditions, MapValue } from './map-path.ts'
import type { ActionFacts, FactConstraint } from './route-conditions.ts'
import { CAPACITY } from './planner.ts'
import script from '../data/route-stops.json' with { type: 'json' }

// 重开时清理只在本章使用的位置、动作和图上的声音。交付顺序与结局标记仍由脚本维护。
const chapterFields: ReadonlySet<string> = new Set([
  'prisonerPosition',
  'prisonerLocked',
  'cageAction',
  'cageCutRoute',
  'cageCutTwice',
  'cageCut3',
  'cageVoice',
  'denVoice',
  'needleVoice',
  'razorVoice',
  'thornVoice',
  'happyVoice',
  'wildVoice',
  'wraithVoice',
  'wraithExplored',
  'clarityWaited',
  'nightmare2WaitAttempt',
])
const defaults: MapConditions = script.defaults

export function restartChapter(state: ActionFacts): ActionFacts {
  const facts: Partial<Record<string, MapValue>> = { ...state.facts }
  const assumptions: Partial<Record<string, MapValue>> = { ...state.assumptions }
  // 游戏保留已结束章节的局部变量，仍可逐项与存档核对。当前走法只读本章事实。
  const chapterHistory: Partial<Record<string, MapValue>> = { ...state.chapterHistory }
  for (const name of chapterFields) {
    const initial: MapValue | undefined = defaults[name]
    const value: MapValue | undefined = facts[name]
    if (initial === undefined) delete facts[name]
    else if (value !== undefined && value !== initial) {
      chapterHistory[name] = value
      facts[name] = initial
    }
    delete assumptions[name]
  }
  const constraints: FactConstraint[] | undefined = state.constraints?.filter(
    (item: FactConstraint): boolean => !chapterFields.has(item.name),
  )
  return { facts, assumptions, constraints, chapterHistory, preview: state.preview }
}

export function fightConditions(facts: MapConditions): MapConditions {
  const { firstMound, fightRound, fightViolence }: MapConditions = facts
  const limit: number | undefined =
    firstMound === undefined ? undefined : firstMound === 'stranger' ? CAPACITY - 1 : CAPACITY
  function threshold(value: MapValue | undefined, exact: boolean): boolean | undefined {
    if (typeof value !== 'number') return
    if (value < CAPACITY - 1) return false
    if (value >= CAPACITY) return !exact || value === CAPACITY
    if (limit !== undefined) return value === limit
  }
  return { fightComplete: threshold(fightRound, false), fightWon: threshold(fightViolence, true) }
}
