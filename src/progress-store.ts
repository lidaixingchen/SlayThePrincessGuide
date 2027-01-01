import { computed, shallowRef } from 'vue'
import type { ComputedRef, ShallowRef } from 'vue'
import { progressKinds } from './domain/catalog.ts'
import type { Checklist, Progress } from './domain/catalog.ts'
import {
  changeCollection,
  clearCollection,
  emptyCollection,
  restoreCollection,
} from './domain/collection.ts'
import type { CollectionRow } from './domain/collection.ts'
import { blankRun } from './domain/planner.ts'
import type { Run } from './domain/planner.ts'
import type { WalkNote, WalkNotes } from './domain/walk-progress.ts'
import { parseWalkNotes } from './domain/walk-progress.ts'
import { validateBackupWalk } from './domain/walk-backup.ts'
import { getChoices } from './sections.ts'
import type { Loaded } from './domain/import.ts'
import { initialRecords } from './journal.ts'
import { reconcileReturnSave, rewindReturnSave } from './domain/return-progress.ts'

const DATABASE: string = 'stp-guide-progress'
const SCHEMA: number = 2
const STORES: ['collections', 'run', 'walk'] = ['collections', 'run', 'walk']
const CURRENT: string = 'current'
const MANAGEMENT: string = 'management'
type CollectionRows = Record<Checklist, CollectionRow>
interface RunRow {
  value: Run
  revision: number
}
interface WalkRow {
  key: string
  revision: number
  value?: WalkNote
  confirmed?: boolean
}
type WalkChange = 'confirm' | 'position'
interface Snapshot {
  collections: CollectionRows
  reset: number
  run: RunRow
  walk: Record<string, WalkRow>
}
type Failure = 'conflict' | 'failed'
type Result<T> = { status: 'saved'; value: T } | { status: Failure }
type StorageStatus = 'loading' | 'ready' | 'unavailable'
const stored: ShallowRef<Snapshot> = shallowRef({
  collections: { images: emptyCollection(), badges: emptyCollection(), vessels: emptyCollection() },
  reset: 0,
  run: { value: blankRun(), revision: 0 },
  walk: {},
})
export const storageStatus: ShallowRef<StorageStatus> = shallowRef('loading')
export const storageIssue: ShallowRef<{ status: Failure } | null> = shallowRef(null)
export const walkNotes: ShallowRef<WalkNotes> = shallowRef({})
export interface WalkIssue {
  revision: number
  kind: 'record' | 'load'
  step?: number
  prefix?: WalkNote
}
export const walkIssues: ShallowRef<Record<string, WalkIssue>> = shallowRef({})
const temporaryWalks: ShallowRef<Map<string, WalkRow>> = shallowRef(new Map())
export const temporaryWalkStatus: ComputedRef<{ active: boolean; exportable: boolean }> = computed(
  (): { active: boolean; exportable: boolean } => ({
    active: temporaryWalks.value.size > 0,
    exportable: [...temporaryWalks.value.values()].some((row: WalkRow): boolean => !!row.value),
  }),
)
export const collectionRows: ComputedRef<CollectionRows> = computed(
  (): CollectionRows => stored.value.collections,
)
export const progress: ComputedRef<Progress> = computed((): Progress => {
  const rows: CollectionRows = stored.value.collections
  return { images: rows.images.ids, badges: rows.badges.ids, vessels: rows.vessels.ids }
})
export const run: ComputedRef<Run> = computed((): Run => stored.value.run.value)
export const runRevision: ComputedRef<number> = computed((): number => stored.value.run.revision)

let database: Promise<IDBDatabase> | undefined
let channel: BroadcastChannel | undefined
let started: boolean = false
let requested: number = 0
let shown: number = 0

function requestValue<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve: (value: T) => void, reject: (reason: unknown) => void): void => {
    request.onsuccess = (): void => resolve(request.result)
    request.onerror = (): void => reject(request.error)
  })
}

