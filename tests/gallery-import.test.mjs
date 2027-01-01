import test from 'node:test'
import assert from 'node:assert/strict'
import 'fake-indexeddb/auto'
import { blankProgress } from '../src/domain/catalog.ts'
import { exportNotes, readFileData } from '../src/domain/import.ts'
import { blankRun } from '../src/domain/planner.ts'
import {
  applyProgress,
  importUndo,
  previewProgress,
  readBackup,
  refreshProgress,
  undoImport,
} from '../src/progress-store.ts'

test('备份合并保留单份画廊核对依据，并能撤销显式导入的新摘要', async () => {
  assert.equal(await refreshProgress(), true)
  const originalGallery = { menu: 'open', groups: { zch1: 'open' }, cells: { zch1_1: 'open' } }
  const incomingGallery = { menu: 'closed', groups: { zch1: 'closed' }, cells: { zch1_1: 'closed' } }
  const apply = async (images, gallery) => {
    const backup = exportNotes({ ...blankProgress(), images }, blankRun(), {}, gallery)
    const file = await readFileData(Buffer.from(backup))
    const result = await applyProgress(file, previewProgress(), {
      collections: ['images'],
      run: false,
      steps: [],
    })
    assert.equal(result.status, 'saved')
    return (await readBackup()).collections.images
  }

  const original = await apply(['zch1_1'], originalGallery)
  assert.deepEqual(original.gallery, originalGallery)
  const existingUndo = importUndo.value
  assert.deepEqual(await apply(['zch1_1']), original)
  assert.deepEqual(await apply([]), original)
  assert.equal(importUndo.value, existingUndo)

  const merged = await apply(['zch1_2'])
  assert.deepEqual(merged.ids, ['zch1_1', 'zch1_2'])
  assert.deepEqual(merged.gallery, originalGallery)
  assert.equal((await undoImport()).status, 'saved')
  assert.deepEqual((await readBackup()).collections.images.ids, original.ids)
  assert.deepEqual((await readBackup()).collections.images.gallery, originalGallery)

  const replaced = await apply([], incomingGallery)
  assert.deepEqual(replaced.ids, original.ids)
  assert.deepEqual(replaced.gallery, incomingGallery)
  assert.equal((await undoImport()).status, 'saved')
  assert.deepEqual((await readBackup()).collections.images.gallery, originalGallery)
})
