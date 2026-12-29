import test from 'node:test'
import assert from 'node:assert/strict'
import { caption, mapRoute } from '../src/domain/navigation.ts'
import { searchGuide } from '../src/domain/search.ts'

const scope = (mode = 'full', level = 4) => ({ mode, level, key: 'zch1', origin: '' })

test('灰公主八组重复标注各自显示，当前入口的位置排在另一入口之前', () => {
  const pairs = [
    [0, 438, 416],
    [1, 819, 419],
    [4, 436, 418],
    [19, 319, 420],
    [21, 822, 421],
    [40, 437, 417],
    [184, 320, 424],
    [185, 321, 423],
  ]
  for (const [anchor, damsel, prisoner] of pairs) {
    for (const [origin, first, second] of [
      ['damsel', damsel, prisoner],
      ['prisoner', prisoner, damsel],
    ]) {
      const results = searchGuide(caption(anchor, 'zh'), {
        ...scope(),
        key: 'grey',
        origin,
        route: mapRoute('grey', origin, first),
      })
      const locations = results.filter((row) => row.key === 'grey' && row.anchor === anchor)
      assert.deepEqual(
        locations.map((row) => row.point),
        [first, second],
        caption(anchor, 'zh'),
      )
      assert.deepEqual(
        locations.map((row) => row.origin),
        [origin, origin === 'prisoner' ? 'damsel' : 'prisoner'],
      )
    }
  }
})

test('成就、记忆与图例按章节和阅读权限匹配词条', () => {
  for (const query of [
    '驱魔人',
    '弑神者',
    '巨大的恐惧',
    'The Exorcist',
    'Godkiller',
    'A Monolith of Fear',
    '亡灵',
    'The Wraith',
  ]) {
    assert.deepEqual(searchGuide(query, scope('full', 2)), [], query)
  }
  assert.deepEqual(searchGuide('梦魇的楼上和楼下', scope('full', 2)), [])
  assert.equal(searchGuide('梦魇的楼上和楼下', scope('full', 3))[0].kind, 'fact')
  for (const mode of ['first', 'collect']) {
    for (const query of [
      '双方都害怕又受伤',
      'both afraid and hurt',
      '路线锁定机制',
      '附身前试图抓住或刺杀幽灵',
      '亲吻她',
    ]) {
      assert.deepEqual(searchGuide(query, scope(mode)), [], query)
    }
    const memory = searchGuide('棘刺 3-5', scope(mode))[0]
    const award = searchGuide('真爱之吻', scope(mode))[0]
    assert.equal(memory.id, 'thorn_15')
    assert.equal(award.id, 'ACH_THORN_KISS')
    for (const row of [memory, award]) {
      assert.equal(row.sub, undefined)
      assert.equal(row.keywords, '')
    }
  }
})

test('完整攻略用双语图例标题和可见正文定位说明', () => {
  for (const query of [
    '路线锁定机制',
    'Route locking mechanism',
    'The Long Quiet and locked paths',
    '交付野兽后不能再去巢穴',
  ]) {
    assert.equal(searchGuide(query, scope())[0].point, 915, query)
    assert.deepEqual(searchGuide(query, scope('full', 3)), [], query)
  }
  const details = searchGuide('附身前的选择', scope())
  assert.equal(details[0].point, 914)
  const filtered = searchGuide('附身前的选择', {
    ...scope(),
    readablePoint: (point) => point !== details[0].point,
  })
  assert.equal(filtered.length, details.length - 1)
})

test('搜索结果可在跟随棘刺时预览其他章节的说明', async () => {
  globalThis.window = Object.assign(new EventTarget(), { setTimeout, clearTimeout, innerWidth: 1280 })
  globalThis.document = {
    documentElement: { dataset: {} },
    createElement: () => ({}),
    querySelector: () => null,
  }
  globalThis.history = { state: null, pushState() {}, replaceState() {} }
  Object.defineProperty(globalThis, 'localStorage', { value: { getItem: () => null, setItem() {} } })
  const state = await import('../src/state.ts')
  const { readablePoint } = await import('../src/map/access.ts')
  state.prefs.reading.mode = 'full'
  state.level(4)
  const track = { kind: 'memory', id: 'thorn_15' }
  state.trace(track)
  const tracked = { ...state.view.track }
  const [guide] = searchGuide('路线锁定机制', {
    ...scope(),
    key: state.view.key,
    origin: state.view.origin,
    route: state.currentTrail.value,
    readablePoint,
  })
  assert.equal(guide.point, 915)
  state.inspect(guide.point)
  assert.equal(state.view.focus, 915)
  assert.deepEqual(state.view.track, tracked)
  assert.equal(state.view.key, 'thorn')
  assert.equal(state.view.origin, 'witch')
})
