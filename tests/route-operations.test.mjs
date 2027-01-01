import assert from 'node:assert/strict'
import test from 'node:test'
import links from '../tools/route-links.json' with { type: 'json' }
import arrivals from '../tools/route-arrivals.json' with { type: 'json' }
import choices from '../src/data/choices.json' with { type: 'json' }
import script from '../src/data/route-stops.json' with { type: 'json' }
import entries from '../src/data/map-entry-menus.json' with { type: 'json' }
import { roots } from '../src/domain/catalog.ts'
import { entryAvailability, projectState } from '../src/domain/planner.ts'
import { reconcileReturnSave } from '../src/domain/return-progress.ts'
import { positionIndex, stablePosition } from '../src/domain/map-positions.ts'
import { mapRoute } from '../src/domain/navigation.ts'
import { pointOperations } from '../src/domain/walk-map.ts'

test('每个操作标识唯一，选项与稳定图元关联', () => {
  const ids = new Set()
  for (const [position, operations] of Object.entries(links.operations)) {
    assert.ok(Array.isArray(operations) && operations.length, position)
    const refs = pointOperations(positionIndex(position))
    for (const action of operations) {
      assert.ok(action.id && !ids.has(action.id), action.id)
      ids.add(action.id)
      assert.ok(positionIndex(action.from) >= 0, action.from)
      assert.ok(action.origin && action.menu && action.options.length, action.id)
      for (const option of action.options) {
        assert.ok(refs.includes(option), option)
        assert.ok(choices.options[option], option)
      }
    }
  }
})

test('进章样例保留所有实际选项，同行声音不同的同线选择有独立标识', () => {
  assert.equal(new Set(arrivals.map((x) => x.option)).size, 35)
  for (const { position, option, menu } of arrivals) {
    const actions = links.operations[position]?.filter(
      (action) => action.menu === menu && action.options.includes(option),
    )
    assert.equal(actions?.length, 1, option)
  }
  const hearts = Object.values(links.operations)
    .flat()
    .filter((item) => item.menu === 'spectre_encounter:1773')
  assert.equal(new Set(hearts.map((item) => item.id)).size, 2)
})

import { availableActions, chooseAction, continueRoute, nextActionContext } from '../src/domain/map-path.ts'
import { optionOperations } from '../src/domain/route-bindings.ts'
import { walkOutcomes } from '../src/domain/walk-transitions.ts'
import { leaveSites } from '../src/domain/leave.ts'
import { applyEffect, checkGuard, underGuard } from '../src/domain/route-conditions.ts'
import { menuContext, openingContext } from '../src/domain/route-operations.ts'

function at(option, facts = {}, occurrence = 1) {
  const action = optionOperations(option)[0]
  assert.ok(action, option)
  return {
    origin: action.origin,
    phase: 'chapter',
    position: action.from,
    menu: action.menu,
    facts,
    occurrence,
  }
}

function pick(context, option) {
  const action = availableActions(context).find((choice) => choice.option === option)
  assert.ok(action, option)
  return chooseAction(context, action)
}

function pickOne(context, option) {
  const results = pick(context, option)
  assert.equal(results.length, 1, option)
  return results[0]
}