function seedJournal(transaction: IDBTransaction): void {
  const { progress, run }: ReturnType<typeof initialRecords> = initialRecords()
  if (progress) {
    const collections: IDBObjectStore = transaction.objectStore('collections')
    for (const kind of progressKinds) {
      const ids: string[] = progress[kind]
      if (ids.length)
        collections.put(restoreCollection(emptyCollection(), { ...emptyCollection(), ids }), kind)
    }
  }
  if (run) transaction.objectStore('run').put({ value: run, revision: 1 } satisfies RunRow, CURRENT)
}

function initializeStores(database: IDBDatabase, transaction: IDBTransaction): void {
  // 用户清除进度后仍保留带修订号的记录，只有三个表全空时才接收原始记录。
  let emptyStores: number = 0
  for (const name of STORES) {
    if (!database.objectStoreNames.contains(name)) database.createObjectStore(name)
    const count: IDBRequest<number> = transaction.objectStore(name).count()
    count.onsuccess = (): void => {
      if (count.result === 0) emptyStores++
      if (emptyStores === STORES.length) seedJournal(transaction)
    }
  }
}

function openDatabase(): Promise<IDBDatabase> {
  if (database) return database
  database = new Promise<IDBDatabase>(
    (resolve: (value: IDBDatabase) => void, reject: (reason: unknown) => void): void => {
      const request: IDBOpenDBRequest = indexedDB.open(DATABASE, SCHEMA)
      let blocked: boolean = false
      request.onupgradeneeded = (): void => initializeStores(request.result, request.transaction!)
      request.onblocked = (): void => {
        blocked = true
        reject(new Error('blocked'))
      }
      request.onerror = (): void => reject(request.error)
      request.onsuccess = (): void => {
        const connection: IDBDatabase = request.result
        if (blocked) {
          connection.close()
          return
        }
        connection.onversionchange = (): void => {
          connection.close()
          database = undefined
          storageStatus.value = 'unavailable'
        }
        connection.onclose = (): void => {
          database = undefined
          storageStatus.value = 'unavailable'
        }
        resolve(connection)
      }
    },
  ).catch((error: unknown): never => {
    database = undefined
    storageStatus.value = 'unavailable'
    throw error
  })
  return database
}

function collectWalk(rows: Record<string, WalkRow>): WalkNotes {
  return Object.fromEntries(
    Object.values(rows).flatMap(({ key, value }: WalkRow): [string, WalkNote][] =>
      value ? [[key, value]] : [],
    ),
  )
}

function showWalk(rows: Record<string, WalkRow>): void {
  const visible: WalkNotes = collectWalk(rows)
  for (const key of Object.keys(walkIssues.value)) delete visible[key]
  for (const [key, row] of temporaryWalks.value) {
    if (row.value) visible[key] = row.value
    else delete visible[key]
  }
  walkNotes.value = visible
}

export function discardTemporaryWalks(): void {
  temporaryWalks.value = new Map()
  showWalk(stored.value.walk)
}

async function inspectWalk(row: WalkRow): Promise<WalkIssue | undefined> {
  const { key, revision, value }: WalkRow = row
  if (!value) return
  const prior: WalkIssue | undefined = walkIssues.value[key]
  if (stored.value.walk[key]?.revision === revision && prior?.kind !== 'load') return prior
  try {
    parseWalkNotes({ [key]: value })
    await validateBackupWalk(key, value, getChoices)
  } catch (error) {
    if (!(error instanceof Error) || (error.message !== 'steps' && !(error instanceof SyntaxError)))
      return { revision, kind: 'load' }
    const issue: WalkIssue = { revision, kind: 'record' }
    if (typeof error.cause !== 'number') return issue
    const count: number = error.cause
    issue.step = count + 1
    const history: WalkNote['history'] = value.history.slice(0, count)
    const cursor: string | null = history.length ? history.at(-1)!.nextStepId : value.start.stepId
    const prefix: WalkNote = { ...value, history, cursor }
    try {
      parseWalkNotes({ [key]: prefix })
      issue.prefix = await validateBackupWalk(key, prefix, getChoices)
    } catch {
      // 起点或上一步指向的菜单已经变化，不能据此续走。
    }
    return issue
  }
}

