import assert from 'node:assert/strict'
import test from 'node:test'
import choices from '../src/data/choices.json' with { type: 'json' }
import { indexChoices } from '../src/domain/choices.ts'
import { sharedRoute, sharedSteps } from '../src/domain/sharing.ts'
import {
  beginForestWalk,
  walkStepState,
  createWalkRoute,
  currentWalkActions,
  confirmWalkAction,
  menuForWalkStep,
} from '../src/domain/walk-actions.ts'
import { previousWalkNote, startWalkAt, walkContextKey } from '../src/domain/walk-progress.ts'
import { validateBackupWalk } from '../src/domain/walk-backup.ts'
import { optionOperations } from '../src/domain/route-bindings.ts'
import { walkGuidance } from '../src/domain/walk-guidance.ts'
import { approachMenu } from '../src/domain/walk-links.ts'
import { walkOutcomes, walkState } from '../src/domain/walk-transitions.ts'

const lookup = indexChoices(choices)

function guide(id, origin = '', kind = 'route', facts = {}) {
  const shared = sharedRoute({ id, origin, kind })
  const track = kind === 'route' ? null : { kind, id }
  return createWalkRoute({ key: shared.key, origin, track }, sharedSteps(shared), () => lookup, facts)
}

function pick(route, note, option) {
  const action = currentWalkActions(route, note).find((choice) => choice.option === option)
  assert.ok(action, option)
  assert.equal(action.outcomes?.length ?? 0, 0, option)
  const next = confirmWalkAction(route, note, action)
  assert.equal(next?.history.length, (note?.history.length ?? 0) + 1, option)
  return next
}

function follow(route, note, options) {
  for (const option of options) note = pick(route, note, option)
  return note
}

test('公主与龙 2-3 省略寒暄后，拒绝奖励直接接下一句，撤销和读档恢复同一菜单', async () => {
  const route = guide('dragon_8', 'spectre', 'memory')
  const before = follow(route, undefined, [
    'script:2125',
    'script:2139',
    'basement_1_knife:55',
    'basement_1_knife:159',
    'basement_1_knife:370',
    'basement_1_knife:845',
    'basement_1_knife:1029',
  ])
  assert.equal(before.cursor, route.steps[2].id)
  const refusal = 'basement_1_knife:1121'
  const next = pick(route, before, refusal)
  assert.equal(next.cursor, before.cursor)
  assert.equal(next.history.at(-1).transition.stop.ref, 'basement_1_knife:1203')
  assert.equal(next.history.at(-1).observed, undefined)
  const restored = await validateBackupWalk(
    walkContextKey(route.context),
    structuredClone(next),
    () => lookup,
  )
  const after = pick(route, restored, 'basement_1_knife:1283')
  assert.equal(after.cursor, route.steps[3].id)
  assert.deepEqual(previousWalkNote(previousWalkNote(after)).history, before.history)
})

test('荒野两个入口的维持连接和直面感受各自收束', () => {
  for (const [origin, pain] of [
    ['beast', 'wild_start:556'],
    ['witch', 'wild_start:565'],
  ]) {
    const route = guide('wild', origin)
    const start = startWalkAt(undefined, route.steps, route.steps.length - 1)
    const split = follow(route, start, ['wild_start:489', 'wild_start:506'])
    assert.deepEqual(
      currentWalkActions(route, split).map((a) => a.option),
      ['wild_start:574', pain],
    )
    assert.equal(follow(route, split, ['wild_start:574', 'wild_start:593']).cursor, null)
    assert.equal(pick(route, split, pain).cursor, null)
  }
})

test('终局接受邀请到片尾后结束，交锋另选', () => {
  const route = guide('zfinale')
  const start = startWalkAt(undefined, route.steps, route.steps.length - 1)
  const split = pick(route, start, 'felina_start:95')
  assert.deepEqual(
    currentWalkActions(route, split).map((a) => a.option),
    ['felina_start:232', 'felina_start:169', 'felina_start:214'],
  )
  const end = follow(route, split, [
    'felina_start:232',
    'felina_start:252',
    'felina_start:316',
    'felina_start:368',
  ])
  assert.equal(end.history.at(-1).transition.stop.kind, 'ending')
  assert.equal(end.cursor, null)
  assert.deepEqual(currentWalkActions(route, end), [])
})

