import assert from 'node:assert/strict'
import test from 'node:test'
import data from '../src/data/choices.json' with { type: 'json' }
import { farewellOptions, repeatedFarewell } from '../src/domain/menu-meeting.ts'
import { walkMenu } from '../src/domain/walk-menu.ts'

const forest = 'script:1625'
const turn = 'script:1628'
const chapterOneBlade = 'script:2125'
const chapterOneBasement = 'script:2139'
const razorBlade = 'razor_1_start:440'
const razorBasement = 'razor_1_start:453'
const stairs = ['stranger_1_cabin:309', 'stranger_1_cabin:338', 'stranger_1_cabin:368']
const dragonSlayDownstairs = 'spectre_encounter:1284'
const dragonSlayUpstairs = 'spectre_encounter:1542'

function plan(key, pickIds, alternativeIds = [], track = null, origin = '') {
  const row = data.routes.find(
    (item) =>
      item.chapter === key &&
      item.origin === origin &&
      item.picks.length === pickIds.length &&
      pickIds.every((id) => item.picks.includes(id)) &&
      alternativeIds.every((id) => item.others.some(({ option }) => option === id)),
  )
  assert.ok(row)
  return walkMenu(choiceSet(row, pickIds), { key, origin, track })
}

function choiceSet(row, pickIds = row.picks) {
  return {
    pickIds,
    picks: pickIds.map(label),
    others: row.others.map((item) => ({ ...item, label: label(item.option) })),
  }
}

function label(id) {
  return data.options[id].label
}

function expectGroups(menu, groups) {
  assert.deepEqual(
    menu.groups.map(({ kind, options }) => [kind, options.map((item) => item.label)]),
    groups.map(([kind, ids]) => [kind, ids.map(label)]),
  )
}

test('林间小路的两项同级，后果仍由剧透范围控制', () => {
  const menu = plan('zch1', [forest], [turn])
  expectGroups(menu, [['choose', [forest, turn]]])
  assert.equal(menu.groups[0].options[1].outcome.option, turn)
  assert.deepEqual(menu.others, [])
})

test('第一章小屋支持空手下楼与拿刀后从当前菜单下楼', () => {
  const menu = plan('zch1', [chapterOneBasement], [chapterOneBlade])
  expectGroups(menu, [
    ['sequence', [chapterOneBlade, chapterOneBasement]],
    ['single', [chapterOneBasement]],
  ])
  assert.ok(menu.groups[0].options[1].when)
  assert.deepEqual(menu.others, [])
})

test('初见公主时按手里的利刃区分台词和下一次选择', () => {
  const row = data.routes.find((item) => item.step === 'zch1-basement-encounter')
  assert.ok(row)
  const menu = walkMenu(choiceSet(row), { key: 'zch1', origin: '', track: null })
  const part = (blade) => ({ groups: menu.groups.filter((group) => group.blade === blade) })
  expectGroups(part('armed'), [
    ['single', ['basement_1_knife:55']],
    ['choose', ['basement_1_knife:147', 'basement_1_knife:159']],
    ['choose', ['basement_1_knife:172', 'basement_1_knife:187']],
  ])
  expectGroups(part('unarmed'), [
    ['single', ['basement_1_empty:64']],
    ['choose', ['basement_1_empty:119', 'basement_1_empty:605']],
  ])
})

test('空手初见后可以直接检查铁链，关押则要先交谈并再次确认', () => {
  for (const key of ['witch', 'beast', 'damsel']) {
    const row = data.routes.find(
      (item) => item.chapter === key && item.picks.includes('basement_1_empty:668'),
    )
    assert.equal(row.picks[0], 'basement_1_empty:605')
  }
  const lock = ['119', '535', '489', '520', '1604'].map((line) => 'basement_1_empty:' + line)
  expectGroups(plan('nightmare', lock), [['sequence', lock]])
})

test('陌生人先五次依序离开，再进入另一独立的必选楼梯菜单', () => {
  const leaving = [turn, 'script:1745', 'script:1840', 'script:1862', 'script:1970']
  const entering = ['stranger_1_start:231', 'stranger_1_cabin:248']
  expectGroups(plan('stranger', leaving), [['sequence', leaving]])
  const menu = plan('stranger', entering, stairs)
  expectGroups(menu, [
    ['sequence', entering],
    ['choose', stairs],
  ])
  assert.deepEqual(
    menu.groups[1].options.map((item) => item.outcome.option),
    stairs,
  )
  assert.deepEqual(menu.others, [])
})

test('剃刀在拿刀菜单就遵照成就或记忆，普通路线保留两种状态', () => {
  const alternates = [razorBlade, razorBasement]
  for (const track of [
    { kind: 'achievement', id: 'ACH_RAZOR_FINAL' },
    { kind: 'achievement', id: 'ACH_RAZOR' },
    { kind: 'memory', id: 'razor_3' },
    { kind: 'memory', id: 'razor_13' },
    { kind: 'memory', id: 'razor_16' },
    { kind: 'memory', id: 'razor_17' },
  ]) {
    const menu = plan('razor', [], alternates, track)
    expectGroups(menu, [['sequence', [razorBlade, razorBasement]]])
    assert.deepEqual(menu.others, [])
    assert.equal(menu.groups[0].options[1].outcome, undefined)
  }
  for (const track of [
    { kind: 'achievement', id: 'ACH_RAZOR_PACIFISM' },
    { kind: 'achievement', id: 'ACH_RAZORHEART' },
    { kind: 'memory', id: 'razor_9' },
    { kind: 'memory', id: 'razor_14' },
    { kind: 'memory', id: 'razor_15' },
    { kind: 'memory', id: 'razor_18' },
    { kind: 'memory', id: 'razor_19' },
  ]) {
    const menu = plan('razor', [], alternates, track)
    expectGroups(menu, [['single', [razorBasement]]])
    assert.ok(menu.help)
    assert.deepEqual(menu.others, [])
  }
  const menu = plan('razor', [], alternates)
  expectGroups(menu, [
    ['sequence', [razorBlade, razorBasement]],
    ['single', [razorBasement]],
  ])
  assert.equal(menu.groups[0].options[0].outcome.option, razorBlade)
  assert.equal(menu.groups[1].options[0].outcome.option, razorBasement)
  assert.equal(menu.groups[0].options[0].outcome.tier, 3)
  assert.equal(menu.groups[1].options[0].outcome.tier, 3)
  assert.deepEqual(menu.others, [])
})

