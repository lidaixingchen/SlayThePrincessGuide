import { albumNeighbor } from './album.ts'
import { ALL, atTier, memories, ordered, visibleMemory } from './catalog.ts'
import type { Chapter, Memory, Tier } from './catalog.ts'
import { galleryVerified } from './collection.ts'
import type { GalleryEvidence, GallerySummary } from './collection.ts'
import { creditEndings } from './map-events.ts'
import type { CreditEnding } from './map-events.ts'
import { forecast, runStatus } from './planner.ts'
import type { Forecast, Run } from './planner.ts'
import { returnPhase } from './return-progress.ts'
import type { ReturnPhase } from './return-progress.ts'

export interface GalleryCount {
  confirmed: number
  total: number
  missing: Memory[]
}

interface FileAudit extends GalleryCount {
  menu: GalleryEvidence
  closedGroups: Chapter[]
  unknown: boolean
}

export interface GalleryAudit {
  cumulative: GalleryCount
  file?: FileAudit
  complete: boolean
  verified: boolean
}

export function galleryAudit(
  collected: readonly string[],
  summary: GallerySummary | undefined,
  level: Tier,
  chapter: string,
): GalleryAudit {
  const marked: Set<string> = new Set(collected)
  const groups: Chapter[] = ordered.filter(
    (group: Chapter): boolean => atTier(group.key, level) && (chapter === ALL || group.key === chapter),
  )
  const cells: Memory[] = groups.flatMap((group: Chapter): Memory[] =>
    group.cells.filter((memory: Memory): boolean => visibleMemory(memory, level)),
  )
  const missing: Memory[] = cells.filter((memory: Memory): boolean => !marked.has(memory.id))
  const audit: GalleryAudit = {
    cumulative: { confirmed: cells.length - missing.length, total: cells.length, missing },
    complete: Array.from(memories.keys()).every((id: string): boolean => marked.has(id)),
    verified: false,
  }
  if (!summary) return audit
  audit.file = {
    confirmed: cells.filter((memory: Memory): boolean => summary.cells[memory.id] === 'open').length,
    total: cells.length,
    missing: cells.filter((memory: Memory): boolean => summary.cells[memory.id] === 'closed'),
    menu: summary.menu ?? 'unknown',
    closedGroups: groups.filter((group: Chapter): boolean => summary.groups[group.key] === 'closed'),
    unknown:
      groups.some((group: Chapter): boolean => (summary.groups[group.key] ?? 'unknown') === 'unknown') ||
      cells.some((memory: Memory): boolean => (summary.cells[memory.id] ?? 'unknown') === 'unknown'),
  }
  audit.verified = galleryVerified(summary)
  return audit
}

export function checklistFocus(
  previous: readonly string[],
  selected: string | undefined,
  visible: readonly string[],
): string | undefined {
  if (!selected) return visible[0]
  const shown = (id: string): boolean => visible.includes(id)
  if (shown(selected)) return selected
  return albumNeighbor(previous, selected, 1, shown) ?? albumNeighbor(previous, selected, -1, shown)
}

type CreditReadiness = 'ready' | 'pending' | 'unknown'
export interface CreditOption extends CreditEnding {
  readiness: CreditReadiness
}

export function voidCredits(run: Run): boolean {
  return returnPhase(run) === 'completed'
}

function creditReadiness(ending: CreditEnding, run: Run, available: Forecast): CreditReadiness {
  if (ending.result === 'oblivion') {
    const phase: ReturnPhase = returnPhase(run)
    if (phase === 'dissolved' || phase === 'completed') return 'ready'
    return phase === 'unknown' || run.empty === null ? 'unknown' : 'pending'
  }
  if (available.endings.some((result: string): boolean => result === ending.result)) return 'ready'
  if (
    runStatus(run) === 'unrecorded' ||
    available.possibleEndings.some((result: string): boolean => result === ending.result)
  )
    return 'unknown'
  return 'pending'
}

export function creditOptions(run: Run, level: Tier): CreditOption[] {
  const available: Forecast = forecast(run)
  const order: Readonly<Record<CreditReadiness, number>> = { ready: 0, pending: 1, unknown: 2 }
  return creditEndings(level)
    .map(
      (ending: CreditEnding): CreditOption => ({
        ...ending,
        readiness: creditReadiness(ending, run, available),
      }),
    )
    .sort((a: CreditOption, b: CreditOption): number => order[a.readiness] - order[b.readiness])
}

export function creditChoice(endings: readonly CreditOption[], id: string): CreditOption | undefined {
  return endings.find((ending: CreditOption): boolean => ending.id === id)
}
