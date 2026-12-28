import { reactive, shallowRef } from 'vue'
import type { ShallowRef } from 'vue'
import { atTier } from './domain/catalog.ts'
import type { Step } from './domain/catalog.ts'
import { moveToStep, prefs, showGroup, steps, targetVisible, trace, ui, view } from './state.ts'
import type { Target } from './state.ts'
import {
  changeWalkProgress,
  parseWalkNotes,
  readWalkProgress,
  walkContextKey,
} from './domain/walk-progress.ts'
import type { WalkCommand, WalkContext, WalkProgress, WalkNotes } from './domain/walk-progress.ts'

const WALK_STORAGE_KEY: string = 'princess-guide.walk'
function loadNotes(): WalkNotes {
  try {
    const raw: string | null = localStorage.getItem(WALK_STORAGE_KEY)
    return raw ? parseWalkNotes(JSON.parse(raw) as WalkNotes) : {}
  } catch {
    return {}
  }
}
export const walkNotes: ShallowRef<WalkNotes> = shallowRef(loadNotes())
const displayByRoute: Map<string, WalkDisplay> = reactive(new Map<string, WalkDisplay>())

export type WalkDisplay = 'all' | 'step'
export interface CompanionSession {
  context: WalkContext
  steps: Step[]
}
export const companionSession: ShallowRef<CompanionSession | null> = shallowRef(null)

export function captureWalkContext(): WalkContext {
  return { key: view.key, origin: view.origin, track: view.track ? { ...view.track } : null }
}

export function canSeeWalk(context: WalkContext): boolean {
  return atTier(context.key, prefs.level) && (!context.track || targetVisible(context.track))
}

export function getWalkProgress(context: WalkContext, total: number): WalkProgress {
  return readWalkProgress(walkNotes.value[walkContextKey(context)], total)
}

export function saveWalkNotes(data: WalkNotes): void {
  walkNotes.value = data
  try {
    localStorage.setItem(WALK_STORAGE_KEY, JSON.stringify(data))
  } catch {
    ui.error = true
  }
}

export function updateWalkProgress(context: WalkContext, total: number, command: WalkCommand): void {
  const updated: WalkProgress = changeWalkProgress(getWalkProgress(context, total), total, command)
  saveWalkNotes({ ...walkNotes.value, [walkContextKey(context)]: updated })
}

window.addEventListener('storage', (event: StorageEvent): void => {
  if (event.key === WALK_STORAGE_KEY) walkNotes.value = loadNotes()
})

export function getWalkDisplay(context: WalkContext, readingMode: string): WalkDisplay {
  const key: string = JSON.stringify([walkContextKey(context), readingMode])
  return displayByRoute.get(key) ?? (readingMode === 'full' ? 'all' : 'step')
}

export function setWalkDisplay(context: WalkContext, readingMode: string, display: WalkDisplay): void {
  displayByRoute.set(JSON.stringify([walkContextKey(context), readingMode]), display)
}

export function openCompanion(): void {
  companionSession.value = { context: captureWalkContext(), steps: steps.value }
}

export function returnToWalkGuide(context: WalkContext): void {
  if (!canSeeWalk(context)) return
  if (view.page === 'guide' && walkContextKey(captureWalkContext()) === walkContextKey(context)) return
  const track: Target | null = context.track
  if (track) trace({ ...track, origin: context.origin }, 'guide')
  else showGroup(context.key, 'guide', context.origin)
}

export function locateWalkStep(context: WalkContext, step: Step, index: number): void {
  if (!canSeeWalk(context)) return
  if (walkContextKey(captureWalkContext()) !== walkContextKey(context)) returnToWalkGuide(context)
  moveToStep(step, index)
}
