import {
  canUse,
  deliveryCount,
  LAST_EMPTY,
  reserve,
  RETURN_LIMIT,
  runMapConditions,
  used,
} from './planner.ts'
import type { ActiveRoute, Run, Slot } from './planner.ts'
import { returnChoicesMatchActive, returnPrompt } from './return-guide.ts'
import { deliveriesAtLeast, leaveSites } from './leave.ts'
import type { LeaveSite } from './leave.ts'

export interface ReturnWalk {
  key: string
  origin: string
  choices: string[]
}
type ConfirmedPhase = 'awaitingChoice' | 'dissolved' | 'completed'
export type ReturnPhase = 'inProgress' | 'unknown' | ConfirmedPhase
export interface ReturnUndo {
  locks: string[]
  slots: string[]
  delivered: number
  cruel: number | null
  active?: ActiveRoute
  walk?: ReturnWalk
}
export interface ReturnNote {
  key: string
  origin: string
  undo?: ReturnUndo
}
export interface ReturnHistory {
  reported: number | null
  pending: ReturnNote[]
  phase?: ConfirmedPhase
  repeats?: number
}
export interface ReturnTally {
  reported: number | null
  pending: number
}
type Reconciliation = { status: 'ready'; run: Run } | { status: 'earlier' | 'mismatch' | 'unclear' }

const phases: readonly ConfirmedPhase[] = ['awaitingChoice', 'dissolved', 'completed']

const returnHistory = (run: Run): ReturnHistory => run.returnHistory ?? { reported: run.empty, pending: [] }

const carriedSlots = (run: Run): string[] =>
  run.slots.map((slot: Slot): string => [slot.id, slot.origin].join('/'))

function confirmedMinimum(note: ReturnNote): number {
  return leaveSites.find(({ chapter }: LeaveSite): boolean => chapter === note.key)?.minimumVessels ?? 0
}

export function returnTally(run: Run): ReturnTally {
  const history: ReturnHistory = returnHistory(run)
  return { reported: history.reported, pending: history.pending.length }
}

export function returnPhase(run: Run): ReturnPhase {
  if (run.empty !== LAST_EMPTY) return 'inProgress'
  return run.returnHistory?.phase ?? 'unknown'
}

function nextCount(reported: number | null, pending: number): number | null {
  return reported === null ? (pending >= LAST_EMPTY ? LAST_EMPTY : null) : reported + pending
}

export function recordReturn(run: Run, origin: string, key: string): Run {
  if (run.source === 'unrecorded' || run.canAttemptFlee === false) return run
  const site: LeaveSite | undefined = leaveSites.find(
    (candidate: LeaveSite): boolean =>
      candidate.chapter === key &&
      candidate.origins.some((from: string): boolean => (from || key) === origin),
  )
  if (!site) return run
  const walk: ReturnWalk | undefined = run.returnWalk
  if (walk && (walk.key !== key || walk.origin !== origin || !returnPrompt(run).canConfirm)) return run
  const minimum: number = site.minimumVessels ?? 0
  const inferred: boolean = !!walk && deliveriesAtLeast(runMapConditions(run), minimum) === undefined
  const confirmed: Run = inferred
    ? {
        ...run,
        unresolvedSlots: minimum,
        deliveryLayout: Array<null>(minimum).fill(null),
        deliveryCountComplete: minimum === RETURN_LIMIT - 1 ? true : undefined,
      }
    : run
  if (canUse(confirmed, origin, key, true) !== 'open') return run
  const history: ReturnHistory = returnHistory(run)
  const undo: ReturnUndo = {
    locks: run.locks,
    slots: carriedSlots(run),
    delivered: deliveryCount(run),
    cruel: run.cruel,
  }
  if (run.active) undo.active = run.active
  if (run.returnWalk) undo.walk = run.returnWalk
  const pending: ReturnNote[] = [...history.pending, { key, origin, undo }]
  const next: Run = reserve(confirmed, origin, key)
  next.empty = nextCount(history.reported, pending.length)
  next.returnHistory = { ...history, pending }
  if (next.empty === LAST_EMPTY) next.returnHistory.phase = 'awaitingChoice'
  delete next.returnWalk
  return next
}

export function canUndoReturn(run: Run): boolean {
  const note: ReturnNote | undefined = run.returnHistory?.pending.at(-1)
  const undo: ReturnUndo | undefined = note?.undo
  const phase: ReturnPhase = returnPhase(run)
  if (!note || !undo || run.active || run.returnWalk || run.away.at(-1) !== note.origin) return false
  if (phase === 'dissolved' || phase === 'completed' || run.returnHistory?.repeats) return false
  const locks: string[] = note.key === note.origin ? undo.locks : [...undo.locks, note.key]
  return (
    Math.max(undo.delivered, confirmedMinimum(note)) === deliveryCount(run) &&
    undo.cruel === run.cruel &&
    JSON.stringify(locks) === JSON.stringify(run.locks) &&
    JSON.stringify(undo.slots) === JSON.stringify(carriedSlots(run))
  )
}

