import { shallowReactive, shallowRef } from 'vue'
import type { ShallowRef } from 'vue'
import { atTier } from './domain/catalog.ts'
import type { Language, Step } from './domain/catalog.ts'
import { moveToStep, prefs, showGroup, stepsFor, targetVisible, trace, ui, view } from './state.ts'
import type { Target } from './state.ts'
import {
  changeWalkProgress,
  mergeWalkNotes,
  parseWalkNotes,
  readWalkProgress,
  trackWalkImportChanges,
  undoWalkMerge,
  walkContextKey,
  walkImportChanges,
} from './domain/walk-progress.ts'
import type {
  WalkCommand,
  WalkContext,
  WalkImportChanges,
  WalkProgress,
  WalkNote,
  WalkNotes,
} from './domain/walk-progress.ts'

const WALK_STORAGE_KEY: string = 'princess-guide.reading-notes'
const DISPLAY_STORAGE_PREFIX: string = 'princess-guide.walk-display.'
export const choiceLanguage: ShallowRef<Language | null> = shallowRef(null)
export function setChoiceLanguage(language: Language): void {
  choiceLanguage.value = language
}
let savedNotes: string | null = null
let walkImportUndo: WalkImportChanges | null = null

function decodeNotes(raw: string | null): WalkNotes {
  try {
    return raw ? parseWalkNotes(JSON.parse(raw)) : {}
  } catch {
    return {}
  }
}

function loadNotes(): WalkNotes {
  try {
    savedNotes = localStorage.getItem(WALK_STORAGE_KEY)
    return decodeNotes(savedNotes)
  } catch {
    return {}
  }
}

interface WalkUndo {
  before: WalkNote | undefined
  keepPosition: boolean
}

export const walkNotes: ShallowRef<WalkNotes> = shallowRef(loadNotes())
const undoByRoute: Map<string, WalkUndo> = shallowReactive(new Map<string, WalkUndo>())
const displayByMode: Map<string, WalkDisplay> = shallowReactive(new Map<string, WalkDisplay>())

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

export function getWalkProgress(context: WalkContext, steps: readonly Step[]): WalkProgress {
  return readWalkProgress(walkNotes.value[walkContextKey(context)], steps)
}

function sameWalkNote(a: WalkNote | undefined, b: WalkNote | undefined): boolean {
  if (!a || !b) return a === b
  return (
    a.stepId === b.stepId &&
    a.complete.length === b.complete.length &&
    a.complete.every((id: string, index: number): boolean => id === b.complete[index])
  )
}

function syncWalkNotes(): void {
  try {
    const raw: string | null = localStorage.getItem(WALK_STORAGE_KEY)
    if (raw === savedNotes) return
    const notes: WalkNotes = decodeNotes(raw)
    for (const key of undoByRoute.keys()) {
      if (!sameWalkNote(walkNotes.value[key], notes[key])) undoByRoute.delete(key)
    }
    if (walkImportUndo) trackWalkImportChanges(walkImportUndo, walkNotes.value, notes)
    savedNotes = raw
    walkNotes.value = notes
  } catch {
    // 无法访问存储时仍可在当前窗口内使用进度。
  }
}

function writeWalkNotes(data: WalkNotes): void {
  if (walkImportUndo) trackWalkImportChanges(walkImportUndo, walkNotes.value, data)
  walkNotes.value = data
  try {
    const raw: string = JSON.stringify(data)
    localStorage.setItem(WALK_STORAGE_KEY, raw)
    savedNotes = raw
  } catch {
    ui.error = true
  }
}

export function saveWalkNotes(data: WalkNotes | ((current: WalkNotes) => WalkNotes)): void {
  syncWalkNotes()
  const notes: WalkNotes = typeof data === 'function' ? data(walkNotes.value) : data
  for (const key of undoByRoute.keys()) {
    if (walkNotes.value[key] !== notes[key]) undoByRoute.delete(key)
  }
  writeWalkNotes(notes)
}

