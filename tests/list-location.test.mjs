import test from 'node:test'
import assert from 'node:assert/strict'
import { ALL, START } from '../src/domain/catalog.ts'
import { isListHash, listHash, readListLocation } from '../src/domain/list-location.ts'
import { readShare, shareURL } from '../src/domain/sharing.ts'

test('画廊、成就和周目规划保留各自的可分享条件', () => {
  for (const page of ['gallery', 'achievements']) {
    const location = { page, chapter: ALL, filter: 'available', query: '棘刺 3-5 + &#?%' }
    const hash = listHash(location)
    assert.equal(isListHash(hash), true)
    assert.deepEqual(readListLocation(hash, 1), location)
  }
  for (const tab of ['currentRun', 'plans', 'collection']) {
    const location = { page: 'plan', tab }
    assert.deepEqual(readListLocation(listHash(location), 1), location)
  }
})

test('列表只恢复有效字段，章节遵循本地的剧透范围', () => {
  const address = '#list=gallery&chapter=thorn&filter=missing&q=3-5&progress=private&level=4'
  assert.deepEqual(readListLocation(address, 1), {
    page: 'gallery',
    chapter: START,
    filter: 'missing',
    query: '3-5',
  })
  assert.equal(readListLocation(address, 4).chapter, 'thorn')
  assert.deepEqual(readListLocation('#list=achievements&chapter=unknown&filter=unknown', 4), {
    page: 'achievements',
    chapter: ALL,
    filter: 'displayAll',
    query: '',
  })
  assert.deepEqual(readListLocation('#list=plan&tab=unknown', 4), { page: 'plan', tab: 'currentRun' })
  assert.equal(readListLocation('#list=unknown', 4), null)
})

test('地图与攻略等目标分享保留既有地址格式', () => {
  const destination = { kind: 'memory', id: 'zch1_1', origin: '', page: 'preview', lang: 'zh' }
  const hash = new URL(shareURL(destination, 1)).hash
  assert.equal(hash, '#memory=zch1_1&lang=zh')
  assert.equal(isListHash(hash), false)
  assert.equal(readListLocation(hash, 4), null)
  assert.deepEqual(readShare(hash), destination)
})
