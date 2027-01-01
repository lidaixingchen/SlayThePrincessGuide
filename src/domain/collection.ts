import {
  awards,
  achievements,
  memories,
  chapters,
  START,
  FINALE,
  BETWEEN,
  chapterTier,
  visibleMemory,
  visibleAward,
  states,
} from './catalog.ts'
import type { Checklist, Progress, Memory, Achievement, Outcome, Tier } from './catalog.ts'
import {
  CRUEL_THRESHOLD,
  cruelReplyCondition,
  entryOptions,
  deliveryKnowledge,
  firstDeliveryComplete,
  full,
  emptyKey,
  rewardOpportunity,
  runCount,
} from './planner.ts'
import type { DeliveryKnowledge, Run, RunCondition, EntryAvailability } from './planner.ts'
import { requiredReturns } from './return-rewards.ts'

export type GalleryEvidence = 'open' | 'closed' | 'unknown'
export interface GallerySummary {
  menu: GalleryEvidence
  groups: Record<string, GalleryEvidence>
  cells: Record<string, GalleryEvidence>
}

const GALLERY_MENU: string = 'gallery_unlocked'
const GALLERY_GROUP_SUFFIX: string = '_flag'
const GALLERY_CELL_PREFIX: string = 'gallery_'

export function galleryEvidence(data: Map<unknown, unknown>, complete: boolean): GallerySummary {
  const status = (key: string): GalleryEvidence => {
    if (!data.has(key)) return complete ? 'closed' : 'unknown'
    const value: unknown = data.get(key)
    if (value === true) return 'open'
    if (value === false) return 'closed'
    return 'unknown'
  }
  return {
    menu: status(GALLERY_MENU),
    groups: Object.fromEntries(
      Array.from(chapters.keys(), (key: string): [string, GalleryEvidence] => [
        key,
        status(key + GALLERY_GROUP_SUFFIX),
      ]),
    ),
    cells: Object.fromEntries(
      Array.from(memories.keys(), (id: string): [string, GalleryEvidence] => [
        id,
        status(GALLERY_CELL_PREFIX + id),
      ]),
    ),
  }
}

export function galleryVerified(summary: GallerySummary | undefined): boolean {
  return (
    !!summary &&
    Array.from(chapters.keys()).every((key: string): boolean => summary.groups[key] === 'open') &&
    Array.from(memories.keys()).every((id: string): boolean => summary.cells[id] === 'open')
  )
}

export function hasGalleryEvidence(data: Map<unknown, unknown>): boolean {
  return (
    data.has(GALLERY_MENU) ||
    Array.from(chapters.keys()).some((key: string): boolean => data.has(key + GALLERY_GROUP_SUFFIX)) ||
    Array.from(memories.keys()).some((id: string): boolean => data.has(GALLERY_CELL_PREFIX + id))
  )
}
export interface CollectionRow {
  ids: string[]
  changed: Record<string, number>
  revision: number
  cleared: number
  gallery?: GallerySummary
}
export const emptyCollection = (): CollectionRow => ({ ids: [], changed: {}, revision: 0, cleared: 0 })

export function changeCollection(row: CollectionRow, id: string, checked: boolean): CollectionRow {
  if (row.ids.includes(id) === checked) return row
  const revision: number = row.revision + 1
  return {
    ...row,
    ids: checked ? [...row.ids, id] : row.ids.filter((entry: string): boolean => entry !== id),
    changed: { ...row.changed, [id]: revision },
    revision,
  }
}

export function clearCollection(row: CollectionRow): CollectionRow {
  return { ...emptyCollection(), revision: row.revision + 1, cleared: row.cleared + 1 }
}

export function restoreCollection(row: CollectionRow, original: CollectionRow): CollectionRow {
  const revision: number = row.revision + 1
  return {
    ...original,
    changed: Object.fromEntries(original.ids.map((id: string): [string, number] => [id, revision])),
    revision,
    cleared: row.cleared + 1,
  }
}

export function visibleCollection(kind: Checklist, id: string, level: Tier): boolean {
  if (kind === 'images') {
    const memory: Memory | undefined = memories.get(id)
    return !!memory && visibleMemory(memory, level)
  }
  if (kind === 'badges') {
    const award: Achievement | undefined = achievements.get(id)
    return !!award && visibleAward(award, level)
  }
  return states.some((state: Outcome): boolean => state.state === id && chapterTier(state.key) <= level)
}

export type Stage = 'thisRun' | 'unknown' | 'later' | 'atFinale'
export interface GroupGoal {
  kind: 'memory' | 'achievement'
  id: string
}
export interface GoalRunCondition {
  kind: 'emptyReturns' | 'cruelAtLeast' | 'cruelBelow' | 'beforeFirstDelivery' | 'afterFirstDelivery'
  state: RunCondition
  count: number | null
  minimum?: number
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

export function targetRunCondition(
  run: Run,
  goal: GroupGoal,
  level: Tier = FULL_STORY,
): GoalRunCondition | undefined {
  const memory: boolean = goal.kind === 'memory' && goal.id === achievements.get(GOOD_ENDING)?.cell
  if (memory || (goal.kind === 'achievement' && (goal.id === GOOD_ENDING || goal.id === NARRATOR_REWARD))) {
    const knowledge: DeliveryKnowledge = deliveryKnowledge(run)
    const delivered: boolean | undefined = firstDeliveryComplete(knowledge)
    const before: boolean = memory
      ? delivered !== true || !visibleAward(achievements.get(NARRATOR_REWARD)!, level)
      : goal.id === GOOD_ENDING
    return {
      kind: before ? 'beforeFirstDelivery' : 'afterFirstDelivery',
      state: delivered === undefined ? 'unknown' : delivered === before ? 'conflict' : 'met',
      count: knowledge.deliveries ?? null,
      minimum: knowledge.deliveryMinimum,
      required: 1,
    }
  }
  const required: number = requiredReturns(goal.id)
  if (required) {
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
    const condition: GoalRunCondition | undefined = targetRunCondition(run, item, level)
    let stage: Stage = goalStage(key, finale, run, entry)
    if (condition?.kind === 'beforeFirstDelivery' || condition?.kind === 'afterFirstDelivery') {
      const reward: RunCondition = rewardOpportunity(run)
      if (reward === 'conflict') stage = 'later'
      else if (reward === 'unknown') stage = 'unknown'
      if (condition.state === 'unknown' && stage === 'thisRun') stage = 'unknown'
      if (condition.state === 'conflict' && stage !== 'later')
        stage = condition.kind === 'beforeFirstDelivery' ? 'later' : 'atFinale'
    }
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
      add(a.key, a.origin, false, {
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