test('从菜单中途接续保留各条真实来路的首个停点', () => {
  const destinations = {
    'basement_1_knife:1121': ['basement_1_knife:1203'],
    'begin_quiet:45': ['begin_quiet:76'],
    'cage:1201': ['cage:1398'],
    'cage:1211': ['cage:1398', 'cage:1775'],
    'wraith_start:551': ['wraith_start:722'],
    'wraith_start:851': ['wraith_start:1057'],
    'witch_1_encounter:625': ['witch_1_encounter:63', 'witch_1_encounter:859'],
    'adversary_2_start:691': ['adversary_2_start:1270', 'adversary_2_start:1439'],
    'fury_pristine:1447': ['fury_pristine:1219'],
    'fury_start:894': [
      'fury_pristine:117',
      'fury_pristine:1219',
      'fury_pristine:1432',
      'fury_pristine:1885',
    ],
    'grey_start:758': ['grey_start:1295', 'grey_start:962'],
    'razor_1_start:453': ['razor_1_basement:111'],
  }
  for (const [id, expected] of Object.entries(destinations)) {
    for (const { origin } of optionOperations(id)) {
      const moves = walkOutcomes({ id }, origin, {}, { facts: {} }, [])
      assert.deepEqual(moves.map((move) => move.stop.ref).sort(), expected, id)
    }
  }
})

test('牢笼里偏执之声阻止丢刀时走持刀线，其他来路可以选择丢刀', () => {
  for (const [traitParanoid, expected] of [
    [false, ['cage:153', 'cage:427']],
    [true, ['cage:427']],
  ]) {
    const route = guide('cage', 'prisoner', 'route', { traitParanoid, blade: true })
    const start = startWalkAt(undefined, route.steps, route.steps.length - 1)
    assert.deepEqual(
      currentWalkActions(route, start).map((a) => a.option),
      expected,
    )
    assert.equal(follow(route, start, ['cage:427', 'cage:490', 'cage:594']).cursor, null)
  }
})

test('囚徒入地下室时接回眼前的取刀菜单，持刀来路直接坐下', async () => {
  const option = 'prisoner_1_start:464'
  for (const [facts, next] of [
    [{ blade: false }, ['prisoner_1_start:494', 'prisoner_1_start:514']],
    [{ blade: true }, ['prisoner_1_encounter:71']],
  ]) {
    const route = guide('prisoner', '', 'route', facts)
    const initial = startWalkAt(undefined, route.steps, route.steps.length - 1, {
      menu: option,
      option,
      conditions: {},
    })
    const reached = pick(route, initial, option)
    assert.deepEqual(
      currentWalkActions(route, reached).map((item) => item.option),
      next,
    )
    if (!facts.blade) {
      for (const options of [['prisoner_1_start:494'], ['prisoner_1_start:514', 'prisoner_1_start:529']]) {
        const seated = follow(route, reached, [...options, 'prisoner_1_encounter:71'])
        assert.deepEqual(
          currentWalkActions(route, seated).map((item) => item.option),
          ['prisoner_1_encounter:92', 'prisoner_1_encounter:106'],
        )
        assert.deepEqual(
          await validateBackupWalk(walkContextKey(route.context), structuredClone(seated), () => lookup),
          seated,
        )
      }
    }
  }
})

test('从囚徒带偏执之声进牢笼时，灰公主的另一种结果不参与林中选刀', () => {
  const route = guide('cage', 'prisoner')
  let note
  while (note?.cursor !== route.steps.at(-1).id) {
    const choices = currentWalkActions(route, note)
    const choice = choices.find((item) => item.option === 'prisoner_1_encounter:1701') ?? choices[0]
    assert.ok(choice)
    note = confirmWalkAction(route, note, choice)
  }
  assert.deepEqual(
    currentWalkActions(route, note).map((action) => action.option),
    ['cage:427'],
  )
  assert.equal(
    guidance(route, note).plan.groups.some((g) => g.options.some((o) => o.id === 'cage:153')),
    false,
  )
})

