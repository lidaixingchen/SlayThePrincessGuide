import test from 'node:test'
import assert from 'node:assert/strict'
import { branches, states, chapters, memories, achievements, variants } from '../src/domain/catalog.ts'
import {
  blankRun,
  startRun,
  runStatus,
  runCount,
  cruelReplyCondition,
  deliveryCount,
  deliveryKnowledge,
  deliveryPositions,
  editSlots,
  FIELDS,
  firstVessel,
  encountered,
  entryAvailability,
  entryOptions,
  reserve,
  record,
  canUse,
  forecast,
  buildItinerary,
  suggest,
  redRounds,
  projectState,
  runMapConditions,
} from '../src/domain/planner.ts'
import { deliveriesAtLeast } from '../src/domain/leave.ts'
import { deliveryCountText } from '../src/i18n/planner.ts'
const runOf = (...ids) => ids.reduce((run, id) => record(run, id), startRun())

test('章节经历在入章后成立，读档阶段无法反推入章前的经历', () => {
  const first = runMapConditions(startRun(), 'beforeActive')
  assert.equal(first.strangerEncountered, false)
  assert.equal(first.damselEncountered, false)
  assert.equal(runMapConditions(blankRun()).strangerEncountered, undefined)
  const second = projectState({ stranger_encountered: true, damsel_encountered: false })
  assert.equal(runMapConditions(second).strangerEncountered, true)
  assert.equal(runMapConditions(second).damselEncountered, false)
  assert.equal(runMapConditions(second).razorEncountered, undefined)
  for (const [key, origin] of [
    ['grey', 'prisoner'],
    ['wraith', 'spectre'],
    ['wild', 'beast'],
    ['fury', 'tower'],
  ]) {
    const fact = `${key}Encountered`
    const started = startRun()
    assert.equal(runMapConditions(started)[fact], false)
    const active = { key, origin, state: '' }
    const reached = { ...started, active }
    assert.equal(runMapConditions(reached)[fact], true)
    assert.equal(runMapConditions(reached, 'beforeActive')[fact], false)
    const saved = projectState({
      current_princess: key,
      [`${key}_source`]: origin,
      [`${key}_encountered`]: true,
      mound_can_attempt_flee: false,
    })
    assert.equal(runMapConditions(saved)[fact], true)
    assert.equal(runMapConditions(saved, 'beforeActive')[fact], undefined)
    assert.equal(runMapConditions(saved).canAttemptFlee, false)
    assert.equal(runMapConditions(saved, 'beforeActive').canAttemptFlee, undefined)
    const vessel = branches.find(({ key: chapter, origins }) => chapter === key && origins.includes(origin))
    assert.equal(runMapConditions(record(reached, vessel.id, origin))[fact], true)
  }
})

test('交付总数与可证下界分别投影，空手返回不改变第一次交付判断', () => {
  assert.deepEqual(deliveryKnowledge(blankRun()), {})
  assert.deepEqual(deliveryKnowledge(projectState({ loops_destroyed: 1 })), {})
  assert.deepEqual(deliveryKnowledge(projectState({ loops_finished: 0 })), { deliveries: 0 })
  assert.deepEqual(deliveryKnowledge(projectState({ first_mound: 'stranger', loops_finished: 2 })), {
    deliveries: 2,
  })
  const lower = projectState({ first_mound: 'stranger' })
  assert.deepEqual(deliveryKnowledge(lower), { deliveryMinimum: 1 })
  assert.equal(deliveriesAtLeast(runMapConditions(lower), 1), true)
  assert.equal(deliveriesAtLeast(runMapConditions(lower), 2), undefined)
  for (const deliveries of [0, 1]) {
    for (const empty of [0, 1]) {
      const run = projectState({
        loops_finished: deliveries,
        loops_destroyed: empty,
        mirror_n_cruel_count: 2,
      })
      const facts = runMapConditions(run)
      assert.equal(deliveriesAtLeast(facts, 1), deliveries > 0)
      assert.equal(facts.emptyReturns, empty)
      assert.equal(facts.cruelMirrorReplies, 2)
    }
  }
})

test('周目规划与存档预览按实际位置展示容器，保留顺序与数量的不确定性', () => {
  const partial = projectState({ first_mound: 'stranger', third_mound: 'needle' })
  const positions = (run) => deliveryPositions(run).map(({ order, slot }) => [order, slot?.key])
  assert.deepEqual(positions(partial), [
    [1, 'stranger'],
    [2, undefined],
    [3, 'needle'],
  ])
  assert.equal(firstVessel(partial), 'stranger')
  assert.deepEqual(deliveryCountText(partial), ['至少 3', 'At least 3'])
  const complete = projectState({ loops_finished: 4, third_mound: 'needle' })
  assert.equal(firstVessel(complete), undefined)
  assert.deepEqual(positions(complete), [
    [1, undefined],
    [2, undefined],
    [3, 'needle'],
    [4, undefined],
  ])
  assert.deepEqual(deliveryCountText(complete), ['4', '4'])
  assert.deepEqual(deliveryCountText(projectState({})), ['未知', 'Unknown'])
  assert.deepEqual(deliveryCountText(projectState({ loops_finished: 0 })), ['0', '0'])
  const unordered = { ...partial }
  delete unordered.deliveryLayout
  assert.equal(firstVessel(unordered), undefined)
  assert.ok(positions(unordered).every(([order]) => order === undefined))
  assert.equal(positions(unordered).length, deliveryCount(unordered))
})

