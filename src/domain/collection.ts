import {
  awards,
  achievements,
  memories,
  START,
  FINALE,
  BETWEEN,
  chapterTier,
  visibleMemory,
  visibleAward,
} from './catalog.ts'
import type { Progress, Memory, Achievement, Tier } from './catalog.ts'
import {
  CRUEL_THRESHOLD,
  LAST_EMPTY,
  cruelReplyCondition,
  entryOptions,
  deliveryCount,
  full,
  emptyKey,
  runCount,
  runStatus,
} from './planner.ts'
import type { Run, RunCondition, EntryAvailability } from './planner.ts'

export type Stage = 'thisRun' | 'unknown' | 'later' | 'atFinale'
export interface GroupGoal {
  kind: 'memory' | 'achievement'
  id: string
}
export interface GoalRunCondition {
  kind: 'emptyReturns' | 'cruelAtLeast' | 'cruelBelow' | 'beforeFirstDelivery' | 'afterFirstDelivery'
  state: RunCondition
  count: number | null
  required: number
}
export interface ChecklistGoal extends GroupGoal {
  entries: EntryAvailability[]
  condition?: GoalRunCondition
}
export interface ChecklistGroup {
  key: string
  origin: string
  stage: Stage
  items: ChecklistGoal[]
}
export const stages: Stage[] = ['thisRun', 'unknown', 'later', 'atFinale']
const FULL_STORY: Tier = 4
const GOOD_ENDING: string = 'ACH_GOOD'
const NARRATOR_REWARD: string = 'ACH_GOOD2'
const OBLIVION_ENDING: string = 'ACH_END_VOID'
const VOID_ACHIEVEMENTS: readonly string[] = [
  'ACH_VOID1',
  'ACH_VOID2',
  'ACH_VOID3',
  'ACH_VOID4',
  'ACH_VOID5',
  OBLIVION_ENDING,
]

export function targetRunCondition(run: Run, goal: GroupGoal): GoalRunCondition | undefined {
  const before: boolean =
    goal.kind === 'achievement' ? goal.id === GOOD_ENDING : goal.id === achievements.get(GOOD_ENDING)?.cell
  if (before || (goal.kind === 'achievement' && goal.id === NARRATOR_REWARD)) {
    const delivered: number = deliveryCount(run)
    const count: number | null = delivered || runStatus(run) === 'started' ? delivered : null
    return {
      kind: before ? 'beforeFirstDelivery' : 'afterFirstDelivery',
      state: count === null ? 'unknown' : (count === 0) === before ? 'met' : 'conflict',
      count,
      required: 1,
    }
  }
  const emptyMemory: boolean = goal.kind === 'memory' && goal.id === achievements.get(OBLIVION_ENDING)?.cell
  const required: number = emptyMemory ? LAST_EMPTY : VOID_ACHIEVEMENTS.indexOf(goal.id) + 1
  if (required && required <= LAST_EMPTY) {
    const count: number | null = runCount(run, 'empty')
    return {
      kind: 'emptyReturns',
      count,
      required,
      state: count === null ? 'unknown' : count >= required ? 'met' : 'conflict',
    }
  }
  if (goal.kind === 'achievement' && (goal.id === 'ACH_END_SLAY' || goal.id === 'ACH_END_SLAY_ALT')) {
    const atLeast: boolean = goal.id === 'ACH_END_SLAY_ALT'
    return {
      kind: atLeast ? 'cruelAtLeast' : 'cruelBelow',
      state: cruelReplyCondition(run, atLeast),
      count: runCount(run, 'cruel'),
      required: CRUEL_THRESHOLD,
    }
  }
}

function goalStage(key: string, finale: boolean, run: Run, entry?: EntryAvailability): Stage {
  if (finale || key === FINALE || key === BETWEEN) return 'atFinale'
  if (entry) return entry.state === 'blocked' ? 'later' : entry.state === 'open' ? 'thisRun' : 'unknown'
  if (key === START && !full(run) && !emptyKey(run) && !run.active)
    return runCount(run, 'empty') === null ? 'unknown' : 'thisRun'
  return 'later'
}
// 第一章的转场记忆归到它实际通向的路线。共享入口只安排一次，锁定时保留原本的来源。
export function planCollection(progress: Progress, run: Run, level: Tier = FULL_STORY): ChecklistGroup[] {
  const groups: Map<string, ChecklistGroup> = new Map()
  const add = (key: string, via: string, finale: boolean, item: GroupGoal): void => {
    const entries: EntryAvailability[] =
      key === START || key === BETWEEN || key === FINALE ? [] : entryOptions(run, key, via)
    const entry: EntryAvailability | undefined =
      entries.find((value: EntryAvailability): boolean => value.state === 'open') ??
      entries.find((value: EntryAvailability): boolean => value.state === 'unknown') ??
      entries[0]
    const origin: string = entry && entry.origin !== key ? entry.origin : ''
    const condition: GoalRunCondition | undefined = targetRunCondition(run, item)
    const stage: Stage =
      condition?.kind === 'beforeFirstDelivery' && condition.state === 'conflict'
        ? 'later'
        : goalStage(key, finale, run, entry)
    const id: string = [stage, key, origin].join('/')
    const group: ChecklistGroup = groups.get(id) ?? { key, origin, stage, items: [] }
    group.items.push({ ...item, entries, condition })
    groups.set(id, group)
  }
  memories.forEach((m: Memory): void => {
    if (visibleMemory(m, level) && !progress.images.includes(m.id))
      add(m.target, m.origin, m.replay, { kind: 'memory', id: m.id })
  })
  awards.forEach((a: Achievement): void => {
    if (visibleAward(a, level) && !progress.badges.includes(a.id))
      add(a.key, a.origin, a.id === NARRATOR_REWARD && !deliveryCount(run), {
        kind: 'achievement',
        id: a.id,
      })
  })
  return [...groups.values()].sort(
    (a: ChecklistGroup, b: ChecklistGroup): number =>
      stages.indexOf(a.stage) - stages.indexOf(b.stage) ||
      chapterTier(a.key) - chapterTier(b.key) ||
      b.items.length - a.items.length,
  )
}
