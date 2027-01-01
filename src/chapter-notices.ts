import { computed, shallowRef } from 'vue'
import type { ComputedRef, ShallowRef } from 'vue'
import type { ListSource } from './list-return.ts'
import { view } from './state.ts'
import type { Target } from './state.ts'

interface PlannerReturn {
  source: ListSource
  hidden: boolean
}
interface ChapterNotices {
  compactTargets?: readonly string[]
  hiddenSources?: readonly string[]
  planner?: PlannerReturn
}

const NOTICE_STORAGE_KEY: string = 'princess-guide.chapter-notices'

function readNotices(): ChapterNotices {
  try {
    const stored: string | null = sessionStorage.getItem(NOTICE_STORAGE_KEY)
    return stored ? (JSON.parse(stored) as ChapterNotices) : {}
  } catch {
    return {}
  }
}

const notices: ShallowRef<ChapterNotices> = shallowRef(readNotices())

function updateNotices(update: Partial<ChapterNotices>): void {
  notices.value = { ...notices.value, ...update }
  try {
    sessionStorage.setItem(NOTICE_STORAGE_KEY, JSON.stringify(notices.value))
  } catch {
    // 当前窗口仍可收起提示和返回来源。
  }
}

function targetKey(target: Target | null): string | undefined {
  return target ? JSON.stringify([target.kind, target.id]) : undefined
}

function sourceKey(checklist: boolean): string | undefined {
  const id: string | undefined = view.source?.noticeId
  if (checklist && view.track) return JSON.stringify([id, view.track.kind, view.track.id])
  return id
}

export const guideTrackingCompact: ComputedRef<boolean> = computed((): boolean => {
  const key: string | undefined = targetKey(view.track)
  return !!key && !!notices.value.compactTargets?.includes(key)
})

export function setGuideTrackingCompact(compact: boolean): void {
  const key: string | undefined = targetKey(view.track)
  if (!key) return
  const targets: readonly string[] = notices.value.compactTargets ?? []
  if (compact === targets.includes(key)) return
  updateNotices({
    compactTargets: compact
      ? [...targets, key]
      : targets.filter((target: string): boolean => target !== key),
  })
}

export function guideSourceHidden(checklist: boolean = false): boolean {
  const key: string | undefined = sourceKey(checklist)
  return !!key && !!notices.value.hiddenSources?.includes(key)
}

export function hideGuideSource(checklist: boolean = false): void {
  const key: string | undefined = sourceKey(checklist)
  if (!key || guideSourceHidden(checklist)) return
  updateNotices({ hiddenSources: [...(notices.value.hiddenSources ?? []), key] })
}

export const plannerReturn: ComputedRef<PlannerReturn | undefined> = computed(
  (): PlannerReturn | undefined => notices.value.planner,
)
export const plannerReminder: ComputedRef<boolean> = computed(
  (): boolean => view.page !== 'plan' && !!plannerReturn.value && !plannerReturn.value.hidden,
)

export function rememberPlannerReturn(source: ListSource): void {
  updateNotices({ planner: { source, hidden: false } })
}

export function hidePlannerReturn(): void {
  const planner: PlannerReturn | undefined = plannerReturn.value
  if (planner) updateNotices({ planner: { ...planner, hidden: true } })
}

export function takePlannerReturn(): ListSource | undefined {
  const source: ListSource | undefined = plannerReturn.value?.source
  if (source) updateNotices({ planner: undefined })
  return source
}
