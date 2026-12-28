import { variant } from './catalog.ts'
import type { Variant } from './catalog.ts'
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
export type WalkCommand = { type: 'go' | 'check'; index: number }

export function walkContextKey({ key, origin, track }: WalkContext): string {
  return JSON.stringify([key, origin, track?.kind, track?.id])
}

export function walkSource(context: WalkContext, index: number): WalkSource {
  const { key, origin }: WalkSource = context
  if (origin) {
    const parent: Variant = variant(origin)
    if (index < parent.steps.length) return { key: origin, origin: parent.origin }
  }
  return { key, origin }
}

export function emptyWalkProgress(): WalkProgress {
  return { index: 0, complete: [] }
}

function containsStep(index: number, total: number): boolean {
  return Number.isInteger(index) && index >= 0 && index < total
}

export type WalkNotes = Record<string, WalkProgress>

export function parseWalkNotes(value: WalkNotes): WalkNotes {
  if (!value || Array.isArray(value) || typeof value !== 'object') throw new Error('steps')
  for (const note of Object.values(value)) {
    if (
      !Number.isInteger(note.index) ||
      note.index < 0 ||
      !Array.isArray(note.complete) ||
      !note.complete.every((step: number): boolean => Number.isInteger(step) && step >= 0)
    )
      throw new Error('steps')
  }
  return value
}

export function readWalkProgress(note: WalkProgress | undefined, total: number): WalkProgress {
  if (!note || !total) return emptyWalkProgress()
  return {
    index: Math.min(note.index, total - 1),
    complete: [...new Set(note.complete.filter((index: number): boolean => containsStep(index, total)))],
  }
}

export function mergeWalkNotes(local: WalkNotes, fresh: WalkNotes): WalkNotes {
  const merged: WalkNotes = { ...fresh, ...local }
  for (const [key, own] of Object.entries(local)) {
    const incoming: WalkProgress | undefined = fresh[key]
    if (incoming)
      merged[key] = {
        index: own.index,
        complete: [...new Set([...own.complete, ...incoming.complete])].sort(
          (a: number, b: number): number => a - b,
        ),
      }
  }
  return merged
}

// 撤销仅移除导入带来的勾选，保留伴随窗口在此期间改变的位置和其他步骤。
export function undoWalkMerge(before: WalkNotes, imported: WalkNotes, current: WalkNotes): WalkNotes {
  const restored: WalkNotes = { ...current }
  for (const [key, added] of Object.entries(imported)) {
    const live: WalkProgress | undefined = current[key]
    if (!live) continue
    const previous: WalkProgress | undefined = before[key]
    const remaining: number[] = live.complete.filter(
      (index: number): boolean => !added.complete.includes(index) || !!previous?.complete.includes(index),
    )
    if (!previous && added.index === live.index && !remaining.length) delete restored[key]
    else restored[key] = { index: live.index, complete: remaining }
  }
  return restored
}

export function changeWalkProgress(
  progress: WalkProgress,
  total: number,
  { type, index }: WalkCommand,
): WalkProgress {
  if (!containsStep(index, total)) return progress
  if (type === 'go') return { ...progress, index }
  const complete: number[] = progress.complete.includes(index)
    ? progress.complete.filter((step: number): boolean => step !== index)
    : [...progress.complete, index].sort((a: number, b: number): number => a - b)
  return { ...progress, complete }
}
