import assert from 'node:assert/strict'
import test from 'node:test'
import { IDBFactory } from 'fake-indexeddb'
import { blankRun, record, startRun } from '../src/domain/planner.ts'
import { blankProgress } from '../src/domain/catalog.ts'
import { originalRecords, readerData, READER_KEY } from '../src/journal.ts'

const original = 'princess-guide.journal'
const reader = 'princess-guide.reader'
const notes = 'princess-guide.reading-notes'
const progress = { images: ['zch1_1'], badges: ['ACH_RAZOR'], vessels: [] }
const run = record(startRun(), 'tower-submit')

async function loadJournal(name, value, { seed, earlier } = {}) {
  const storage = new Map([[notes, '{"witch":"chapter"}']])
  if (value) storage.set(original, value)
  if (earlier) storage.set(reader, earlier)
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: (key) => storage.get(key) ?? null },
  })
  globalThis.indexedDB = new IDBFactory()
  if (seed) await seed()
  const store = await import('../src/progress-store.ts?' + name)
  assert.equal(await store.refreshProgress(), true)
  assert.equal(storage.get(original), value)
  assert.equal(storage.get(reader), earlier)
  return store
}

function seedDatabase(initialize) {
  return () =>
    new Promise((resolve, reject) => {
      const request = indexedDB.open('stp-guide-progress', 1)
      request.onupgradeneeded = () => {
        const db = request.result
        for (const name of ['collections', 'run', 'walk']) db.createObjectStore(name)
        initialize?.(request.transaction)
      }
      request.onerror = () => reject(request.error)
      request.onsuccess = () => {
        request.result.close()
        resolve()
      }
    })
}

test('正式版阅读记录中的周目按已有交付载入，空白周目保持未记录', async () => {
  const recorded = { slots: run.slots, away: [], locks: [], empty: 0, cruel: 0 }
  const earlier = JSON.stringify({ progress, run: recorded })
  const first = await loadJournal('release', undefined, { earlier })
  assert.notEqual(READER_KEY, reader)
  assert.equal(readerData(), earlier)
  assert.deepEqual(first.progress.value, progress)
  assert.deepEqual(first.run.value, { ...blankRun(), ...recorded, source: 'imported' })
  assert.equal(originalRecords()[reader], earlier)
  const empty = await loadJournal('blank', undefined, {
    earlier: JSON.stringify({ progress, run: { ...recorded, slots: [] } }),
  })
  assert.deepEqual(empty.run.value, blankRun())
})

test('已有空库可接收原始记录，进度库中主动清除的周目保持清空', async () => {
  const value = JSON.stringify({ progress, run })
  const earlier = JSON.stringify({ progress: blankProgress(), run: blankRun() })
  const empty = await loadJournal('empty', value, { seed: seedDatabase(), earlier })
  assert.deepEqual(empty.progress.value, progress)
  assert.deepEqual(empty.run.value, run)
  assert.equal(readerData(), value)
  assert.equal(originalRecords()[original], value)
  assert.equal(originalRecords()[reader], earlier)
  const cleared = await loadJournal('cleared', value, {
    seed: seedDatabase((tx) => tx.objectStore('run').put({ revision: 2, value: blankRun() }, 'current')),
  })
  assert.deepEqual(cleared.run.value, blankRun())
  assert.equal(cleared.runRevision.value, 2)
  assert.deepEqual(cleared.progress.value, blankProgress())
})

test('仅保存阅读偏好的手记继续查找原始进度，设置与损坏的记录保持独立', async () => {
  const earlier = JSON.stringify({ progress, run })
  const settings = JSON.stringify({ preferences: {}, view: {} })
  const store = await loadJournal('settings', settings, { earlier })
  assert.deepEqual(store.run.value, run)
  assert.deepEqual(store.progress.value, progress)
  assert.equal(readerData(), settings)
  assert.deepEqual(originalRecords(), { [reader]: earlier, [notes]: '{"witch":"chapter"}' })
  await loadJournal('damaged', '{', { earlier })
  assert.equal(originalRecords()[original], '{')
})

test('已经创建但还没有进度表的库可完成初始化', async () => {
  const seed = () =>
    new Promise((resolve, reject) => {
      const request = indexedDB.open('stp-guide-progress')
      request.onerror = () => reject(request.error)
      request.onsuccess = () => {
        request.result.close()
        resolve()
      }
    })
  const store = await loadJournal('stores', JSON.stringify({ progress, run }), { seed })
  assert.deepEqual(store.progress.value, progress)
  assert.deepEqual(store.run.value, run)
})

test('首次建库接收有效收集和周目，原始分步手记保留在本机', async () => {
  const journal = JSON.stringify({
    progress: { ...progress, images: ['zch1_1', 'unknown', 'zch1_1'] },
    run,
  })
  const store = await loadJournal('first', journal)
  assert.deepEqual(store.progress.value, progress)
  assert.deepEqual(store.run.value, run)
  assert.deepEqual(store.walkNotes.value, {})
  const saved = await store.readBackup()
  assert.equal(saved.collections.images.changed.zch1_1, saved.collections.images.revision)
  assert.equal((await store.commitRun(store.runRevision.value, blankRun())).status, 'saved')
  const reopened = await import('../src/progress-store.ts?reopen')
  assert.equal(await reopened.refreshProgress(), true)
  assert.deepEqual(reopened.run.value, blankRun())
  assert.deepEqual(reopened.progress.value, progress)
})

test('周目与收集独立校验，损坏的原始记录不阻塞建库', async () => {
  const collections = await loadJournal(
    'collections',
    JSON.stringify({ progress, run: { source: 'other' } }),
  )
  assert.deepEqual(collections.progress.value, progress)
  assert.deepEqual(collections.run.value, blankRun())
  const planner = await loadJournal('run', JSON.stringify({ progress: {}, run }))
  assert.deepEqual(planner.progress.value, blankProgress())
  assert.deepEqual(planner.run.value, run)
  const invalid = await loadJournal('invalid', '{')
  assert.deepEqual(invalid.progress.value, blankProgress())
  assert.deepEqual(invalid.run.value, blankRun())
})
