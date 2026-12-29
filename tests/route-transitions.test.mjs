import test from 'node:test'
import assert from 'node:assert/strict'
import { sharedRoute, sharedSteps } from '../src/domain/sharing.ts'
import { walkMenu } from '../src/domain/walk-menu.ts'
import { memories, achievements, variants, variant, detailSteps, chapter } from '../src/domain/catalog.ts'
import { indexChoices } from '../src/domain/choices.ts'
import data from '../src/data/choices.json' with { type: 'json' }
import { walkSource } from '../src/domain/walk-progress.ts'

const lookup = indexChoices(data)
test('跨章前置在小屋桌边交接，只在下一步给出目标所需的选择', () => {
  for (const [key, parts] of Object.entries(variants))
    for (const { origin } of parts) {
      if (!origin) continue
      const parent = variant(origin).steps
      const steps = detailSteps(key, origin)
      const lastParent = parent.length - 1
      const arrival = steps[lastParent]
      assert.match(arrival.text[0], /桌边/, key)
      assert.match(arrival.text[1], /table/, key)
      assert.equal(arrival.anchor, chapter(origin).anchor)
      assert.equal(arrival.scene, origin)
      assert.equal(lookup(arrival, origin, ''), undefined)
      assert.deepEqual(walkSource({ key, origin, track: null }, lastParent + 1), { key, origin })
      assert.ok(lookup(steps[lastParent + 1], key, origin), key)
    }
})

test('灰公主与牢笼选择座位前看到各自的唯一要求', () => {
  const seat = (distance) => 'prisoner_1_encounter:' + distance
  for (const [key, id, choice] of [
    ['grey', 'grey_1', seat(106)],
    ['cage', 'cage_15', seat(92)],
  ]) {
    const origin = 'prisoner'
    const relevant = detailSteps(key, origin, id).flatMap((step, index) => {
      const source = walkSource({ key, origin, track: { kind: 'memory', id } }, index)
      const item = lookup(step, source.key, source.origin)
      return item?.pickIds.filter((p) => [seat(92), seat(106)].includes(p)) ?? []
    })
    assert.deepEqual(relevant, [choice])
  }
})

