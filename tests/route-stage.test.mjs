import assert from 'node:assert/strict'
import test from 'node:test'
import graph from '../src/data/route-stops.json' with { type: 'json' }
import suite from '../tools/route-runs.json' with { type: 'json' }
import { availableActions, chooseAction, continueRoute, nextActionContext } from '../src/domain/map-path.ts'
import { menuContext, openingContext } from '../src/domain/route-operations.ts'
import { replayMapConditions } from '../src/domain/map-replay.ts'
import { LAST_EMPTY, projectState } from '../src/domain/planner.ts'

// 只给定进入阶段时的存档事实。每次选择和继续都由网页的同一份脚本转移执行。
function entry(ref, facts) {
  const context = openingContext()
  return {
    context,
    result: {
      stop: { kind: 'stage', ref },
      destination: graph.destinations[ref]?.[0] ?? context.position,
      events: [],
      assumptions: {},
      constraints: [],
      preview: false,
      after: { ...context.facts, ...facts },
    },
  }
}

function options(frame) {
  assert.equal(frame.result.stop.kind, 'menu')
  return availableActions(frame.context).map((action) => action.option)
}

function advance({ context, result }, ref) {
  const action = ref && availableActions(context).find((choice) => choice.option === ref)
  if (ref) {
    assert.equal(result.stop.kind, 'menu')
    assert.equal(action?.visibility, 'visible', result.stop.ref + ' → ' + ref)
  }
  const next = action ? chooseAction(context, action) : continueRoute(context, result)
  assert.equal(next.length, 1, ref ?? result.stop.ref)
  const [after] = next
  assert.equal(after.preview, false, ref ?? result.stop.ref)
  return { context: nextActionContext(context, after) ?? context, result: after, action }
}

function play(state, refs, stop) {
  const frames = [state]
  let index = 0
  const visited = new Set()
  while (state.result.stop.ref !== stop || index < refs.length) {
    const key = [index, state.result.stop.ref].join('/')
    assert.ok(!visited.has(key), key)
    visited.add(key)
    const ref = state.result.stop.kind === 'menu' ? refs[index++] : undefined
    state = advance(state, ref)
    frames.push(state)
  }
  assert.equal(index, refs.length)
  return { ...state, frames }
}

test('E1 镜前最后一次选择写入第五位，到达终局菜单时结算交付', () => {
  const mirror = entry('mirror_start', {
    deliveries: 4,
    currentPrincess: 'tower',
    firstMound: 'witch',
    firstPrincessSet: true,
  })
  const { result, frames, context, action } = play(mirror, suite.meetings.at(-1), 'felina_start')
  assert.deepEqual(
    frames.filter((frame) => frame.result.stop.kind === 'stage').map((frame) => frame.result.stop.ref),
    ['mirror_start', 'mirror_sort', 'mirror_finale', 'felina_start'],
  )
  assert.equal(frames.at(-2).result.after.fifthMound, '')
  assert.equal(result.after.fifthMound, 'tower')
  assert.ok(result.events.includes('ACH_TOWER'))
  const next = advance({ context, result })
  assert.equal(next.context.menu, 'felina_start:52')
  assert.equal(next.context.facts.firstMound, 'witch')
  assert.equal(next.context.facts.deliveries, 5)
  assert.equal(next.context.facts.emptyReturns, 0)
  assert.deepEqual(chooseAction(next.context, action), [])
})

