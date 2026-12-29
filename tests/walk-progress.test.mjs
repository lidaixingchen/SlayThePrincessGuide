import test from 'node:test'
import assert from 'node:assert/strict'
import { START, detailSteps } from '../src/domain/catalog.ts'
import {
  changeWalkProgress,
  readWalkProgress,
  mergeWalkNotes,
  undoWalkMerge,
  trackWalkImportChanges,
  walkImportChanges,
  parseWalkNotes,
  walkContextKey,
  walkSource,
} from '../src/domain/walk-progress.ts'

const steps = ['path', 'blade', 'stairs', 'goal'].map((id) => ({ id }))

test('导入后在伴随窗口勾选、改动位置、切换路线，撤销导入仍保留这些操作', () => {
  const before = { witch: { stepId: 'blade', complete: ['blade', 'path'] } }
  const imported = {
    witch: { stepId: 'stairs', complete: ['path', 'stairs'] },
    tower: { stepId: 'path', complete: ['path'] },
    razor: { stepId: 'path', complete: ['stairs'] },
  }
  const after = mergeWalkNotes(before, imported)
  const changes = walkImportChanges(before, imported)
  assert.deepEqual(undoWalkMerge(changes, after), before)
  const live = {
    ...after,
    witch: { stepId: 'goal', complete: ['goal', 'path', 'stairs'] },
    zch1: { stepId: 'path', complete: ['path'] },
    razor: { stepId: 'blade', complete: ['stairs'] },
  }
  trackWalkImportChanges(changes, after, live)
  assert.deepEqual(undoWalkMerge(changes, live), {
    witch: { stepId: 'goal', complete: ['goal', 'path'] },
    zch1: live.zch1,
    razor: { stepId: 'blade', complete: [] },
  })
})

test('撤销导入位置时仍保留导入后独立勾选的步骤', () => {
  const imported = { witch: { stepId: 'cabin', complete: ['cabin'] } }
  const current = { witch: { stepId: 'cabin', complete: ['cabin', 'path'] } }
  const changes = walkImportChanges({}, imported)
  trackWalkImportChanges(changes, imported, current)
  assert.deepEqual(undoWalkMerge(changes, current), {
    witch: { stepId: null, complete: ['path'] },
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

test('勾选完成和指定跟随位置各自独立', () => {
  const bookmarked = changeWalkProgress(undefined, steps, { type: 'go', index: 1 })
  assert.deepEqual(bookmarked, { stepId: 'blade', complete: [] })
  const completed = changeWalkProgress(bookmarked, steps, { type: 'check', index: 1 })
  const revisited = changeWalkProgress(completed, steps, { type: 'go', index: 0 })
  assert.deepEqual(revisited, { stepId: 'path', complete: ['blade'] })
  assert.deepEqual(changeWalkProgress(revisited, steps, { type: 'check', index: 1 }), {
    stepId: 'path',
    complete: [],
  })
  assert.equal(changeWalkProgress(revisited, steps, { type: 'go', index: steps.length }), revisited)
})

test('读取笔记时忽略目录中已删除或重复勾选的标识', () => {
  const raw = { stepId: 'removed', complete: ['path', 'stairs', 'stairs', 'removed'] }
  assert.deepEqual(readWalkProgress(raw, steps), { index: 0, complete: [0, 2] })
  assert.deepEqual(readWalkProgress(raw, []), { index: 0, complete: [] })
  assert.deepEqual(readWalkProgress(undefined, [steps[0], {}]), { index: 0, complete: [] })
})

test('合并攻略笔记保留本地阅读位置，按入口累积勾选并可重复导入', () => {
  const a = walkContextKey({ key: 'grey', origin: 'prisoner', track: null })
  const b = walkContextKey({ key: 'grey', origin: 'damsel', track: null })
  const local = { [a]: { stepId: 'stairs', complete: ['path', 'stairs'] } }
  const fresh = {
    [a]: { stepId: 'blade', complete: ['blade', 'stairs'] },
    [b]: { stepId: 'goal', complete: ['stairs'] },
  }
  const merged = mergeWalkNotes(local, parseWalkNotes(fresh))
  assert.deepEqual(merged, {
    [a]: { stepId: 'stairs', complete: ['blade', 'path', 'stairs'] },
    [b]: fresh[b],
  })
  assert.deepEqual(mergeWalkNotes(merged, fresh), merged)
  assert.deepEqual(local[a].complete, ['path', 'stairs'])
  assert.throws(() => parseWalkNotes({ [a]: { stepId: 'stairs', complete: 'stairs' } }))
  assert.throws(() => parseWalkNotes({ [a]: { index: 1, complete: [0] } }))
})

test('双入口路线的前置步骤根据入口查找游戏选项', () => {
  const parent = detailSteps('damsel')
  const scope = { key: 'grey', origin: 'damsel', track: null }
  assert.deepEqual(walkSource(scope, parent.length - 1), { key: 'damsel', origin: '' })
  assert.deepEqual(walkSource(scope, parent.length), { key: 'grey', origin: 'damsel' })
  assert.deepEqual(walkSource({ key: START, origin: '', track: null }, 0), { key: START, origin: '' })
})

test('步骤插入或换序时按稳定标识找到位置和完成标记', () => {
  const began = changeWalkProgress(undefined, steps, { type: 'go', index: 1 })
  const finished = changeWalkProgress(began, steps, { type: 'finish', index: 1 })
  assert.deepEqual(finished, { stepId: 'stairs', complete: ['blade'] })
  const changed = [steps[2], { id: 'landing' }, steps[0], steps[1], steps[3]]
  assert.deepEqual(readWalkProgress(finished, changed), { index: 0, complete: [3] })
})

test('完成只勾选指定步骤并向前跳过已完成步，重复请求不再改变进度', () => {
  const bookmarked = { stepId: 'path', complete: ['blade'] }
  const finished = changeWalkProgress(bookmarked, steps, { type: 'finish', index: 0 })
  assert.deepEqual(finished, { stepId: 'stairs', complete: ['blade', 'path'] })
  assert.equal(changeWalkProgress(finished, steps, { type: 'finish', index: 0 }), finished)
  const last = changeWalkProgress(bookmarked, steps, { type: 'finish', index: 3 })
  assert.deepEqual(last, { stepId: 'goal', complete: ['blade', 'goal'] })
  const skipped = changeWalkProgress({ stepId: 'stairs', complete: ['goal'] }, steps, {
    type: 'finish',
    index: 2,
  })
  assert.deepEqual(skipped, { stepId: 'goal', complete: ['goal', 'stairs'] })
})
