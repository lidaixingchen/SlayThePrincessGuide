import {
  blankProgress,
  states,
  memories,
  achievements,
  outcomes,
  roots,
  chapters,
  branches,
  variants,
} from './catalog.ts'
import type { Progress, Outcome, Chapter, Variant } from './catalog.ts'
import { CAPACITY, LAST_EMPTY, knownPrincess, projectState } from './planner.ts'
import type { Run, Slot, Flags, ActiveRoute } from './planner.ts'
import { inflate, isSlot, readLog, readPersistentFields, readSlotFields } from './renpy.ts'
import { parseWalkNotes } from './walk-progress.ts'
import type { WalkNote, WalkNotes } from './walk-progress.ts'
import type { GalleryEvidence, GallerySummary } from './collection.ts'
import { galleryEvidence, hasGalleryEvidence } from './collection.ts'
import { isReturnChoice } from './return-guide.ts'
import { validateBackupWalk } from './walk-backup.ts'
import type { LoadWalkChoices } from './walk-backup.ts'
import type { ReturnHistory, ReturnNote, ReturnUndo, ReturnWalk } from './return-progress.ts'

export type ImportKind = 'backup' | 'persistent' | 'slot'
export interface Loaded {
  kind: ImportKind
  progress: Progress
  run?: Run
  steps?: WalkNotes
  gallery?: GallerySummary
}
const EDITION: string = 'slay-the-princess/progress-v2'
const JSON_START: number = '{'.charCodeAt(0)
const unlocked = (id: string): boolean => memories.has(id)
const known = (id: string): boolean => states.some((o: Outcome): boolean => o.state === id)
const clean = (list: string[], predicate: (id: string) => boolean): string[] =>
  Array.from(new Set(list.filter(predicate)))
export const exportNotes = (
  progress: Progress,
  run: Run,
  steps: WalkNotes,
  gallery?: GallerySummary,
): string => JSON.stringify({ edition: EDITION, progress, run, steps, gallery }, null, 2)
function evidence(value: unknown): GalleryEvidence {
  if (value !== 'open' && value !== 'closed' && value !== 'unknown') throw new Error('format')
  return value
}
function evidenceEntries(
  value: unknown,
  include: (key: string) => boolean,
): Record<string, GalleryEvidence> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('format')
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]: [string, unknown]): boolean => include(key))
      .map(([key, entry]: [string, unknown]): [string, GalleryEvidence] => [key, evidence(entry)]),
  )
}
function parseGallery(value: unknown): GallerySummary | undefined {
  if (value === undefined) return
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('format')
  const { menu, groups, cells }: GallerySummary = value as GallerySummary
  return {
    menu: evidence(menu),
    groups: evidenceEntries(groups, (key: string): boolean => chapters.has(key)),
    cells: evidenceEntries(cells, unlocked),
  }
}
function parseBackupSteps(value: unknown): WalkNotes {
  const notes: WalkNotes = parseWalkNotes(value)
  for (const key of Object.keys(notes)) {
    let fields: unknown
    try {
      fields = JSON.parse(key)
    } catch {
      throw new Error('steps')
    }
    if (!Array.isArray(fields)) throw new Error('steps')
    const [chapter, origin, kind, target, action, branch, ...extra]: unknown[] = fields
    if (
      typeof chapter !== 'string' ||
      !chapters.has(chapter) ||
      typeof origin !== 'string' ||
      (origin && !chapters.has(origin)) ||
      (kind !== null && kind !== 'memory' && kind !== 'achievement' && kind !== 'fact') ||
      (kind === null ? target !== null : typeof target !== 'string') ||
      (action !== undefined && action !== null && typeof action !== 'string') ||
      (branch !== undefined && typeof branch !== 'string') ||
      extra.length
    )
      throw new Error('steps')
  }
  return notes
}
const validOrigin = (value: string): boolean => roots.some((g: Chapter): boolean => g.key === value)
const validCount = (value: number | null, maximum: number = Infinity): boolean =>
  value === null || (Number.isInteger(value) && value >= 0 && value <= maximum)

