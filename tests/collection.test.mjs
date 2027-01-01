import assert from 'node:assert/strict'
import test from 'node:test'
import { awards, memories, blankProgress } from '../src/domain/catalog.ts'
import { blankRun, forecast, projectState, startRun, record } from '../src/domain/planner.ts'
import { planCollection, targetRunCondition } from '../src/domain/collection.ts'
import { runConditionText } from '../src/i18n/planner.ts'
test('按入口整理记忆和成就，每个遗漏目标只出现一次', () => {
  const groups = planCollection(blankProgress(), blankRun())
  const all = groups.flatMap((g) => g.items.map((i) => i.id))
  assert.equal(all.length, memories.size + awards.length)
  assert.equal(new Set(all).size, all.length)
  assert.ok(groups.some((g) => g.key === 'stranger' && g.items.some((i) => i.id === 'zch1_14')))
  assert.ok(
    groups.some(
      (g) => g.key === 'thorn' && g.origin === 'witch' && g.items.some((i) => i.id === 'ACH_THORN_KISS'),
    ),
  )
  assert.deepEqual(
    planCollection(
      { images: [...memories.keys()], badges: awards.map((a) => a.id), vessels: [] },
      blankRun(),
    ),
    [],
  )
})
test('进度过滤及共享入口判断可以区分本轮、后续和终局目标', () => {
  const run = record(startRun(), 'fury-slay_tower')
  const groups = planCollection({ images: ['zch1_1'], badges: ['ACH_THORN_KISS'], vessels: [] }, run)
  assert.ok(!groups.some((g) => g.items.some((i) => ['zch1_1', 'ACH_THORN_KISS'].includes(i.id))))
  assert.ok(groups.some((g) => g.key === 'fury' && g.origin === 'adversary' && g.stage === 'later'))
  assert.ok(groups.some((g) => g.key === 'needle' && g.stage === 'thisRun'))
  assert.ok(groups.some((g) => g.key === 'zfinale' && g.stage === 'atFinale'))
  const replay = groups.find((g) => g.items.some((i) => i.id === 'stranger_12'))
  assert.equal(replay.stage, 'atFinale')
})

test('缺项按可见范围和本轮来源判定，未知入口可查阅且不算已开放', () => {
  const pick = (run, id, tier) => {
    const groups = planCollection(blankProgress(), run, tier)
    return groups.find((g) => g.items.some((item) => item.id === id))
  }
  assert.equal(pick(blankRun(), 'ACH_THORN_KISS').stage, 'unknown')
  assert.equal(pick(startRun(), 'ACH_THORN_KISS').stage, 'thisRun')
  assert.equal(pick(startRun(), 'ACH_THORN_KISS', 2), undefined)
  assert.equal(pick(startRun(), 'ACH_TOWER_SLAY', 2), undefined)
  assert.equal(pick(startRun(), 'ACH_GOOD2', 1), undefined)
  const run = record(startRun(), 'beast-free')
  const wild = pick(run, 'wild_1')
  assert.equal(wild.origin, 'witch')
  assert.equal(wild.stage, 'thisRun')
  assert.deepEqual(
    wild.items.find((item) => item.id === 'wild_1').entries.map(({ origin, reason }) => [origin, reason]),
    [
      ['beast', 'used'],
      ['witch', 'open'],
    ],
  )
  const groups = planCollection({ ...blankProgress(), images: ['thorn_15'] }, startRun())
  const remaining = groups.flatMap((g) => g.items.map((item) => item.id))
  assert.ok(!remaining.includes('thorn_15'))
  assert.ok(remaining.includes('thorn_16'))
  assert.ok(remaining.includes('ACH_THORN_KISS'))
})

test('累计和终局条件分别按本轮次数返回证据，不改写成就', () => {
  const goal = (id) => ({ kind: 'achievement', id })
  const known = { ...startRun(), empty: 2, cruel: 1 }
  assert.deepEqual(targetRunCondition(known, goal('ACH_VOID3')), {
    kind: 'emptyReturns',
    state: 'conflict',
    count: 2,
    required: 3,
  })
  assert.equal(targetRunCondition(blankRun(), goal('ACH_VOID3')).state, 'unknown')
  assert.equal(targetRunCondition(known, goal('ACH_END_SLAY')).state, 'met')
  assert.equal(targetRunCondition(known, goal('ACH_END_SLAY_ALT')).state, 'conflict')
  assert.equal(targetRunCondition({ ...known, cruel: 2 }, goal('ACH_END_SLAY_ALT')).state, 'met')
  assert.equal(targetRunCondition(blankRun(), goal('ACH_END_SLAY_ALT')).state, 'unknown')
  assert.equal(targetRunCondition(known, { kind: 'memory', id: 'ztlq_9' }).required, 6)
})

