import test from 'node:test'
import assert from 'node:assert/strict'
import { caption, fold, mapRoute, vertices } from '../src/domain/navigation.ts'
import { groupSearchHits, searchGuide } from '../src/domain/search.ts'
import choices from '../src/data/choices.json' with { type: 'json' }
import conditionalMenus from '../src/data/conditional-menus.json' with { type: 'json' }
import { chapterChoices, indexOptions, sectionFiles, validateChapterEntries } from '../tools/sections.mjs'
import { OPTIONS_FILE } from '../src/domain/sections.ts'
import { createWalkRoute, currentWalkActions, menuForWalkStep } from '../src/domain/walk-actions.ts'
import { startWalkAt } from '../src/domain/walk-progress.ts'
import { indexChoices } from '../src/domain/choices.ts'
import { readShare, sharedRoute, sharedSteps, shareURL } from '../src/domain/sharing.ts'
import { achievements, awards, memories, variants } from '../src/domain/catalog.ts'
import { walkLabels } from '../src/i18n/walk.ts'

const scope = (mode = 'full', level = 4) => ({ mode, level, key: 'zch1', origin: '' })
const options = indexOptions(choices)

test('跨语言章名精确命中置顶，记忆在所属章节按游戏格位顺序排列', () => {
  for (const query of ['The Tower', '塔楼', 'Chapter II The Tower']) {
    const groups = groupSearchHits(searchGuide(query, { ...scope(), options }))
    const tower = groups[0]
    assert.equal(tower.key, 'tower', query)
    assert.equal(tower.chapter?.id, 'tower', query)
    if (query.startsWith('Chapter')) continue
    const entries = tower.sections.find(({ kind }) => kind === 'memory').entries
    assert.equal(entries.length, 13, query)
    assert.deepEqual(
      entries.map(({ hits }) => memories.get(hits[0].id).pos),
      ['1-1', '1-2', '1-3', '1-4', '1-5', '2-1', '2-2', '2-3', '2-4', '2-5', '3-1', '3-2', '3-3'],
    )
  }
  assert.equal(searchGuide('The Tower', scope('full', 1)).length, 0)
})

test('全站索引用实际章节和声音承接常用别名', () => {
  for (const [query, kind, id] of [
    ['Specter', 'chapter', 'spectre'],
    ['灰色公主', 'chapter', 'grey'],
    ['幸福结局', 'chapter', 'happy'],
    ['被害', 'voice', 'beast'],
    ['Voice of the Hunted', 'voice', 'beast'],
    ['投机', 'voice', 'witch'],
  ]) {
    const [hit] = searchGuide(query, scope())
    assert.equal(hit.kind, kind, query)
    assert.equal(hit.id, id, query)
  }
  assert.equal(searchGuide('灰色公主', scope('full', 2)).length, 0)
})

test('地图重名位置和不同走法的同句选项可分别到达', () => {
  const query = choices.options['happily_ever_after:854'].label[1]
  const hits = searchGuide(query, { ...scope(), options })
  const choice = hits.find(
    ({ kind, destination }) => kind === 'option' && destination.id === 'ACH_HAPPY_GAMES',
  )
  const distinct = [
    choice,
    { ...choice, id: `${choice.id}-other`, destination: { ...choice.destination, origin: 'other' } },
  ]
  const groups = groupSearchHits([...distinct, choice])
  assert.deepEqual(groups[0].sections[0].entries[0].hits, distinct)

  const locations = searchGuide('冲向门', scope()).filter(
    ({ key, kind }) => key === 'grey' && kind === 'node',
  )
  assert.deepEqual(
    groupSearchHits(locations)[0].sections[0].entries.flatMap(({ hits }) => hits.map(({ point }) => point)),
    locations.map(({ point }) => point),
  )
  assert.equal(new Set(locations.map(({ origin }) => origin)).size, 2)
})

test('跨类型检索先列出完整匹配和前缀匹配，再列出只包含关键词的原文', () => {
  const hits = searchGuide('离开', { ...scope(), options })
  const node = hits.findIndex((hit) => hit.kind === 'node' && hit.label[0].startsWith('离开小屋'))
  const partial = hits.findIndex((hit) => hit.kind === 'option' && !fold(hit.label[0]).startsWith('离开'))
  assert.ok(node >= 0 && partial >= 0)
  assert.ok(node < partial, JSON.stringify({ node, partial }))
})