test('E2、E3 前四次会面按顺位分流，进入会面时保留交付数，重开时清理章内状态', () => {
  for (const [deliveries, choices] of suite.meetings.slice(0, -1).entries()) {
    const history = {
      greyEncountered: true,
      wraithEncountered: false,
      furyEncountered: true,
      wildEncountered: true,
      cruelMirrorReplies: 2,
    }
    const mirror = entry('mirror_start', {
      ...history,
      deliveries,
      currentPrincess: 'needle',
      adversary2End: 'fight_succeed',
      bladeTaken1: true,
      cageVoice: 'paranoid',
      needleVoice: 'skeptic',
      traitSkeptic: true,
      cageCutTwice: true,
      prisonerPosition: 'close',
      blade: true,
      canAttemptFlee: false,
    })
    const { frames, result } = play(mirror, choices, 'start')
    const stages = frames.filter((frame) => frame.result.stop.kind === 'stage')
    assert.deepEqual(
      stages.map((frame) => frame.result.stop.ref),
      [
        'mirror_start',
        'mirror_sort',
        'begin_quiet',
        'quiet_' + (deliveries + 1) + '_start',
        'restart_start',
        'start',
      ],
    )
    for (const { result } of stages.slice(0, -1)) assert.equal(result.after.deliveries, deliveries)
    const facts = result.after
    assert.equal(facts.deliveries, deliveries + 1)
    if (deliveries === 0) {
      assert.equal(stages.at(-2).result.after.firstPrincessSet, false)
      assert.equal(facts.firstMound, 'needle')
      assert.equal(facts.firstPrincess, 'harsh')
    }
    assert.equal(facts.adversary2End, 'fight_succeed')
    assert.equal(facts.blade, false)
    assert.equal(facts.canAttemptFlee, true)
    assert.equal(facts.traitSkeptic, false)
    assert.equal(facts.cageVoice, undefined)
    assert.equal(facts.needleVoice, undefined)
    assert.equal(facts.cageCutTwice, false)
    assert.equal(facts.prisonerPosition, 'start')
    assert.equal(result.chapterHistory.prisonerPosition, 'close')
    assert.equal(result.chapterHistory.cageCutTwice, true)
    const opening = advance({ context: mirror.context, result })
    assert.equal(opening.context.chapterHistory.prisonerPosition, 'close')
    assert.equal(opening.context.facts.prisonerPosition, 'start')
    for (const [key, value] of Object.entries(history)) assert.equal(facts[key], value)
  }
})

test('E5 前五次空返在重启时各结算一次，未曾交付的首次空返须作答', () => {
  for (const deliveries of [0, 1]) {
    for (let emptyReturns = 0; emptyReturns < LAST_EMPTY - 1; emptyReturns++) {
      const firstMound = deliveries ? 'witch' : ''
      const caught = entry('caught_start', { deliveries, emptyReturns, firstMound, blade: true })
      const choices = emptyReturns || deliveries ? [] : suite.firstFlee
      const { result, frames } = play(caught, choices, 'start')
      assert.equal(frames.at(-2).result.stop.ref, 'restart_start')
      assert.equal(frames.at(-2).result.after.emptyReturns, emptyReturns)
      assert.equal(result.after.emptyReturns, emptyReturns + 1)
      assert.equal(result.after.deliveries, deliveries)
      assert.equal(result.after.firstMound, firstMound)
      assert.equal(result.after.blade, false)
    }
  }
})

test('E4、E6 第六次空返先结算，继续存在后旧操作失效，确认消散才有授予', () => {
  for (const deliveries of [0, 1]) {
    let state = play(entry('caught_start', { deliveries, emptyReturns: LAST_EMPTY - 1 }), [], 'caught:254')
    assert.equal(state.result.after.emptyReturns, LAST_EMPTY)
    for (const choice of ['caught:257', 'caught:257']) {
      state = advance(state, choice)
      assert.deepEqual(chooseAction(state.context, state.action), [])
      assert.equal(state.result.after.emptyReturns, LAST_EMPTY)
      assert.equal(state.result.after.caughtFinalLoopCount, 3)
      assert.equal(state.result.after.finalEnding, '')
      assert.ok(!state.result.events.includes('ACH_END_VOID'))
    }
    const ending = advance(state, 'caught:261')
    assert.equal(ending.result.stop.kind, 'ending')
    assert.equal(ending.result.after.finalEnding, 'oblivion')
    assert.ok(ending.result.events.includes('ACH_END_VOID'))
    assert.deepEqual(continueRoute(ending.context, ending.result), [])
  }
})

test('从尖针的实际离开菜单进入空返阶段，沿用来路直到终局菜单', () => {
  const leave = 'adversary_2_start:187'
  const context = menuContext(leave, {
    ...openingContext().facts,
    deliveries: 1,
    emptyReturns: LAST_EMPTY - 1,
    firstMound: 'witch',
  })
  assert.equal(context.origin, 'needle')
  assert.equal(context.menu, 'adversary_2_start:146')
  const {
    frames,
    result,
    context: ending,
  } = play(
    { context, result: { stop: { kind: 'menu', ref: 'adversary_2_start:146' } } },
    [leave],
    'caught:254',
  )
  assert.deepEqual(
    frames.slice(1, -1).map(({ context, result }) => [context.origin, result.stop.ref]),
    [
      ['needle', 'caught_start'],
      ['needle', 'caught_late_join'],
    ],
  )
  assert.equal(ending.menu, 'caught:254')
  assert.equal(result.after.emptyReturns, LAST_EMPTY)
  assert.equal(result.after.deliveries, 1)
  assert.equal(result.after.firstMound, 'witch')
})