test('从开局逐步保存进章样例，第一章途中改道仍可继续导入实际进入的章节', () => {
  const chapters = new Set(roots.map(({ key }) => key))
  function save(facts) {
    return projectState({
      current_loop: facts.currentLoop,
      loops_finished: facts.deliveries,
      loops_destroyed: facts.emptyReturns,
      current_princess: facts.currentPrincess,
      ...Object.fromEntries([...chapters].map((key) => [key + '_encountered', facts[key + 'Encountered']])),
    })
  }
  const redirects = new Set()
  const reached = new Set()
  for (const [step, options] of Object.entries(entries)) {
    let menu = openingContext({})
    const pending = []
    let entered
    for (const option of options) {
      let move = pickOne(menu, option)
      if (move.stop.kind === 'stage') {
        const next = continueRoute(menu, move)
        assert.equal(next.length, 1, step)
        move = next[0]
      }
      assert.equal(move.preview, false, step)
      const key = move.after.currentPrincess
      if (move.stop.kind === 'chapter') {
        entered = save(move.after)
        assert.equal(entered.active?.key, key, step)
        assert.equal(entered.active.entryPending, undefined, step)
        reached.add(key)
        for (const earlier of pending) {
          const switched = earlier.active.key !== key
          if (switched) redirects.add(earlier.active.key + '/' + key)
          assert.equal(entryAvailability(earlier, key, key).state, switched ? 'unknown' : 'open', step)
          const result = reconcileReturnSave(earlier, entered)
          assert.equal(result.status, 'ready', step)
          assert.deepEqual(result.run.active, entered.active)
        }
        break
      }
      if (chapters.has(key)) pending.push(save(move.after))
      assert.equal(move.stop.kind, 'menu', step)
      menu = nextActionContext(menu, move)
    }
    assert.ok(entered, step)
  }
  assert.deepEqual(reached, chapters)
  assert.deepEqual([...redirects], ['spectre/razor'])
})

test('第一章短暂写入幽灵后，规划器按脚本允许的下一步判断可用入口', () => {
  for (const [spectre, razor] of [
    [false, false],
    [true, false],
    [false, true],
  ]) {
    let menu = openingContext({
      spectreEncountered: spectre,
      razorEncountered: razor,
      emptyReturns: Number(spectre) + Number(razor),
    })
    for (const option of entries['razor-check-for-trick']) {
      if (menu.facts.currentPrincess === 'spectre') break
      menu = nextActionContext(menu, pickOne(menu, option))
    }
    assert.equal(menu.facts.currentPrincess, 'spectre')
    const run = projectState({
      current_loop: menu.facts.currentLoop,
      loops_destroyed: menu.facts.emptyReturns,
      loops_finished: menu.facts.deliveries,
      current_princess: menu.facts.currentPrincess,
      spectre_encountered: menu.facts.spectreEncountered,
      razor_encountered: menu.facts.razorEncountered,
    })
    const choices = availableActions(menu).map((action) => action.option)
    for (const [key, option] of [
      ['spectre', 'basement_1_knife:845'],
      ['razor', 'basement_1_knife:849'],
    ]) {
      assert.equal(entryAvailability(run, key, key).state !== 'blocked', choices.includes(option), key)
    }
    assert.equal(run.active.entryPending, true)
    assert.equal(run.active.key, spectre ? 'razor' : 'spectre')
  }
})

test('第一章回去拿刀后只能喊话一次，检查手臂时按喊话经历进章或继续选择', () => {
  const calls = ['basement_1_empty:1505', 'basement_1_empty:1513']
  const stairs = [
    'script:1615',
    'script:2074',
    'script:2139',
    'basement_1_empty:57',
    'basement_1_empty:119',
    'basement_1_empty:572',
  ]
  function advance(context, ref) {
    const result = pickOne(context, ref)
    assert.equal(result.stop.kind, 'menu')
    return nextActionContext(context, result)
  }
  const start = stairs.reduce(advance, openingContext({}))
  const heard = (context) => availableActions(context).filter((item) => calls.includes(item.option))
  assert.equal(heard(start).length, calls.length)
  for (const choice of [null, ...calls]) {
    const after = choice ? advance(start, choice) : start
    if (choice) assert.deepEqual(heard(after), [])
    const arm = ['basement_1_empty:1713', 'basement_1_empty:1791'].reduce(advance, after)
    const options = availableActions(arm).filter((item) => item.option === 'basement_1_empty:1817')
    assert.equal(options.length, 1)
    assert.equal(options[0].position, choice ? 'arm-after-calling' : stablePosition(922))
    const results = chooseAction(arm, options[0])
    assert.equal(results.length, 1)
    assert.equal(results[0].preview, false)
    if (choice) {
      assert.deepEqual(results[0].stop, { kind: 'chapter', ref: 'beast_1_start' })
      assert.equal(results[0].after.blade, false)
    } else {
      assert.deepEqual(results[0].stop, { kind: 'menu', ref: 'basement_1_empty:1863' })
      const next = nextActionContext(arm, results[0])
      assert.equal(pickOne(next, 'basement_1_empty:1866').stop.ref, 'beast_1_start')
      assert.equal(pickOne(next, 'basement_1_empty:1899').stop.ref, 'witch_1_start')
    }
  }
})