test('游戏之夜从中途接续可点晚餐后的原文，撤销后保留两个入口', async () => {
  for (const [id, kind] of [
    ['ACH_HAPPY_GAMES', 'achievement'],
    ['happy_5', 'memory'],
  ]) {
    const route = guide(id, 'damsel', kind)
    const note = startWalkAt(undefined, route.steps, route.steps.length - 1)
    const quotes = (n) =>
      currentWalkActions(route, n)
        .filter((a) => a.before.hospitality)
        .map((a) => a.option)
    const choices = ['happily_ever_after:1038', 'happily_ever_after:1225']
    assert.deepEqual(quotes(note), choices)
    for (const option of choices) {
      const next = confirmWalkAction(
        route,
        note,
        currentWalkActions(route, note).find((a) => a.option === option),
      )
      assert.deepEqual(
        next.history.map((entry) => entry.option),
        [option],
      )
      assert.deepEqual(
        currentWalkActions(route, next).map((a) => a.option),
        ['verify:happy-opportunist', 'verify:happy-skeptic'],
      )
      assert.deepEqual(
        await validateBackupWalk(walkContextKey(route.context), structuredClone(next), () => lookup),
        next,
      )
      assert.deepEqual(quotes(previousWalkNote(next)), choices)
    }
  }
})

function atChoice(route, option) {
  const index = route.steps.findIndex((_, i) =>
    menuForWalkStep(route, i)?.groups.some((group) => group.options.some((item) => item.id === option)),
  )
  assert.ok(index >= 0, option)
  return startWalkAt(undefined, route.steps, index, { menu: option, option, conditions: {} })
}
function guidance(route, note) {
  const index = route.steps.findIndex((s) => s.id === note.cursor)
  return walkGuidance(route, note, index, walkStepState(route, note))
}

test('普通章节跟随也能查阅缺少的寒暄，只追踪目标时解释改道风险', () => {
  const route = guide('spectre')
  const answer = 'basement_1_knife:1029'
  const refusal = 'basement_1_knife:1121'
  const note = pick(route, atChoice(route, answer), answer)
  const help = guidance(route, note)
  assert.deepEqual(help.intermediate, [choices.options['basement_1_knife:1074'].label])
  assert.equal(help.warning, undefined)
  assert.equal(guidance(route, pick(route, note, refusal)).intermediate, undefined)
})

test('接续示例只引向保留全部当前选项的同一个菜单', () => {
  const woods = guide('zch1')
  const first = 'script:1625'
  const cabin = pick(woods, atChoice(woods, first), first)
  assert.deepEqual(
    currentWalkActions(woods, cabin).map((item) => item.option),
    ['script:2125', 'script:2139'],
  )
  assert.deepEqual(guidance(woods, cabin).intermediate, [choices.options['script:2074'].label])
  assert.deepEqual(
    cabin.history.map((item) => item.option),
    [first],
  )

  const damsel = guide('damsel')
  const ending = 'basement_1_empty:1105'
  const arrival = pick(damsel, atChoice(damsel, ending), ending)
  assert.deepEqual(
    currentWalkActions(damsel, arrival).map((item) => item.option),
    ['damsel_1_encounter:213', 'damsel_1_encounter:216'],
  )
  assert.equal(guidance(damsel, arrival).intermediate, undefined)
})