test('公主与龙按楼下持刀状态提供当前可用操作', () => {
  const upstairs = ['spectre_encounter:1287', 'spectre_encounter:1533', dragonSlayUpstairs]
  const menu = plan('dragon', upstairs, [dragonSlayDownstairs], null, 'spectre')
  expectGroups(menu, [
    ['single', [dragonSlayDownstairs]],
    ['sequence', upstairs],
  ])
  assert.ok(menu.groups.every((group) => group.title))
  assert.deepEqual(
    menu.others.map((item) => item.option),
    ['spectre_encounter:1545'],
  )
})

test('愤怒的三次同名动作保留同一原文并逐项标明时机', () => {
  const attacks = ['tower_1_convo:643', 'tower_1_convo:735', 'tower_1_convo:901']
  const menu = plan('fury', attacks, [], null, 'tower')
  expectGroups(menu, [['sequence', attacks]])
  assert.equal(new Set(menu.groups[0].options.map((item) => item.when[0])).size, attacks.length)
  assert.ok(menu.help)
})

test('未经核对的选项集合仅供对照', () => {
  const first = 'script:1625'
  const second = 'dragon:1994'
  const menu = walkMenu(
    { pickIds: [first, second], picks: [label(first), label(second)], others: [] },
    { key: 'dragon', origin: 'spectre', track: null },
  )
  expectGroups(menu, [['reference', [first, second]]])
})

test('已核对的菜单按选项 ID 恢复顺序，原文的输入次序不影响操作', () => {
  const approach = 'dragon:1904'
  const offer = 'dragon:1994'
  const leave = 'dragon:2089'
  expectGroups(plan('dragon', [leave, offer, approach], [], null, 'spectre'), [
    ['sequence', [approach, offer, leave]],
  ])
})

test('囚徒的座位在同一子菜单，攻击在另外的交谈菜单', () => {
  const seats = ['prisoner_1_encounter:92', 'prisoner_1_encounter:106']
  const attack = 'prisoner_1_encounter:113'
  const table = ['prisoner_1_start:451', 'prisoner_1_start:464']
  const sit = 'prisoner_1_encounter:71'
  const menu = plan('prisoner', [...table, sit], [...seats, attack])
  expectGroups(menu, [
    ['sequence', [...table, sit]],
    ['choose', seats],
  ])
  assert.deepEqual(
    menu.others.map((item) => item.option),
    [attack],
  )
  for (const [id, seat] of [
    ['prisoner_17', seats[0]],
    ['ACH_PRISONER_RESTLESS', seats[1]],
  ]) {
    const track = { id, kind: id.startsWith('ACH_') ? 'achievement' : 'memory' }
    expectGroups(plan('prisoner', [...table, sit], [...seats, attack], track), [
      ['sequence', [...table, sit, seat]],
    ])
  }
})

test('巢穴的反击与继续闪避是两种走法，伸手与退缩是同一菜单的两项', () => {
  const counter = 'beast_1_encounter:777'
  const chase = [755, 591, 665, 811, 674, 898].map((line) => 'beast_1_encounter:' + line)
  expectGroups(plan('den', chase, [counter], null, 'beast'), [
    ['single', [counter]],
    ['sequence', chase],
  ])
  const approach = 'den_pristine:481'
  const offer = 'den_pristine:606'
  const flinch = 'den_pristine:967'
  expectGroups(plan('den', [approach, offer, flinch], [], null, 'beast'), [
    ['sequence', [approach, flinch]],
  ])
})

test('过场没有游戏原文时保持空菜单', () => {
  const menu = walkMenu({ picks: [], pickIds: [], others: [] }, { key: 'zch1', origin: '', track: null })
  assert.deepEqual(menu.groups, [])
  assert.deepEqual(menu.others, [])
})

test('当前攻略全部菜单保留双语原文，提升的结果保留原剧透级别和跳转', () => {
  for (const row of data.routes) {
    const choices = choiceSet(row)
    const menu = walkMenu(choices, { key: row.chapter, origin: row.origin, track: null })
    assert.ok(menu.groups.length > 0, row.step)
    for (const group of menu.groups) {
      assert.ok(group.options.length > 0, row.step)
      for (const item of group.options) {
        const originals = item.id === repeatedFarewell ? farewellOptions : [item.id]
        for (const option of originals) {
          assert.deepEqual(item.label, label(option), row.step)
          assert.ok(
            item.label.every((text) => text.trim()),
            row.step,
          )
        }
        if (item.outcome) {
          assert.ok(choices.others.includes(item.outcome), row.step)
          assert.ok(!menu.others.includes(item.outcome), row.step)
        }
      }
    }
  }
})
