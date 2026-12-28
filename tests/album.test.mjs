import assert from 'node:assert/strict'
import { test } from 'node:test'
import { albumNeighbor, canReadAlbumEntry } from '../src/domain/album.ts'

test('详情按打开时的结果顺序浏览，标记变化后保留当前格位', () => {
  const entries = ['zch1_1', 'zch1_3', 'zch1_4', 'thorn_1']
  const marked = new Set(['zch1_1', 'zch1_4'])
  const missing = (id) => !marked.has(id)
  assert.equal(albumNeighbor(entries, 'zch1_1', 1, missing), 'zch1_3')
  assert.equal(albumNeighbor(entries, 'zch1_3', 1, missing), 'thorn_1')
  assert.equal(albumNeighbor(entries, 'thorn_1', -1, missing), 'zch1_3')
  assert.equal(albumNeighbor(entries, 'zch1_3', -1, missing), undefined)
  assert.equal(albumNeighbor(entries, 'thorn_1', 1, missing), undefined)
  assert.equal(albumNeighbor(entries, 'zch1_2', 1, missing), undefined)
})

test('初见与查漏需收集或主动揭示，完整攻略直接展示', () => {
  for (const mode of ['first', 'collect']) {
    assert.equal(canReadAlbumEntry(mode, false), false)
    assert.equal(canReadAlbumEntry(mode, true), true)
    assert.equal(canReadAlbumEntry(mode, false, true), true)
  }
  assert.equal(canReadAlbumEntry('full', false), true)
})