test('其他选择只包含当前菜单可点的另一句，不能沿用上一步的分支提醒', () => {
  const dragon = guide('dragon_8', 'spectre', 'memory')
  const option = 'basement_1_knife:1121'
  const note = atChoice(dragon, option)
  assert.deepEqual(
    guidance(dragon, note).others.map((a) => a.option),
    ['basement_1_knife:1125'],
  )
  assert.deepEqual(guidance(dragon, note).warning, {
    option: 'basement_1_knife:1125',
    message: 'leaveCabin',
  })
  assert.deepEqual(guidance(dragon, pick(dragon, note, option)).others, [])
  assert.equal(guidance(dragon, pick(dragon, note, option)).warning, undefined)
  const later = guide('dragon_8', 'spectre', 'memory', { ch1Mound: true, ch1MoundFresh: false })
  assert.deepEqual(guidance(later, atChoice(later, option)).others, [])
  const game = guide('ACH_HAPPY_GAMES', 'damsel', 'achievement')
  const stay = atChoice(game, 'damsel_1_encounter:1389')
  assert.deepEqual(
    guidance(game, stay).others.map((o) => o.option),
    ['damsel_1_encounter:1392'],
  )
  assert.deepEqual(guidance(game, stay).warning, {
    option: 'damsel_1_encounter:1392',
    message: 'stayForGame',
  })
  assert.equal(guidance(game, atChoice(game, 'damsel_1_encounter:1315')).warning, undefined)
})
test('牢笼只在切割步骤解释前置原文，已确认丢刀时提供回看分岔', () => {
  const target = guide('ACH_CAGE_RIDDLE', 'prisoner', 'achievement', { blade: true, traitParanoid: true })
  const note = atChoice(target, 'cage:709')
  const armed = follow(target, note, ['cage:709', 'cage:802'])
  assert.equal(guidance(target, armed).prerequisite?.id, 'cage:802')
  assert.deepEqual(guidance(target, armed).others, [])
  assert.equal(guidance(target, armed).recovery, undefined)
  const next = pick(target, armed, 'cage:1023')
  assert.equal(guidance(target, next).prerequisite?.id, 'cage:1023')
  assert.deepEqual(
    guidance(target, next).others.map((o) => o.option),
    ['cage:1201'],
  )
  const tossed = guide('ACH_CAGE_RIDDLE', 'prisoner', 'achievement', {
    blade: false,
    cageBladeThrown: true,
  })
  const blocked = guidance(tossed, atChoice(tossed, 'cage:1023'))
  assert.equal(blocked.recovery?.message, 'needBlade')
  assert.equal(tossed.steps[blocked.recovery.index].id, 'cage-enter-cage')
  const gap = guide('ACH_CAGE_RIDDLE', 'prisoner', 'achievement', { cageCutRoute: false })
  const missing = guidance(gap, atChoice(gap, 'cage:1023'))
  assert.equal(missing.recovery, undefined)
  assert.equal(missing.prerequisite?.id, 'cage:802')
  assert.equal(missing.blocked[0].id, 'cage:1023')
})

test('从新游戏跟随按开场初始化，中途接续和仅知交付数量仍保留未知前史', async () => {
  const forest = guide('zch1')
  const fresh = beginForestWalk(forest.steps)
  assert.equal(walkState(forest, fresh).facts.currentLoop, 1)
  assert.equal(walkState(forest, fresh).facts.ch1Mound, false)
  assert.deepEqual(fresh.start.at.facts, {})
  assert.equal(
    walkState(forest, { ...fresh, start: { ...fresh.start, at: { facts: fresh.start.at.facts } } }).facts
      .currentLoop,
    undefined,
  )
  const first = pick(forest, fresh, 'script:1625')
  const armed = pick(forest, first, 'script:2125')
  assert.deepEqual(
    await validateBackupWalk(walkContextKey(forest.context), structuredClone(armed), () => lookup),
    armed,
  )
  const stranger = guide('stranger')
  const early = follow(stranger, beginForestWalk(stranger.steps), [
    'script:1628',
    'script:1745',
    'script:1840',
  ])
  assert.equal(early.history.at(-1).transition.stop.ref, 'script:1845')
  assert.deepEqual(
    await validateBackupWalk(walkContextKey(stranger.context), structuredClone(early), () => lookup),
    early,
  )
  const middle = guide('stranger', '', 'route', { deliveries: 0 })
  assert.equal(walkState(middle, startWalkAt(undefined, middle.steps, 0)).facts.currentLoop, undefined)
})

