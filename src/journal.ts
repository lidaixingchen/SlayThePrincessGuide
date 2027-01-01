import type { Progress } from './domain/catalog.ts'
import { restoreProgress, restoreRun } from './domain/import.ts'
import type { Run } from './domain/planner.ts'

export const READER_KEY: string = 'princess-guide.reader-settings'
const JOURNAL: string = 'princess-guide.journal'
const READER: string = 'princess-guide.reader'
const NOTES: string = 'princess-guide.reading-notes'

export function readerData(): string | null {
  return localStorage.getItem(READER_KEY) ?? localStorage.getItem(JOURNAL) ?? localStorage.getItem(READER)
}

type ReaderRun = Pick<Run, 'slots' | 'away' | 'locks' | 'empty' | 'cruel' | 'active'>
interface Journal<T = Run> {
  progress?: Progress
  run?: T
}

function readRecord<T>(read: () => T): T | undefined {
  try {
    return read()
  } catch {
    return undefined
  }
}

function journalRun(key: string, value: Run | ReaderRun): Run | undefined {
  if ('source' in value) return restoreRun(value)
  if (key !== READER) return
  const { slots, away, locks, empty, cruel, active }: ReaderRun = value
  if (!slots.length && !away.length && !locks.length && empty === 0 && cruel === 0 && !active)
    return undefined
  return restoreRun({
    slots,
    away,
    locks,
    empty,
    cruel,
    active,
    source: 'imported',
    unresolvedSlots: 0,
    knownEncounters: [],
  })
}

export function initialRecords(): Journal {
  for (const key of [JOURNAL, READER]) {
    const data: Journal<Run | ReaderRun> | undefined = readRecord(
      (): Journal<Run | ReaderRun> => JSON.parse(localStorage.getItem(key) ?? '{}'),
    )
    const { progress, run }: Journal<Run | ReaderRun> = data ?? {}
    if (progress === undefined && run === undefined) continue
    return {
      progress: progress && readRecord((): Progress => restoreProgress(progress)),
      run: run && readRecord((): Run | undefined => journalRun(key, run)),
    }
  }
  return {}
}

export function originalRecords(): Record<string, string> | undefined {
  const original: Record<string, string> = {}
  for (const key of [JOURNAL, READER]) {
    const raw: string | null | undefined = readRecord((): string | null => localStorage.getItem(key))
    if (!raw) continue
    const data: Journal | undefined = readRecord((): Journal => JSON.parse(raw))
    if (!data || data.run !== undefined || data.progress !== undefined) original[key] = raw
  }
  const notes: string | null | undefined = readRecord((): string | null => localStorage.getItem(NOTES))
  if (notes) original[NOTES] = notes
  return Object.keys(original).length ? original : undefined
}