function readActive(active: ActiveRoute): ActiveRoute {
  const { key, origin, state, entryPending, wraithExplored, clarityWaited }: ActiveRoute = active
  if (
    (entryPending !== undefined && (entryPending !== true || key !== origin || state !== '')) ||
    (wraithExplored !== undefined && (key !== 'wraith' || typeof wraithExplored !== 'boolean')) ||
    (clarityWaited !== undefined && (key !== 'clarity' || typeof clarityWaited !== 'boolean'))
  )
    throw new Error('format')
  const route: ActiveRoute = { key, origin, state }
  if (entryPending) route.entryPending = true
  if (wraithExplored !== undefined) route.wraithExplored = wraithExplored
  if (clarityWaited !== undefined) route.clarityWaited = clarityWaited
  const valid = (candidate: string): boolean =>
    branches.some(
      (b: Outcome): boolean =>
        b.key === key && b.origins.includes(candidate) && (!state || b.state === state),
    )
  if (origin) {
    if (!valid(origin)) throw new Error('format')
    return route
  }
  const possibleOrigins: string[] = clean(active.possibleOrigins ?? [], valid)
  if (!possibleOrigins.length) throw new Error('format')
  return { ...route, possibleOrigins }
}

function validReturnRoute(key: string, origin: string): boolean {
  return (
    validOrigin(origin) &&
    (variants[key]?.some((route: Variant): boolean => (route.origin || key) === origin) ?? false)
  )
}

function identifiers(value: unknown): value is string[] {
  return (
    Array.isArray(value) && value.every((entry: unknown): boolean => typeof entry === 'string' && !!entry)
  )
}

function readReturnWalk(walk: ReturnWalk): ReturnWalk {
  const { key, origin, choices }: ReturnWalk = walk
  if (!validReturnRoute(key, origin) || !identifiers(choices) || !choices.every(isReturnChoice))
    throw new Error('format')
  return { key, origin, choices }
}

function readReturnUndo(raw: ReturnUndo): ReturnUndo {
  const { locks, slots, delivered, cruel }: ReturnUndo = raw
  if (
    !identifiers(locks) ||
    !identifiers(slots) ||
    !Number.isInteger(delivered) ||
    delivered < 0 ||
    delivered > CAPACITY ||
    !validCount(cruel)
  )
    throw new Error('format')
  const undo: ReturnUndo = { locks, slots, delivered, cruel }
  if (raw.active) undo.active = readActive(raw.active)
  if (raw.walk) undo.walk = readReturnWalk(raw.walk)
  return undo
}

function readReturnHistory(run: Run, raw: ReturnHistory): ReturnHistory {
  const { reported, phase, repeats }: ReturnHistory = raw
  if (
    !validCount(reported, LAST_EMPTY) ||
    !Array.isArray(raw.pending) ||
    raw.pending.length > LAST_EMPTY ||
    (phase !== undefined &&
      (run.empty !== LAST_EMPTY ||
        (phase !== 'awaitingChoice' && phase !== 'dissolved' && phase !== 'completed'))) ||
    (repeats !== undefined && (!phase || !Number.isSafeInteger(repeats) || repeats < 1))
  )
    throw new Error('format')
  const pending: ReturnNote[] = raw.pending.map((note: ReturnNote): ReturnNote => {
    if (!note || !validReturnRoute(note.key, note.origin) || !run.away.includes(note.origin))
      throw new Error('format')
    const entry: ReturnNote = { key: note.key, origin: note.origin }
    if (note.undo) entry.undo = readReturnUndo(note.undo)
    return entry
  })
  const count: number | null =
    reported === null ? (pending.length === LAST_EMPTY ? LAST_EMPTY : null) : reported + pending.length
  if (
    run.empty !== count ||
    new Set(pending.map((note: ReturnNote): string => note.origin)).size !== pending.length
  )
    throw new Error('format')
  const history: ReturnHistory = { reported, pending }
  if (phase) history.phase = phase
  if (repeats !== undefined) history.repeats = repeats
  return history
}
export function restoreProgress(p: Progress): Progress {
  return {
    images: clean(p.images, unlocked),
    badges: clean(p.badges, (id: string): boolean => achievements.has(id)),
    vessels: clean(p.vessels, known),
  }
}

