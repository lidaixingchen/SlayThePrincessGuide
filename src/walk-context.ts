import { shallowReactive } from 'vue'
import type { Step } from './domain/catalog.ts'
import type { WalkConditions } from './domain/walk-actions.ts'
import { readWalkProgress, walkContextKey } from './domain/walk-progress.ts'
import type { WalkContext, WalkNote, WalkNotes, WalkProgress } from './domain/walk-progress.ts'

const BRANCH_STORAGE_PREFIX: string = 'princess-guide.walk-branch.'
const selectedBranches: Map<string, string> = shallowReactive(new Map<string, string>())

export function branchBase(context: WalkContext): string {
  return walkContextKey({ ...context, branch: undefined })
}

export function selectBranch(context: WalkContext): void {
  const base: string = branchBase(context)
  selectedBranches.set(base, context.branch ?? '')
  try {
    if (context.branch) sessionStorage.setItem(BRANCH_STORAGE_PREFIX + base, context.branch)
    else sessionStorage.removeItem(BRANCH_STORAGE_PREFIX + base)
  } catch {
    // 伴随窗口仍可保留当前选择的走法。
  }
}

export function selectedWalkContext(context: WalkContext): WalkContext {
  const base: string = branchBase(context)
  let branch: string | undefined = selectedBranches.get(base)
  if (branch === undefined) {
    try {
      branch = sessionStorage.getItem(BRANCH_STORAGE_PREFIX + base) ?? undefined
    } catch {
      // 未保存走法选项时沿用普通入口。
    }
  }
  return branch ? { ...context, branch } : context
}

export interface SavedWalk {
  context: WalkContext
  startIndex: number
  progress: WalkProgress
  conditions?: WalkConditions
}

function branchContext(context: WalkContext, key: string): WalkContext | undefined {
  let fields: unknown
  try {
    fields = JSON.parse(key)
  } catch {
    return
  }
  if (!Array.isArray(fields)) return
  const branch: unknown = fields.at(-1)
  if (typeof branch !== 'string' || !branch) return
  const candidate: WalkContext = { ...context, branch }
  if (walkContextKey(candidate) === key) return candidate
}

export function walkBranches(
  context: WalkContext,
  steps: readonly Step[],
  notes: WalkNotes,
  visibleStep: (step: Step, index: number) => boolean = (): boolean => true,
): SavedWalk[] {
  const base: WalkContext = { ...context, branch: undefined }
  const baseKey: string = branchBase(base)
  const branches: SavedWalk[] = []

  function summarize(context: WalkContext, note?: WalkNote): SavedWalk | undefined {
    const progress: WalkProgress = readWalkProgress(note, steps)
    const currentId: string | undefined = note?.cursor ?? note?.history.at(-1)?.stepId
    const current: Step | undefined = steps[progress.index]
    const startIndex: number = note
      ? steps.findIndex((step: Step): boolean => step.id === note.start.stepId)
      : 0
    const start: Step | undefined = steps[startIndex]
    if (
      !current ||
      !start ||
      (currentId && current.id !== currentId) ||
      !visibleStep(current, progress.index) ||
      !visibleStep(start, startIndex)
    )
      return
    return {
      context,
      progress,
      startIndex,
      conditions: note?.history.at(-1)?.after ?? note?.start.anchor?.conditions,
    }
  }

  for (const [key, note] of Object.entries(notes)) {
    if (key === baseKey) continue
    const candidate: WalkContext | undefined = branchContext(base, key)
    if (!candidate) continue
    const row: SavedWalk | undefined = summarize(candidate, note)
    if (row) branches.push(row)
  }
  if (!branches.length) return []
  branches.sort(
    (a: SavedWalk, b: SavedWalk): number =>
      a.startIndex - b.startIndex || a.context.branch!.localeCompare(b.context.branch!),
  )
  const primary: SavedWalk | undefined = summarize(base, notes[baseKey])
  return primary ? [primary, ...branches] : branches
}