async function publish(snapshot: Snapshot, sequence: number): Promise<void> {
  if (sequence < shown) return
  // 章节数据按需读取。事务完成后再重放，等待期间以最后完成的较新快照为准。
  const issues: Record<string, WalkIssue> = {}
  await Promise.all(
    Object.values(snapshot.walk).map(async (row: WalkRow): Promise<void> => {
      const issue: WalkIssue | undefined = await inspectWalk(row)
      if (issue) issues[row.key] = issue
    }),
  )
  if (sequence < shown) return
  shown = sequence
  const previous: Snapshot = stored.value
  if (storageStatus.value === 'ready') {
    for (const kind of progressKinds) {
      if (previous.collections[kind].revision === snapshot.collections[kind].revision)
        snapshot.collections[kind] = previous.collections[kind]
    }
    if (previous.run.revision === snapshot.run.revision) snapshot.run = previous.run
  }
  const keys: string[] = Object.keys(snapshot.walk)
  if (
    Object.keys(walkIssues.value).length ||
    Object.keys(issues).length ||
    keys.length !== Object.keys(previous.walk).length ||
    keys.some((key: string): boolean => previous.walk[key]?.revision !== snapshot.walk[key]?.revision) ||
    storageStatus.value !== 'ready'
  ) {
    walkIssues.value = issues
    showWalk(snapshot.walk)
  }
  stored.value = snapshot
  storageStatus.value = 'ready'
}

async function readSnapshot(transaction: IDBTransaction): Promise<Snapshot> {
  const collections: IDBObjectStore = transaction.objectStore('collections')
  const [images, badges, vessels, reset, run, walk]: [
    CollectionRow | undefined,
    CollectionRow | undefined,
    CollectionRow | undefined,
    number | undefined,
    RunRow | undefined,
    WalkRow[],
  ] = await Promise.all([
    requestValue(collections.get('images')),
    requestValue(collections.get('badges')),
    requestValue(collections.get('vessels')),
    requestValue(collections.get(MANAGEMENT)),
    requestValue(transaction.objectStore('run').get(CURRENT)),
    requestValue(transaction.objectStore('walk').getAll()),
  ])
  return {
    collections: {
      images: images ?? emptyCollection(),
      badges: badges ?? emptyCollection(),
      vessels: vessels ?? emptyCollection(),
    },
    reset: reset ?? 0,
    run: run ?? { value: blankRun(), revision: 0 },
    walk: Object.fromEntries(walk.map((row: WalkRow): [string, WalkRow] => [row.key, row])),
  }
}

async function transact<T>(mode: IDBTransactionMode, update: (snapshot: Snapshot) => T): Promise<T> {
  const connection: IDBDatabase = await openDatabase()
  const transaction: IDBTransaction = connection.transaction(STORES, mode)
  const sequence: number = ++requested
  const finished: Promise<boolean> = new Promise((resolve: (saved: boolean) => void): void => {
    transaction.oncomplete = (): void => resolve(true)
    transaction.onabort = (): void => resolve(false)
  })
  try {
    const before: Snapshot = await readSnapshot(transaction)
    const after: Snapshot = { ...before, collections: { ...before.collections }, walk: { ...before.walk } }
    const result: T = update(after)
    const changed: { collections: Checklist[]; reset: boolean; run: boolean; walk: string[] } = {
      collections: [],
      reset: false,
      run: false,
      walk: [],
    }
    if (mode === 'readwrite') {
      const collections: IDBObjectStore = transaction.objectStore('collections')
      for (const kind of progressKinds) {
        if (after.collections[kind] === before.collections[kind]) continue
        collections.put(after.collections[kind], kind)
        changed.collections.push(kind)
      }
      if (after.reset !== before.reset) {
        collections.put(after.reset, MANAGEMENT)
        changed.reset = true
      }
      if (after.run !== before.run) {
        transaction.objectStore('run').put(after.run, CURRENT)
        changed.run = true
      }
      for (const [key, row] of Object.entries(after.walk)) {
        if (row === before.walk[key]) continue
        transaction.objectStore('walk').put(row, key)
        changed.walk.push(key)
      }
    }
    if (!(await finished)) throw new Error('aborted')
    await publish(after, sequence)
    if (changed.collections.length || changed.reset || changed.run || changed.walk.length) {
      try {
        channel?.postMessage(changed)
      } catch {
        channel = undefined
      }
    }
    return result
  } catch (error) {
    try {
      transaction.abort()
    } catch {
      // 中止请求也可能来自数据库自身。
    }
    await finished
    throw error
  }
}

