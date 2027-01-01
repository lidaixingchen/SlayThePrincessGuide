import test from 'node:test'
import assert from 'node:assert/strict'
import {
  changeCollection,
  clearCollection,
  emptyCollection,
  restoreCollection,
} from '../src/domain/collection.ts'
import {
  commitWalk,
  discardTemporaryWalks,
  readBackup,
  refreshProgress,
  recoverWalk,
  storageStatus,
  walkIssues,
  walkNotes,
} from '../src/progress-store.ts'
import {
  beginOpening,
  confirmScriptTurn,
  scriptWalkKey,
  scriptTurns,
  restoreScriptWalk,
} from '../src/domain/route-session.ts'
import { detailSteps } from '../src/domain/catalog.ts'

test('存储恢复后仍显示临时跟随，并允许分别导出库内记录和临时记录', async () => {
  const key = JSON.stringify(['witch', '', null, null])
  const [cabin, choice] = detailSteps('witch').map((step) => step.id)
  const saved = {
    revision: 2,
    start: { kind: 'route', stepId: cabin },
    cursor: cabin,
    history: [],
  }
  const temporary = {
    revision: 0,
    start: { kind: 'manual', stepId: choice },
    cursor: choice,
    history: [],
  }
  storageStatus.value = 'unavailable'
  assert.equal(await commitWalk(key, undefined, temporary), true)
  const advanced = walkNotes.value[key]
  const request = (result) => {
    const call = { result }
    queueMicrotask(() => call.onsuccess())
    return call
  }
  const start = beginOpening()
  const first = scriptTurns(restoreScriptWalk(start)).find((turn) => !turn.result.preview)
  const good = confirmScriptTurn(start, first)
  const broken = structuredClone(good)
  broken.history[0].transition.destination = 'other'
  const script = { key: scriptWalkKey, revision: broken.revision, value: broken }
  globalThis.indexedDB = {
    open() {
      return request({
        transaction() {
          const transaction = {
            objectStore() {
              return {
                get: () => request(undefined),
                getAll: () =>
                  request(structuredClone([{ key, revision: saved.revision, value: saved }, script])),
                put: (row, id) => {
                  assert.equal(id, scriptWalkKey)
                  Object.assign(script, structuredClone(row))
                },
              }
            },
          }
          setImmediate(() => transaction.oncomplete())
          return transaction
        },
      })
    },
  }
  assert.equal(await refreshProgress(), true)
  assert.deepEqual(walkNotes.value[key], advanced)
  assert.equal(walkNotes.value[scriptWalkKey], undefined)
  assert.equal(walkIssues.value[scriptWalkKey].step, 1)
  assert.deepEqual((await readBackup()).steps[scriptWalkKey], broken)
  const issue = walkIssues.value[scriptWalkKey]
  assert.equal(await recoverWalk(scriptWalkKey, issue.revision), true)
  assert.deepEqual(walkNotes.value[scriptWalkKey].history, [])
  assert.equal(await recoverWalk(scriptWalkKey, issue.revision), false)
  script.value = { ...good, revision: ++script.revision }
  assert.equal(await refreshProgress(), true)
  assert.deepEqual(walkIssues.value, {})
  assert.deepEqual(walkNotes.value[scriptWalkKey], script.value)
  assert.deepEqual((await readBackup()).steps[key], saved)
  assert.deepEqual((await readBackup('temporary')).steps[key], advanced)
  assert.equal(await commitWalk(key, advanced, { ...saved, revision: 0 }), true)
  assert.deepEqual((await readBackup()).steps[key], saved)
  assert.equal((await readBackup('temporary')).steps[key].cursor, cabin)
  discardTemporaryWalks()
  assert.deepEqual(walkNotes.value[key], saved)
})

test('逐项设置合并不同记忆，重复设置保留原修订和项目变更序号', () => {
  const first = changeCollection(emptyCollection(), 'zch1_1', true)
  const second = changeCollection(first, 'zch1_2', true)
  assert.deepEqual(second.ids, ['zch1_1', 'zch1_2'])
  assert.equal(second.changed.zch1_1, first.revision)
  assert.equal(second.changed.zch1_2, second.revision)
  assert.equal(changeCollection(second, 'zch1_1', true), second)
})

test('同数量更新改变类别修订，重置和撤销各改变清除序号', () => {
  const before = changeCollection(emptyCollection(), 'zch1_1', true)
  const updated = changeCollection(changeCollection(before, 'zch1_1', false), 'zch1_2', true)
  assert.equal(before.ids.length, updated.ids.length)
  assert.notEqual(before.revision, updated.revision)
  const reset = clearCollection(updated)
  const restored = restoreCollection(reset, updated)
  assert.deepEqual(reset.ids, [])
  assert.deepEqual(restored.ids, updated.ids)
  assert.ok(reset.cleared > updated.cleared)
  assert.ok(restored.cleared > reset.cleared)
  assert.equal(restored.changed.zch1_2, restored.revision)
})

test('只有画廊摘要时也能清除记忆，撤销恢复原核对证据', () => {
  const gallery = { menu: 'open', groups: { zch1: 'open' }, cells: { zch1_1: 'closed' } }
  const before = { ...emptyCollection(), gallery }
  const reset = clearCollection(before)
  assert.equal(reset.gallery, undefined)
  assert.deepEqual(restoreCollection(reset, before).gallery, gallery)
})