test('搜索使用发布章节包生成的荒野与女巫菜单', () => {
  const fixtures = [
    [{ kind: 'route', id: 'wild', origin: 'witch', stepId: 'wild-choose-connection-witch' }, 'wild'],
    ...['witch_8', 'witch_9'].map((id) => [
      { kind: 'memory', id, origin: '', stepId: `goal-${id}` },
      'witch',
    ]),
  ]
  for (const [destination, key] of fixtures) {
    const route = sharedRoute(destination)
    const steps = sharedSteps(route)
    const context = { key, origin: route.origin, track: route.target ? destination : null }
    const chapter = indexChoices(chapterChoices(choices, key))
    const number = steps.findIndex((step) => step.id === destination.stepId)
    const plan = menuForWalkStep(
      createWalkRoute(context, steps, () => chapter),
      number,
    )
    const expected = new Set([
      ...plan.groups.flatMap((group) => group.options.map(({ id }) => id)),
      ...plan.others.map(({ option }) => option),
    ])
    const indexed = options.filter((entry) => assertDestination(entry.destination, destination))
    assert.deepEqual(new Set(indexed.map(({ option }) => option)), expected, destination.stepId)
    for (const id of expected) {
      for (const label of choices.options[id].label) {
        assert.ok(
          searchGuide(label, { ...scope(), options }).some(
            (hit) =>
              hit.kind === 'option' && hit.option === id && assertDestination(hit.destination, destination),
          ),
        )
      }
    }
  }
})

function assertDestination(actual, expected) {
  return Object.entries(expected).every(([key, value]) => actual[key] === value)
}

test('初次阅读可从幽灵的当前动作找到驱魔人的攻略目标', () => {
  const destination = {
    kind: 'achievement',
    id: 'ACH_SPECTRE_EXORCIST',
    origin: '',
    stepId: 'goal-ACH_SPECTRE_EXORCIST',
  }
  for (const ref of ['spectre_encounter:431', 'spectre_encounter:1284', 'spectre_encounter:1533']) {
    for (const label of choices.options[ref].label) {
      const hits = searchGuide(label, {
        ...scope('first', 3),
        options,
        readableOption: ({ option, key, origin }) => option === ref && key === 'spectre' && origin === '',
      })
      const hit = hits.find(
        (entry) => entry.kind === 'option' && assertDestination(entry.destination, destination),
      )
      assert.ok(hit, ref)
      assert.equal(vertices[hit.point].key, 'spectre')
    }
  }
})

test('分章生成报告缺失原文标识', () => {
  const damaged = { ...choices, options: { ...choices.options } }
  const id = 'adversary_1_shared:367'
  delete damaged.options[id]
  assert.throws(() => chapterChoices(damaged, 'adversary'), new RegExp(id))
})

test('索引覆盖每条走法的当前原文，分享地址保留各自的目标与来路', () => {
  const compiled = new Map(
    Object.keys(variants).map((key) => [key, indexChoices(chapterChoices(choices, key))]),
  )
  const catalog = [
    ...Object.entries(variants).flatMap(([id, paths]) =>
      paths.map(({ origin }) => ({ kind: 'route', id, origin })),
    ),
    ...[...memories.values(), ...awards].flatMap((item) =>
      variants[item.target ?? item.key]
        .filter(({ origin }) => !item.origin || item.origin === origin)
        .map(({ origin }) => ({ kind: item.target ? 'memory' : 'achievement', id: item.id, origin })),
    ),
  ]
  const match = ({ option, key, origin }) => JSON.stringify([option, key, origin])
  const indexed = new Set(options.map(match))
  for (const destination of catalog) {
    const base = sharedRoute(destination)
    const steps = sharedSteps(base)
    const track = destination.kind === 'route' ? null : destination
    const context = { key: base.key, origin: base.origin, track }
    const route = createWalkRoute(context, steps, ({ key }) => compiled.get(key))
    for (const [number, step] of steps.entries()) {
      const current = currentWalkActions(route, startWalkAt(undefined, steps, number))
      for (const { option, scene: key, origin } of current) {
        if (!choices.options[option]) continue
        assert.ok(indexed.has(match({ option, key, origin })), `${destination.id}/${step.id}/${option}`)
      }
    }
  }
  for (const destination of new Map(
    options.map(({ destination }) => [JSON.stringify(destination), destination]),
  ).values()) {
    const url = shareURL({ ...destination, page: 'guide', lang: 'zh' })
    const share = readShare(new URL(url).hash)
    assert.ok(share && assertDestination(share, destination), JSON.stringify(destination))
  }
})

