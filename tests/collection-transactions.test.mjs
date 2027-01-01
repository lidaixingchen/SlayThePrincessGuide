import test from 'node:test'
import assert from 'node:assert/strict'
import { IDBFactory } from 'fake-indexeddb'
import { blankProgress, detailSteps } from '../src/domain/catalog.ts'
import { exportNotes, readFileData } from '../src/domain/import.ts'
import { record, startRun } from '../src/domain/planner.ts'
import { walkContextKey } from '../src/domain/walk-progress.ts'

async function openTabs(context) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB')
  globalThis.indexedDB = new IDBFactory()
  context.after(() => {
    if (previous) Object.defineProperty(globalThis, 'indexedDB', previous)
    else delete globalThis.indexedDB
  })
  const label = encodeURIComponent(context.name)
  const first = await import(`../src/progress-store.ts?${label}=first`)
  const second = await import(`../src/progress-store.ts?${label}=second`)
  assert.equal(await first.refreshProgress(), true)
  assert.equal(await second.refreshProgress(), true)
  return [first, second]
}

async function mark(tab, kind, id) {
  const row = tab.previewProgress().collections[kind]
  assert.equal((await tab.commitMark(kind, id, !row.ids.includes(id), row.cleared)).status, 'saved')
}

const walkKey = walkContextKey({ key: 'witch', origin: '', track: null })
const [routeStart, manualStart] = detailSteps('witch').map((step) => step.id)
const walkNote = (kind, stepId) => ({ revision: 0, start: { kind, stepId }, cursor: stepId, history: [] })
const incomingNote = walkNote('route', routeStart)
const editedNote = walkNote('manual', manualStart)
const editedRun = record(startRun(), 'stranger-merge')
const selection = { collections: ['images'], run: true, steps: [walkKey] }

function readImport() {
  return readFileData(
    Buffer.from(
      exportNotes({ ...blankProgress(), images: ['zch1_2'] }, startRun(), { [walkKey]: incomingNote }),
    ),
  )
}

async function editRun(tab) {
  assert.equal((await tab.commitRun(tab.previewProgress().run.revision, editedRun)).status, 'saved')
}

async function editWalk(tab) {
  assert.equal(await tab.commitWalk(walkKey, tab.previewProgress().steps[walkKey], editedNote), true)
}

for (const [label, edit] of [
  ['收集记录', (tab) => mark(tab, 'images', 'zch1_1')],
  ['周目', editRun],
  ['路线书签', editWalk],
]) {
  test(`另一窗口修改${label}后，导入或撤销保持所有已保存项目`, async (context) => {
    const [first, second] = await openTabs(context)
    const incoming = await readImport()
    const stale = first.previewProgress()
    await edit(second)
    const edited = await second.readBackup()
    assert.deepEqual(await first.applyProgress(incoming, stale, selection), { status: 'conflict' })
    assert.deepEqual(await second.readBackup(), edited)
    assert.equal(first.importUndo.value, null)

    assert.equal((await first.applyProgress(incoming, first.previewProgress(), selection)).status, 'saved')
    assert.equal(await second.refreshProgress(), true)
    await edit(second)
    const latest = await second.readBackup()
    assert.deepEqual(await first.undoImport(), { status: 'conflict' })
    assert.deepEqual(await second.readBackup(), latest)
    assert.equal(first.importUndo.value, null)
  })
}

test('撤销一并恢复导入前的周目和路线书签，只移除本次新增的收集', async (context) => {
  const [first, second] = await openTabs(context)
  await mark(first, 'images', 'zch1_1')
  await editRun(first)
  await editWalk(first)
  const before = first.previewProgress()

  assert.equal((await first.applyProgress(await readImport(), before, selection)).status, 'saved')
  const applied = await second.readBackup()
  assert.deepEqual(applied.collections.images.ids, ['zch1_1', 'zch1_2'])
  assert.deepEqual(applied.run.value, startRun())
  assert.deepEqual(applied.steps[walkKey], { ...incomingNote, revision: applied.walkRevisions[walkKey] })

  await mark(second, 'badges', 'ACH_RAZOR')
  assert.deepEqual(await first.undoImport(), { status: 'saved', value: ['images'] })
  const restored = await second.readBackup()
  assert.deepEqual(restored.collections.images.ids, before.collections.images.ids)
  assert.deepEqual(restored.collections.badges.ids, ['ACH_RAZOR'])
  assert.deepEqual(restored.run.value, before.run.value)
  assert.ok(restored.run.revision > applied.run.revision)
  assert.deepEqual(restored.steps[walkKey], {
    ...before.steps[walkKey],
    revision: restored.walkRevisions[walkKey],
  })
  assert.ok(restored.walkRevisions[walkKey] > applied.walkRevisions[walkKey])
})

test('重置拒绝过期预览，撤销保留期间更新的其他类别', async (context) => {
  const [first, second] = await openTabs(context)
  await mark(first, 'images', 'zch1_1')
  const stale = first.previewProgress().collections
  await mark(second, 'badges', 'ACH_RAZOR')
  const edited = await second.readBackup()
  assert.deepEqual(await first.resetCollections({ images: stale.images, badges: stale.badges }), {
    status: 'conflict',
  })
  assert.deepEqual(await second.readBackup(), edited)
  assert.equal(first.canUndoReset.value, false)

  const { images } = first.previewProgress().collections
  assert.equal((await first.resetCollections({ images })).status, 'saved')
  assert.deepEqual((await second.readBackup()).collections.images.ids, [])
  assert.equal(first.canUndoReset.value, true)
  await mark(second, 'badges', 'ACH_WINDOW')
  assert.equal((await first.undoReset()).status, 'saved')
  const restored = await second.readBackup()
  assert.deepEqual(restored.collections.images.ids, images.ids)
  assert.deepEqual(restored.collections.badges.ids, ['ACH_RAZOR', 'ACH_WINDOW'])
  assert.equal(first.canUndoReset.value, false)
})

for (const [label, edit] of [
  ['同一类别被重新标记', (tab) => mark(tab, 'images', 'zch1_2')],
  [
    '另一类别再次重置',
    async (tab) => {
      const { badges } = tab.previewProgress().collections
      assert.equal((await tab.resetCollections({ badges })).status, 'saved')
    },
  ],
]) {
  test(`${label}后，不能撤销较早的重置`, async (context) => {
    const [first, second] = await openTabs(context)
    await mark(first, 'images', 'zch1_1')
    await mark(first, 'badges', 'ACH_RAZOR')
    const { images } = first.previewProgress().collections
    assert.equal((await first.resetCollections({ images })).status, 'saved')
    assert.equal(await second.refreshProgress(), true)
    await edit(second)
    const latest = await second.readBackup()
    assert.deepEqual(await first.undoReset(), { status: 'conflict' })
    assert.deepEqual(await second.readBackup(), latest)
    assert.equal(first.canUndoReset.value, false)
  })
}