test('每一种交付缺口在换序后继续移除容器，都以最近一次顺序为准', () => {
  const { slots } = runOf('stranger-merge', 'den-slay', 'razor-peace', 'grey-burn', 'cage-drop')
  for (let mask = 0; mask < 2 ** FIELDS.length; mask++) {
    const flags = { loops_finished: FIELDS.length }
    const layout = FIELDS.map((field, index) => {
      if (!(mask & (1 << index))) return undefined
      flags[field] = slots[index].state
      return slots[index].key
    })
    const run = projectState(flags)
    const reversed = editSlots(run, run.slots.toReversed())
    const known = layout.filter(Boolean)
    const expected = layout.map((key) => (key ? known.pop() : undefined))
    assert.deepEqual(
      deliveryPositions(reversed).map((p) => p.slot?.key),
      expected,
    )
    for (const removed of reversed.slots) {
      const next = editSlots(
        reversed,
        reversed.slots.filter((slot) => slot !== removed),
      )
      const remaining = expected.filter((key) => key !== removed.key)
      assert.deepEqual(
        deliveryPositions(next).map((p) => p.slot?.key),
        remaining,
      )
      assert.equal(firstVessel(next), remaining[0])
    }
  }
})

test('周目在记录前、明确开始后和导入后都有明确来源', () => {
  assert.equal(blankRun().source, 'unrecorded')
  assert.equal(runStatus(blankRun()), 'unrecorded')
  assert.equal(runStatus(startRun()), 'started')
  assert.equal(runStatus(projectState({ first_mound: '', loops_finished: 0 })), 'imported')
  assert.throws(() => record(blankRun(), 'stranger-merge'), /unrecorded/)
  assert.throws(() => reserve(blankRun(), 'witch'), /unrecorded/)
})
test('空手次数与镜前回应仅按本轮证据判断，未提供次数的存档保留未知', () => {
  const partial = projectState({ first_mound: 'stranger', loops_finished: 1 })
  assert.equal(runCount(blankRun(), 'empty'), null)
  assert.equal(runCount(startRun(), 'empty'), 0)
  assert.equal(runCount(partial, 'empty'), null)
  assert.equal(runCount(partial, 'cruel'), null)
  assert.equal(runCount(reserve(partial, 'beast'), 'empty'), null)
  assert.equal(runCount(projectState({ loops_destroyed: false }), 'empty'), null)
  assert.equal(runCount(projectState({ loops_destroyed: 0 }), 'empty'), 0)
  assert.equal(runCount(projectState({ mirror_n_cruel_count: 0 }), 'cruel'), 0)
  assert.equal(runCount(projectState({ loops_finished: 0 }), 'cruel'), 0)
  assert.equal(runCount(projectState({ loops_finished: 0 }), 'empty'), null)
  assert.equal(cruelReplyCondition(projectState({ mirror_n_cruel_count: 1 }), true), 'conflict')
  assert.equal(cruelReplyCondition(projectState({ mirror_n_cruel_count: 2 }), true), 'met')
  assert.equal(cruelReplyCondition(partial, true), 'unknown')
  assert.equal(cruelReplyCondition(projectState({ mirror_n_cruel_count: 1 }), false), 'met')
  const full = runOf('stranger-merge', 'den-slay', 'razor-peace', 'grey-burn', 'cage-drop')
  const uncertain = forecast({ ...full, cruel: null })
  assert.deepEqual(uncertain.possibleEndings, ['slay', 'slay_whoops'])
  assert.ok(!uncertain.endings.includes('slay'))
})

