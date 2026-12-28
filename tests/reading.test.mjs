import { test } from 'node:test'
import assert from 'node:assert/strict'
import { newReading, modeTier, paletteFor, mayShowArtwork } from '../src/domain/reading.ts'
import { ordered } from '../src/domain/catalog.ts'

test('初访先选择阅读方式，初次游玩从第一章开始，补全和完整阅读可检索全书', () => {
  assert.equal(newReading().chosen, false)
  assert.equal(modeTier('first'), 1)
  assert.equal(modeTier('collect'), 4)
  assert.equal(modeTier('full'), 4)
  assert.equal(mayShowArtwork('collect', false), false)
  assert.equal(mayShowArtwork('first', true), true)
  assert.equal(mayShowArtwork('full', false), true)
})

test('每个章节都有独立的纸面装饰方案，关闭时回到小屋基调', () => {
  for (const chapter of ordered) assert.ok(paletteFor(chapter.key, true))
  assert.notEqual(paletteFor('nightmare', true), paletteFor('thorn', true))
  assert.equal(paletteFor('thorn', false), paletteFor('zch1', true))
})
