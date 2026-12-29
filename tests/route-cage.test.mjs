import assert from 'node:assert/strict'
import test from 'node:test'
import data from '../src/data/choices.json' with { type: 'json' }
import { achievements, detailSteps, memories } from '../src/domain/catalog.ts'
import { indexChoices } from '../src/domain/choices.ts'
import { walkMenu } from '../src/domain/walk-menu.ts'

const lookup = indexChoices(data)
const arm = ['prisoner_1_start:451', 'prisoner_1_start:464']
const sit = 'prisoner_1_encounter:71'
const distance = ['prisoner_1_encounter:92', 'prisoner_1_encounter:106']
const reward = ['prisoner_1_encounter:1542', 'prisoner_1_encounter:1587', 'prisoner_1_encounter:1614']
const voices = ['prisoner_1_encounter:1695', 'prisoner_1_encounter:1704']
const paranoid = 'prisoner_1_encounter:1701'

function scenario(key, id, track = null, origin = 'prisoner') {
  const steps = detailSteps(key, origin, track?.id)
  const step = steps.find((item) => item.id === id)
  assert.ok(step, id)
  return { step, menu: resolve(step, { key, origin, track }) }
}

function resolve(step, context) {
  const choices = lookup(step, context.key, context.origin)
  assert.ok(choices, step.id)
  return walkMenu(choices, context)
}

function labels(menu) {
  return menu.groups.flatMap((group) => group.options.map((option) => option.label))
}

function assertChoices(menu, ids) {
  assert.deepEqual(
    labels(menu),
    ids.map((id) => data.options[id].label),
  )
}

test('囚徒章先拿刀和落座，再选距离，两处存档都有明确时机', () => {
  const { step, menu } = scenario('prisoner', 'prisoner-choose-seat', null, '')
  assertChoices(menu, [...arm, sit, ...distance])
  assert.equal(menu.groups[1].kind, 'choose')
  assert.equal(menu.others[0].option, 'prisoner_1_encounter:113')
  assert.match(step.saveBefore[0], /距离选项.*离开选项/u)
})

test('牢笼和溺亡的灰公主从小屋拿刀进入对应座位', () => {
  const cage = scenario('cage', 'cage-sit-back-and-hand-over-blade')
  assertChoices(cage.menu, [
    ...arm,
    sit,
    distance[0],
    'prisoner_1_encounter:405',
    'prisoner_1_encounter:574',
    'prisoner_1_encounter:1054',
    'prisoner_1_encounter:1013',
  ])
  assert.equal(cage.menu.groups.at(-1).kind, 'choose')

  const grey = scenario('grey', 'grey-sit-close-to-prisoner')
  assertChoices(grey.menu, [...arm, sit, distance[1], 'prisoner_1_encounter:1389'])
  assert.match(grey.step.saveBefore[1], /seating menu/u)
  const ending = scenario('grey', 'grey-leave-false-ending').menu
  assert.deepEqual(
    ending.groups.filter((group) => group.alternative).map((group) => group.kind),
    ['single', 'sequence'],
  )
  assertChoices(ending, [...reward, 'prisoner_1_encounter:1727', 'prisoner_1_encounter:1622', paranoid])
})

test('牢笼小屋前的记忆只需前往小屋，按空手交付的路线提前选好声音', () => {
  const arrival = resolve(
    { id: 'goal-cage_2' },
    { key: 'cage', origin: 'prisoner', track: { kind: 'memory', id: 'cage_2' } },
  )
  assert.equal(arrival.groups.length, 1)
  assert.equal(arrival.groups[0].kind, 'choose')
  assert.deepEqual(
    arrival.groups[0].options.map((o) => o.label),
    ['cage:424', 'cage:427'].map((ref) => data.options[ref].label),
  )
  for (const id of ['cage_1', 'cage_3', 'cage_4']) {
    const track = { kind: 'memory', id }
    assertChoices(scenario('cage', 'cage-enter-cage', track).menu, ['cage:427', 'cage:490', 'cage:594'])
  }
  for (const id of ['cage_18', 'cage_19', 'cage_20', 'ACH_CAGE']) {
    const track = { kind: id.startsWith('ACH_') ? 'achievement' : 'memory', id }
    const menu = scenario('cage', 'cage-end-false-ending', track).menu
    assertChoices(menu, [...reward, 'prisoner_1_encounter:1622', 'prisoner_1_encounter:1683', ...voices])
  }
})

