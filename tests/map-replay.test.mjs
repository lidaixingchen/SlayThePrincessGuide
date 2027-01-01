import test from 'node:test'
import assert from 'node:assert/strict'
import { blankProgress, branches } from '../src/domain/catalog.ts'
import { exportNotes, readFileData } from '../src/domain/import.ts'
import { mapActions, actionLabels, visibleChoices } from '../src/domain/map-actions.ts'
import { eventTarget, eventStatus } from '../src/domain/map-events.ts'
import {
  CAPACITY,
  FIELDS,
  blankRun,
  editSlots,
  projectState,
  record,
  startRun,
} from '../src/domain/planner.ts'
import {
  replayOrder,
  replayChoices,
  canConfirmReplay,
  replayRequirement,
  replayMapConditions,
} from '../src/domain/map-replay.ts'
import graph from '../src/data/route-stops.json' with { type: 'json' }
import game from '../src/data/map-events.json' with { type: 'json' }

const replays = mapActions.filter((action) => action.mode === 'replay')
const actionFor = (id) => eventTarget(id).action

test('所有交付位和有条件的结局在脚本中都有对应事实，手工换位后重新判断小屋', () => {
  for (const key of [...FIELDS, ...new Set(branches.map((outcome) => outcome.flag).filter(Boolean))])
    assert.ok(Object.hasOwn(graph.defaults, graph.replayFields[key]), key)
  const run = projectState({
    first_mound: 'witch',
    second_mound: 'den',
    beast_2_end: 'slay',
    loops_finished: 5,
    first_princess: 'gentle',
    first_princess_set: true,
    final_offer: true,
  })
  const original = replayMapConditions(run)
  assert.equal(original.beast2End, 'slay')
  assert.equal(original.witchEnd, undefined)
  assert.equal(original.firstPrincess, 'gentle')
  assert.equal(original.finalOffer, true)
  const changed = replayMapConditions(editSlots(run, run.slots.toReversed()))
  assert.equal(changed.firstMound, 'den')
  assert.equal(changed.firstPrincess, undefined)
  assert.equal(changed.finalOffer, undefined)
})

test('终局解锁展示需核对的事实和同一格的实际走法', () => {
  const needle = actionFor('needle_20')
  const prisoner = actionFor('prisoner_17')
  const witch = actionFor('witch_19')
  assert.equal(replayRequirement(blankRun(), needle).kind, 'guide')
  assert.equal(replayRequirement(startRun(), needle).kind, 'deliver')
  assert.equal(replayRequirement(projectState({ second_mound: 'needle' }), needle).kind, 'round')
  assert.equal(replayRequirement(projectState({ first_mound: 'witch' }), witch).kind, 'checkOutcome')
  const other = replayRequirement(record(startRun(), 'witch-witch_betray_lock'), witch)
  assert.equal(other.kind, 'other')
  assert.deepEqual(other.other.items, ['witch_20'])
  const plan = ['stranger-merge', 'prisoner-free', 'thorn-free_kiss', 'tower-submit', 'razor-fight'].reduce(
    (run, id) => record(run, id),
    startRun(),
  )
  const alternative = replayRequirement(plan, prisoner)
  assert.equal(alternative.kind, 'round')
  assert.equal(alternative.action.delivery, 'prisonerhead')
  assert.equal(alternative.canConfirm, false)
  assert.equal(replayRequirement(plan, alternative.action).canConfirm, true)
  assert.equal(replayRequirement(plan, needle).kind, 'blocked')
})

test('首位陌生人跳过时优先显示例外，支持核对前置容器数', () => {
  const stranger = actionFor('stranger_12')
  const needle = actionFor('needle_20')
  assert.equal(replayRequirement(projectState({ first_mound: 'stranger' }), stranger).kind, 'skipped')
  const run = record(record(startRun(), 'stranger-merge'), 'needle-free')
  assert.deepEqual(replayRequirement(run, needle), {
    kind: 'round',
    action: needle,
    order: 2,
    round: 4,
    remaining: 3,
    delivered: 2,
    canConfirm: false,
  })
})

