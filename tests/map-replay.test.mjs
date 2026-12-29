import test from 'node:test'
import assert from 'node:assert/strict'
import { branches } from '../src/domain/catalog.ts'
import { mapActions, actionLabels, visibleChoices } from '../src/domain/map-actions.ts'
import { eventTarget, eventStatus } from '../src/domain/map-events.ts'
import { CAPACITY, FIELDS, blankRun, projectState, record, startRun } from '../src/domain/planner.ts'
import { replayOrder, replayChoices } from '../src/domain/map-replay.ts'
import game from '../src/data/map-events.json' with { type: 'json' }

const replays = mapActions.filter((action) => action.mode === 'replay')
const actionFor = (id) => eventTarget(id).action

test('每种交付结果恰有一种回放走法，出场回合和交付顺序相反', () => {
  const assigned = replays.flatMap((a) => a.outcomes)
  assert.equal(assigned.length, branches.length)
  assert.deepEqual(new Set(assigned), new Set(branches.map((o) => o.id)))
  for (const outcome of branches) {
    const run = record(startRun(), outcome.id, outcome.origins[0])
    const action = replays.find((a) => a.outcomes.includes(outcome.id))
    assert.ok(action, outcome.id)
    assert.equal(action.items[0].split('_')[0], outcome.key)
    assert.deepEqual(
      replayOrder(run, action),
      outcome.state === game.replay.skipIfFirst
        ? { kind: 'skipped' }
        : { kind: 'round', order: 1, round: CAPACITY },
      outcome.id,
    )
  }
  const slots = [
    'stranger-merge',
    'prisoner-free',
    'witch-witch_betray_lock',
    'tower-submit',
    'razor-fight',
  ]
  const run = slots.reduce((current, id) => record(current, id), startRun())
  assert.equal(run.slots.length, CAPACITY)
  for (const [index, id] of slots.entries()) {
    const action = replays.find((a) => a.outcomes.includes(id))
    assert.deepEqual(
      replayOrder(run, action),
      index === 0 ? { kind: 'skipped' } : { kind: 'round', order: index + 1, round: CAPACITY - index },
    )
  }
})

test('首位交付陌生人进入特殊小屋，后续交付才能回放', () => {
  const site = eventTarget('stranger_12')
  assert.equal(eventStatus(site, { firstVessel: 'stranger' }), 'conflict')
  assert.equal(eventStatus(site, { firstVessel: 'witch' }), 'unknown')
  const run = projectState({ first_mound: 'witch', second_mound: 'stranger' })
  assert.deepEqual(replayOrder(run, site.action), { kind: 'round', order: 2, round: CAPACITY - 1 })
})

test('保留已记录结局的差异，交付顺位和结局缺失时只显示通用规则', () => {
  for (const [id, state, flag, value] of [
    ['witch_20', 'witch', 'witch_end', 'witch_betray_lock'],
    ['happy_20', 'happy', 'happy_end', 'dance'],
  ]) {
    const action = actionFor(id)
    assert.equal(replayOrder(blankRun(), action), undefined)
    assert.equal(replayOrder(startRun(), action), undefined)
    assert.equal(replayOrder(projectState({ first_mound: state }), action), undefined)
    assert.equal(replayOrder(projectState({ second_mound: state, [flag]: value }), action), undefined)
    assert.equal(
      replayOrder(projectState({ first_mound: state, [flag]: value, loops_finished: 2 }), action),
      undefined,
    )
    assert.deepEqual(replayOrder(projectState({ first_mound: state, [flag]: value }), action), {
      kind: 'round',
      order: 1,
      round: CAPACITY,
    })
  }
  const happy = projectState({ first_mound: 'happy', happy_end: 'free' })
  assert.deepEqual(replayOrder(happy, actionFor('happy_20')), { kind: 'other' })
  assert.deepEqual(replayOrder(happy, actionFor('happy_19')), { kind: 'round', order: 1, round: CAPACITY })
  const den = projectState({ [FIELDS[0]]: 'den' })
  assert.equal(den.slots[0].certain, false)
  assert.equal(replayOrder(den, actionFor('den_20')).round, CAPACITY)
  assert.equal(replayOrder(den, actionFor('thorn_2')), undefined)
})

test('终局开场和逐回合推进的选项都有中英文游戏原文', () => {
  assert.deepEqual(
    replayChoices.opening,
    game.replay.opening.map((ref) => actionLabels[ref]),
  )
  for (const ref of [...game.replay.opening, ...game.replay.advance])
    assert.ok(actionLabels[ref]?.every(Boolean), ref)
  assert.equal(visibleChoices(game.replay.advance).length, 1)
  for (const ref of game.replay.advance) assert.deepEqual(actionLabels[ref], replayChoices.advance)
})