export function undoReturn(run: Run): Run {
  const history: ReturnHistory = returnHistory(run)
  const undo: ReturnUndo | undefined = history.pending.at(-1)?.undo
  if (!undo || !canUndoReturn(run)) return run
  const pending: ReturnNote[] = history.pending.slice(0, -1)
  const next: Run = {
    ...run,
    empty: nextCount(history.reported, pending.length),
    away: run.away.slice(0, -1),
    locks: undo.locks,
  }
  if (pending.length) next.returnHistory = { reported: history.reported, pending }
  else delete next.returnHistory
  if (undo.delivered < deliveryCount(run)) {
    next.unresolvedSlots = undo.delivered
    delete next.deliveryCountComplete
    delete next.deliveryLayout
  }
  if (undo.active) next.active = undo.active
  if (undo.walk) next.returnWalk = undo.walk
  return next
}

function setPhase(run: Run, phase: ConfirmedPhase): Run {
  return { ...run, returnHistory: { ...returnHistory(run), phase } }
}

export function confirmVoidChoice(run: Run): Run {
  return returnPhase(run) === 'unknown' ? setPhase(run, 'awaitingChoice') : run
}

export function repeatVoidChoice(run: Run): Run {
  if (returnPhase(run) !== 'awaitingChoice') return run
  const history: ReturnHistory = returnHistory(run)
  return { ...run, returnHistory: { ...history, repeats: (history.repeats ?? 0) + 1 } }
}

export function selectDissolution(run: Run): Run {
  const phase: ReturnPhase = returnPhase(run)
  return phase === 'awaitingChoice' || phase === 'unknown' ? setPhase(run, 'dissolved') : run
}

export function completeVoidEnding(run: Run): Run {
  return returnPhase(run) === 'dissolved' ? setPhase(run, 'completed') : run
}

export function rewindReturnSave(incoming: Run): Run {
  const next: Run = { ...incoming }
  delete next.returnWalk
  if (incoming.returnHistory?.phase)
    next.returnHistory = { reported: incoming.empty, pending: [], phase: incoming.returnHistory.phase }
  else delete next.returnHistory
  return next
}

function deliveredOn(run: Run, origin: string, key: string): boolean {
  return run.slots.some((slot: Slot): boolean => slot.origin === origin || slot.key === key)
}

function entryEvidence(run: Run, key: string): boolean | undefined {
  if (used(run).includes(key)) return true
  if (run.knownEncounters.includes(key)) return false
  return undefined
}

function compatibleDeliveries(current: Run, incoming: Run): boolean {
  if (current.unresolvedSlots || incoming.unresolvedSlots) return true
  return current.slots.every((slot: Slot, index: number): boolean => {
    const found: Slot | undefined = incoming.slots[index]
    return (
      !!found &&
      slot.state === found.state &&
      (!slot.origin || !found.origin || slot.origin === found.origin)
    )
  })
}

function possibleOrigins(active: ActiveRoute): readonly string[] {
  return active.origin ? [active.origin] : (active.possibleOrigins ?? [])
}

function compatibleStage(current: boolean | undefined, incoming: boolean | undefined): boolean {
  return current === undefined || incoming === undefined || current === incoming
}

function sameChapterStage(current: ActiveRoute, incoming: ActiveRoute): boolean {
  return (
    current.key === incoming.key &&
    possibleOrigins(current).some((origin: string): boolean =>
      possibleOrigins(incoming).includes(origin),
    ) &&
    compatibleStage(current.wraithExplored, incoming.wraithExplored) &&
    compatibleStage(current.clarityWaited, incoming.clarityWaited)
  )
}

function continuesActive(run: Run, incoming: ActiveRoute): boolean {
  const current: ActiveRoute | undefined = run.active
  if (!current) return true
  // 交付次数不变时仍可进入后续章节，或在本章确定交付形态。
  if (current.key !== incoming.key)
    return !!incoming.origin && canUse(run, incoming.origin, incoming.key) === 'open'
  return (
    (!incoming.entryPending || !!current.entryPending) &&
    (!current.state || current.state === incoming.state) &&
    sameChapterStage(current, incoming)
  )
}

function laterPhase(
  first: ConfirmedPhase | undefined,
  second: ConfirmedPhase | undefined,
): ConfirmedPhase | undefined {
  return phases[Math.max(first ? phases.indexOf(first) : -1, second ? phases.indexOf(second) : -1)]
}

