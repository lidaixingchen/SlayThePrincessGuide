import { variant } from './catalog.ts'
import { actionFor } from './map-actions.ts'
import type { Step, Variant } from './catalog.ts'
import type { Target } from '../state.ts'

export interface WalkSource {
  key: string
  origin: string
}
export interface WalkContext extends WalkSource {
  track: Target | null
}
export interface WalkProgress {
  index: number
  complete: number[]
}
export type WalkCommand = { type: 'go' | 'check' | 'finish' | 'reopen'; index: number }

export interface WalkNote {
  stepId: string | null
  complete: string[]
}

export type WalkNotes = Record<string, WalkNote>

export function walkContextKey({ key, origin, track }: WalkContext): string {
  const fields: (string | undefined)[] = [key, origin, track?.kind, track?.id]
  if (track?.action && actionFor(track.id, origin)?.id !== track.action) fields.push(track.action)
  return JSON.stringify(fields)
}

export function walkSource(context: WalkContext, index: number): WalkSource {
  const { key, origin }: WalkSource = context
  if (origin) {
    const parent: Variant = variant(origin)
    if (index < parent.steps.length) return { key: origin, origin: parent.origin }
  }
  return { key, origin }
}

function isStepId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
}

export function parseWalkNotes(value: unknown): WalkNotes {
  if (!value || Array.isArray(value) || typeof value !== 'object') throw new Error('steps')
  const notes: WalkNotes = value as WalkNotes
  for (const note of Object.values(notes)) {
    if (
      !note ||
      (note.stepId !== null && !isStepId(note.stepId)) ||
      !Array.isArray(note.complete) ||
      !note.complete.every(isStepId)
    )
      throw new Error('steps')
  }
  return notes
}

export function readWalkProgress(note: WalkNote | undefined, steps: readonly Step[]): WalkProgress {
  const index: number = note?.stepId ? steps.findIndex((step: Step): boolean => step.id === note.stepId) : 0
  const complete: number[] = []
  steps.forEach((step: Step, index: number): void => {
    if (step.id && note?.complete.includes(step.id)) complete.push(index)
  })
  return { index: Math.max(index, 0), complete }
}

export function mergeWalkNotes(local: WalkNotes, fresh: WalkNotes): WalkNotes {
  const merged: WalkNotes = { ...fresh, ...local }
  for (const [key, own] of Object.entries(local)) {
    const incoming: WalkNote | undefined = fresh[key]
    if (incoming)
      merged[key] = {
        stepId: own.stepId,
        complete: [...new Set([...own.complete, ...incoming.complete])].sort(),
      }
  }
  return merged
}

interface WalkImportChange {
  stepId?: string | null
  complete: string[]
}
export type WalkImportChanges = Record<string, WalkImportChange>

export function walkImportChanges(local: WalkNotes, imported: WalkNotes): WalkImportChanges {
  const changes: WalkImportChanges = {}
  for (const [key, incoming] of Object.entries(imported)) {
    const previous: WalkNote | undefined = local[key]
    changes[key] = {
      ...(previous ? {} : { stepId: incoming.stepId }),
      complete: incoming.complete.filter((id: string): boolean => !previous?.complete.includes(id)),
    }
  }
  return changes
}

// 每次变动都让出玩家接手的记录，即使后来又回到导入时的值。
export function trackWalkImportChanges(
  changes: WalkImportChanges,
  before: WalkNotes,
  after: WalkNotes,
): void {
  for (const [key, imported] of Object.entries(changes)) {
    const old: WalkNote | undefined = before[key]
    const live: WalkNote | undefined = after[key]
    if (old?.stepId === imported.stepId && old?.stepId !== live?.stepId) delete imported.stepId
    imported.complete = imported.complete.filter(
      (id: string): boolean => !old?.complete.includes(id) || !!live?.complete.includes(id),
    )
  }
}

export function undoWalkMerge(changes: WalkImportChanges, current: WalkNotes): WalkNotes {
  const restored: WalkNotes = { ...current }
  for (const [key, added] of Object.entries(changes)) {
    const live: WalkNote | undefined = current[key]
    if (!live) continue
    const remaining: string[] = live.complete.filter((id: string): boolean => !added.complete.includes(id))
    const resetPosition: boolean = added.stepId !== undefined && live.stepId === added.stepId
    if (resetPosition && !remaining.length) delete restored[key]
    else if (resetPosition || remaining.length !== live.complete.length)
      restored[key] = { stepId: resetPosition ? null : live.stepId, complete: remaining }
  }
  return restored
}

export function changeWalkProgress(
  note: WalkNote | undefined,
  steps: readonly Step[],
  { type, index }: WalkCommand,
): WalkNote | undefined {
  const id: string | undefined = steps[index]?.id
  if (!id) return note
  const position: string | null = note ? note.stepId : (steps[0]?.id ?? null)
  const complete: string[] = note?.complete ?? []
  if (type === 'go') return note?.stepId === id ? note : { stepId: id, complete }
  const done: boolean = complete.includes(id)
  if (type === 'reopen' || (type === 'check' && done))
    return done
      ? { stepId: position, complete: complete.filter((stepId: string): boolean => stepId !== id) }
      : note
  if (type === 'check') return { stepId: position, complete: [...complete, id].sort() }
  const next: Step | undefined = steps
    .slice(index + 1)
    .find((step: Step): boolean => !!step.id && !complete.includes(step.id))
  const nextId: string = next?.id ?? steps.at(-1)?.id ?? id
  if (done && note?.stepId === nextId) return note
  return { stepId: nextId, complete: done ? complete : [...complete, id].sort() }
}
