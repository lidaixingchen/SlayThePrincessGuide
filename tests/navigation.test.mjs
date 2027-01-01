import test from 'node:test'
import assert from 'node:assert/strict'
import {
  chapters,
  memories,
  awards,
  variants,
  detailSteps,
  chapterTier,
  chapterCover,
  visibleMemory,
  visibleAward,
} from '../src/domain/catalog.ts'
import { guideCover } from '../src/domain/guide-cover.ts'
import {
  search,
  caption,
  vertices,
  pathTo,
  pin,
  visible,
  mapRoute,
  marks,
  focusAt,
  arcPath,
  fromGroup,
  originAt,
  locateMapGoal,
  locateRouteStep,
  nextRouteBranch,
  rankRouteOccurrences,
  routeExits,
} from '../src/domain/navigation.ts'
test('各级剧透范围内打开的记忆和成就都能在地图定位，剃刀从第三章标题开始隐藏后续', () => {
  for (const tier of [1, 2, 3, 4]) {
    for (const item of memories.values())
      if (visibleMemory(item, tier))
        assert.ok(visible(focusAt(item.target, item.origin, item.anchor), tier), item.id)
    for (const item of awards)
      if (visibleAward(item, tier))
        assert.ok(visible(focusAt(item.key, item.origin, item.anchor), tier), item.id)
  }
  for (const anchor of [86, 87, 91, 93, 95]) {
    assert.equal(visible(pin(anchor, 'razor'), 2), false)
    assert.equal(visible(pin(anchor, 'razor'), 3), true)
  }
})
test('搜索兼容中英文、格位、角色简称和脚本成就编号', () => {
  assert.equal(search('The Thorn', 4)[0].id, 'thorn')
  assert.equal(search('棘刺', 4)[0].id, 'thorn')
  assert.equal(search('梦魇 2-3', 4)[0].id, 'nightmare_8')
  assert.equal(search('nightmare 2-3', 4)[0].id, 'nightmare_8')
  assert.equal(search('ACH_RAZOR', 4)[0].id, 'ACH_RAZOR')
  assert.equal(search('被害者的声音', 4)[0].kind, 'voice')
  assert.ok(!search('The Thorn', 1).length)
  assert.ok(!search('陌生人', 1).some((r) => r.id === 'stranger'))
  assert.ok(search('空杯', 4).some((r) => r.kind === 'node'))
})
test('地图文本、成就与画廊均可定位，剧透等级划分生效', () => {
  assert.ok(vertices.some(({ id }) => id === 'beast-counter-again'))
  for (const v of vertices) {
    assert.ok(caption(v.n, 'en') && caption(v.n, 'zh'))
    assert.ok(chapters.has(v.key))
  }
  for (const goal of [...memories.values(), ...awards]) {
    assert.ok(marks.has(goal.anchor), goal.id)
  }
  assert.equal(visible(pin(295), 2), false)
  assert.equal(visible(pin(127), 1), true)
  assert.notEqual(pin(3, 'damsel'), pin(3, 'stranger'))
})
test('从起点沿实际箭头到各章节，四条双入口路线区分来源', () => {
  for (const group of chapters.values()) {
    for (const variant of variants[group.key]) {
      const p = mapRoute(group.key, variant.origin)
      assert.ok(p.nodes.includes(fromGroup(group.key, variant.origin)), group.key)
      if (variant.origin)
        assert.ok(p.nodes.includes(fromGroup(variant.origin)), group.key + ' from ' + variant.origin)
    }
  }
  assert.ok(pathTo(pin(2)).nodes.includes(pin(127)))
  assert.ok(arcPath(pin(127), pin(36)).arrows.length > 2)
  assert.notEqual(focusAt('grey', 'prisoner', 248), focusAt('grey', 'damsel', 53))
})
test('同名选项跟随当前入口，关键分支在正确箭头上', () => {
  const anchors = (key, parent = '') => mapRoute(key, parent).nodes.map((id) => vertices[id].n)
  const find = (key, n) => mapRoute(key).nodes.find((id) => vertices[id].n === n)
  assert.equal(find('damsel', 25), focusAt('damsel', '', 25))
  assert.equal(find('prisoner', 25), focusAt('prisoner', '', 25))
  assert.notEqual(find('damsel', 25), find('prisoner', 25))
  for (const [key, parent, n] of [
    ['tower', '', 43],
    ['fury', 'adversary', 212],
    ['fury', 'tower', 376],
    ['thorn', 'witch', 243],
    ['wraith', 'spectre', 258],
    ['cage', 'prisoner', 427],
    ['dragon', 'spectre', 112],
  ]) {
    assert.ok(anchors(key, parent).includes(n), key + ' / ' + parent + ' / ' + n)
  }
  const entry = fromGroup('dragon')
  assert.ok(arcPath(entry, pin(271)).arrows.length > 2)
  assert.ok(arcPath(pin(233, 'witch'), fromGroup('thorn')).arrows.length > 1)
})
test('目标的定位保持在对应章节或明确入口，剧透范围管控跨章提示', () => {
  for (const id of ['dragon_5', 'clarity_4', 'den_10', 'fury_13']) {
    const m = memories.get(id)
    assert.equal(vertices[focusAt(m.target, m.origin, m.anchor)].key, m.target, id)
  }
  assert.equal(search('ACH_GOOD2', 1).length, 0)
  assert.equal(search('陌生人', 1).length, 0)
  assert.equal(search('坠入情网的声音', 1).length, 0)
  assert.equal(visible(pin(322), 2), false)
})
test('同一章节的分歧目标各自采用正确的声音和入口', () => {
  for (const [key, parent, id, via, other] of [
    ['fury', 'adversary', 'fury_5', 512, 212],
    ['den', 'beast', 'den_4', 44, 141],
    ['den', 'beast', 'den_8', 141, 144],
    ['apotheosis', 'tower', 'apotheosis_7', 498, 538],
    ['apotheosis', 'tower', 'apotheosis_12', 538, 498],
    ['dragon', 'spectre', 'dragon_8', 258, 260],
  ]) {
    const steps = detailSteps(key, parent, id).map((s) => s.anchor)
    assert.ok(steps.includes(via), id)
    assert.ok(!steps.includes(other), id)
    const nodes = mapRoute(key, parent, undefined, id).nodes.map((i) => vertices[i].n)
    assert.ok(nodes.includes(via), id + ' / ' + via)
  }
  const refusal = detailSteps('fury', 'adversary', 'ACH_FURY_FREE')
  assert.ok(refusal.some((s) => s.anchor === 512))
  const chase = detailSteps('den', 'beast', 'ACH_BEAST_FLIGHT')
  assert.ok(chase.some((s) => s.anchor === 141))
  assert.ok(!chase.some((s) => s.anchor === 44))
})
test('各章节在允许的剧透等级都有符合来源的题图', () => {
  for (const group of chapters.values()) {
    for (const origin of ['', ...variants[group.key].map((v) => v.origin)]) {
      for (let level = chapterTier(group.key); level <= 4; level++) {
        const mapImage = chapterCover(group.key, origin, level)
        const guideImage = guideCover(group.key, origin, level).image
        for (const id of [mapImage, guideImage]) {
          const picture = memories.get(id)
          assert.ok(picture && visibleMemory(picture, level), group.key)
          if (picture.origin && origin) assert.equal(picture.origin, origin)
        }
      }
    }
  }
})
test('灰公主的水下近景只用于完整范围内的囚徒线攻略横幅', () => {
  assert.equal(guideCover('grey', 'prisoner', 4).image, 'grey_10')
  assert.equal(chapterCover('grey', 'prisoner', 4), 'grey_12')
  assert.equal(guideCover('grey', 'damsel', 4).image, 'grey_11')
  assert.equal(guideCover('grey', 'prisoner', 3).image, 'grey_1')
  assert.equal(guideCover('grey', 'damsel', 3).image, 'grey_2')
})
test('两条灰公主路线保留各自的入口，同名箭头按来源定位', () => {
  for (const [origin, anchor, heart] of [
    ['prisoner', 248, 250],
    ['damsel', 53, 187],
  ]) {
    assert.equal(originAt(pin(anchor)), origin)
    assert.equal(originAt(pin(heart)), origin)
    const blade = focusAt('grey', origin, 184)
    assert.equal(originAt(blade), origin)
    assert.ok(arcPath(fromGroup('grey', origin), blade).nodes.length)
  }
})

