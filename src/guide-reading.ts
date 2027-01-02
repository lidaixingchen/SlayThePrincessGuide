import { computed } from 'vue'
import type { ComputedRef } from 'vue'
import { atTier } from './domain/catalog.ts'
import { chapterDirections } from './domain/chapter-directions.ts'
import type { ChapterDirection } from './domain/chapter-directions.ts'
import { solutionInScope } from './domain/navigation.ts'
import { isReturnGoal } from './domain/return-guide.ts'
import { walkContextKey } from './domain/walk-progress.ts'
import type { WalkContext, WalkSource } from './domain/walk-progress.ts'
import { chapterStart, stepChapter, walkPosition } from './domain/walk-section.ts'
import type { WalkPosition } from './domain/walk-section.ts'
import { prefs, steps, view } from './state.ts'
import type { WalkReading } from './state.ts'
import { canSeeWalk, captureWalkContext, followingSession, getWalkProgress } from './walk.ts'

export const guideContext: ComputedRef<WalkContext> = computed(captureWalkContext)
export const guideDirections: ComputedRef<ChapterDirection[]> = computed((): ChapterDirection[] => {
  const current: WalkReading | undefined = view.walkReading
  if (
    view.page !== 'guide' ||
    view.guideStart ||
    view.track ||
    view.direction ||
    view.checklist ||
    current?.section !== 'chapter' ||
    current.menu ||
    current.option ||
    current.back ||
    current.forest ||
    current.fromRoute ||
    !current.previewId ||
    current.previewId !== steps.value[chapterStart(view.key, steps.value)]?.id
  )
    return []
  return chapterDirections(view.key, view.origin, prefs.level)
})
export const guideRoute: ComputedRef<WalkContext | undefined> = computed((): WalkContext | undefined => {
  if (view.track) return guideContext.value
  const saved: WalkContext | undefined = view.walkReading?.fromRoute?.context
  if (saved && canSeeWalk(saved)) return saved
})
export const followingGoal: ComputedRef<boolean> = computed((): boolean => {
  const active: WalkContext | undefined = followingSession.value?.context
  return (
    !!guideRoute.value?.track &&
    !!active &&
    canSeeWalk(active) &&
    walkContextKey(active) === walkContextKey(guideRoute.value)
  )
})
export const returnGoal: ComputedRef<boolean> = computed(
  (): boolean => !!view.track && isReturnGoal(view.track.id),
)
export const restrictedGoal: ComputedRef<boolean> = computed(
  (): boolean =>
    !returnGoal.value &&
    !!view.track &&
    !solutionInScope(view.track.id, prefs.level, view.origin, view.track.action),
)

// 目标路线按正在阅读的步骤定位，查阅「怎么进入」时保留要去的章节。
export const guideChapter: ComputedRef<WalkSource> = computed((): WalkSource => {
  const current: WalkContext = guideContext.value
  if (!current.track || view.checklist || returnGoal.value || restrictedGoal.value) return current
  const { index }: WalkPosition = walkPosition(
    steps.value,
    getWalkProgress(current, steps.value),
    view.walkReading?.previewId,
  )
  const scene: WalkSource = stepChapter(current, steps.value[index])
  return atTier(scene.key, prefs.level) ? scene : current
})