test('囚徒在询问建议后直接自杀，按此前由谁动手分别进入牢笼或溺亡的灰公主', () => {
  const ask = 'prisoner_1_encounter:1614'
  const act = 'prisoner_1_encounter:1727'
  for (const [slain, position, stop, destination] of [
    [false, 889, 'cage_start', 344],
    [true, 414, 'grey_start', 415],
  ]) {
    const start = at(ask, { ...script.defaults, prisonerSlainByPlayer: slain })
    assert.ok(!availableActions(start).some((item) => item.option === act))
    const answer = pickOne(start, ask)
    const menu = nextActionContext(start, answer)
    const selections = availableActions(menu).filter((item) => item.option === act)
    assert.equal(selections.length, 1, stop)
    assert.equal(selections[0].position, stablePosition(position))
    const result = pickOne(menu, act)
    assert.deepEqual(result.stop, { kind: 'chapter', ref: stop })
    assert.equal(result.destination, stablePosition(destination))
    assert.equal(result.preview, false)
  }
})

test('从牢笼扔刀受阻的菜单接续，只提供剧本中可选的答复', () => {
  const keep = 'cage:371'
  const context = menuContext(keep, {})
  assert.deepEqual(
    availableActions(context).map((choice) => choice.option),
    [keep],
  )
})

test('预览和实际确认均完成脚本循环，在下一次玩家操作前停下', () => {
  for (const [option, stop, key, expected, firstBound] of [
    ['razor_2_nexus:1074', 'razor_final:252', 'razorLoop', 6, 1],
    ['razor_2_nexus:2361', 'razor_final:370', 'razorLoop', 6, 0],
    ['caught:257', 'caught:254', 'caughtFinalLoopCount', 3, 0],
  ]) {
    const frame = menuContext(option, { ...script.defaults, caughtFinalLoopCount: 3, mirrorCountdown: 4 })
    const live = pickOne(frame, option)
    assert.deepEqual(live.stop, { kind: 'menu', ref: stop })
    assert.equal(live.after[key], expected)
    const preview = pickOne({ ...frame, preview: true }, option)
    assert.deepEqual(preview, { ...live, preview: true }, option)
    const sparse = { ...frame.facts }
    delete sparse[key]
    const outcomes = pick({ ...frame, facts: sparse }, option)
    assert.deepEqual(
      outcomes.map((item) => [item.stop.kind, item.stop.ref, item.preview, item.constraints[0]]),
      Array.from({ length: expected - firstBound + 1 }, (_, index) => [
        'menu',
        stop,
        true,
        { name: key, min: index + firstBound },
      ]),
      option,
    )
  }
})

test('镜前选项的未知计数保留三个不同前提，只有最后一问触发成就', () => {
  const option = 'mirror:58'
  const known = menuContext(option, { ...script.defaults, mirrorCountdown: 4 })
  const live = pickOne(known, option)
  assert.deepEqual(live.stop, { kind: 'menu', ref: 'mirror:212' })
  assert.equal(live.after.mirrorCountdown, 2)
  assert.deepEqual(pickOne({ ...known, preview: true }, option), { ...live, preview: true })
  const unknown = { ...known, facts: { ...known.facts, mirrorCountdown: undefined } }
  assert.deepEqual(
    pick(unknown, option).map(({ stop, assumptions, constraints, events, preview }) => [
      stop.ref,
      assumptions.mirrorCountdown,
      constraints.map(({ value }) => value),
      events,
      preview,
    ]),
    [
      ['mirror:1103', 1, [3], ['ztlq_8', 'ACH_MIRRORQUEST'], true],
      ['mirror:212', undefined, [3, 1], ['ztlq_8'], true],
      ['mirror:212', 2, [], ['ztlq_8'], true],
    ],
  )
})