test('巢穴入口和本章独立核对持刀，野兽反击定位到本章的选项', () => {
  const path = mapRoute('den', 'beast', 293, 'den_4')
  const required = [235, 237, 239, 253, 254, 262, 266, 267, 287, 288, 293]
  let last = -1
  for (const point of required) {
    last = path.nodes.indexOf(point, last + 1)
    assert.ok(last >= 0, String(point))
  }
  assert.ok(!path.nodes.includes(268))
  assert.ok(!path.nodes.includes(289))
  assert.equal(locateRouteStep('den', 'beast', 'den_4', 'den-wait-and-counterattack'), 253)
  assert.equal(locateRouteStep('beast', '', 'beast_6', 'beast-try-counterattack'), undefined)
  const bladeCheck = routeExits(path, path.nodes.indexOf(287), 4)
  assert.deepEqual(
    bladeCheck.map(({ option, recommended }) => [option, recommended]),
    [[288, true]],
  )
})

test('女巫正面攻击与背刺用触发事件区分同名选项，目标和终步一致', () => {
  for (const id of ['witch_4', 'witch_5', 'witch_6', 'witch_7']) {
    assert.equal(locateMapGoal('witch', '', id), 685)
    assert.equal(locateRouteStep('witch', '', id, 'goal-' + id), 685)
    const path = mapRoute('witch', '', undefined, id)
    assert.equal(path.nodes.at(-1), 685)
    assert.ok(!path.nodes.includes(400))
    assert.ok(path.nodes.indexOf(258) < path.nodes.indexOf(685))
  }
  assert.equal(locateMapGoal('witch', '', 'witch_11'), 400)
  assert.equal(locateMapGoal('witch', '', 'ACH_WITCH_BETRAY'), 400)
})