export function applyWalkImport(imported: WalkNotes): void {
  saveWalkNotes((current: WalkNotes): WalkNotes => {
    walkImportUndo = walkImportChanges(current, imported)
    return mergeWalkNotes(current, imported)
  })
}

export function discardWalkImportUndo(): void {
  walkImportUndo = null
}

export function undoWalkImport(): void {
  saveWalkNotes((current: WalkNotes): WalkNotes => {
    const changes: WalkImportChanges | null = walkImportUndo
    discardWalkImportUndo()
    return changes ? undoWalkMerge(changes, current) : current
  })
}

export function updateWalkProgress(
  context: WalkContext,
  steps: readonly Step[],
  command: WalkCommand,
): void {
  syncWalkNotes()
  const key: string = walkContextKey(context)
  const before: WalkNote | undefined = walkNotes.value[key]
  const updated: WalkNote | undefined = changeWalkProgress(before, steps, command)
  if (!updated || updated === before) return
  const priorUndo: WalkUndo | undefined = undoByRoute.get(key)
  if (command.type !== 'go') undoByRoute.set(key, { before, keepPosition: false })
  else if (priorUndo) undoByRoute.set(key, { ...priorUndo, keepPosition: true })
  writeWalkNotes({ ...walkNotes.value, [key]: updated })
}

export function canUndoWalk(context: WalkContext): boolean {
  return undoByRoute.has(walkContextKey(context))
}

export function undoWalk(context: WalkContext, _steps: readonly Step[]): void {
  syncWalkNotes()
  const key: string = walkContextKey(context)
  const undo: WalkUndo | undefined = undoByRoute.get(key)
  const current: WalkNote | undefined = walkNotes.value[key]
  if (!undo || !current) return
  undoByRoute.delete(key)
  const notes: WalkNotes = { ...walkNotes.value }
  if (undo.keepPosition) notes[key] = { stepId: current.stepId, complete: undo.before?.complete ?? [] }
  else if (undo.before) notes[key] = undo.before
  else delete notes[key]
  writeWalkNotes(notes)
}

function isWalkDisplay(value: string | null): value is WalkDisplay {
  return value === 'all' || value === 'step'
}

window.addEventListener('storage', (event: StorageEvent): void => {
  if (event.key === WALK_STORAGE_KEY && walkImportUndo) {
    trackWalkImportChanges(walkImportUndo, decodeNotes(event.oldValue), decodeNotes(event.newValue))
  }
  if (event.key === null || event.key === WALK_STORAGE_KEY) syncWalkNotes()
  if (event.key === null) displayByMode.clear()
  else if (event.key.startsWith(DISPLAY_STORAGE_PREFIX)) {
    const mode: string = event.key.slice(DISPLAY_STORAGE_PREFIX.length)
    if (isWalkDisplay(event.newValue)) displayByMode.set(mode, event.newValue)
    else displayByMode.delete(mode)
  }
})

export function getWalkDisplay(_context: WalkContext, readingMode: string): WalkDisplay {
  const display: WalkDisplay | undefined = displayByMode.get(readingMode)
  if (display) return display
  try {
    const saved: string | null = localStorage.getItem(DISPLAY_STORAGE_PREFIX + readingMode)
    if (isWalkDisplay(saved)) return saved
  } catch {
    // 无法访问存储时沿用当前阅读方式的默认显示。
  }
  return readingMode === 'full' ? 'all' : 'step'
}

export function setWalkDisplay(_context: WalkContext, readingMode: string, display: WalkDisplay): void {
  displayByMode.set(readingMode, display)
  try {
    localStorage.setItem(DISPLAY_STORAGE_PREFIX + readingMode, display)
  } catch {
    ui.error = true
  }
}

export function openCompanion(): void {
  const context: WalkContext = captureWalkContext()
  companionSession.value = {
    context,
    get steps(): Step[] {
      return stepsFor(context)
    },
  }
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