test('首次交付后的旁白奖励与首个容器前的结局分别分组', () => {
  const get = (run, id) =>
    planCollection(blankProgress(), run).find((g) => g.items.some((item) => item.id === id))
  const begun = startRun()
  const delivered = record(begun, 'stranger-merge')
  assert.equal(get(begun, 'zch1_18').stage, 'thisRun')
  assert.equal(get(delivered, 'zch1_18').stage, 'thisRun')
  const memory = { kind: 'memory', id: 'zch1_18' }
  assert.equal(targetRunCondition(begun, memory).kind, 'beforeFirstDelivery')
  assert.equal(targetRunCondition(delivered, memory).kind, 'afterFirstDelivery')
  assert.equal(targetRunCondition(delivered, memory).state, 'met')
  assert.equal(targetRunCondition(delivered, memory, 1).kind, 'beforeFirstDelivery')
  assert.equal(get(delivered, 'ACH_GOOD').stage, 'later')
  assert.equal(get(delivered, 'ACH_GOOD2').stage, 'thisRun')
})

test('幽灵入口和第一章奖励共用相遇条件，空返后仍须检查入口是否可用', () => {
  const stage = (run, id) =>
    planCollection(blankProgress(), run).find((group) => group.items.some((item) => item.id === id)).stage
  const pending = projectState({
    loops_destroyed: 0,
    loops_finished: 0,
    current_princess: 'spectre',
    spectre_encountered: false,
  })
  const prior = projectState({ loops_destroyed: 1, loops_finished: 0, spectre_encountered: true })
  for (const id of ['ACH_GOOD', 'zch1_18']) {
    assert.equal(stage(pending, id), 'unknown')
    assert.equal(stage(prior, id), 'later')
  }
  assert.deepEqual(forecast(prior).endings, [])
  assert.deepEqual(forecast(prior).possibleEndings, [])
  const other = projectState({
    loops_destroyed: 1,
    loops_finished: 0,
    razor_encountered: true,
    spectre_encountered: false,
  })
  assert.deepEqual(forecast(other).endings, ['good'])
  assert.equal(stage(other, 'ACH_GOOD'), 'thisRun')
})

test('存档中的首次交付条件、收集计划和结局预测区分零次、未知与已知下限', () => {
  const before = { kind: 'achievement', id: 'ACH_GOOD' }
  const after = { kind: 'achievement', id: 'ACH_GOOD2' }
  const status = (run, goal) => targetRunCondition(run, goal).state
  const stage = (run, goal) =>
    planCollection(blankProgress(), run).find((group) => group.items.some((item) => item.id === goal.id))
      .stage
  const zero = projectState({ loops_destroyed: 0, loops_finished: 0 })
  assert.equal(status(zero, before), 'met')
  assert.equal(status(zero, after), 'conflict')
  assert.equal(stage(zero, before), 'thisRun')
  assert.ok(forecast(zero).endings.includes('good'))
  assert.match(runConditionText(targetRunCondition(zero, before), true)[0], /已带回 0 个容器/)

  const unknown = projectState({ loops_destroyed: 0 })
  for (const goal of [before, after, { kind: 'memory', id: 'zch1_18' }]) {
    assert.equal(status(unknown, goal), 'unknown')
    assert.equal(stage(unknown, goal), 'unknown')
  }
  assert.ok(!forecast(unknown).endings.includes('good'))
  assert.ok(forecast(unknown).possibleEndings.includes('good'))
  assert.equal(forecast(unknown).remaining, null)

  const partial = projectState({ loops_destroyed: 0, third_mound: 'needle' })
  assert.equal(status(partial, before), 'conflict')
  assert.equal(status(partial, after), 'met')
  assert.equal(stage(partial, before), 'later')
  assert.equal(forecast(partial).remaining, null)
  const condition = targetRunCondition(partial, after)
  assert.equal(condition.count, null)
  assert.match(runConditionText(condition, true)[0], /至少.*3 个容器/)
  assert.match(runConditionText(condition, true)[1], /at least 3/i)
  assert.doesNotMatch(runConditionText(condition, false)[0], /至少/)
})

test('本轮交付、容器形态、格位和成就分别保留，另起周目重新计算入口', () => {
  const before = { images: ['thorn_15'], badges: [], vessels: ['stranger'] }
  const delivered = record(startRun(), 'thorn-free_kiss', 'witch')
  const missing = (progress, run) =>
    planCollection(progress, run).flatMap((g) => g.items.map((item) => item.id))
  assert.deepEqual(
    delivered.slots.map(({ id, origin }) => [id, origin]),
    [['thorn-free_kiss', 'witch']],
  )
  assert.deepEqual(before.vessels, ['stranger'])
  assert.ok(missing(before, delivered).includes('ACH_THORN_KISS'))
  assert.ok(missing(before, delivered).includes('thorn_16'))
  assert.ok(!missing(before, delivered).includes('thorn_15'))
  const newRun = startRun()
  assert.equal(newRun.slots.length, 0)
  assert.deepEqual(new Set(missing(before, newRun)), new Set(missing(before, delivered)))
  assert.equal(planCollection(before, newRun).find((g) => g.key === 'thorn').stage, 'thisRun')
  assert.equal(planCollection(before, delivered).find((g) => g.key === 'thorn').stage, 'later')
})
