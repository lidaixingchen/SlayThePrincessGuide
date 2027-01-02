import { variant } from './catalog.ts'
import type { Step } from './catalog.ts'
import { confirmWalkAction } from './walk-actions.ts'
import type { WalkAction, WalkRoute } from './walk-actions.ts'
import type { WalkNote, WalkProgress, WalkSource } from './walk-progress.ts'

export type WalkSection = 'chapter' | 'entry'

export interface SectionPosition {
  section: WalkSection
  previewId: string
  menu?: string
  comparison?: WalkNote
  overview?: boolean
}

type ChapterPositions = Record<string, Partial<Record<WalkSection, SectionPosition>>>

export interface SectionReading extends Partial<SectionPosition> {
  positions?: ChapterPositions
  pickOrigin?: boolean
}

interface SectionWindow {
  steps: Step[]
  offset: number
  progress: WalkProgress
}

export interface WalkPosition {
  index: number
  preview: boolean
}

export function walkPosition(
  steps: readonly Step[],
  progress: WalkProgress,
  previewId?: string,
): WalkPosition {
  const preview: number = previewId ? steps.findIndex((step: Step): boolean => step.id === previewId) : -1
  return { index: preview >= 0 ? preview : progress.index, preview: preview >= 0 }
}

export function stepChapter(route: WalkSource, step?: Step): WalkSource {
  const key: string = step?.scene ?? route.key
  return { key, origin: key === route.key ? route.origin : variant(key).origin }
}

export function chapterStart(key: string, steps: readonly Step[]): number {
  return steps.findIndex((step: Step): boolean => step.scene === key)
}

export function followingSection(
  key: string,
  steps: readonly Step[],
  note?: WalkNote,
): WalkSection | undefined {
  if (note && steps.find((step: Step): boolean => step.id === note.start.stepId)?.scene === key)
    return 'chapter'
}

export function sectionStart(
  key: string,
  steps: readonly Step[],
  section: WalkSection,
): SectionPosition | undefined {
  const first: number = chapterStart(key, steps)
  if (first < 0) return
  const entry: boolean = section === 'entry' && first > 0
  const previewId: string | undefined = steps[entry ? 0 : first]?.id
  if (previewId) return { section: entry ? 'entry' : 'chapter', previewId }
}

export function switchSection(
  key: string,
  steps: readonly Step[],
  section: WalkSection,
  origin: string,
  previousOrigin: string,
  current?: SectionReading,
): SectionReading | undefined {
  const positions: ChapterPositions = { ...current?.positions }
  if (current?.section && current.previewId && !current.pickOrigin) {
    const { section, previewId, menu, comparison, overview }: SectionReading = current
    positions[previousOrigin] = {
      ...positions[previousOrigin],
      [section]: { section, previewId, menu, comparison, overview },
    }
  }
  const saved: SectionPosition | undefined = positions[origin]?.[section]
  const next: SectionPosition | undefined =
    saved && steps.some((step: Step): boolean => step.id === saved.previewId)
      ? saved
      : sectionStart(key, steps, section)
  if (next) return { ...next, positions }
}

// 目录和计数使用区段内的序号，地图、分享和操作记录始终使用完整路线的位置。
export function sectionWindow(
  key: string,
  steps: Step[],
  progress: WalkProgress,
  section?: WalkSection,
): SectionWindow {
  const first: number = chapterStart(key, steps)
  if (!section || first <= 0) return { steps, offset: 0, progress }
  const offset: number = section === 'entry' ? 0 : first
  const end: number = section === 'entry' ? first : steps.length
  const complete: number[] = progress.complete
    .filter((at: number): boolean => at >= offset && at < end)
    .map((at: number): number => at - offset)
  return {
    steps: steps.slice(offset, end),
    offset,
    progress: { ...progress, index: progress.index - offset, complete },
  }
}

export function advanceComparison(
  route: WalkRoute,
  reading: SectionPosition,
  choice: WalkAction,
): SectionPosition {
  if (reading.section !== 'entry' || reading.comparison?.cursor !== reading.previewId) return reading
  const comparison: WalkNote | undefined = confirmWalkAction(route, reading.comparison, choice)
  if (!comparison?.cursor || comparison === reading.comparison) return reading
  const first: number = chapterStart(route.context.key, route.steps)
  const arrived: boolean = route.steps[first]?.id === comparison.cursor
  return { section: 'entry', comparison, previewId: arrived ? reading.previewId : comparison.cursor }
}
