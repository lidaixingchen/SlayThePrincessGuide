import { computed, reactive, shallowRef } from 'vue'
import type { ComputedRef, ShallowRef } from 'vue'
import { ALL, achievements, atTier, memories } from './domain/catalog.ts'
import { solutionInScope } from './domain/navigation.ts'
import type { WalkContext } from './domain/walk-progress.ts'
import type { ListSource } from './list-return.ts'
import { prefs, stepsFor, targetVisible, trace, view } from './state.ts'
import type { Page, Target, View } from './state.ts'
import { canSeeWalk, captureWalkContext, followTarget, getWalkProgress, saveWalkView } from './walk.ts'
import type { FollowSwitch } from './walk.ts'

export type GalleryBasis = 'cumulative' | 'file'

interface GallerySelection {
  chapter: string
  basis?: GalleryBasis
  all: boolean
  item?: string
}

interface EndingSelection {
  item?: string
  choosing: boolean
  context?: WalkContext
  current?: string
}

interface ChecklistParent {
  page: Page
  target: Target
  kind: NonNullable<View['checklist']>
  child: Target
  source?: ListSource
  top: number
  items: readonly string[]
  gallery?: GallerySelection
}

const PARENT_STORAGE_KEY: string = 'princess-guide.checklist-parent'

export const gallerySelection: GallerySelection = reactive({ chapter: ALL, all: false })
export const endingSelection: EndingSelection = reactive({ choosing: false })
const parent: ShallowRef<ChecklistParent | undefined> = shallowRef(readParent())
export const checklistReturning: ShallowRef<ChecklistParent | undefined> = shallowRef()

function readParent(): ChecklistParent | undefined {
  try {
    const saved: string | null = sessionStorage.getItem(PARENT_STORAGE_KEY)
    if (!saved) return
    const frame: ChecklistParent | null = JSON.parse(saved)
    if (frame?.target?.kind !== 'achievement' || !achievements.has(frame.target.id)) return
    if (frame.kind === 'gallery') {
      if (frame.page !== 'guide' && frame.page !== 'gallery') return
      if (frame.child?.kind !== 'memory' || !memories.has(frame.child.id)) return
    } else if (frame.kind === 'endings') {
      if (frame.page !== 'guide' && frame.page !== 'achievements') return
      if (frame.child?.kind !== 'achievement' || !achievements.has(frame.child.id)) return
    } else return
    if (Array.isArray(frame.items) && Number.isFinite(frame.top)) return frame
  } catch {
    return undefined
  }
}

function setParent(frame: ChecklistParent | undefined): void {
  parent.value = frame
  try {
    if (frame) sessionStorage.setItem(PARENT_STORAGE_KEY, JSON.stringify(frame))
    else sessionStorage.removeItem(PARENT_STORAGE_KEY)
  } catch {
    // 当前标签页仍可使用内存中的返回位置。
  }
}

export const canReturnToChecklist: ComputedRef<boolean> = computed((): boolean => {
  const frame: ChecklistParent | undefined = parent.value
  return (
    !!frame &&
    !view.checklist &&
    frame.child.id === view.track?.id &&
    frame.child.kind === view.track.kind &&
    frame.source?.id === view.source?.id &&
    frame.source?.page === view.source?.page &&
    targetVisible(frame.target) &&
    targetVisible(frame.child)
  )
})

export const creditsParent: ComputedRef<Target | undefined> = computed((): Target | undefined =>
  canReturnToChecklist.value && parent.value?.kind === 'endings' ? parent.value.target : undefined,
)

export function confirmCurrentCredits(id: string): void {
  endingSelection.item = id
  endingSelection.current = id
  endingSelection.choosing = false
}

export function selectedEndingFinished(id: string): boolean {
  const context: WalkContext | undefined = endingSelection.context
  return (
    context?.track?.id === id &&
    canSeeWalk(context) &&
    solutionInScope(id, prefs.level, context.origin, context.track.action) &&
    getWalkProgress(context, stepsFor(context)).finished
  )
}

export async function followChecklistTarget(child: Target, items: readonly string[] = []): Promise<void> {
  const { checklist: kind, track: target, page, source }: View = view
  if (!kind || !target || !targetVisible(target) || !targetVisible(child)) return
  const top: number = document.querySelector<HTMLElement>('.paper-scroll')?.scrollTop ?? view.scroll
  setParent({
    page,
    target: { ...target },
    kind,
    child,
    source,
    top,
    items,
    gallery: kind === 'gallery' ? { ...gallerySelection } : undefined,
  })
  const following: Promise<FollowSwitch> = followTarget(child)
  view.source = source
  const result: FollowSwitch = await following
  if (result === 'followed' && view.track?.id === child.id) {
    if (kind === 'endings') endingSelection.context = captureWalkContext()
    saveWalkView()
  }
}

export function returnToChecklist(): void {
  const frame: ChecklistParent | undefined = parent.value
  if (!frame || !canReturnToChecklist.value) return
  if (frame.kind === 'endings') {
    endingSelection.item = frame.child.id
    endingSelection.choosing = false
    endingSelection.context = captureWalkContext()
  } else if (frame.gallery) {
    Object.assign(gallerySelection, frame.gallery)
    if (gallerySelection.chapter !== ALL && !atTier(gallerySelection.chapter, prefs.level))
      gallerySelection.chapter = ALL
  }
  trace(frame.target, frame.page)
  view.page = frame.page
  view.checklist = frame.kind
  view.source = frame.source
  view.scroll = frame.top
  checklistReturning.value = frame
  setParent(undefined)
}