export async function refreshProgress(): Promise<boolean> {
  try {
    await transact('readonly', (): void => {})
    return true
  } catch {
    storageStatus.value = 'unavailable'
    return false
  }
}

export async function initializeProgress(): Promise<boolean> {
  if (!started) {
    started = true
    try {
      channel = new BroadcastChannel(DATABASE)
      channel.onmessage = (): void => {
        void refreshProgress()
      }
    } catch {
      channel = undefined
    }
    window.addEventListener('focus', (): void => {
      void refreshProgress()
    })
    document.addEventListener('visibilitychange', (): void => {
      if (document.visibilityState === 'visible') void refreshProgress()
    })
  }
  return refreshProgress()
}

function saved<T>(value: T): Result<T> {
  return { status: 'saved', value }
}

function conflict<T>(): Result<T> {
  return { status: 'conflict' }
}

async function mutate<T>(update: (snapshot: Snapshot) => Result<T>): Promise<Result<T>> {
  let result: Result<T>
  try {
    if (storageStatus.value !== 'ready') throw new Error('unavailable')
    result = await transact('readwrite', update)
  } catch {
    result = { status: 'failed' }
  }
  if (result.status !== 'saved') storageIssue.value = { status: result.status }
  return result
}

export interface MarkRevision {
  cleared: number
  item: number
}

export function markIsCurrent(kind: Checklist, id: string, revision: MarkRevision): boolean {
  const row: CollectionRow = collectionRows.value[kind]
  return row.cleared === revision.cleared && row.changed[id] === revision.item
}

export function commitMark(
  kind: Checklist,
  id: string,
  checked: boolean,
  cleared: number,
  item?: number,
): Promise<Result<MarkRevision | undefined>> {
  return mutate((snapshot: Snapshot): Result<MarkRevision | undefined> => {
    const row: CollectionRow = snapshot.collections[kind]
    if (row.cleared !== cleared || (item !== undefined && row.changed[id] !== item)) return conflict()
    const next: CollectionRow = changeCollection(row, id, checked)
    if (next === row) return saved(undefined)
    snapshot.collections[kind] = next
    return saved({ cleared, item: next.revision })
  })
}

export function commitRun(expected: number, value: Run): Promise<Result<number>> {
  return mutate((snapshot: Snapshot): Result<number> => {
    if (snapshot.run.revision !== expected) return conflict()
    setRun(snapshot, value)
    return saved(snapshot.run.revision)
  })
}

function setRun(snapshot: Snapshot, value: Run, restart: boolean = false): void {
  if (restart || comparable(snapshot.run.value) !== comparable(value))
    snapshot.run = { value, revision: snapshot.run.revision + 1 }
}

function comparable(value: unknown): string | undefined {
  return JSON.stringify(value, (_key: string, entry: unknown): unknown => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return entry
    const properties: Record<string, unknown> = entry as Record<string, unknown>
    return Object.fromEntries(
      Object.keys(properties)
        .sort()
        .map((key: string): [string, unknown] => [key, properties[key]]),
    )
  })
}

function walkContent(note: WalkNote | undefined): string | undefined {
  return note && comparable({ ...note, revision: 0 })
}

