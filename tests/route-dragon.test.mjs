import assert from 'node:assert/strict'
import test from 'node:test'
import choices from '../src/data/choices.json' with { type: 'json' }
import { detailSteps } from '../src/domain/catalog.ts'
import { indexChoices } from '../src/domain/choices.ts'
import { walkMenu } from '../src/domain/walk-menu.ts'

const lookup = indexChoices(choices)
const chapter = 'dragon'
const origin = 'spectre'

function row(id) {
  const found = choices.routes.find((item) => item.step === id)
  assert.ok(found, id)
  return found
}

function original(id) {
  return choices.options[id].label
}

test('冷酷路线从桌边下楼，抓或刺后只进入敌对附身菜单', () => {
  const id = 'dragon-confront-spectre'
  const step = detailSteps(chapter, origin, 'dragon_8').find((item) => item.id === id)
  assert.ok(step.saveBefore)
  const menu = walkMenu(lookup(step, chapter, origin), { key: chapter, origin, track: null })
  assert.deepEqual(
    menu.groups.map((group) => group.options.map(({ label }) => label)),
    [
      ['spectre_1_start:422', 'spectre_1_start:433', 'spectre_encounter:45'].map(original),
      ['spectre_1_start:433', 'spectre_encounter:75'].map(original),
      ['spectre_hostile:90'].map(original),
    ],
  )
  assert.deepEqual(row('dragon-accept-after-confronting').picks, ['spectre_hostile:196'])
})

test('亡灵的幽灵入口拒绝敌对附身', () => {
  const result = row('wraith-provoke-spectre')
  assert.deepEqual(result.picks.slice(-2), ['spectre_hostile:90', 'spectre_hostile:199'])
  assert.equal(result.others[0].option, 'spectre_hostile:196')
  const last = row('wraith-enter-from-spectre')
  assert.deepEqual(last.picks, [
    'spectre_encounter:1910',
    'spectre_encounter:1776',
    'spectre_encounter:1821',
  ])
  const plan = walkMenu(lookup({ id: last.step }, 'wraith', origin), { key: 'wraith', origin, track: null })
  assert.equal(plan.groups[1].kind, 'choose')
  assert.ok(plan.groups[1].options.every((item) => item.bladeBefore === 'armed'))
})

test('在身份菜单先执行当前目标的实际选项，普通攻略仍可选择', () => {
  for (const [id, options] of [
    ['dragon_5', ['dragon:1045', 'dragon:1067']],
    ['dragon_6', ['dragon:1076']],
  ]) {
    const step = { id: 'goal-' + id }
    assert.ok(!detailSteps(chapter, origin, id).some((item) => item.id === 'dragon-reveal-identity'))
    const plan = walkMenu(lookup(step, chapter, origin), {
      key: chapter,
      origin,
      track: { kind: 'memory', id },
    })
    assert.deepEqual(
      plan.groups
        .at(-1)
        .options.slice(-options.length)
        .map(({ label }) => label),
      options.map(original),
    )
  }
  const step = detailSteps(chapter, origin).find((item) => item.id === 'dragon-reveal-identity')
  const plan = walkMenu(lookup(step, chapter, origin), { key: chapter, origin, track: null })
  assert.equal(plan.groups.at(-1).kind, 'choose')
})

test('温柔离开的记忆与成就采用交刀链路，冷酷路线先说服她', () => {
  for (const id of ['dragon_15', 'dragon_16', 'ACH_DRAGON_FREE']) {
    assert.ok(detailSteps(chapter, origin, id).some((step) => step.id === 'dragon-meet-gentle-companion'))
    assert.deepEqual(row('goal-' + id).picks, ['dragon:2397', 'dragon:2418', 'dragon:2520', 'dragon:2089'])
  }
  assert.deepEqual(row('goal-dragon_14').picks, ['dragon:1904', 'dragon:1994', 'dragon:2089'])
})

test('温柔离开步骤按实际选项 ID 恢复顺序', () => {
  const goal = lookup({ id: 'goal-ACH_DRAGON_FREE' }, chapter, origin)
  const plan = walkMenu(
    { ...goal, pickIds: [...goal.pickIds].reverse(), picks: [...goal.picks].reverse() },
    { key: chapter, origin, track: { kind: 'achievement', id: 'ACH_DRAGON_FREE' } },
  )
  assert.deepEqual(
    plan.groups[0].options.map(({ label }) => label),
    goal.picks,
  )
})

test('幽灵交付和开膛掏心在初见时各引向正确的对话菜单', () => {
  const choices = lookup({ id: 'spectre-meet-spectre' }, origin, '')
  const context = { key: origin, origin: '' }
  const delivery = walkMenu(choices, { ...context, track: { kind: 'achievement', id: 'ACH_SPECTRE' } })
  assert.deepEqual(
    delivery.groups.at(-1).options.map(({ label }) => label),
    [original('spectre_encounter:113')],
  )
  const heart = walkMenu(choices, { ...context, track: { kind: 'achievement', id: 'ACH_SPECTRE_HEART' } })
  assert.deepEqual(
    heart.groups.slice(1).map((group) => group.options.at(-1).label),
    ['spectre_encounter:45', 'spectre_encounter:75'].map(original),
  )
})

test('开场反复提问的星号在揭晓身份前完成', () => {
  const id = 'ACH_DRAGON_LOOP'
  const steps = detailSteps(chapter, origin, id)
  assert.ok(!steps.some((step) => step.id === 'dragon-reveal-identity'))
  const offer = lookup({ id: 'goal-' + id }, chapter, origin)
  assert.deepEqual(offer.pickIds, ['dragon:192', 'dragon:240', 'dragon:608', 'dragon:360'])
  const plan = walkMenu(offer, { key: chapter, origin, track: { kind: 'achievement', id } })
  assert.equal(plan.groups[0].kind, 'sequence')
  const last = plan.groups[0].options.at(-1)
  assert.match(last.label[0], /总得做点什么/)
  assert.match(last.when[0], /五次/)
  assert.match(last.when[1], /five times/)
})
