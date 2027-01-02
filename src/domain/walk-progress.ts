import { variant } from './catalog.ts'
import { actionFor } from './map-actions.ts'
import type { Step, Variant } from './catalog.ts'
import type { WalkActionRecord, WalkConditions, WalkMenuStart } from './walk-actions.ts'
import type { Target } from '../state.ts'
import type { RouteAnchor } from './route-session.ts'
import type { MapConditions } from './map-path.ts'
import { validRouteFacts } from './route-facts.ts'

export interface WalkSource {
  key: string
  origin: string
}
export interface WalkContext extends WalkSource {
  track: Target | null
  direction?: string
  branch?: string
}
export interface WalkProgress {
  index: number
  complete: number[]
  finished: boolean
}
export interface WalkStart {
  stepId: string
  kind: 'route' | 'manual' | 'script'
  at?: RouteAnchor
  facts?: MapConditions
  anchor?: WalkMenuStart
}
export interface WalkNote {
  revision: number
  start: WalkStart
  cursor: string | null
  history: WalkActionRecord[]
}
export type WalkNotes = Record<string, WalkNote>

export function walkContextKey({ key, origin, track, direction, branch }: WalkContext): string {
  const fields: (string | undefined)[] = [key, origin, track?.kind, track?.id]
  const action: string | undefined = track
    ? track.action && actionFor(track.id, origin)?.id !== track.action
      ? track.action
      : undefined
    : direction
  if (action || branch) fields.push(action)
  if (branch) fields.push(branch)
  return JSON.stringify(fields)
}

export function walkSource(context: WalkContext, index: number): WalkSource {
  const { key, origin }: WalkSource = context
  if (origin && !context.direction) {
    const parent: Variant = variant(origin)
    if (index < parent.steps.length) return { key: origin, origin: parent.origin }
  }
  return { key, origin }
}

function isId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
}

function validConditions(value: WalkConditions | undefined): boolean {
  return (
    !!value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.keys(value).every((key: string): boolean => ['blade', 'hospitality', 'voice'].includes(key)) &&
    (value.blade === undefined || value.blade === 'armed' || value.blade === 'unarmed') &&
    (value.hospitality === undefined || value.hospitality === 'ate' || value.hospitality === 'refused') &&
    (value.voice === undefined || value.voice === 'opportunist' || value.voice === 'skeptic')
  )
}

export function parseWalkNotes(value: unknown): WalkNotes {
  if (!value || Array.isArray(value) || typeof value !== 'object') throw new Error('steps')
  const notes: WalkNotes = value as WalkNotes
  for (const note of Object.values(notes)) {
    if (
      !note ||
      !Number.isSafeInteger(note.revision) ||
      note.revision < 0 ||
      !isId(note.start?.stepId) ||
      Object.keys(note.start).some(
        (key: string): boolean => !['kind', 'stepId', 'at', 'facts', 'anchor'].includes(key),
      ) ||
      (note.start.facts !== undefined && (!!note.start.at || !validRouteFacts(note.start.facts))) ||
      !['route', 'manual', 'script'].includes(note.start.kind) ||
      (note.start.kind === 'script' && !note.start.at) ||
      (note.start.anchor !== undefined &&
        (note.start.kind !== 'manual' ||
          !isId(note.start.anchor?.menu) ||
          (note.start.anchor.option !== undefined && !isId(note.start.anchor.option)) ||
          !validConditions(note.start.anchor.conditions))) ||
      (note.cursor !== null && !isId(note.cursor)) ||
      !Array.isArray(note.history)
    ) {
      throw new Error('steps')
    }
    let cursor: string | null = note.start.stepId
    for (const [index, action] of note.history.entries()) {
      if (
        !action ||
        action.stepId !== cursor ||
        !isId(action.scene) ||
        typeof action.origin !== 'string' ||
        !isId(action.menu) ||
        !isId(action.option) ||
        action.occurrence !== index ||
        (action.nextStepId !== null && !isId(action.nextStepId)) ||
        Object.keys(action).some(
          (key: string): boolean =>
            ![
              'stepId',
              'scene',
              'origin',
              'menu',
              'option',
              'occurrence',
              'transition',
              'observed',
              'nextStepId',
              'before',
              'after',
            ].includes(key),
        ) ||
        (action.observed !== undefined && !isId(action.observed)) ||
        !validConditions(action.before) ||
        !validConditions(action.after)
      ) {
        throw new Error('steps', { cause: index })
      }
      cursor = action.nextStepId
    }
    if (cursor !== note.cursor) throw new Error('steps', { cause: note.history.length })
  }
  return notes
}

export function previousWalkNote(note: WalkNote): WalkNote {
  const recent: WalkActionRecord | undefined = note.history.at(-1)
  if (!recent) return note
  const history: WalkActionRecord[] = note.history.slice(0, -1)
  return { ...note, cursor: history.length ? recent.stepId : note.start.stepId, history }
}

export function readWalkProgress(note: WalkNote | undefined, steps: readonly Step[]): WalkProgress {
  const current: string | undefined = note?.cursor ?? note?.history.at(-1)?.stepId
  const index: number = steps.findIndex((step: Step): boolean => !!current && step.id === current)
  const complete: number[] = steps.flatMap((step: Step, position: number): number[] =>
    note?.history.some(
      (action: WalkActionRecord): boolean => action.stepId === step.id && action.nextStepId !== step.id,
    )
      ? [position]
      : [],
  )
  return { index: Math.max(index, 0), complete, finished: note?.cursor === null }
}

export function startWalkAt(
  note: WalkNote | undefined,
  steps: readonly Step[],
  index: number,
  anchor?: WalkMenuStart,
): WalkNote | undefined {
  const stepId: string | undefined = steps[index]?.id
  if (!stepId || (!anchor && note?.cursor === stepId)) return note
  return {
    revision: note?.revision ?? 0,
    start: { stepId, kind: 'manual', ...(anchor && { anchor }) },
    cursor: stepId,
    history: [],
  }
}

export function mergeWalkNotes(local: WalkNotes, fresh: WalkNotes): WalkNotes {
  // 同一路线的历史按连续记录保存，不能拼接不同走法或重放位置。
  return { ...fresh, ...local }
}