function sameWalk(first: WalkNote | undefined, second: WalkNote | undefined): boolean {
  return first?.revision === second?.revision && walkContent(first) === walkContent(second)
}

export function isLatestConfirmation(key: string, revision: number): boolean {
  const row: WalkRow | undefined = temporaryWalks.value.get(key) ?? stored.value.walk[key]
  return !!row?.confirmed && row.revision === revision
}

function nextWalkRow(key: string, value: WalkNote | undefined, prior: number, change: WalkChange): WalkRow {
  const revision: number = prior + 1
  return { key, revision, value: value && { ...value, revision }, confirmed: change === 'confirm' }
}

function writeWalk(
  snapshot: Snapshot,
  key: string,
  value: WalkNote | undefined,
  change: WalkChange = 'position',
): void {
  const old: WalkRow | undefined = snapshot.walk[key]
  if (walkContent(old?.value) === walkContent(value)) return
  snapshot.walk[key] = nextWalkRow(key, value, old?.revision ?? 0, change)
}

export async function commitWalk(
  key: string,
  expected: WalkNote | undefined,
  next: WalkNote | undefined,
  source?: { key: string; expected: WalkNote | undefined },
  expectedRunRevision?: number,
  change: WalkChange = 'position',
): Promise<boolean> {
  if (expectedRunRevision !== undefined && expectedRunRevision !== runRevision.value) {
    storageIssue.value = { status: 'conflict' }
    return false
  }
  const temporary: Map<string, WalkRow> = temporaryWalks.value
  if (
    storageStatus.value === 'unavailable' ||
    temporary.has(key) ||
    (source && temporary.has(source.key))
  ) {
    const notes: WalkNotes = walkNotes.value
    if (!sameWalk(notes[key], expected) || (source && !sameWalk(notes[source.key], source.expected)))
      return false
    if (sameWalkContent(next, expected)) return true
    const prior: number = temporary.get(key)?.revision ?? expected?.revision ?? 0
    temporaryWalks.value = new Map(temporary).set(key, nextWalkRow(key, next, prior, change))
    showWalk(stored.value.walk)
    return true
  }
  const expectedRevision: number | undefined = stored.value.walk[key]?.revision
  const sourceRevision: number | undefined = source && stored.value.walk[source.key]?.revision
  const result: Result<void> = await mutate((snapshot: Snapshot): Result<void> => {
    if (
      (expectedRunRevision !== undefined && expectedRunRevision !== snapshot.run.revision) ||
      !sameWalk(snapshot.walk[key]?.value, expected) ||
      (expected === undefined && snapshot.walk[key]?.revision !== expectedRevision) ||
      (source &&
        (!sameWalk(snapshot.walk[source.key]?.value, source.expected) ||
          (source.expected === undefined && snapshot.walk[source.key]?.revision !== sourceRevision)))
    )
      return conflict()
    writeWalk(snapshot, key, next, change)
    return saved(undefined)
  })
  return result.status === 'saved'
}

export async function recoverWalk(key: string, revision: number): Promise<boolean> {
  const row: WalkRow | undefined = stored.value.walk[key]
  const issue: WalkIssue | undefined = walkIssues.value[key]
  if (
    !row ||
    row.revision !== revision ||
    issue?.revision !== revision ||
    issue.kind !== 'record' ||
    temporaryWalks.value.has(key) ||
    storageStatus.value !== 'ready'
  )
    return false
  return commitWalk(key, row.value, issue.prefix)
}

interface ResetUndo {
  sequence: number
  rows: Partial<CollectionRows>
  after: Partial<Record<Checklist, number>>
}
export const resetUndo: ShallowRef<ResetUndo | null> = shallowRef(null)