export function reconcileReturnSave(current: Run, incoming: Run): Reconciliation {
  if (current.source === 'unrecorded') return { status: 'ready', run: rewindReturnSave(incoming) }
  const history: ReturnHistory = returnHistory(current)
  const observed: number | null = incoming.empty
  const earlier: number | null = history.reported
  if (
    (observed !== null && earlier !== null && observed < earlier) ||
    deliveryCount(incoming) < deliveryCount(current)
  )
    return { status: 'earlier' }
  if (!compatibleDeliveries(current, incoming)) return { status: 'mismatch' }
  if (observed !== null && earlier === null && history.pending.length) return { status: 'unclear' }

  const advanced: number = observed !== null && earlier !== null ? observed - earlier : 0
  const reflected: ReturnNote[] = history.pending.slice(0, advanced)
  for (const note of reflected) {
    const evidence: (boolean | undefined)[] = [
      entryEvidence(incoming, note.origin),
      entryEvidence(incoming, note.key),
    ]
    if (
      evidence.includes(false) ||
      deliveredOn(incoming, note.origin, note.key) ||
      incoming.active?.origin === note.origin ||
      incoming.active?.key === note.key
    )
      return { status: 'mismatch' }
    if (evidence.includes(undefined)) return { status: 'unclear' }
  }
  const pending: ReturnNote[] = history.pending.slice(advanced)
  if (pending.some((note: ReturnNote): boolean => deliveredOn(incoming, note.origin, note.key)))
    return { status: 'mismatch' }
  const pendingRoutes: Set<string> = new Set(
    pending.flatMap((note: ReturnNote): string[] => [note.origin, note.key]),
  )
  if (
    used(current).some(
      (key: string): boolean => !pendingRoutes.has(key) && entryEvidence(incoming, key) === false,
    )
  )
    return { status: 'mismatch' }
  const savedActive: ActiveRoute | undefined = incoming.active
  if (
    savedActive &&
    pending.some((note: ReturnNote): boolean => {
      if (savedActive.key !== note.key)
        return (
          savedActive.origin === note.origin && (savedActive.key !== note.origin || !!savedActive.state)
        )
      const prior: ActiveRoute | undefined = note.undo?.active
      const walk: ReturnWalk | undefined = note.undo?.walk
      return (
        !possibleOrigins(savedActive).includes(note.origin) ||
        !!savedActive.state ||
        (prior?.key === note.key && !sameChapterStage(prior, savedActive)) ||
        (!!walk && !returnChoicesMatchActive(walk, savedActive))
      )
    })
  )
    return { status: 'mismatch' }
  const staleActive: boolean =
    !!savedActive &&
    (pendingRoutes.has(savedActive.key) || (!!savedActive.origin && pendingRoutes.has(savedActive.origin)))
  if (!advanced && pending.length && savedActive && !staleActive && !current.active)
    return { status: 'mismatch' }
  const continued: Run = {
    ...incoming,
    away: [...new Set([...current.away, ...incoming.away])],
    locks: [
      ...new Set([
        ...current.locks,
        ...incoming.locks.filter(
          (key: string): boolean => !current.away.includes(key) && !pendingRoutes.has(key),
        ),
      ]),
    ],
    knownEncounters: [...new Set([...current.knownEncounters, ...incoming.knownEncounters])],
    cruel: incoming.cruel ?? current.cruel,
    empty: nextCount(observed ?? earlier, pending.length),
  }
  if (staleActive) delete continued.active
  if (!advanced && deliveryCount(current) === deliveryCount(incoming)) {
    if (savedActive && !staleActive && !continuesActive(current, savedActive)) return { status: 'mismatch' }
    if (!continued.active && current.active) continued.active = current.active
    if (current.canAttemptFlee === false && continued.active?.key === current.active?.key)
      continued.canAttemptFlee = false
    const walk: ReturnWalk | undefined = current.returnWalk
    if (walk) {
      if (
        canUse(continued, walk.origin, walk.key) !== 'open' ||
        !returnChoicesMatchActive(walk, continued.active)
      )
        return { status: 'mismatch' }
      continued.returnWalk = walk
    }
  }
  const phase: ConfirmedPhase | undefined =
    continued.empty === LAST_EMPTY ? laterPhase(history.phase, incoming.returnHistory?.phase) : undefined
  if (pending.length || phase) {
    continued.returnHistory = { reported: observed ?? earlier, pending }
    if (phase) continued.returnHistory.phase = phase
    if (history.repeats && phase) continued.returnHistory.repeats = history.repeats
  } else delete continued.returnHistory
  return { status: 'ready', run: continued }
}
