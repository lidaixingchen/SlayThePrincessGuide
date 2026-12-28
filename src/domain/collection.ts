import { awards, memories, variants, START, FINALE, BETWEEN, chapterTier } from './catalog.ts'
import type { Progress, Variant, Memory, Achievement } from './catalog.ts'
import { canUse, full, emptyKey } from './planner.ts'
import type { Run } from './planner.ts'

export type Stage = 'thisRun' | 'later' | 'atFinale'
export interface GroupGoal {
  kind: 'memory' | 'achievement'
  id: string
}
export interface ChecklistGroup {
  key: string
  origin: string
  stage: Stage
  items: GroupGoal[]
}
export const stages: Stage[] = ['thisRun', 'later', 'atFinale']

function resolveGoal(key: string, via: string, finale: boolean, run: Run): ChecklistGroup {
  const origins: string[] = via ? [via] : variants[key]!.map((v: Variant): string => v.origin || key)
  const reachable: string | undefined = origins.find((o: string): boolean => canUse(run, o, key) === 'open')
  const origin: string = reachable ?? origins[0]!
  let stage: Stage = 'later'
  if (finale || key === FINALE || key === BETWEEN) stage = 'atFinale'
  else if (reachable || (key === START && !full(run) && !emptyKey(run) && !run.active)) stage = 'thisRun'
  return { key, origin: origin === key ? '' : origin, stage, items: [] }
}
// 第一章的转场记忆归到它实际通向的路线。共享入口只安排一次，锁定时保留原本的来源。
export function planCollection(progress: Progress, run: Run): ChecklistGroup[] {
  const groups: Map<string, ChecklistGroup> = new Map()
  const add = (fresh: ChecklistGroup, item: GroupGoal): void => {
    const id: string = [fresh.stage, fresh.key, fresh.origin].join('/')
    const group: ChecklistGroup = groups.get(id) ?? fresh
    group.items.push(item)
    groups.set(id, group)
  }
  memories.forEach((m: Memory): void => {
    if (!progress.images.includes(m.id))
      add(resolveGoal(m.target, m.origin, m.replay, run), { kind: 'memory', id: m.id })
  })
  awards.forEach((a: Achievement): void => {
    if (!progress.badges.includes(a.id))
      add(resolveGoal(a.key, a.origin, a.id === 'ACH_GOOD2' && !run.slots.length, run), {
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