test('已知下界只保留相容的会面，达到第四次交付时可确定进入镜中旁白', () => {
  const previews = (deliveryMinimum) => {
    const start = entry('mirror_sort', { deliveries: undefined, deliveryMinimum })
    return continueRoute(start.context, start.result).map(({ stop, assumptions, preview }) => [
      stop.ref,
      assumptions.deliveries,
      preview,
    ])
  }
  assert.deepEqual(previews(2), [
    ['mirror_finale', undefined, true],
    ['begin_quiet', 2, true],
    ['begin_quiet', 3, true],
  ])
  assert.deepEqual(previews(4), [['mirror_finale', undefined, false]])
})

const ordinary = {
  firstMound: 'witch',
  secondMound: 'damsel',
  thirdMound: 'beast',
  fourthMound: 'adversary',
  fifthMound: 'tower',
  firstPrincess: 'gentle',
  deliveries: 4,
}
const violent = {
  first_mound: 'razor',
  second_mound: 'needle',
  third_mound: 'den',
  fourth_mound: 'dereal',
  fifth_mound: 'cage',
  razor_end: 'fight',
  adversary_2_end: 'fight_succeed',
  beast_2_end: 'slay',
  damsel_end: 'dereal',
  cage_end: 'slay',
  first_princess: 'harsh',
  first_princess_set: true,
  loops_finished: 5,
  loops_destroyed: 0,
  mirror_n_cruel_count: 0,
}

test('普通间歇按有效抵抗区分结果，只可选择间歇菜单', () => {
  for (const [variant, resistance] of [
    ['losing', -1],
    ['draw', 2],
    ['winning', 4],
  ]) {
    const sample = suite.outcomes['ordinary-' + variant]
    const state = play(entry('felina_start', ordinary), sample.choices, sample.stop)
    const rounds = state.frames.filter(({ result }) => result.stop.ref === 'felina_fight_staging')
    assert.deepEqual(
      rounds.map(({ result }) => result.after.fightRound),
      [0, 1, 2, 3, 4, 5],
    )
    assert.equal(state.frames.at(-2).result.stop.ref, 'felina_fight_intermission')
    assert.equal(state.context.facts.fightRound, 6)
    assert.equal(state.context.facts.fightResistance, resistance)
    assert.ok(options(state).every((ref) => ref.startsWith('felina_fight_0_staging:')))
  }
})

test('从存档读取容器结局，暴力第四或第五次才开放伸手与毁灭，放弃后进入普通间歇', () => {
  for (const first of ['stranger', 'razor']) {
    const replay = replayMapConditions(projectState({ ...violent, first_mound: first }))
    const count = first === 'stranger' ? 4 : 5
    const start = entry('felina_start', { ...replay, deliveries: 4 })
    const route =
      suite.outcomes[first === 'stranger' ? 'violent-stranger-destroy' : 'violent-ordinary-destroy']
    const state = play(start, route.choices.slice(0, -1), 'felina_violence:111')
    const rounds = state.frames.filter(({ result }) => result.stop.ref === 'felina_fight_staging')
    assert.equal(rounds.length, count)
    rounds.forEach(({ result }, i) => {
      assert.equal(result.after.fightViolence, i)
      assert.equal(result.after.fightResistance, i)
    })
    assert.equal(state.result.after.fightViolence, count)
    assert.deepEqual(options(state), ['felina_violence:114', 'felina_violence:137'])
    const destroy = advance(state, 'felina_violence:137')
    assert.equal(destroy.result.after.finalEnding, 'annihilation')
    assert.ok(destroy.result.events.includes('ACH_ALONE'))
    const cabin = play(
      state,
      ['felina_violence:114', 'felina_fight_0_staging:462', 'felina_fight_0_staging:553'],
      'felina_cabin_start:65',
    )
    assert.equal(cabin.context.facts.finalOffer, true)
    assert.ok(!options(cabin).includes('felina_cabin_start:148'))
    if (count === 5) {
      const fallback = suite.outcomes['violent-four-fallback']
      const { result } = play(start, fallback.choices, fallback.stop)
      assert.equal(result.after.fightViolence, 4)
      assert.equal(result.after.fightResistance, 5)
      assert.equal(result.after.felinaViolenceBroken, true)
    }
  }
})