export async function resetCollections(expected: Partial<CollectionRows>): Promise<Result<void>> {
  const kinds: Checklist[] = progressKinds.filter((kind: Checklist): boolean => !!expected[kind])
  if (!kinds.length) return saved(undefined)
  const result: Result<ResetUndo> = await mutate((snapshot: Snapshot): Result<ResetUndo> => {
    if (
      kinds.some(
        (kind: Checklist): boolean => snapshot.collections[kind].revision !== expected[kind]?.revision,
      )
    )
      return conflict()
    const undo: ResetUndo = { sequence: ++snapshot.reset, rows: {}, after: {} }
    for (const kind of kinds) {
      const before: CollectionRow = snapshot.collections[kind]
      const after: CollectionRow = clearCollection(before)
      undo.rows[kind] = before
      undo.after[kind] = after.revision
      snapshot.collections[kind] = after
    }
    return saved(undo)
  })
  if (result.status !== 'saved') return result
  resetUndo.value = result.value
  return saved(undefined)
}

export const canUndoReset: ComputedRef<boolean> = computed((): boolean => {
  const undo: ResetUndo | null = resetUndo.value
  return !!undo && resetMatches(stored.value, undo)
})

function resetMatches(snapshot: Snapshot, undo: ResetUndo): boolean {
  return (
    snapshot.reset === undo.sequence &&
    progressKinds.every(
      (kind: Checklist): boolean =>
        undo.after[kind] === undefined || undo.after[kind] === snapshot.collections[kind].revision,
    )
  )
}

export async function undoReset(): Promise<Result<void>> {
  const undo: ResetUndo | null = resetUndo.value
  if (!undo) return conflict()
  const result: Result<void> = await mutate((snapshot: Snapshot): Result<void> => {
    if (!resetMatches(snapshot, undo)) return conflict()
    for (const kind of progressKinds) {
      const row: CollectionRow | undefined = undo.rows[kind]
      if (row) snapshot.collections[kind] = restoreCollection(snapshot.collections[kind], row)
    }
    return saved(undefined)
  })
  if (result.status !== 'failed') resetUndo.value = null
  return result
}

export interface ImportPreview {
  collections: CollectionRows
  run: RunRow
  steps: WalkNotes
  walkRevisions: Record<string, number>
}
export interface ImportSelection {
  collections: Checklist[]
  run: boolean
  steps: string[]
  saveMode?: 'continue' | 'rewind'
}
interface ImportUndo {
  collections: Partial<Record<Checklist, { before: CollectionRow; after: number }>>
  run?: { before: Run; after: number }
  walk: Record<string, { before: WalkNote | undefined; after: number }>
}
export const importUndo: ShallowRef<ImportUndo | null> = shallowRef(null)

export function previewProgress(): ImportPreview {
  return previewSnapshot(stored.value, collectWalk(stored.value.walk))
}

function previewSnapshot(snapshot: Snapshot, notes: WalkNotes): ImportPreview {
  return {
    collections: snapshot.collections,
    run: snapshot.run,
    steps: notes,
    walkRevisions: Object.fromEntries(
      Object.values(snapshot.walk).map(({ key, revision }: WalkRow): [string, number] => [key, revision]),
    ),
  }
}

export function sameWalkContent(first: WalkNote | undefined, second: WalkNote | undefined): boolean {
  return walkContent(first) === walkContent(second)
}