export function restoreRun(run: Run): Run {
  if (
    (run.source !== 'unrecorded' && run.source !== 'started' && run.source !== 'imported') ||
    !Array.isArray(run.slots) ||
    !Array.isArray(run.knownEncounters) ||
    !Number.isInteger(run.unresolvedSlots) ||
    run.unresolvedSlots < 0 ||
    run.slots.length + run.unresolvedSlots > CAPACITY ||
    (run.deliveryCountComplete !== undefined && run.deliveryCountComplete !== true) ||
    (run.canAttemptFlee !== undefined && typeof run.canAttemptFlee !== 'boolean') ||
    (run.firstPrincess !== undefined && !knownPrincess(run.firstPrincess)) ||
    (run.finalOffer !== undefined && typeof run.finalOffer !== 'boolean') ||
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
    ...(run.deliveryCountComplete && { deliveryCountComplete: true }),
    ...(run.canAttemptFlee !== undefined && { canAttemptFlee: run.canAttemptFlee }),
    ...(run.firstPrincess !== undefined && { firstPrincess: run.firstPrincess }),
    ...(run.finalOffer !== undefined && { finalOffer: run.finalOffer }),
    empty: run.empty,
    cruel: run.cruel,
    away: clean(run.away, validOrigin),
    locks: clean(run.locks, (x: string): boolean => chapters.has(x)),
    knownEncounters: clean(run.knownEncounters, (x: string): boolean => chapters.has(x)),
  }
  if (run.deliveryLayout !== undefined) {
    const layout: (string | null)[] = run.deliveryLayout
    if (
      !Array.isArray(layout) ||
      layout.length > CAPACITY ||
      layout.filter((key: string | null): boolean => key === null).length !== run.unresolvedSlots ||
      layout.some((key: string | null): boolean => key !== null && !chapters.has(key))
    )
      throw new Error('format')
    restored.deliveryLayout = layout
  }
  if (run.active) restored.active = readActive(run.active)
  if (run.returnWalk) restored.returnWalk = readReturnWalk(run.returnWalk)
  if (run.returnHistory) restored.returnHistory = readReturnHistory(restored, run.returnHistory)
  if (
    restored.source === 'unrecorded' &&
    (restored.slots.length ||
      restored.unresolvedSlots ||
      restored.deliveryCountComplete ||
      restored.deliveryLayout !== undefined ||
      restored.canAttemptFlee !== undefined ||
      restored.firstPrincess !== undefined ||
      restored.finalOffer !== undefined ||
      restored.away.length ||
      restored.locks.length ||
      restored.knownEncounters.length ||
      restored.active ||
      restored.returnWalk ||
      restored.returnHistory ||
      restored.empty !== null ||
      restored.cruel !== null)
  )
    throw new Error('format')
  return restored
}

function restore(bytes: Uint8Array): Loaded {
  const obj: { edition: string; progress: Progress; run: Run; steps: unknown; gallery?: unknown } =
    JSON.parse(new TextDecoder().decode(bytes))
  if (obj.edition !== EDITION) throw new Error('backup-format')
  return {
    kind: 'backup',
    run: restoreRun(obj.run),
    steps: parseBackupSteps(obj.steps),
    progress: restoreProgress(obj.progress),
    gallery: parseGallery(obj.gallery),
  }
}

function readPersistent(data: Map<unknown, unknown>, complete: boolean): Loaded {
  const progress: Progress = blankProgress()
  const gallery: GallerySummary | undefined = hasGalleryEvidence(data)
    ? galleryEvidence(data, complete)
    : undefined
  if (gallery)
    progress.images = Object.keys(gallery.cells).filter(
      (id: string): boolean => gallery.cells[id] === 'open',
    )
  const ids: unknown = data.get('_achievements')
  if (Array.isArray(ids)) progress.badges = clean(ids, (name: string): boolean => achievements.has(name))
  if (!gallery && !progress.badges.length) throw new Error('format')
  // 某些交付成就覆盖多个形态，单凭成就无法确定具体交付值。
  progress.vessels = states
    .filter(
      (s: Outcome): boolean =>
        progress.badges.includes(s.achievement) &&
        states.filter((b: Outcome): boolean => s.achievement === b.achievement).length === 1,
    )
    .map((v: Outcome): string => v.state)
  return { kind: 'persistent', progress, gallery }
}

export async function readFileData(input: Uint8Array, load?: LoadWalkChoices): Promise<Loaded> {
  if (input[0] === JSON_START) {
    const backup: Loaded = restore(input)
    const steps: WalkNotes = backup.steps ?? {}
    backup.steps = Object.fromEntries(
      await Promise.all(
        Object.entries(steps).map(
          async ([key, note]: [string, WalkNote]): Promise<[string, WalkNote]> => [
            key,
            await validateBackupWalk(key, note, load),
          ],
        ),
      ),
    )
    return backup
  }
  if (!isSlot(input)) {
    const { data, complete }: ReturnType<typeof readPersistentFields> = readPersistentFields(
      await inflate(input, 'deflate'),
    )
    return readPersistent(data, complete)
  }
  const data: Map<unknown, unknown> = readSlotFields(await readLog(input)).data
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
