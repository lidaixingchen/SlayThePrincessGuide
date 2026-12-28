import test from 'node:test'
import assert from 'node:assert/strict'
import { branches, states, chapters, memories, achievements, variants } from '../src/domain/catalog.ts'
import {
  blankRun,
  reserve,
  record,
  canUse,
  forecast,
  buildItinerary,
  suggest,
  redRounds,
  projectState,
} from '../src/domain/planner.ts'
const runOf = (...ids) => ids.reduce((run, id) => record(run, id), blankRun())
test('同一周目的父路线和共享章节分别占用，空手离开也占用入口', () => {
  const run = runOf('fury-slay_unarmed')
  assert.equal(canUse(run, 'adversary', 'adversary'), 'used')
  assert.equal(canUse(run, 'tower', 'fury'), 'shared')
  assert.equal(canUse(run, 'tower', 'apotheosis'), 'open')
  assert.equal(canUse(run, 'damsel', 'fury'), 'origin')
  const away = reserve(run, 'beast')
  assert.equal(canUse(away, 'beast', 'den'), 'used')
  assert.equal(forecast(away).canReturn, true)
  assert.equal(forecast(record(away, 'tower-submit')).canReturn, false)
  assert.equal(canUse(run, 'stranger', 'stranger', true), 'open')
  assert.equal(canUse(blankRun(), 'stranger', 'stranger', true), 'strangerFirst')
})
test('五容器红字逆序，首位陌生人跳过，镜前回应和最终选择独立判定', () => {
  const run = runOf('stranger-merge', 'den-slay', 'razor-peace', 'grey-burn', 'cage-drop')
  assert.deepEqual(
    redRounds(run).map((x) => x.key),
    ['cage', 'grey', 'razor', 'den'],
  )
  assert.deepEqual(forecast(run).endings, ['annihilation', 'liberation', 'leave', 'loop', 'slay'])
  assert.equal(forecast({ ...run, cruel: 2 }).endings.at(-1), 'slay_whoops')
  const other = runOf('happy-tend', 'stranger-merge', 'den-slay', 'razor-fight', 'cage-slay')
  assert.equal(redRounds(other).length, 5)
  assert.equal(forecast(other).endings.includes('annihilation'), false)
  assert.throws(() => record(run, 'witch-witch_betray_lock'))
  assert.equal(forecast(blankRun()).endings.includes('good'), true)
})
test('空手累计六次，已交付一次保留计数，终局锁定', () => {
  let run = runOf('razor-peace')
  for (const key of ['damsel', 'adversary', 'stranger', 'nightmare', 'tower', 'prisoner'])
    run = reserve(run, key)
  assert.deepEqual(forecast(run).endings, ['oblivion'])
  assert.throws(() => record(run, 'beast-free'))
})
test('重新汇入已有周目时保留已进入的章节和交付形态', () => {
  const run = projectState({
    first_mound: 'stranger',
    second_mound: 'fury',
    fury_source: 'tower',
    fury_end: 'slay_tower',
    tower_encountered: true,
    nightmare_encountered: true,
    loops_destroyed: 1,
    mirror_n_cruel_count: 2,
  })
  assert.deepEqual(
    run.slots.map((i) => i.origin),
    ['stranger', 'tower'],
  )
  assert.equal(canUse(run, 'nightmare', 'clarity'), 'used')
  assert.equal(run.cruel, 2)
  assert.equal(run.empty, 1)
})
test('空手返回只在对应章节提供，返程次数受交付数限制', () => {
  for (const [origin, key] of [
    ['spectre', 'dragon'],
    ['tower', 'apotheosis'],
    ['damsel', 'happy'],
    ['beast', 'wild'],
    ['witch', 'wild'],
  ]) {
    assert.equal(canUse(blankRun(), origin, key, true), 'stayOnRoute')
    assert.throws(() => reserve(blankRun(), origin, key))
  }
  for (const [origin, key] of [
    ['nightmare', 'clarity'],
    ['beast', 'den'],
    ['adversary', 'needle'],
    ['prisoner', 'cage'],
    ['witch', 'thorn'],
    ['tower', 'fury'],
    ['prisoner', 'grey'],
    ['spectre', 'wraith'],
  ]) {
    assert.equal(canUse(blankRun(), origin, key, true), 'open')
  }
})
test('读取进行中的章节可继续交付，同时保留已经空手离开的入口', () => {
  const run = projectState({
    first_mound: 'stranger',
    current_loop: 2,
    current_princess: 'witch',
    witch_encountered: true,
    prisoner_encountered: true,
    stranger_encountered: true,
    loops_destroyed: 1,
  })
  assert.deepEqual(run.active, { key: 'witch', origin: 'witch', state: '' })
  assert.deepEqual(run.locks, ['prisoner'])
  assert.equal(canUse(run, 'witch', 'thorn'), 'open')
  assert.equal(canUse(run, 'tower', 'tower'), 'inProgress')
  const next = record(run, 'thorn-free_kiss')
  assert.equal(next.active, undefined)
  assert.equal(canUse(next, 'prisoner', 'cage'), 'used')
  assert.equal(canUse(next, 'tower', 'tower'), 'open')
  const first = buildItinerary(
    states.map((s) => s.state),
    run,
  )[0]
  assert.equal(first.slots[1].origin, 'witch')
  assert.equal(reserve(run, 'witch').active, undefined)
})
test('进行中的共享章节和确定的交付值限制候选项', () => {
  const run = projectState({
    current_princess: 'fury',
    fury_source: 'tower',
    tower_encountered: true,
    fury_encountered: true,
  })
  assert.equal(canUse(run, 'tower', 'apotheosis'), 'inProgress')
  assert.equal(canUse(run, 'tower', 'fury'), 'open')
  assert.deepEqual(
    suggest(run, []).map((x) => [x.origin, x.state]),
    [
      ['tower', 'fury'],
      ['tower', 'furyheart'],
    ],
  )
  const fixed = projectState({ current_princess: 'dragonhand', spectre_encountered: true })
  assert.deepEqual(
    suggest(fixed, []).map((x) => x.state),
    ['dragonhand'],
  )
  assert.throws(() => record(fixed, branches.find((o) => o.state === 'dragon').id))
})
test('同一交付结果的两条路线保留红字判断，存档不推断最后一击', () => {
  const endings = branches.filter((o) => o.key === 'den' && o.value === 'slay')
  assert.deepEqual(
    endings.map((o) => o.cell),
    ['den_4', 'den_8'],
  )
  const run = projectState({ first_mound: 'den', beast_2_end: 'slay' })
  assert.equal(run.slots[0].red, true)
  assert.equal(run.slots[0].certain, false)
  for (const key of ['fury_8', 'fury_9', 'fury_19']) assert.equal(memories.get(key).origin, '')
})
test('31 个交付值均有可用入口，规划覆盖所有遗漏且不重用同一周目的章节', () => {
  assert.equal(states.length, 31)
  for (const item of branches) {
    assert.ok(memories.has(item.cell), item.cell)
    assert.ok(achievements.has(item.achievement), item.achievement)
    assert.ok(chapters.has(item.key))
    assert.ok(variants[item.key].length)
  }
  const todo = states.map((s) => s.state)
  const plan = buildItinerary(todo, blankRun())
  assert.deepEqual(new Set(plan.flatMap((r) => r.slots.map((s) => s.state))), new Set(todo))
  assert.equal(plan.length, 7)
  for (const run of plan) {
    assert.ok(run.slots.length <= 5)
    assert.equal(run.slots.length, new Set(run.slots.map((s) => s.origin)).size)
    assert.equal(run.slots.length, new Set(run.slots.map((s) => s.key)).size)
  }
  const blocked = runOf('tower-submit')
  const more = buildItinerary(['apotheosis', 'greyprisoner', 'greydamsel'], blocked)
  assert.equal(more.length, 2)
  assert.ok(more[1].slots.some((s) => s.key === 'apotheosis'))
  assert.ok(suggest(blocked, ['den'], true).every((s) => s.red))
  assert.equal(suggest(blocked, ['den'], true)[0].state, 'den')
})
