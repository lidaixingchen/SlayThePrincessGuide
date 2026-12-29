import test from 'node:test'
import assert from 'node:assert/strict'
import { walkContextKey } from '../src/domain/walk-progress.ts'

const storageKey = 'princess-guide.reading-notes'
const chapter = { key: 'zch1', origin: '', track: null }
const goal = { ...chapter, track: { kind: 'memory', id: 'zch1_1' } }
const steps = ['path', 'cabin', 'stairs'].map((id) => ({ id }))
const chapterKey = walkContextKey(chapter)
const goalKey = walkContextKey(goal)
const storage = new Map()

globalThis.window = new EventTarget()
globalThis.document = { documentElement: { dataset: {} }, createElement: () => ({}) }
globalThis.history = { state: null, replaceState: () => {} }
Object.defineProperty(globalThis, 'localStorage', {
  value: {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
  },
})

const walk = await import('../src/walk.ts')
const { canUndoWalk, getWalkProgress, undoWalk, updateWalkProgress, saveWalkNotes } = walk

test('撤销最近完成或勾选，保留其他目标和后来指定的跟随位置', () => {
  saveWalkNotes({})
  updateWalkProgress(chapter, steps, { type: 'finish', index: 0 })
  updateWalkProgress(goal, steps, { type: 'finish', index: 0 })
  assert.deepEqual(getWalkProgress(chapter, steps), { index: 1, complete: [0] })
  assert.equal(canUndoWalk(chapter), true)
  undoWalk(chapter, steps)
  assert.deepEqual(getWalkProgress(chapter, steps), { index: 0, complete: [] })
  assert.deepEqual(getWalkProgress(goal, steps), { index: 1, complete: [0] })
  assert.equal(canUndoWalk(chapter), false)
  assert.equal(canUndoWalk(goal), true)

  updateWalkProgress(chapter, steps, { type: 'check', index: 1 })
  updateWalkProgress(chapter, steps, { type: 'go', index: 2 })
  undoWalk(chapter, steps)
  assert.deepEqual(getWalkProgress(chapter, steps), { index: 2, complete: [] })
})

test('同路线导入及撤销导入保留其他目标，撤销完成不会覆盖导入', () => {
  saveWalkNotes({})
  updateWalkProgress(chapter, steps, { type: 'finish', index: 0 })
  updateWalkProgress(goal, steps, { type: 'check', index: 1 })
  const imported = { [chapterKey]: { stepId: 'stairs', complete: ['stairs'] } }
  walk.applyWalkImport(imported)
  assert.equal(canUndoWalk(chapter), false)
  assert.equal(canUndoWalk(goal), true)
  undoWalk(chapter, steps)
  assert.deepEqual(getWalkProgress(chapter, steps), { index: 1, complete: [0, 2] })
  updateWalkProgress(goal, steps, { type: 'go', index: 2 })
  walk.undoWalkImport()
  assert.deepEqual(getWalkProgress(chapter, steps), { index: 1, complete: [0] })
  assert.deepEqual(getWalkProgress(goal, steps), { index: 2, complete: [1] })
})

test('同步其他窗口只取消相应路线的撤销，也处理尚未派发的存储事件', () => {
  saveWalkNotes({})
  updateWalkProgress(chapter, steps, { type: 'finish', index: 0 })
  updateWalkProgress(goal, steps, { type: 'check', index: 1 })
  const remote = {
    ...walk.walkNotes.value,
    [chapterKey]: { stepId: 'stairs', complete: ['path', 'stairs'] },
  }
  storage.set(storageKey, JSON.stringify(remote))
  window.dispatchEvent(Object.assign(new Event('storage'), { key: storageKey }))
  assert.equal(canUndoWalk(chapter), false)
  assert.equal(canUndoWalk(goal), true)
  assert.deepEqual(getWalkProgress(chapter, steps), { index: 2, complete: [0, 2] })

  storage.set(
    storageKey,
    JSON.stringify({ ...remote, [goalKey]: { stepId: 'stairs', complete: ['cabin'] } }),
  )
  undoWalk(goal, steps)
  assert.equal(canUndoWalk(goal), false)
  assert.deepEqual(getWalkProgress(goal, steps), { index: 2, complete: [1] })
})

test('目录开关跨路线及刷新保留，并按阅读方式分别记住', async () => {
  assert.equal(walk.getWalkDisplay(chapter, 'full'), 'all')
  assert.equal(walk.getWalkDisplay(chapter, 'first'), 'step')
  walk.setWalkDisplay(chapter, 'full', 'step')
  walk.setWalkDisplay(chapter, 'first', 'all')
  assert.equal(walk.getWalkDisplay(goal, 'full'), 'step')

  const reloaded = await import('../src/walk.ts?reload')
  assert.equal(reloaded.getWalkDisplay(goal, 'full'), 'step')
  assert.equal(reloaded.getWalkDisplay(goal, 'first'), 'all')
})

test('撤销导入保留重新完成的步骤和主动移回的位置', () => {
  saveWalkNotes({})
  walk.applyWalkImport({ [chapterKey]: { stepId: 'cabin', complete: ['path', 'cabin'] } })
  updateWalkProgress(chapter, steps, { type: 'reopen', index: 1 })
  updateWalkProgress(chapter, steps, { type: 'finish', index: 1 })
  updateWalkProgress(chapter, steps, { type: 'go', index: 1 })
  walk.undoWalkImport()
  assert.deepEqual(getWalkProgress(chapter, steps), { index: 1, complete: [1] })
})

test('撤销导入识别跨窗口事件里回到相同值的完成和位置改动', () => {
  saveWalkNotes({})
  walk.applyWalkImport({ [chapterKey]: { stepId: 'cabin', complete: ['path', 'cabin'] } })
  const same = storage.get(storageKey)
  const temporary = JSON.stringify({ [chapterKey]: { stepId: 'stairs', complete: ['path'] } })
  window.dispatchEvent(
    Object.assign(new Event('storage'), { key: storageKey, oldValue: same, newValue: temporary }),
  )
  window.dispatchEvent(
    Object.assign(new Event('storage'), { key: storageKey, oldValue: temporary, newValue: same }),
  )
  walk.undoWalkImport()
  assert.deepEqual(getWalkProgress(chapter, steps), { index: 1, complete: [1] })
})

test('两次取消完成在两窗口交错执行，第二次读取最新存档后保持未完成', async () => {
  saveWalkNotes({})
  updateWalkProgress(chapter, steps, { type: 'finish', index: 0 })
  const peer = await import('../src/walk.ts?peer')
  peer.updateWalkProgress(chapter, steps, { type: 'reopen', index: 0 })
  assert.deepEqual(peer.getWalkProgress(chapter, steps), { index: 1, complete: [] })
  assert.deepEqual(getWalkProgress(chapter, steps), { index: 1, complete: [0] })
  updateWalkProgress(chapter, steps, { type: 'reopen', index: 0 })
  assert.deepEqual(getWalkProgress(chapter, steps), { index: 1, complete: [] })
  assert.equal(canUndoWalk(chapter), false)
  assert.equal(peer.canUndoWalk(chapter), true)
})