test('牢笼两种开放结局在囚徒章选择可丢刀的声音，依序在林间丢刀并走到门口', () => {
  for (const [track, final, explore] of [
    [{ kind: 'memory', id: 'cage_14' }, 'cage:2182'],
    [{ kind: 'achievement', id: 'ACH_CAGE_FREE' }, 'cage:2182'],
    [{ kind: 'memory', id: 'cage_15' }, 'cage:2279', 'cage:2145'],
    [{ kind: 'achievement', id: 'ACH_CAGE_DROP' }, 'cage:2279', 'cage:2145'],
  ]) {
    const before = scenario('cage', 'cage-end-false-ending', track)
    assertChoices(before.menu, [
      ...reward,
      'prisoner_1_encounter:1622',
      'prisoner_1_encounter:1683',
      ...voices,
    ])
    assert.ok(!before.menu.others.some((item) => item.option === paranoid))
    assert.match(before.step.saveBefore[1], /interrupts the false ending/u)

    const enter = scenario('cage', 'cage-enter-cage', track)
    assertChoices(enter.menu, [
      'cage:153',
      'cage:295',
      'cage:317',
      'cage:327',
      'cage:427',
      'cage:490',
      'cage:594',
      'cage:733',
      'cage:978',
      'cage:1211',
      'cage:1799',
      'cage:1856',
    ])
    assert.match(enter.step.saveBefore[1], /woods before discarding/u)

    const detail = (track.kind === 'memory' ? memories : achievements).get(track.id)
    const menu = resolve(
      { id: 'goal-' + track.id, anchor: detail.anchor, text: detail.goal },
      {
        key: 'cage',
        origin: 'prisoner',
        track,
      },
    )
    assertChoices(menu, ['cage:1981', 'cage:2041', ...(explore ? [explore] : []), final])
    const options = menu.groups[0].options
    assert.match(options[0].when[1], /Save/u)
    assert.match(options[1].when[1], /save again/u)
    assert.match(options.at(-1).when[1], /Save at the door/u)
  }
})

test('带刀的牢笼目标直接前往小屋，普通入口也可选择偏执之声', () => {
  const track = { kind: 'achievement', id: 'ACH_CAGE_RIDDLE' }
  assertChoices(scenario('cage', 'cage-enter-cage', track).menu, ['cage:427', 'cage:490', 'cage:594'])
  assertChoices(scenario('cage', 'cage-end-false-ending').menu, [
    ...reward,
    'prisoner_1_encounter:1622',
    'prisoner_1_encounter:1683',
    ...voices,
    paranoid,
  ])
})

test('钢铁谜语在囚徒章带偏执，进地下室先招呼她再动刀', () => {
  for (const id of ['cage_16', 'cage_17', 'ACH_CAGE_RIDDLE']) {
    const track = { kind: id.startsWith('ACH_') ? 'achievement' : 'memory', id }
    const before = scenario('cage', 'cage-end-false-ending', track)
    assertChoices(before.menu, [...reward, 'prisoner_1_encounter:1622', paranoid])
    assert.match(before.menu.help[0], /偏执/)
    const menu = resolve({ id: 'goal-' + id }, { key: 'cage', origin: 'prisoner', track })
    assertChoices(menu, ['cage:709', 'cage:802', 'cage:1023', 'cage:1136', 'cage:2418'])
    assert.match((memories.get(id) ?? achievements.get(id)).goal[0], /偏执/)
  }
})

test('牢笼第五格在地下室丢刀，保留林中持刀的前提', () => {
  const track = { kind: 'memory', id: 'cage_5' }
  const menu = resolve({ id: 'goal-cage_5' }, { key: 'cage', origin: 'prisoner', track })
  assertChoices(menu, ['cage:733', 'cage:969', 'cage:1201'])
  assert.match(memories.get(track.id).goal[0], /放下利刃/)
})