test('首个容器决定跳轮，首位公主独立决定小屋，扔刀和伸手分别限制取刀', () => {
  const start = entry('felina_start', { ...ordinary, firstMound: 'stranger', firstPrincess: 'stranger' })
  const sequence = [
    'felina_start:95',
    'felina_start:169',
    'felina_fight_1:3636',
    'felina_fight_1:726',
    'felina_fight_1:1195',
    'felina_fight_1:1814',
  ]
  const state = play(start, sequence, 'felina_fight_0_staging:356')
  assert.equal(state.context.facts.fightRound, 5)
  assert.equal(state.context.facts.felinaSilenceCount, 4)
  const cabin = play(
    state,
    ['felina_fight_0_staging:403', 'felina_fight_0_staging:462', 'felina_fight_0_staging:553'],
    'felina_cabin_strange:38',
  )
  assert.ok(!options(cabin).includes('felina_cabin_strange:177'))
  const take = advance(cabin, 'felina_cabin_strange:149')
  assert.equal(take.context.facts.blade, true)
  const tossed = advance(take, 'felina_cabin_strange:177')
  assert.equal(tossed.context.facts.blade, false)
  assert.equal(tossed.context.facts.cabinBladeThrown, true)
  assert.deepEqual(options(tossed), ['felina_cabin_strange:194'])
  const offer = advance(entry('felina_cabin_staging', { firstPrincess: 'stranger', finalOffer: true }))
  assert.deepEqual(options(offer), ['felina_cabin_strange:194'])
})

test('镜前残酷回答逐次增加，普通死亡在第二次改变授予，未知时保留两条预览', () => {
  const path = suite.outcomes['cruel-ending-1'].choices
  const firstCabinChoice = 'felina_cabin_start:148'
  const cabinStart = path.indexOf(firstCabinChoice)
  assert.ok(cabinStart >= 0, firstCabinChoice)
  const choices = path.slice(cabinStart)
  for (const prior of [0, 1]) {
    const start = advance(entry('mirror_start', { deliveries: prior + 1, cruelMirrorReplies: prior }))
    const reply = advance(start, suite.cruelReply)
    assert.equal(reply.context.facts.cruelMirrorReplies, prior + 1)
    assert.ok(!options(reply).includes(suite.cruelReply))
    const cabin = entry('felina_cabin_staging', { firstPrincess: 'gentle', cruelMirrorReplies: prior + 1 })
    const ending = play(cabin, choices, 'credits')
    assert.ok(ending.result.events.includes(prior ? 'ACH_END_SLAY_ALT' : 'ACH_END_SLAY'))
    assert.equal(ending.result.after.cruelMirrorReplies, prior + 1)
    const before = ending.frames.at(-2).context
    const unclear = { ...before, facts: { ...before.facts, cruelMirrorReplies: undefined } }
    const results = chooseAction(unclear, ending.action)
    assert.deepEqual(results.map(({ after, preview }) => [after.finalEnding, preview]).sort(), [
      ['slay', true],
      ['slay_whoops', true],
    ])
  }
})

test('存档保留实际交付位，缺失首位公主时小屋均为预览，容器结局未知时保留菜单前提', () => {
  const facts = replayMapConditions(
    projectState({ first_mound: 'stranger', third_mound: 'needle', adversary_2_end: 'fight_succeed' }),
  )
  assert.equal(facts.firstMound, 'stranger')
  assert.equal(facts.secondMound, undefined)
  assert.equal(facts.thirdMound, 'needle')
  assert.equal(facts.adversary2End, 'fight_succeed')
  const cabin = entry('felina_cabin_staging', { ...facts, firstPrincess: undefined, cruelMirrorReplies: 0 })
  const results = continueRoute(cabin.context, cabin.result)
  assert.ok(results.every((result) => result.preview))
  assert.deepEqual(
    new Set(results.map((result) => result.stop.ref)),
    new Set(['felina_cabin_start:65', 'felina_cabin_strange:38']),
  )
  const unknown = replayMapConditions(projectState({ ...violent, cage_end: undefined }))
  assert.equal(unknown.cageEnd, undefined)
  const state = advance(entry('felina_fight_staging', { ...unknown, cageEnd: undefined }))
  const action = availableActions(state.context).find((item) => item.option === 'felina_fight_1:5702')
  assert.equal(action?.visibility, 'unknown')
  assert.deepEqual(
    chooseAction(state.context, action).map(({ stop, assumptions, preview }) => [
      stop,
      assumptions,
      preview,
    ]),
    [[{ kind: 'stage', ref: 'felina_fight_staging' }, { cageEnd: 'slay' }, true]],
  )
  const different = { ...state.context, facts: { ...state.context.facts, cageEnd: 'free' } }
  assert.deepEqual(chooseAction(different, action), [])
})