test('未知整数按上下界划分为互斥结果，赋值后清除旧假设', () => {
  const test = { name: 'deliveries', min: 1, max: 3 }
  const facts = { facts: {} }
  const outside = underGuard(facts, test, false)
  assert.equal(outside.length, 2)
  for (const count of [0, 1, 2, 3, 4]) {
    const paths = outside.filter(
      (item) => checkGuard(item, { name: 'deliveries', value: count }) !== 'conflict',
    )
    assert.equal(paths.length, Number(count === 0 || count === 4))
  }
  const known = { facts: { deliveryMinimum: 2 } }
  assert.equal(checkGuard(known, test), 'unknown')
  const [upper] = underGuard(known, test, false)
  assert.equal(checkGuard(upper, { name: 'deliveries', min: 4 }), 'satisfied')
  assert.equal(checkGuard(applyEffect(upper, { name: 'deliveries', set: 1 }, 'set'), test), 'satisfied')
})

test('游戏的布尔初值可参与计数，野兽的一次性提问不能在菜单重入后重现', () => {
  const field = 'beastEncounter1Fine'
  const state = { facts: { [field]: false } }
  const changed = applyEffect(state, { name: field, add: 1 }, 'beast_1_encounter:46')
  assert.equal(changed.facts[field], 1)
  assert.equal(checkGuard(changed, { name: field, value: true }), 'satisfied')
  assert.equal(checkGuard(state, { name: field, value: 0 }), 'satisfied')
  const option = 'beast_1_encounter:45'
  const initial = at(option, state.facts)
  const result = pickOne(initial, option)
  assert.equal(result.after[field], 1)
  const next = nextActionContext(initial, result)
  assert.ok(!availableActions(next).some((item) => item.option === option))
})

test('楼梯分成互斥的荒野前史，闪避前停在下一个真实菜单', () => {
  const stairs = 'beast_1_encounter:859'
  const start = at(stairs, { stairsGuarded: false, beastWounded: false, traitStubborn: false })
  const possible = pick(start, stairs)
  assert.deepEqual(
    possible.map(({ stop, assumptions, preview }) => [stop.ref, assumptions.wildEncountered, preview]),
    [
      ['beast_1_encounter:1092', true, true],
      ['beast_1_encounter:210', false, true],
    ],
  )
  const escaped = possible.find((result) => result.assumptions.wildEncountered)
  const swallowed = possible.find((result) => !result.assumptions.wildEncountered)
  assert.equal(escaped.stop.ref, 'beast_1_encounter:1092')
  assert.ok(swallowed.events.includes('beast_3'))
  assert.ok(!escaped.events.includes('ACH_BEAST_DODGE'))
  const next = nextActionContext(start, escaped)
  assert.deepEqual(
    availableActions(next).map((a) => a.option),
    ['beast_1_encounter:1095'],
  )
  const den = pickOne(next, 'beast_1_encounter:1095')
  assert.deepEqual(den.stop, { kind: 'chapter', ref: 'beast_2_start' })
  assert.equal(den.after.denVoice, 'skeptic')
  assert.equal(den.assumptions.wildEncountered, true)
  assert.equal(den.preview, true)
  assert.ok(den.events.includes('ACH_BEAST_DODGE'))
  assert.equal(start.facts.denVoice, undefined)
  assert.deepEqual(chooseAction(next, availableActions(start)[0]), [])
})

test('幽灵心脏同线选择按前史产生不同同行者，共有授予按脚本顺序显示', () => {
  for (const override of [false, true]) {
    for (const blade of [false, true]) {
      const first = at('spectre_encounter:1910', { blade, spectreParanoidOverride: override })
      const next = pickOne(first, 'spectre_encounter:1910')
      if (!blade) {
        assert.equal(next.stop.ref, 'wraith_start')
        assert.equal(next.after.wraithVoice, override ? 'paranoid' : 'cheated')
        continue
      }
      assert.equal(next.stop.ref, 'spectre_encounter:1773')
      const context = nextActionContext(first, next)
      for (const [option, voice] of [
        ['spectre_encounter:1776', 'cheated'],
        ['spectre_encounter:1821', override ? 'paranoid' : 'cheated'],
      ]) {
        const heart = pickOne(context, option)
        assert.equal(heart.after.wraithVoice, voice)
        assert.deepEqual(heart.events, ['spectre_9', 'spectre_10', 'ACH_SPECTRE_HEART'])
        assert.equal(heart.stop.ref, 'wraith_start')
        assert.equal(heart.preview, false)
        const ask = 'wraith_start:204'
        const wraith = at(ask, {
          ...heart.after,
          traitCold: true,
          traitCheated: voice === 'cheated',
          wraithWoodsWhyHelpExplore: false,
        })
        assert.equal(
          availableActions(wraith).some((a) => a.option === ask),
          voice === 'cheated',
        )
      }
    }
  }
})