test('追踪解救少女和带梦魇离开时，目标动作只在抵达小屋之后出现一次', () => {
  for (const [key, id, first] of [
    ['damsel', 'damsel_6', 'damsel_1_encounter:213'],
    ['nightmare', 'ACH_NIGHT_FREE', 'nightmare_encounter:504'],
  ]) {
    const arrival = detailSteps(key, '', id).at(-1)
    assert.match(arrival.text[0], /桌边/)
    assert.equal(lookup(arrival, key, ''), undefined)
    assert.ok(lookup({ id: 'goal-' + id }, key, '').pickIds.includes(first))
  }
})
function guideMenus(kind, id, origin = '') {
  const route = sharedRoute({ kind, id, origin })
  if (!route) return null
  const track = kind === 'route' ? null : { kind, id }
  const context = { key: route.key, origin: route.origin, track }
  return sharedSteps(route).map((step, index) => {
    const source = walkSource(context, index)
    const row = lookup(step, source.key, source.origin)
    const groups = row ? walkMenu(row, context).groups : []
    return { step, groups, labels: groups.flatMap((group) => group.options.map((item) => item.label)) }
  })
}
test('每个可用入口与目标的中英文菜单完整，相邻步骤不重复指示同一行', () => {
  const routes = new Map(Object.keys(variants).map((key) => [key, { key }]))
  for (const [kind, items] of [
    ['route', routes],
    ['memory', memories],
    ['achievement', achievements],
  ]) {
    for (const [id, item] of items) {
      for (const { origin } of variants[item.target ?? item.key]) {
        const menus = guideMenus(kind, id, origin)
        if (!menus) continue
        let previous = []
        for (const { step, labels } of menus) {
          const location = [kind, id, origin, step.id].join(' ')
          for (const label of labels) {
            assert.ok(label?.[0] && label[1], location)
            assert.ok(!previous.includes(label), location + ' ' + label[0])
          }
          previous = labels
        }
      }
    }
  }
})
function actionIds(kind, id, origin = '') {
  const labels = guideMenus(kind, id, origin).flatMap((menu) => menu.labels)
  return labels.map((label) => Object.keys(data.options).find((key) => data.options[key].label === label))
}
test('千变之丘的邀请和交锋后的和解用不同入口', () => {
  const meeting = actionIds('memory', 'zfinale_1')
  const intermission = actionIds('memory', 'zfinale_2')
  assert.ok(meeting.includes('mirror:395'))
  assert.ok(!meeting.some((id) => id.startsWith('felina_start:')))
  assert.ok(intermission.includes('felina_start:169'))
  assert.ok(!intermission.includes('felina_start:232'))
  const early = actionIds('achievement', 'ACH_END_FREE1')
  const late = actionIds('achievement', 'ACH_END_FREE2')
  assert.ok(early.includes('felina_start:232'))
  assert.ok(!early.includes('felina_start:214'))
  assert.ok(late.includes('felina_start:214'))
  assert.ok(late.includes('felina_fight_0_staging:377'))
  assert.ok(!late.includes('felina_start:232'))
  for (const path of [early, late])
    assert.deepEqual(path.slice(-3), ['felina_start:252', 'felina_start:316', 'felina_start:368'])
  assert.ok(!actionIds('memory', 'zfinale_15').includes('felina_start:232'))
})
test('荒野按目标保留连接或直面痛楚，亡灵在镜子后决定去向', () => {
  for (const [origin, pain] of [
    ['witch', 'wild_start:565'],
    ['beast', 'wild_start:556'],
  ]) {
    const joined = actionIds('memory', 'wild_2', origin)
    const parted = actionIds('memory', 'wild_4', origin)
    assert.deepEqual(joined.slice(-4), [
      'wild_start:574',
      'wild_start:593',
      'wild_start:1096',
      'wild_start:1120',
    ])
    assert.ok(!joined.includes(pain))
    assert.deepEqual(parted.slice(-2), [pain, 'wild_start:781'])
    assert.ok(!parted.includes('wild_start:574'))
  }
  for (const origin of ['spectre', 'nightmare']) {
    const path = actionIds('achievement', 'ACH_EXORCIST_III', origin)
    assert.ok(!path.includes('wraith_start:1060'))
    assert.deepEqual(path.slice(-3), ['wraith_start:551', 'wraith_start:851', 'wraith_start:1063'])
    const walk = actionIds('achievement', 'ACH_PASSENGER', origin)
    assert.deepEqual(walk.slice(-3), ['wraith_start:551', 'wraith_start:851', 'wraith_start:1060'])
    const deliver = actionIds('achievement', 'ACH_WRAITH', origin)
    assert.deepEqual(deliver.slice(-3), ['wraith_start:851', 'wraith_start:1060', 'wraith_start:1063'])
  }
})
test('囚徒的证据在森林取得，座位随目标明确', () => {
  const pockets = actionIds('memory', 'prisoner_12')
  assert.equal(pockets.at(-1), 'prisoner_1_start:165')
  assert.ok(!pockets.includes('prisoner_1_start:451'))
  for (const [id, seat] of [
    ['prisoner_3', 'prisoner_1_encounter:92'],
    ['prisoner_9', 'prisoner_1_encounter:106'],
    ['prisoner_11', 'prisoner_1_encounter:92'],
    ['ACH_PRISONER_SLAY', 'prisoner_1_encounter:92'],
  ]) {
    const path = actionIds(achievements.has(id) ? 'achievement' : 'memory', id)
    assert.deepEqual(
      path.filter((item) => ['prisoner_1_encounter:92', 'prisoner_1_encounter:106'].includes(item)),
      [seat],
    )
  }
})

test('第一章转入第二章的标题记忆止于片头', () => {
  for (const id of [
    'zch1_5',
    'zch1_6',
    'zch1_7',
    'zch1_8',
    'zch1_9',
    'zch1_10',
    'zch1_11',
    'zch1_12',
    'zch1_13',
    'zch1_14',
  ]) {
    assert.ok(
      actionIds('memory', id).every((ref) => /^(script|basement_1_empty|basement_1_knife):/.test(ref)),
      id,
    )
    const key = memories.get(id).target
    assert.ok(!detailSteps(key, '', id).some((s) => s.scene === key), id)
  }
})
test('巢穴主动反击的目标只推荐持刀反击，继续躲避只作为另一种结果', () => {
  for (const id of ['den_4', 'den_5', 'den_6', 'den_7', 'den_16', 'den_17']) {
    const options = actionIds('memory', id, 'beast')
    assert.ok(options.includes('beast_1_encounter:777'), id)
    assert.ok(!options.includes('beast_1_encounter:755'), id)
  }
})