test('存档已知交付总数时，缺失的容器细节仍计入路线和空手上限', () => {
  const incomplete = projectState({ first_mound: 'stranger', loops_finished: 2, loops_destroyed: 0 })
  assert.equal(incomplete.slots.length, 1)
  assert.equal(deliveryCount(incomplete), 2)
  assert.equal(canUse(incomplete, 'beast', 'den', true), 'returnLimit')
  assert.equal(entryAvailability(incomplete, 'beast', 'den').state, 'unknown')
  const finale = projectState({ first_mound: 'stranger', loops_finished: 5, loops_destroyed: 0 })
  assert.equal(entryAvailability(finale, 'beast', 'den').reason, 'full')
  assert.equal(forecast(finale).special, true)
  assert.ok(!forecast(finale).endings.includes('annihilation'))
  assert.ok(forecast(finale).possibleEndings.includes('annihilation'))
  const laterStranger = projectState({ third_mound: 'stranger', loops_finished: 5 })
  assert.equal(forecast(laterStranger).special, false)
  assert.deepEqual(
    redRounds(laterStranger).map((slot) => slot.key),
    ['stranger'],
  )
})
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
test('地图逐入口说明状态，未导入或未记录的条件保留未知', () => {
  assert.equal(entryAvailability(blankRun(), 'witch', 'thorn').state, 'unknown')
  assert.equal(entryAvailability(startRun(), 'witch', 'thorn').state, 'open')
  const run = runOf('fury-slay_unarmed')
  assert.deepEqual(
    entryOptions(run, 'fury').map(({ origin, state, reason }) => [origin, state, reason]),
    [
      ['adversary', 'blocked', 'used'],
      ['tower', 'blocked', 'shared'],
    ],
  )
  assert.deepEqual(
    entryOptions(run, 'fury', 'tower').map(({ origin }) => origin),
    ['tower'],
  )
  const active = projectState({ current_princess: 'wild', wild_source: 'witch', witch_encountered: true })
  assert.equal(entryAvailability(active, 'witch', 'wild').state, 'open')
  assert.equal(entryAvailability(active, 'beast', 'wild').reason, 'inProgress')
  const incomplete = projectState({ loops_destroyed: 1, loops_finished: 0 })
  assert.equal(entryAvailability(incomplete, 'witch', 'thorn').state, 'unknown')
  const uncertainSource = projectState({ first_mound: 'wildnerves', loops_destroyed: 0 })
  assert.equal(entryAvailability(uncertainSource, 'witch', 'wild').reason, 'shared')
  assert.equal(entryAvailability(uncertainSource, 'witch', 'thorn').state, 'unknown')
  assert.equal(entryAvailability(uncertainSource, 'beast', 'den').state, 'unknown')
  assert.equal(entryAvailability(uncertainSource, 'tower', 'apotheosis').state, 'open')
  assert.equal(uncertainSource.slots[0].origin, '')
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
  assert.equal(forecast(startRun()).endings.includes('good'), true)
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
test('幽灵进章前可以按第一章选项转向剃刀，进章或使用入口后按经历锁定', () => {
  const flags = {
    current_princess: 'spectre',
    spectre_encountered: false,
    razor_encountered: false,
    loops_finished: 0,
    loops_destroyed: 0,
  }
  const pending = projectState(flags)
  assert.equal(entryAvailability(pending, 'razor', 'razor').reason, 'openingChoice')
  assert.equal(canUse(pending, 'tower', 'tower'), 'inProgress')
  assert.deepEqual(forecast(pending).possibleEndings, ['good'])
  assert.deepEqual(forecast(pending).endings, [])
  const redirected = record(pending, 'razor-peace')
  assert.equal(encountered(redirected, 'spectre'), false)
  assert.equal(encountered(redirected, 'razor'), true)
  const reached = projectState({ ...flags, spectre_encountered: true })
  assert.equal(canUse(reached, 'razor', 'razor'), 'inProgress')
  assert.deepEqual(forecast(reached).possibleEndings, [])
  const used = projectState({ ...flags, razor_encountered: true, loops_destroyed: 1 })
  assert.equal(canUse(used, 'razor', 'razor'), 'used')
  assert.equal(canUse(used, 'spectre', 'spectre'), 'open')
  const delivered = projectState({ ...flags, first_mound: 'stranger', loops_finished: 1 })
  assert.deepEqual(forecast(delivered).possibleEndings, [])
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
  assert.equal(next.source, 'imported')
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
  for (const key of ['fury_8', 'fury_19']) assert.equal(memories.get(key).origin, '')
  assert.equal(memories.get('fury_9').origin, 'tower')
  assert.equal(branches.find((branch) => branch.state === 'furyheart').cell, 'fury_8')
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

test('荒野入口按本轮交付、章节记录和存档标志区分已到达、未到达与未知', () => {
  assert.equal(encountered(blankRun(), 'wild'), undefined)
  assert.equal(encountered(startRun(), 'wild'), false)
  assert.equal(encountered(projectState({ loops_finished: 1 }), 'wild'), undefined)
  assert.equal(encountered(projectState({ wild_encountered: false }), 'wild'), false)
  assert.equal(encountered(projectState({ wild_encountered: true }), 'wild'), true)
  assert.equal(encountered(projectState({ first_mound: 'wildnerves' }), 'wild'), true)
  assert.equal(encountered(record(startRun(), 'wild-joined', 'witch'), 'wild'), true)
})