test('普通长终之寂按周目接回真实的镜前和交付菜单，五次交付分别重放', async () => {
  const { default: runs } = await import('../tools/route-runs.json', { with: { type: 'json' } })
  for (const [deliveries, sequence] of runs.meetings.entries()) {
    const r = guide('ztlq', '', 'route', { deliveries })
    let note
    for (const option of sequence) {
      const next = currentWalkActions(r, note)
      assert.deepEqual(
        next.map((choice) => choice.option),
        [option],
        String(deliveries),
      )
      note = confirmWalkAction(r, note, next[0])
      assert.ok(note.history.at(-1).transition)
      note = structuredClone(note)
    }
    assert.equal(note.cursor, 'ztlq-reach-fifth-mirror')
    assert.deepEqual(
      note.history.map((a) => a.option),
      sequence,
    )
    assert.equal(currentWalkActions(r, previousWalkNote(note))[0]?.option, sequence.at(-1))
  }
})

test('交付次数未知时用眼前的原文接续，重复的回程答复不会替玩家指定轮次', () => {
  const r = guide('ztlq')
  const reflection = pick(r, undefined, 'mirror_intro_join:475')
  assert.deepEqual(
    currentWalkActions(r, reflection).map((a) => a.option),
    ['begin_quiet:45', 'mirror:58'],
  )
  const approach = pick(r, reflection, 'begin_quiet:45')
  const meeting = confirmWalkAction(r, approach, currentWalkActions(r, approach)[0])
  const choices = currentWalkActions(r, meeting)
  assert.deepEqual(
    choices.map((a) => a.item.label[0]),
    ['“现在该做什么？”', '“我准备好回去了。”'],
  )
  const returned = confirmWalkAction(r, meeting, choices[1])
  assert.equal(returned.history.at(-1).transition, undefined)
  assert.equal(walkState(r, returned).facts.deliveries, undefined)
  const later = guide('ztlq', '', 'route', { deliveryMinimum: 1 })
  assert.deepEqual(
    currentWalkActions(later).map((a) => a.option),
    ['mirror_intro_join:411'],
  )
})

test('省略对话时也遵守每次选择的首个停点约束', () => {
  const menu = { kind: 'menu', ref: 'adversary_2_start:673' }
  assert.equal(approachMenu(menu, 'adversary_2_start:963', {}), undefined)
})

test('剃刀只在相应的持刀或空手来路提供中间原文，展开帮助不记入选择', () => {
  for (const [id, picks, example] of [
    [
      'razor_13',
      ['razor_1_start:440', 'razor_1_start:453'],
      [
        'razor_1_basement:452',
        'razor_2_start:209',
        'razor_2_start:229',
        'razor_2_nexus:869',
        'razor_2_nexus:989',
      ],
    ],
    [
      'razor_14',
      ['razor_1_start:453'],
      [
        'razor_1_basement:443',
        'razor_2_start:209',
        'razor_2_start:229',
        'razor_2_nexus:2026',
        'razor_2_nexus:2361',
      ],
    ],
  ]) {
    const route = guide(id, '', 'memory')
    const first = startWalkAt(
      undefined,
      route.steps,
      route.steps.findIndex((step) => step.id === 'razor-decide-on-blade'),
    )
    const note = follow(route, first, picks)
    const snapshot = structuredClone(note)
    assert.deepEqual(
      guidance(route, note).intermediate,
      example.map((key) => choices.options[key].label),
    )
    assert.deepEqual(note, snapshot)
    const next = pick(route, note, currentWalkActions(route, note)[0].option)
    assert.equal(guidance(route, next).intermediate, undefined)
    const direct = startWalkAt(undefined, route.steps, route.steps.length - 1)
    assert.equal(guidance(route, direct).intermediate, undefined)
  }
})

test('在同一批来路中计算中间菜单时分别保留本轮交付事实和刀具条件', () => {
  const group = {}
  const from = { kind: 'menu', ref: 'basement_1_knife:1102' }
  for (const deliveries of [0, 1, 2]) {
    const facts = { deliveries, blade: true }
    const separate = approachMenu(from, 'basement_1_knife:1203', facts)
    assert.equal(separate.deliveries, deliveries)
    assert.deepEqual(approachMenu(from, 'basement_1_knife:1203', facts, group), separate)
  }
})
