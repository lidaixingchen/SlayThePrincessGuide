import assert from 'node:assert/strict'
import { test } from 'node:test'
import { albumNeighbor, albumRelations, canReadAlbumEntry } from '../src/domain/album.ts'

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

test('棘刺亲吻的三个目标共享同次触发，交付成就归入另一个时点', () => {
  const items = ['thorn_15', 'thorn_16', 'ACH_THORN_KISS']
  for (const id of items) {
    const groups = albumRelations(id, { level: 4, origin: 'witch', smitten: true })
    const byRelation = Object.fromEntries(groups.map(({ relation, items }) => [relation, items]))
    assert.deepEqual(
      byRelation.together.map(({ item }) => item.id).sort(),
      items.filter((other) => other !== id).sort(),
    )
    assert.ok(!groups.some(({ items }) => items.some(({ item }) => item.id === 'ACH_THORN')))
    assert.deepEqual(albumRelations(id, { level: 2 }), [])
  }
  const delivery = albumRelations('ACH_THORN', { level: 4, origin: 'witch' }).find(
    ({ relation }) => relation === 'delivery',
  )
  assert.deepEqual(
    delivery?.items.map(({ item }) => item.id),
    ['thorn_17', 'thorn_18'],
  )
})

test('中点及终局分别保留互斥条件与存档位置', () => {
  const middle = albumRelations('ztlq_7', { level: 4 }).find(({ fork }) => fork === 'mirror-questions')
  assert.equal(middle?.relation, 'route')
  assert.deepEqual(
    middle.items.map((x) => x.item.id),
    ['ACH_MIRROR_BREAK', 'ACH_MIRRORQUEST'],
  )
  assert.ok(middle.items.every(({ event }) => event.saveAt !== undefined))
  for (const [cruelReplies, expected] of [
    [undefined, 'unknown'],
    [1, 'conflict'],
    [2, 'satisfied'],
  ]) {
    const ending = albumRelations('ACH_END_SLAY', { level: 4, cruelReplies })
      .find(({ relation }) => relation === 'exclusive')
      ?.items.find(({ item }) => item.id === 'ACH_END_SLAY_ALT')
    assert.equal(ending?.status, expected)
    assert.ok(ending?.conditions.length > 1)
  }
})
