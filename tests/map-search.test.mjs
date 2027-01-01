import test from 'node:test'
import assert from 'node:assert/strict'
import { caption, mapRoute } from '../src/domain/navigation.ts'
import { searchGuide } from '../src/domain/search.ts'
import choices from '../src/data/choices.json' with { type: 'json' }
import conditionalMenus from '../src/data/conditional-menus.json' with { type: 'json' }
import { chapterChoices, indexOptions, sectionFiles } from '../tools/sections.mjs'
import { OPTIONS_FILE } from '../src/domain/sections.ts'

const scope = (mode = 'full', level = 4) => ({ mode, level, key: 'zch1', origin: '' })
const options = indexOptions(choices)

test('从起点按两种游戏原文查找款待菜单及其攻略位置', () => {
  const [zh, en] = choices.options['happily_ever_after:854'].label
  for (const query of [zh, en, 'Refuse her hospitality']) {
    const hits = searchGuide(query, { ...scope(), options }).filter((item) => item.kind === 'option')
    const hit = hits.find((item) => item.destination.id === 'ACH_HAPPY_GAMES')
    assert.equal(hit?.key, 'happy')
    assert.equal(hit?.origin, 'damsel')
    assert.equal(hit?.destination.stepId, 'goal-ACH_HAPPY_GAMES')
    assert.equal(hit?.option, 'happily_ever_after:854')
    assert.equal(hit?.menu, conditionalMenus.gameNight.hospitality)
    assert.equal(typeof hit?.point, 'number')
    for (const restricted of [scope('full', 2), scope('first'), scope('collect')]) {
      assert.equal(
        searchGuide(query, { ...restricted, options }).some((item) => item.kind === 'option'),
        false,
      )
    }
  }
})

test('检索目录包含全部已登记原文，章节包包含条件菜单引用', () => {
  assert.ok(sectionFiles.includes(OPTIONS_FILE))
  const ids = new Set(options.map((entry) => entry.option))
  assert.deepEqual(
    Object.keys(choices.options).filter((option) => !ids.has(option)),
    [],
  )
  assert.ok(
    options.every(
      ({ label, point, destination }) =>
        label.length === 2 && Number.isInteger(point) && destination.stepId,
    ),
  )
  const { gameNight, menus } = conditionalMenus
  const happy = chapterChoices(choices, gameNight.chapter)
  for (const menu of [gameNight.parlor, gameNight.hospitality]) {
    for (const id of menus[menu]) assert.deepEqual(happy.options[id].label, choices.options[id].label)
  }
  const depart = conditionalMenus.emptyReturn.sites.find((site) => site.chapter === 'wraith')
  for (const id of menus[depart.menu]) {
    assert.ok(chapterChoices(choices, depart.chapter).options[id])
    const results = options.filter((entry) => entry.option === id && entry.menu === depart.menu)
    assert.deepEqual([...new Set(results.map((entry) => entry.origin))].sort(), [...depart.origins].sort())
  }
})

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
    addEventListener() {},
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

test('完整标注名排在仅包含该词的对白前面，通用选择仍能按章展开', () => {
  const hits = searchGuide('选择', { ...scope(), options })
  const labels = hits.filter((hit) => hit.kind === 'node' && hit.label[0] === '选择')
  assert.equal(labels.length, 102)
  assert.equal(new Set(labels.map((hit) => hit.key)).size, 22)
  assert.equal(hits[0], labels[0])
  const firstPartial = hits.findIndex((hit) => hit.kind === 'option' && hit.label[0] !== '选择')
  assert.ok(hits.indexOf(labels.at(-1)) < firstPartial)
})