export async function applyProgress(
  incoming: Loaded,
  expected: ImportPreview,
  selection: ImportSelection,
): Promise<Result<void>> {
  const result: Result<ImportUndo> = await mutate((snapshot: Snapshot): Result<ImportUndo> => {
    if (
      selection.collections.some(
        (kind: Checklist): boolean =>
          snapshot.collections[kind].revision !== expected.collections[kind].revision,
      ) ||
      (selection.run && snapshot.run.revision !== expected.run.revision) ||
      selection.steps.some(
        (key: string): boolean => snapshot.walk[key]?.revision !== expected.walkRevisions[key],
      )
    )
      return conflict()
    let nextRun: Run | undefined = selection.run ? incoming.run : undefined
    const rewind: boolean = incoming.kind === 'slot' && selection.saveMode === 'rewind'
    if (nextRun && incoming.kind === 'slot') {
      if (rewind) nextRun = rewindReturnSave(nextRun)
      else {
        const aligned: ReturnType<typeof reconcileReturnSave> = reconcileReturnSave(
          snapshot.run.value,
          nextRun,
        )
        if (aligned.status !== 'ready') return conflict()
        nextRun = aligned.run
      }
    }
    const undo: ImportUndo = { collections: {}, walk: {} }
    for (const kind of selection.collections) {
      const before: CollectionRow = snapshot.collections[kind]
      let after: CollectionRow = before
      for (const id of incoming.progress[kind]) after = changeCollection(after, id, true)
      if (
        kind === 'images' &&
        incoming.kind !== 'slot' &&
        incoming.gallery &&
        comparable(after.gallery) !== comparable(incoming.gallery)
      )
        after = { ...after, gallery: incoming.gallery, revision: after.revision + 1 }
      if (after === before) continue
      undo.collections[kind] = { before, after: after.revision }
      snapshot.collections[kind] = after
    }
    const before: RunRow = snapshot.run
    if (nextRun) setRun(snapshot, nextRun, rewind)
    if (before !== snapshot.run) undo.run = { before: before.value, after: snapshot.run.revision }
    for (const key of selection.steps) {
      const next: WalkNote | undefined = incoming.steps?.[key]
      if (!next) continue
      const previous: WalkRow | undefined = snapshot.walk[key]
      writeWalk(snapshot, key, next)
      const row: WalkRow | undefined = snapshot.walk[key]
      if (row && row !== previous) undo.walk[key] = { before: previous?.value, after: row.revision }
    }
    return saved(undo)
  })
  if (result.status !== 'saved') return result
  const undo: ImportUndo = result.value
  if (undo.run || Object.keys(undo.collections).length || Object.keys(undo.walk).length)
    importUndo.value = undo
  return saved(undefined)
}

export async function undoImport(): Promise<Result<Checklist[]>> {
  const undo: ImportUndo | null = importUndo.value
  if (!undo) return conflict()
  const result: Result<Checklist[]> = await mutate((snapshot: Snapshot): Result<Checklist[]> => {
    const kinds: Checklist[] = progressKinds.filter((kind: Checklist): boolean => !!undo.collections[kind])
    if (
      kinds.some(
        (kind: Checklist): boolean => snapshot.collections[kind].revision !== undo.collections[kind]?.after,
      ) ||
      (undo.run && snapshot.run.revision !== undo.run.after) ||
      Object.entries(undo.walk).some(
        ([key, change]: [string, { after: number }]): boolean =>
          snapshot.walk[key]?.revision !== change.after,
      )
    )
      return conflict()
    for (const kind of kinds) {
      const change: { before: CollectionRow; after: number } | undefined = undo.collections[kind]
      if (!change) continue
      let row: CollectionRow = snapshot.collections[kind]
      for (const id of row.ids) {
        if (!change.before.ids.includes(id)) row = changeCollection(row, id, false)
      }
      if (comparable(row.gallery) !== comparable(change.before.gallery))
        row = { ...row, gallery: change.before.gallery, revision: row.revision + 1 }
      snapshot.collections[kind] = row
    }
    if (undo.run) setRun(snapshot, undo.run.before)
    for (const [key, change] of Object.entries(undo.walk)) writeWalk(snapshot, key, change.before)
    return saved(kinds)
  })
  if (result.status !== 'failed') importUndo.value = null
  return result
}

export async function readBackup(mode: 'saved' | 'temporary' = 'saved'): Promise<ImportPreview> {
  if (mode === 'temporary') {
    const notes: WalkNotes = {}
    for (const [key, row] of temporaryWalks.value) if (row.value) notes[key] = row.value
    return previewSnapshot(stored.value, notes)
  }
  if (storageStatus.value === 'unavailable') return previewProgress()
  return transact(
    'readonly',
    (snapshot: Snapshot): ImportPreview => previewSnapshot(snapshot, collectWalk(snapshot.walk)),
  )
}
