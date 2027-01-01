import assert from 'node:assert/strict'
import test from 'node:test'
import { START, detailSteps } from '../src/domain/catalog.ts'
import {
  mergeWalkNotes,
  parseWalkNotes,
  readWalkProgress,
  startWalkAt,
  walkContextKey,
  walkSource,
} from '../src/domain/walk-progress.ts'
import { confirmWalkAction, createWalkRoute, currentWalkActions } from '../src/domain/walk-actions.ts'

const steps = ['path', 'blade', 'stairs', 'goal'].map((id) => ({ id }))
const firstChapter = { key: START, origin: '', track: null }
const route = createWalkRoute(firstChapter, steps, () => () => undefined)

test('同一地名的不同来路、目标和走法分别保存', () => {
  const first = { key: 'grey', origin: 'damsel', track: null }
  const keys = [
    first,
    { ...first, key: START },
    { ...first, origin: 'prisoner' },
    { ...first, branch: '另一个起点' },
    { ...first, track: { kind: 'memory', id: 'a' } },
    { ...first, track: { kind: 'achievement', id: 'a' } },
    { ...first, track: { kind: 'memory', id: 'b' } },
  ].map(walkContextKey)
  assert.equal(new Set(keys).size, keys.length)
  assert.equal(keys[0], walkContextKey({ ...first }))
})

test('只根据本次操作派生完成步骤，插入步骤仍按标识追踪', () => {
  const resumed = startWalkAt(undefined, steps, 1)
  const chosen = currentWalkActions(route, resumed)[0]
  const note = confirmWalkAction(route, resumed, chosen)
  assert.deepEqual(readWalkProgress(note, steps), { index: 2, complete: [1], finished: false })
  const changed = [steps[2], { id: 'landing' }, steps[0], steps[1], steps[3]]
  assert.deepEqual(readWalkProgress(note, changed), { index: 0, complete: [3], finished: false })
})

test('导入合并按路线保留原有实际走法且重复合并幂等', () => {
  const a = walkContextKey({ key: 'grey', origin: 'prisoner', track: null })
  const b = walkContextKey({ key: 'grey', origin: 'damsel', track: null })
  const local = { [a]: startWalkAt(undefined, steps, 2) }
  const fresh = { [a]: startWalkAt(undefined, steps, 1), [b]: startWalkAt(undefined, steps, 3) }
  const merged = mergeWalkNotes(local, parseWalkNotes(fresh))
  assert.deepEqual(merged, { [a]: local[a], [b]: fresh[b] })
  assert.deepEqual(mergeWalkNotes(merged, fresh), merged)
})

test('解析拒绝过时集合、断裂序列和伪造的当前菜单', () => {
  const action = currentWalkActions(route)[0]
  const note = confirmWalkAction(route, undefined, action)
  assert.deepEqual(parseWalkNotes({ route: note }), { route: note })
  assert.throws(() => parseWalkNotes({ route: { stepId: 'blade', complete: ['path'] } }))
  assert.throws(() => parseWalkNotes({ route: { ...note, cursor: 'stairs' } }))
  assert.throws(() =>
    parseWalkNotes({ route: { ...note, history: [{ ...note.history[0], occurrence: 1 }] } }),
  )
})

test('双入口路线的前置步骤根据入口查找游戏选项', () => {
  const parent = detailSteps('damsel')
  const scope = { key: 'grey', origin: 'damsel', track: null }
  assert.deepEqual(walkSource(scope, parent.length - 1), { key: 'damsel', origin: '' })
  assert.deepEqual(walkSource(scope, parent.length), { key: 'grey', origin: 'damsel' })
  assert.deepEqual(walkSource(firstChapter, 0), { key: START, origin: '' })
})