test('幽灵的质问与动手菜单按脚本停点分别列出选项', () => {
  const threaten = 'spectre_encounter:1910'
  const frame = menuContext(threaten, { blade: true, selfVoicing: true, spectreParanoidOverride: false })
  assert.equal(frame.menu, 'spectre_encounter:1747')
  assert.deepEqual(
    availableActions(frame).map((action) => action.option),
    ['spectre_encounter:1750', 'spectre_encounter:1903', threaten, 'spectre_encounter:1913'],
  )
  const move = pickOne(frame, threaten)
  assert.deepEqual(move.stop, { kind: 'menu', ref: 'spectre_encounter:1773' })
  assert.deepEqual(
    availableActions(nextActionContext(frame, move)).map((action) => action.option),
    ['spectre_encounter:1776', 'spectre_encounter:1821'],
  )
})

test('全部离开场景在每种说法下都区分可见、受阻、成功和未知', () => {
  for (const site of leaveSites) {
    for (const [index, ref] of site.leave.entries()) {
      const base = { canAttemptFlee: true, wraithExplored: index === 0, emptyReturns: 1 }
      const disabled = at(ref, { ...base, canAttemptFlee: false })
      assert.equal(
        availableActions(disabled).some((action) => action.option === ref),
        false,
        ref,
      )
      const blocked = at(ref, { ...base, deliveries: 2 })
      const outcome = pickOne(blocked, ref)
      assert.equal(outcome.stop.ref, site.blockedMenu ?? site.menu, ref)
      assert.equal(outcome.after.canAttemptFlee, false)
      assert.equal(outcome.after.emptyReturns, 1)
      assert.equal(outcome.destination, blocked.position)
      assert.equal(
        availableActions(nextActionContext(blocked, outcome)).some((a) => a.option === ref),
        false,
      )
      const success = pickOne(at(ref, { ...base, deliveries: 1 }), ref)
      assert.equal(success.stop.ref, site.success, ref)
      assert.equal(success.after.emptyReturns, 1)
      const uncertain = pick(at(ref, { ...base, deliveryMinimum: 1 }), ref)
      assert.deepEqual(
        uncertain.map(({ stop, constraints, preview }) => [stop.ref, constraints, preview]),
        [
          [site.success, [{ name: 'deliveries', max: 1 }], true],
          [site.blockedMenu ?? site.menu, [{ name: 'deliveries', min: 2 }], true],
        ],
        ref,
      )
      const zero = at(ref, { ...base, deliveries: 0 })
      assert.equal(
        availableActions(zero).some((action) => action.option === ref),
        site.chapter !== 'stranger',
      )
    }
  }
})

test('菜单、具体选项、来源、出现次数和操作必须同时匹配', () => {
  const option = 'spectre_encounter:1776'
  const start = at(option)
  const choice = availableActions(start).find((item) => item.option === option)
  assert.equal(chooseAction(start, choice).length, 1)
  for (const changed of [
    { menu: 'spectre_encounter:1747' },
    { option: 'spectre_encounter:1821' },
    { occurrence: 2 },
    { operationId: '' },
  ]) {
    assert.deepEqual(chooseAction(start, { ...choice, ...changed }), [])
  }
  assert.deepEqual(chooseAction({ ...start, position: 'beast-stairs' }, choice), [])
  assert.deepEqual(chooseAction({ ...start, phase: 'finale' }, choice), [])
  assert.deepEqual(chooseAction(start, { ...choice, from: stablePosition(261) }), [])
  assert.deepEqual(chooseAction(start, { ...choice, position: stablePosition(261) }), [])
})

