import test from 'node:test'
import assert from 'node:assert/strict'
import { START, detailSteps } from '../src/domain/catalog.ts'
import {
  changeWalkProgress,
  emptyWalkProgress,
  readWalkProgress,
  mergeWalkNotes,
  undoWalkMerge,
  parseWalkNotes,
  walkContextKey,
  walkSource,
} from '../src/domain/walk-progress.ts'
test('导入后在伴随窗口勾选、改动位置、切换路线，撤销导入仍保留这些操作', () => {
  const before = { witch: { index: 1, complete: [0, 1] } }
  const imported = {
    witch: { index: 2, complete: [0, 2] },
    tower: { index: 0, complete: [0] },
    razor: { index: 0, complete: [2] },
  }
  const after = mergeWalkNotes(before, imported)
  assert.deepEqual(undoWalkMerge(before, imported, after), before)
  const live = {
    ...after,
    witch: { index: 3, complete: [0, 2, 3] },
    zch1: { index: 0, complete: [0] },
    razor: { index: 1, complete: [2] },
  }
  assert.deepEqual(undoWalkMerge(before, imported, live), {
    witch: { index: 3, complete: [0, 3] },
    zch1: live.zch1,
    razor: { index: 1, complete: [] },
  })
})

test('不同章节入口、目标和目标类型分别保存进度', () => {
  const first = { key: 'grey', origin: 'damsel', track: null }
  const keys = [
    first,
    { ...first, key: START },
    { ...first, origin: 'prisoner' },
    { ...first, track: { kind: 'memory', id: 'a' } },
    { ...first, track: { kind: 'achievement', id: 'a' } },
    { ...first, track: { kind: 'memory', id: 'b' } },
  ].map(walkContextKey)
  assert.equal(new Set(keys).size, keys.length)
  assert.equal(keys[0], walkContextKey({ ...first }))
})

test('勾选完成和浏览步骤各自独立，切换前后不误改其他步骤', () => {
  const bookmarked = changeWalkProgress(emptyWalkProgress(), 3, { type: 'go', index: 1 })
  assert.deepEqual(bookmarked, { index: 1, complete: [] })
  const completed = changeWalkProgress(bookmarked, 3, { type: 'check', index: 1 })
  const revisited = changeWalkProgress(completed, 3, { type: 'go', index: 0 })
  assert.deepEqual(revisited, { index: 0, complete: [1] })
  assert.deepEqual(changeWalkProgress(revisited, 3, { type: 'check', index: 1 }), emptyWalkProgress())
  assert.deepEqual(changeWalkProgress(revisited, 3, { type: 'go', index: 3 }), revisited)
})

test('读取窗口之间的已保存数据时按当前步骤数调整进度', () => {
  const raw = { index: 4, complete: [0, 2, 2, 3] }
  assert.deepEqual(readWalkProgress(raw, 3), { index: 2, complete: [0, 2] })
  assert.deepEqual(readWalkProgress(raw, 0), emptyWalkProgress())
  assert.deepEqual(readWalkProgress(undefined, 3), emptyWalkProgress())
})

test('合并攻略笔记保留本地阅读位置，按入口累积勾选并可重复导入', () => {
  const a = walkContextKey({ key: 'grey', origin: 'prisoner', track: null })
  const b = walkContextKey({ key: 'grey', origin: 'damsel', track: null })
  const local = { [a]: { index: 2, complete: [0, 2] } }
  const fresh = { [a]: { index: 1, complete: [1, 2] }, [b]: { index: 4, complete: [3] } }
  const merged = mergeWalkNotes(local, parseWalkNotes(fresh))
  assert.deepEqual(merged, { [a]: { index: 2, complete: [0, 1, 2] }, [b]: fresh[b] })
  assert.deepEqual(mergeWalkNotes(merged, fresh), merged)
  assert.deepEqual(local[a].complete, [0, 2])
  assert.throws(() => parseWalkNotes({ [a]: { index: 2, complete: '3' } }))
})

test('双入口路线的前置步骤根据入口查找游戏选项', () => {
  const parent = detailSteps('damsel')
  const scope = { key: 'grey', origin: 'damsel', track: null }
  assert.deepEqual(walkSource(scope, parent.length - 1), { key: 'damsel', origin: '' })
  assert.deepEqual(walkSource(scope, parent.length), { key: 'grey', origin: 'damsel' })
  assert.deepEqual(walkSource({ key: START, origin: '', track: null }, 0), { key: START, origin: '' })
})