test('同名位置优先当前入口，分岔按实际选项和可见范围区分', () => {
  for (const [origin, door, blade] of [
    ['damsel', 321, 320],
    ['prisoner', 423, 424],
  ]) {
    const path = mapRoute('grey', origin, blade)
    assert.equal(rankRouteOccurrences(185, 'grey', origin, 4, path)[0], door)
    assert.equal(rankRouteOccurrences(184, 'grey', origin, 4, path)[0], blade)
  }
  const divine = mapRoute('apotheosis', 'tower', 786)
  assert.deepEqual(
    routeExits(divine, divine.nodes.indexOf(784), 4).map((exit) => exit.option),
    [787, 795],
  )
  assert.equal(nextRouteBranch(divine, divine.nodes.indexOf(786), -1, 4)?.point, 784)
  const credits = mapRoute('zch1', '', 40)
  assert.equal(nextRouteBranch(credits, credits.nodes.length - 1, 1, 1), undefined)
})

test('专属成就标注遵守本项目的剧透范围', () => {
  for (const id of ['ACH_SPECTRE_EXORCIST', 'ACH_TOWER_SLAY', 'ACH_NIGHT_MONOLITH']) {
    const award = awards.find((candidate) => candidate.id === id)
    assert.equal(visible(pin(award.anchor, award.key), 2), false, id)
    for (const title of award.title) assert.equal(search(title, 2).length, 0, title)
  }
})

test('判断能否接回目标时，后续路段也必须在阅读范围内', () => {
  for (const [key, id, origin] of [
    ['wraith', 'wraith_1', 'spectre'],
    ['spectre', 'spectre_11', ''],
    ['zch1', 'zch1_9', ''],
  ]) {
    const route = mapRoute(key, origin, undefined, id)
    const via = (level, options) =>
      routeExits(route, route.nodes.indexOf(35), level, options).find((exit) => exit.option === 38)
        .returnsToTarget
    assert.equal(via(4), 'yes', id)
    assert.equal(via(3), 'no', id)
    assert.equal(via(4, { allowed: (point) => point !== 40 }), 'no', id)
  }
})

test('巢穴坍塌前分别给出空手回去取刀与持刀转身离开的具体动作', () => {
  for (const id of ['den_10', 'den_11', 'ACH_DEN_STARVE']) {
    const route = mapRoute('den', 'beast', undefined, id)
    const collapse = routeExits(route, route.nodes.indexOf(271), 4).find((exit) => exit.recommended)
    assert.ok(!route.nodes.includes(272))
    assert.equal(collapse?.option, 281, id)
    assert.equal(collapse.destination, 285)
    assert.match(collapse.label[0].replaceAll('\n', ''), /转身去拿刀/)
  }
  const armed = vertices.findIndex((v) => v.id === 'den-turn-and-leave')
  const route = mapRoute('den', 'beast', armed)
  const collapse = routeExits(route, route.nodes.indexOf(271), 4).find((exit) => exit.recommended)
  assert.equal(collapse?.option, armed)
  assert.equal(collapse.destination, 285)
  assert.equal(collapse.outcome.blade, true)
  assert.equal(collapse.returnsToTarget, 'yes')
})
