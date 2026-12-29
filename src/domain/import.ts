import {
  blankProgress,
  states,
  memories,
  achievements,
  outcomes,
  progressKinds,
  roots,
  chapters,
  branches,
} from './catalog.ts'
import type { Progress, Checklist, Outcome, Chapter } from './catalog.ts'
import { CAPACITY, LAST_EMPTY, projectState } from './planner.ts'
import type { Run, Slot, Flags, ActiveRoute } from './planner.ts'
import { inflate, isSlot, readFields, readLog } from './renpy.ts'
import { parseWalkNotes } from './walk-progress.ts'
import type { WalkNotes } from './walk-progress.ts'

export type ImportKind = 'backup' | 'persistent' | 'slot'
export interface Loaded {
  kind: ImportKind
  progress: Progress
  run?: Run
  steps?: WalkNotes
}
const EDITION: string = 'slay-the-princess/reading-notes'
const JSON_START: number = '{'.charCodeAt(0)
const GALLERY: string = 'gallery_'
const unlocked = (id: string): boolean => memories.has(id)
const known = (id: string): boolean => states.some((o: Outcome): boolean => o.state === id)
const clean = (list: string[], predicate: (id: string) => boolean): string[] =>
  Array.from(new Set(list.filter(predicate)))
export function merge(old: Progress, fresh: Progress): Progress {
  const progress: Progress = blankProgress()
  progressKinds.forEach((k: Checklist): void => {
    progress[k] = Array.from(new Set([...old[k], ...fresh[k]]))
  })
  return progress
}
export function progressDifference(current: Progress, removed: Progress): Progress {
  const progress: Progress = blankProgress()
  for (const kind of progressKinds) {
    progress[kind] = current[kind].filter((id: string): boolean => !removed[kind].includes(id))
  }
  return progress
}
export const exportNotes = (progress: Progress, run: Run, steps: WalkNotes): string =>
  JSON.stringify({ edition: EDITION, progress, run, steps }, null, 2)
const validOrigin = (value: string): boolean => roots.some((g: Chapter): boolean => g.key === value)
const validCount = (value: number | null, maximum: number = Infinity): boolean =>
  value === null || (Number.isInteger(value) && value >= 0 && value <= maximum)
function restore(bytes: Uint8Array): Loaded {
  const obj: { edition: string; progress: Progress; run: Run; steps: unknown } = JSON.parse(
    new TextDecoder().decode(bytes),
  )
  if (obj.edition !== EDITION) throw new Error('format')
  const p: Progress = obj.progress
  const run: Run = obj.run
  if (
    (run.source !== 'unrecorded' && run.source !== 'started' && run.source !== 'imported') ||
    !Array.isArray(run.slots) ||
    !Array.isArray(run.knownEncounters) ||
    !Number.isInteger(run.unresolvedSlots) ||
    run.unresolvedSlots < 0 ||
    run.slots.length + run.unresolvedSlots > CAPACITY ||
    !validCount(run.empty, LAST_EMPTY) ||
    !validCount(run.cruel)
  )
    throw new Error('format')
  const slots: Slot[] = run.slots.map((slot: Slot): Slot => {
    const result: Outcome | undefined = outcomes.get(slot.id)
    if (!result) throw new Error('format')
    const restoredSlot: Slot = {
      id: result.id,
      origin: slot.origin,
      state: result.state,
      key: result.key,
      red: result.red && slot.red === true,
      certain: slot.certain === true,
    }
    if (slot.origin) {
      if (!result.origins.includes(slot.origin)) throw new Error('format')
    } else {
      const candidates: Set<string> = new Set(
        branches
          .filter((b: Outcome): boolean => b.state === result.state)
          .flatMap((b: Outcome): string[] => b.origins),
      )
      const possibleOrigins: string[] = clean(slot.possibleOrigins ?? [], (origin: string): boolean =>
        candidates.has(origin),
      )
      if (!possibleOrigins.length) throw new Error('format')
      restoredSlot.possibleOrigins = possibleOrigins
    }
    return restoredSlot
  })
  const restored: Run = {
    source: run.source,
    slots,
    unresolvedSlots: run.unresolvedSlots,
    empty: run.empty,
    cruel: run.cruel,
    away: clean(run.away, validOrigin),
    locks: clean(run.locks, (x: string): boolean => chapters.has(x)),
    knownEncounters: clean(run.knownEncounters, (x: string): boolean => chapters.has(x)),
  }
  if (run.active) {
    const { key, origin, state }: ActiveRoute = run.active
    const valid = (candidate: string): boolean =>
      branches.some(
        (b: Outcome): boolean =>
          b.key === key && b.origins.includes(candidate) && (!state || b.state === state),
      )
    restored.active = { key, origin, state }
    if (origin) {
      if (!valid(origin)) throw new Error('format')
    } else {
      const possibleOrigins: string[] = clean(run.active.possibleOrigins ?? [], valid)
      if (!possibleOrigins.length) throw new Error('format')
      restored.active.possibleOrigins = possibleOrigins
    }
  }
  if (
    restored.source === 'unrecorded' &&
    (restored.slots.length ||
      restored.unresolvedSlots ||
      restored.away.length ||
      restored.locks.length ||
      restored.knownEncounters.length ||
      restored.active ||
      restored.empty !== null ||
      restored.cruel !== null)
  )
    throw new Error('format')
  return {
    kind: 'backup',
    steps: parseWalkNotes(obj.steps),
    progress: {
      images: clean(p.images, unlocked),
      badges: clean(p.badges, (id: string): boolean => achievements.has(id)),
      vessels: clean(p.vessels, known),
    },
    run: restored,
  }
}

function readPersistent(data: Map<unknown, unknown>): Loaded {
  const progress: Progress = blankProgress()
  let recognized: boolean = false
  data.forEach((value: unknown, key: unknown): void => {
    if (typeof key !== 'string' || !key.startsWith(GALLERY)) return
    const id: string = key.slice(GALLERY.length)
    if (unlocked(id)) {
      recognized = true
      if (value === true) progress.images.push(id)
    }
  })
  const ids: unknown = data.get('_achievements')
  if (Array.isArray(ids)) progress.badges = clean(ids, (name: string): boolean => achievements.has(name))
  if (!recognized && !progress.badges.length) throw new Error('format')
  // 某些交付成就覆盖多个形态，单凭成就无法确定具体交付值。
  progress.vessels = states
    .filter(
      (s: Outcome): boolean =>
        progress.badges.includes(s.achievement) &&
        states.filter((b: Outcome): boolean => s.achievement === b.achievement).length === 1,
    )
    .map((v: Outcome): string => v.state)
  return { kind: 'persistent', progress }
}

export async function readFileData(input: Uint8Array): Promise<Loaded> {
  if (input[0] === JSON_START) return restore(input)
  if (!isSlot(input)) return readPersistent(readFields(await inflate(input, 'deflate')))
  const data: Map<unknown, unknown> = readFields(await readLog(input), true)
  if (!data.has('store.first_mound') || !data.has('store.loops_finished')) throw new Error('format')
  const flags: Flags = Object.create(null) as Flags
  data.forEach((v: unknown, k: unknown): void => {
    if (typeof k === 'string' && k.startsWith('store.')) flags[k.slice('store.'.length)] = v
  })
  const run: Run = projectState(flags)
  return {
    kind: 'slot',
    run,
    progress: { ...blankProgress(), vessels: run.slots.map((s: Slot): string => s.state) },
  }
}