test('生成期检查第六次空手返回、游戏之夜目标和多入口默认来路', () => {
  const final = achievements.get('ACH_END_VOID')
  achievements.delete(final.id)
  try {
    assert.throws(() => indexOptions(choices), /ACH_END_VOID/)
  } finally {
    achievements.set(final.id, final)
  }
  const { gameNight } = conditionalMenus
  const invalid = 'ACH_UNKNOWN_GAME_NIGHT'
  gameNight.goals.push(invalid)
  try {
    assert.throws(
      () => indexOptions(choices),
      /ACH_UNKNOWN_GAME_NIGHT.*happy.*damsel.*goal-ACH_UNKNOWN_GAME_NIGHT/,
    )
  } finally {
    gameNight.goals.pop()
  }
  assert.throws(
    () => validateChapterEntries({ wraith: [{ origin: '' }, ...variants.wraith] }),
    /wraith.*spectre.*nightmare|wraith.*nightmare.*spectre/,
  )
})

test('游戏之夜按实际条件菜单索引晚餐、火炬与影子原文', () => {
  const { gameNight } = conditionalMenus
  for (const id of gameNight.goals) {
    for (const ref of [...gameNight.dinner, ...gameNight.torches, ...gameNight.shadowPreparation]) {
      const hits = options.filter((item) => item.destination.id === id && item.option === ref)
      assert.equal(hits.length, 1, `${id}/${ref}`)
      assert.equal(hits[0].menu, gameNight.parlor)
      assert.deepEqual(hits[0].sub, walkLabels.gameNightStep)
    }
  }
  const invalid = 'happily_ever_after:missing'
  for (const list of [gameNight.dinner, gameNight.torches, gameNight.shadowPreparation]) {
    list.push(invalid)
    try {
      assert.throws(
        () => indexOptions(choices),
        /happy.*damsel.*goal-ACH_HAPPY_GAMES.*happily_ever_after:missing/,
      )
    } finally {
      list.pop()
    }
  }
})

test('探究影子后只接脚本规定的晚餐选项，条件步骤应完整', () => {
  const { gameNight } = conditionalMenus
  const [, shadow] = gameNight.dinner
  assert.equal(shadow, 'happily_ever_after:793')
  for (const id of gameNight.goals) {
    const { chapter: key, origin } = gameNight
    const track = { kind: memories.has(id) ? 'memory' : 'achievement', id }
    const steps = sharedSteps(sharedRoute({ ...track, origin }))
    const number = steps.findIndex((step) => step.id === 'goal-' + id)
    assert.ok(number >= 0)
    for (const missing of [undefined, shadow, ...gameNight.shadowPreparation]) {
      const lookup = indexChoices(chapterChoices(choices, key))
      const labels = lookup(steps[number], key, origin).labels
      if (missing) assert.equal(labels.delete(missing), true, missing)
      const plan = menuForWalkStep(
        createWalkRoute({ key, origin, track }, steps, () => lookup),
        number,
      )
      const paths = (plan?.groups ?? [])
        .filter((group) => group.kind === 'sequence' && group.alternative)
        .map((group) => group.options.map((item) => item.id))
      assert.deepEqual(
        paths,
        missing ? [] : [[...gameNight.shadowPreparation, shadow]],
        `${id}/${missing ?? '完整'}`,
      )
    }
  }
})

test('目录中已失效的目标不会出现在运行时检索结果', () => {
  const option = options.find(({ destination }) => destination.id === 'ACH_HAPPY_GAMES')
  const unlisted = { ...option, destination: { ...option.destination, id: 'ACH_INVALID' } }
  assert.equal(
    searchGuide(option.label[0], { ...scope(), options: [unlisted] }).some(({ kind }) => kind === 'option'),
    false,
  )
})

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