test('存档有交付缺口时仍使用实际已知的交付位和总数', () => {
  const stranger = actionFor('stranger_12')
  const needle = actionFor('needle_20')
  const partial = projectState({ first_mound: 'stranger', third_mound: 'needle' })
  assert.equal(replayRequirement(partial, stranger).kind, 'skipped')
  assert.deepEqual(replayOrder(partial, needle), { kind: 'round', order: 3, round: CAPACITY - 2 })
  assert.equal(canConfirmReplay(partial, needle), false)
  assert.equal(replayRequirement(partial, needle).remaining, null)
  const known = projectState({ third_mound: 'needle', loops_finished: 4 })
  assert.equal(replayRequirement(known, needle).remaining, CAPACITY - 4)
  const full = projectState({ third_mound: 'stranger', fifth_mound: 'needle' })
  assert.equal(replayRequirement(full, needle).remaining, 0)
  assert.deepEqual(replayOrder(full, stranger), { kind: 'round', order: 3, round: CAPACITY - 2 })
  assert.deepEqual(replayOrder(full, needle), { kind: 'round', order: CAPACITY, round: 1 })
  assert.equal(canConfirmReplay(full, needle), true)
  const withoutPositions = { ...partial }
  delete withoutPositions.deliveryLayout
  assert.equal(replayRequirement(withoutPositions, stranger).kind, 'checkOrder')
  assert.equal(replayRequirement(withoutPositions, needle).kind, 'checkOrder')
})

test('重排、删除、追加和恢复时保留可核对的交付缺口', async () => {
  const stranger = actionFor('stranger_12')
  const needle = actionFor('needle_20')
  const den = actionFor('den_20')
  const imported = projectState({ first_mound: 'stranger', third_mound: 'needle' })
  const reordered = { ...imported, slots: [...imported.slots].reverse() }
  assert.deepEqual(replayOrder(reordered, stranger), { kind: 'round', order: 3, round: CAPACITY - 2 })
  assert.deepEqual(replayOrder(reordered, needle), { kind: 'round', order: 1, round: CAPACITY })
  const removed = { ...imported, slots: imported.slots.slice(1) }
  assert.equal(replayRequirement(removed, stranger).kind, 'checkOrder')
  assert.deepEqual(replayOrder(removed, needle), { kind: 'round', order: 2, round: CAPACITY - 1 })
  const continued = record(removed, 'den-slay')
  assert.deepEqual(replayOrder(continued, den), { kind: 'round', order: 3, round: CAPACITY - 2 })
  const readded = record(removed, 'stranger-merge')
  assert.deepEqual(replayOrder(readded, stranger), { kind: 'round', order: 3, round: CAPACITY - 2 })
  for (const run of [imported, reordered, removed, continued, readded]) {
    const restored = (await readFileData(Buffer.from(exportNotes(blankProgress(), run, {})))).run
    assert.deepEqual(restored, run)
    for (const action of [stranger, needle, den])
      assert.deepEqual(replayRequirement(restored, action), replayRequirement(run, action))
  }
})

test('每种交付结果恰有一种回放走法，出场回合和交付顺序相反', () => {
  const assigned = replays.flatMap((a) => a.outcomes)
  assert.equal(assigned.length, branches.length)
  assert.deepEqual(new Set(assigned), new Set(branches.map((o) => o.id)))
  for (const action of replays) assert.ok(action.scene?.every(Boolean), action.id)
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

test('保留已记录结局的差异，存档给出的顺位可和未知结局分别判定', () => {
  for (const [id, state, flag, value] of [
    ['witch_20', 'witch', 'witch_end', 'witch_betray_lock'],
    ['happy_20', 'happy', 'happy_end', 'dance'],
  ]) {
    const action = actionFor(id)
    assert.equal(replayOrder(blankRun(), action), undefined)
    assert.equal(replayOrder(startRun(), action), undefined)
    assert.equal(replayOrder(projectState({ first_mound: state }), action), undefined)
    assert.deepEqual(replayOrder(projectState({ second_mound: state, [flag]: value }), action), {
      kind: 'round',
      order: 2,
      round: CAPACITY - 1,
    })
    assert.deepEqual(
      replayOrder(projectState({ first_mound: state, [flag]: value, loops_finished: 2 }), action),
      { kind: 'round', order: 1, round: CAPACITY },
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

test('记录棘刺的回放需要匹配的交付和五个容器，其他结局与首位陌生人保留各自提示', () => {
  const thorn = actionFor('thorn_19')
  const prisoner = actionFor('prisoner_17')
  const stranger = actionFor('stranger_12')
  for (const state of [blankRun(), startRun(), record(startRun(), 'thorn-free_kiss')]) {
    assert.equal(canConfirmReplay(state, thorn), false)
  }
  const run = ['stranger-merge', 'prisoner-free', 'thorn-free_kiss', 'tower-submit', 'razor-fight'].reduce(
    (current, id) => record(current, id),
    startRun(),
  )
  assert.equal(canConfirmReplay(run, thorn), true)
  assert.equal(canConfirmReplay(run, prisoner), false)
  assert.equal(canConfirmReplay(run, stranger), false)
})