test('同一菜单按挖掘进度定位，连续两次钢爪之后才找到心脏', () => {
  const dig = 'beast_1_encounter:309'
  const self = 'beast_1_encounter:385'
  let frame = at(dig, { blade: true, beastDevouredHp: 4, beastDevouredCount: 0 })
  for (const position of [1021, 1021, 1059]) {
    const actions = availableActions(frame)
    assert.equal(positionIndex(actions.find((a) => a.option === self).position), position)
    assert.equal(
      actions.some((a) => a.option === 'beast_1_encounter:332'),
      position === 1059,
    )
    if (position !== 1059) frame = nextActionContext(frame, pickOne(frame, dig))
  }
  const path = mapRoute('beast', '', 301)
  assert.deepEqual(path.nodes.slice(-4), [261, 300, 300, 301])
})

test('囚徒分清亲手杀死、先问建议和直接接受奖励的同文走法', () => {
  const option = 'prisoner_1_encounter:1701'
  for (const [slain, asked, expected] of [
    [true, false, 414],
    [false, true, 889],
    [false, false, 343],
  ]) {
    const frame = at(option, {
      prisonerSlainByPlayer: slain,
      prisonerHappyMenuSuggestionExplore: asked,
      prisonerPostHappyNoOtherWay: false,
    })
    const actions = availableActions(frame)
    assert.equal(positionIndex(actions.find((a) => a.option === option).position), expected)
    for (const point of [343, 414, 889]) {
      const match = availableActions(frame, stablePosition(point)).find((a) => a.option === option)
      const valid = point === expected || (point === 889 && !slain)
      assert.equal(positionIndex(match.position) === point, valid, String(point))
      if (valid) {
        const results = chooseAction(frame, match)
        assert.deepEqual(
          results.map(({ stop, preview }) => [stop, preview]),
          [[{ kind: 'chapter', ref: slain ? 'grey_start' : 'cage_start' }, false]],
        )
      }
    }
    assert.equal(
      positionIndex(actions.find((a) => a.option === 'prisoner_1_encounter:1704').position),
      asked ? 891 : 1049,
    )
  }
})

test('同一选项在分步攻略和游戏菜单中按已选事实定位，指定图元也要满足来路', () => {
  for (const [option, facts, expected, other] of [
    [
      'prisoner_1_encounter:1695',
      { prisonerHappyMenuSuggestionExplore: true, prisonerPostHappyNoOtherWay: true },
      1047,
      726,
    ],
    ['prisoner_1_encounter:1704', { prisonerHappyMenuSuggestionExplore: false }, 1049, 891],
    ['damsel_1_encounter:556', { damselQuestions: 3 }, 868],
  ]) {
    const frame = at(option, facts)
    const selected = availableActions(frame).find((item) => item.option === option)
    const outcomes = walkOutcomes({ id: option }, frame.origin, {}, { facts }, [])
    assert.ok(outcomes.length, option)
    for (const actual of outcomes) {
      assert.equal(positionIndex(actual.position), expected, option)
      assert.equal(selected.operationId, actual.operationId)
    }
    if (other === undefined) continue
    const wrong = optionOperations(option).find((item) => positionIndex(item.position) === other)
    assert.deepEqual(
      chooseAction(frame, { ...selected, operationId: wrong.id, position: wrong.position }),
      [],
    )
  }
})

test('朗读打开时只显示主项，关闭后同一操作按各自真实选项重放', () => {
  for (const option of ['basement_1_empty:874', 'basement_1_empty:1045', 'basement_1_knife:2168']) {
    const action = optionOperations(option)[0]
    for (const selfVoicing of [true, false]) {
      const context = at(option, { selfVoicing, witchEncountered: false, towerEncountered: false })
      const visible = availableActions(context).filter((choice) => choice.operationId === action.id)
      assert.deepEqual(
        visible.map((a) => a.option),
        selfVoicing ? [option] : action.options,
      )
      const main = pickOne(context, option)
      for (const choice of visible) assert.deepEqual(chooseAction(context, choice), [main])
    }
  }
})
