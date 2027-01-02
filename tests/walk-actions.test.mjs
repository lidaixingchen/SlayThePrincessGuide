import assert from 'node:assert/strict'
import test from 'node:test'
import data from '../src/data/choices.json' with { type: 'json' }
import { indexChoices } from '../src/domain/choices.ts'
import { achievements, cell, detailSteps, START } from '../src/domain/catalog.ts'
import { sharedSteps } from '../src/domain/sharing.ts'
import {
  createWalkRoute,
  currentWalkActions,
  confirmWalkAction,
  copyWalkPrefix,
} from '../src/domain/walk-actions.ts'
import {
  readWalkProgress,
  startWalkAt,
  parseWalkNotes,
  walkContextKey,
} from '../src/domain/walk-progress.ts'
import { validateBackupWalk } from '../src/domain/walk-backup.ts'

const lookup = indexChoices(data)
const context = { key: START, origin: '', track: null }
const steps = detailSteps(START)
const route = createWalkRoute(context, steps, () => lookup)
const blade = 'script:2125'
const descend = 'script:2139'
const toCabin = 'script:1625'

function action(route, note, option) {
  const result = currentWalkActions(route, note).find((item) => item.option === option)
  assert.ok(result, option)
  return result
}

function choose(route, note, option, observed) {
  const item = action(route, note, option)
  const picked = observed ? item.outcomes.find((row) => row.observed === observed) : item
  assert.ok(picked, option)
  const result = confirmWalkAction(route, note, picked)
  assert.ok(result && result !== note)
  return result
}

test('陌生人从树林转身后按实际章节停下，空返不能接续第一章菜单', async () => {
  const context = { key: 'stranger', origin: '', track: null }
  const steps = detailSteps(context.key)
  const first = createWalkRoute(context, steps, () => lookup, {
    currentLoop: 1,
    strangerEncountered: false,
  })
  const later = createWalkRoute(context, steps, () => lookup, {
    currentLoop: 2,
    strangerEncountered: false,
  })
  function leave(route) {
    let note
    for (const option of ['script:1628', 'script:1745', 'script:1840']) note = choose(route, note, option)
    return note
  }
  const continued = choose(first, leave(first), 'script:1862')
  const caught = leave(later)
  assert.equal(caught.history.at(-1).transition.stop.ref, 'caught_start')
  assert.deepEqual(currentWalkActions(later, caught), [])
  const forged = {
    ...caught,
    history: [...caught.history, continued.history.at(-1)],
    cursor: continued.cursor,
  }
  await assert.rejects(
    validateBackupWalk(walkContextKey(context), forged, () => lookup),
    {
      message: 'steps',
      cause: caught.history.length,
    },
  )
})

test('陌生人中途接续记录共同操作，后续原文或实际结果再区分来路', async () => {
  const context = { key: 'stranger', origin: '', track: null }
  const route = createWalkRoute(context, detailSteps(context.key), () => lookup)
  let note = choose(route, undefined, 'script:1628')
  note = choose(route, note, 'script:1745')
  const waiting = action(route, note, 'script:1840')
  const direct = confirmWalkAction(route, note, waiting)
  assert.equal(direct.history.length, note.history.length + 1)
  const chosen = direct.history.at(-1)
  assert.equal(chosen.observed, undefined)
  assert.equal(chosen.transition.stop, undefined)
  assert.deepEqual(chosen.transition.events, [])
  const restored = await validateBackupWalk(walkContextKey(context), structuredClone(direct), () => lookup)
  assert.equal(choose(route, restored, 'script:1862').history.at(-1).transition.stop.ref, 'script:1928')
  const options = waiting.outcomes
  assert.deepEqual(new Set(options.map((item) => item.observed)), new Set(['script:1845', 'caught_start']))
  const selected = options.find((item) => item.observed === 'caught_start')
  assert.equal(confirmWalkAction(route, note, { ...selected, observed: 'script:1845' }), note)
  const caught = confirmWalkAction(route, note, selected)
  assert.equal(caught.history.at(-1).observed, 'caught_start')
  assert.equal(caught.start.at.facts.currentLoop, undefined)
  assert.deepEqual(currentWalkActions(route, caught), [])
  const key = walkContextKey(context)
  const saved = parseWalkNotes(JSON.parse(JSON.stringify({ [key]: caught })))[key]
  assert.deepEqual(await validateBackupWalk(key, saved, () => lookup), caught)
  delete saved.history.at(-1).observed
  await assert.rejects(
    validateBackupWalk(key, saved, () => lookup),
    { message: 'steps', cause: 2 },
  )
  const onward = confirmWalkAction(
    route,
    note,
    options.find((item) => item.observed === 'script:1845'),
  )
  const next = action(route, onward, 'script:1862')
  assert.equal(next.outcomes, undefined)
  assert.equal(next.transition.stop.ref, 'script:1928')
  assert.equal(choose(route, onward, next.option).start.at.facts.currentLoop, undefined)
})

test('拿刀返回桌边，刷新后仍须下楼，随后只显示持刀楼梯', () => {
  const cabin = choose(route, undefined, toCabin)
  assert.deepEqual(
    currentWalkActions(route, cabin).map(({ option }) => option),
    [blade, descend],
  )
  const armed = choose(route, cabin, blade)
  assert.equal(readWalkProgress(armed, steps).index, 1)
  assert.deepEqual(readWalkProgress(armed, steps).complete, [0])
  const restored = parseWalkNotes(JSON.parse(JSON.stringify({ first: armed }))).first
  const armedDescent = action(route, restored, descend)
  assert.equal(armedDescent.transition.menu, 'script:2122')
  assert.equal(armedDescent.transition.from, armed.history.at(-1).transition.position)
  assert.equal(armedDescent.transition.stop.ref, 'basement_1_knife:35')
  assert.equal(armedDescent.menu, action(route, cabin, blade).menu)
  assert.equal(armedDescent.before.blade, 'armed')
  assert.notEqual(armedDescent.occurrence, action(route, cabin, blade).occurrence)
  assert.equal(confirmWalkAction(route, restored, action(route, cabin, blade)), restored)
  const downstairs = choose(route, restored, descend)
  assert.deepEqual(readWalkProgress(downstairs, steps).complete, [0, 1])
  assert.deepEqual(
    currentWalkActions(route, downstairs).map(({ option }) => option),
    ['basement_1_knife:55'],
  )
})

test('攻略按起点事实恢复幽灵心脏的两种操作，校验停点、授予与下一章声音', async () => {
  const context = { key: 'spectre', origin: '', track: { kind: 'memory', id: 'spectre_9' } }
  const steps = sharedSteps({ ...context, target: cell(context.track.id), targetId: context.track.id })
  const facts = { spectreParanoidOverride: true, wraithEncountered: false, deliveries: 1, blade: true }
  const route = createWalkRoute(context, steps, () => lookup, facts)
  const start = startWalkAt(undefined, steps, steps.length - 1)
  let note = choose(route, start, 'spectre_hostile:90')
  facts.spectreParanoidOverride = false
  for (const option of ['spectre_hostile:199', 'spectre_encounter:1910']) note = choose(route, note, option)
  assert.equal(note.start.at.facts.spectreParanoidOverride, true)
  for (const [option, voice] of [
    ['spectre_encounter:1776', 'cheated'],
    ['spectre_encounter:1821', 'paranoid'],
  ]) {
    const selected = choose(route, note, option)
    const verified = await validateBackupWalk(walkContextKey(context), selected, () => lookup)
    const move = verified.history.at(-1).transition
    assert.equal(move.set.wraithVoice, voice)
    assert.deepEqual(move.events, ['spectre_9', 'spectre_10', 'ACH_SPECTRE_HEART'])
    assert.equal(move.destination, selected.history.at(-1).transition.destination)
    move.set.wraithVoice = 'other'
    await assert.rejects(
      validateBackupWalk(walkContextKey(context), verified, () => lookup),
      {
        message: 'steps',
        cause: selected.history.length - 1,
      },
    )
  }
})

test('空手下楼后不会再出现持刀流程，择一只确认其中一个动作', () => {
  const cabin = choose(route, undefined, toCabin)
  const downstairs = choose(route, cabin, descend)
  const meeting = choose(route, downstairs, 'basement_1_empty:64')
  const ending = choose(route, meeting, 'basement_1_empty:605')
  assert.deepEqual(
    ending.history.map(({ option }) => option),
    [toCabin, descend, 'basement_1_empty:64', 'basement_1_empty:605'],
  )
  assert.equal(ending.cursor, null)
})

test('从已知存档位置开始时，之前的步骤依旧没有任何操作证据', () => {
  const resumed = startWalkAt(undefined, steps, 2)
  assert.deepEqual(readWalkProgress(resumed, steps).complete, [])
  assert.deepEqual(resumed.history, [])
  assert.throws(() => parseWalkNotes({ first: { stepId: steps[2].id, complete: [] } }))
})

test('从游戏之夜换至记忆时仅复制实际走过的共同操作', () => {
  const game = { key: 'happy', origin: 'damsel', track: { kind: 'achievement', id: 'ACH_HAPPY_GAMES' } }
  const memory = { ...game, track: { kind: 'memory', id: 'happy_5' } }
  const shared = detailSteps(game.key, game.origin, game.track.id)
  const gameRoute = createWalkRoute(game, shared, () => lookup)
  const memoryRoute = createWalkRoute(
    memory,
    detailSteps(memory.key, memory.origin, memory.track.id),
    () => lookup,
  )
  let source = choose(gameRoute, undefined, descend)
  source = choose(gameRoute, source, 'basement_1_empty:64')
  source = choose(gameRoute, source, 'basement_1_empty:605')
  const copied = copyWalkPrefix(gameRoute, source, memoryRoute)
  assert.deepEqual(copied.history, source.history)
  assert.equal(copied.cursor, shared[1].id)
})

test('从少女进入幸福结局的每种回答都按实际操作传递同行声音', () => {
  const chapter = { key: 'damsel', origin: '', track: null }
  for (const [ref, voice] of [
    ['damsel_1_encounter:556', 'skeptic'],
    ['damsel_1_encounter:1374', 'opportunist'],
    ['damsel_1_encounter:1389', 'opportunist'],
    ['damsel_1_encounter:1399', 'opportunist'],
  ]) {
    const choices = { pickIds: [ref], picks: [data.options[ref].label], others: [] }
    const route = createWalkRoute(chapter, [{ id: 'stay' }], () => () => choices)
    const result = choose(route, undefined, ref).history.at(-1)
    assert.equal(result.transition.stop.ref, 'happy_start')
    assert.equal(result.transition.set.happyVoice, voice, ref)
    assert.equal(result.after.voice, voice, ref)
  }
})

test('吃饭和拒绝款待分别进入各自提问，游戏之夜先于记忆', () => {
  const chapter = { key: 'happy', origin: 'damsel' }
  const game = { ...chapter, track: { kind: 'achievement', id: 'ACH_HAPPY_GAMES' } }
  const memory = { ...chapter, track: { kind: 'memory', id: 'happy_5' } }
  const gameSteps = sharedSteps({
    ...chapter,
    target: achievements.get(game.track.id),
    targetId: game.track.id,
  })
  const memorySteps = sharedSteps({ ...chapter, target: cell(memory.track.id), targetId: memory.track.id })
  const facts = { damselCabinBladeTaken: false }
  const gameRoute = createWalkRoute(game, gameSteps, () => lookup, facts)
  const memoryRoute = createWalkRoute(memory, memorySteps, () => lookup, facts)
  for (const [hospitality, followup] of [
    ['880', '1038'],
    ['854', '1225'],
  ]) {
    let note = startWalkAt(undefined, gameSteps, gameSteps.length - 1)
    for (const line of ['181', '251', '387', '787', hospitality]) {
      note = choose(gameRoute, note, 'happily_ever_after:' + line)
    }
    const meal = note.history.at(-1)
    assert.equal(meal.after.hospitality, meal.transition.set.happyEaten ? 'ate' : 'refused')
    const next = currentWalkActions(gameRoute, note)
    assert.deepEqual(
      next
        .filter(({ item }) => ['ate', 'refused'].includes(item.hospitalityBefore))
        .map(({ option }) => option),
      ['happily_ever_after:' + followup],
    )
    note = choose(gameRoute, note, 'happily_ever_after:' + followup)
    note = choose(gameRoute, note, 'verify:happy-opportunist')
    note = choose(gameRoute, note, 'event:ACH_HAPPY_GAMES')
    assert.equal(note.cursor, null)
    const shared = copyWalkPrefix(gameRoute, note, memoryRoute)
    assert.equal(shared.start.stepId, memorySteps.at(-1).id)
    assert.equal(shared.start.kind, 'manual')
    assert.equal(shared.history.length, note.history.length)
    assert.deepEqual(readWalkProgress(shared, memorySteps).complete, [])
    assert.equal(currentWalkActions(memoryRoute, shared)[0].option, 'event:happy_5')
    const unknown = { ...note, history: [{ ...note.history[0], origin: 'another' }] }
    assert.equal(copyWalkPrefix(gameRoute, unknown, memoryRoute), undefined)
    const ambiguous = createWalkRoute(memory, [memorySteps.at(-1), memorySteps.at(-1)], () => lookup)
    assert.equal(copyWalkPrefix(gameRoute, note, ambiguous), undefined)
  }

  let note
  for (let count = 0; count < 100 && note?.cursor !== null; count++) {
    const available = currentWalkActions(gameRoute, note)
    assert.ok(available.length, note?.cursor)
    note = confirmWalkAction(gameRoute, note, available[0])
  }
  assert.equal(note.cursor, null)
  assert.ok(note.history.every(({ option }) => !option.startsWith('verify:')))
  const shared = copyWalkPrefix(gameRoute, note, memoryRoute)
  const waiting = currentWalkActions(memoryRoute, shared)[0]
  assert.equal(waiting.item.checkpoint, 'ACH_HAPPY_GAMES')
  assert.equal(waiting.option, 'event:happy_5')
})

test('脚本原文重复选择五次，每次保留独立的经过序号', () => {
  const ids = ['dragon:192', 'dragon:240', 'dragon:608', 'dragon:360']
  const picks = ids.map((id) => data.options[id].label)
  const dragon = createWalkRoute(
    { key: 'dragon', origin: '', track: null },
    [{ id: 'identity' }],
    () => () => ({ pickIds: ids, picks, others: [] }),
  )
  let note
  for (const id of ids.slice(0, -1)) note = choose(dragon, note, id)
  for (let time = 0; time < 5; time++) {
    assert.equal(note.cursor, 'identity')
    note = choose(dragon, note, 'dragon:360')
  }
  assert.equal(note.cursor, null)
  assert.deepEqual(
    note.history.slice(-5).map(({ occurrence }) => occurrence),
    [3, 4, 5, 6, 7],
  )
})

test('幽灵的持刀死亡选项直接推进，空手时只等剧情结算', () => {
  const context = { key: 'spectre', origin: '', track: { kind: 'memory', id: 'spectre_9' } }
  const steps = sharedSteps({ ...context, target: cell(context.track.id), targetId: context.track.id })
  const route = createWalkRoute(context, steps, () => lookup, { wraithEncountered: false })
  const finish = steps.length - 1
  for (const blade of ['armed', 'unarmed']) {
    let note = startWalkAt(undefined, steps, finish, {
      menu: 'spectre_hostile:90',
      option: 'spectre_hostile:90',
      conditions: { blade },
    })
    for (const option of ['spectre_hostile:90', 'spectre_hostile:199', 'spectre_encounter:1910'])
      note = choose(route, note, option)
    if (blade === 'armed') note = choose(route, note, 'spectre_encounter:1821')
    assert.equal(note.cursor, null)
  }
})

test('幽灵在拒绝附身后关闭亡灵出口，不能沿隐藏的对话跨到死亡菜单', async () => {
  const context = { key: 'spectre', origin: '', track: { kind: 'memory', id: 'spectre_9' } }
  const steps = sharedSteps({ ...context, target: cell(context.track.id), targetId: context.track.id })
  const route = createWalkRoute(context, steps, () => lookup, { blade: true, wraithEncountered: true })
  const start = startWalkAt(undefined, steps, steps.length - 1)
  const asked = choose(route, start, 'spectre_hostile:90')
  const declined = choose(route, asked, 'spectre_hostile:199')
  assert.equal(declined.history.at(-1).transition.stop.ref, 'spectre_hostile:126')
  assert.equal(declined.history.at(-1).transition.set.spectreCanWraith, false)
  assert.deepEqual(currentWalkActions(route, declined), [])
  const saved = await validateBackupWalk(walkContextKey(context), declined, () => lookup)
  assert.deepEqual(currentWalkActions(route, saved), [])
})

test('少女进入灰公主时只执行一次章首赋值，剧情说明后仍可选择冲向门口', () => {
  const context = { key: 'grey', origin: 'damsel', track: { kind: 'memory', id: 'grey_7' } }
  const steps = sharedSteps({ ...context, target: cell(context.track.id), targetId: context.track.id })
  const route = createWalkRoute(context, steps, () => lookup, {
    currentPrincess: 'damsel',
    greyEncountered: false,
  })
  const first = steps.findIndex((_, at) =>
    currentWalkActions(route, startWalkAt(undefined, steps, at)).some(
      (row) => row.option === 'damsel_1_start:442',
    ),
  )
  assert.ok(first >= 0)
  let note = startWalkAt(undefined, steps, first)
  for (const ref of [
    'damsel_1_start:442',
    'damsel_1_start:463',
    'damsel_1_encounter:216',
    'damsel_1_encounter:336',
    'continue',
  ])
    note = choose(route, note, ref)
  assert.equal(choose(route, note, 'grey_start:1073').cursor, null)
})

test('进入荒野后按实际停点结束女巫章，只有仍在战斗菜单时才需要继续战斗', () => {
  const context = { key: 'wild', origin: 'witch', track: null }
  const steps = detailSteps(context.key, context.origin)
  const route = createWalkRoute(context, steps, () => lookup, { wildEncountered: false })
  const index = steps.findIndex(({ id }) => id === 'wild-fight-or-abandon-witch')
  let note = startWalkAt(undefined, steps, index)
  for (const ref of ['witch_1_start:459', 'witch_1_start:474', 'witch_1_start:527'])
    note = choose(route, note, ref)
  const attack = 'witch_1_encounter:625'
  const fight = choose(route, note, attack)
  assert.equal(fight.cursor, steps[index].id)
  assert.equal(fight.history.at(-1).transition.stop.ref, 'witch_1_encounter:859')
  const arrived = choose(route, fight, 'witch_1_encounter:1032')
  assert.equal(arrived.cursor, steps[index + 1].id)
  assert.equal(arrived.history.at(-1).transition.stop.ref, 'wild_start')
  assert.equal(arrived.history.at(-1).transition.set.wildVoice, 'stubborn')
})

test('从四支火炬的正常开场跟随时须先选择款待，第二种火炬问法需要认识影子', () => {
  const context = { key: 'happy', origin: 'damsel', track: { kind: 'achievement', id: 'ACH_HAPPY_GAMES' } }
  const steps = sharedSteps({
    ...context,
    target: achievements.get(context.track.id),
    targetId: context.track.id,
  })
  const route = createWalkRoute(context, steps, () => lookup)
  const initial = startWalkAt(undefined, steps, steps.length - 1, {
    menu: 'happily_ever_after:181',
    option: 'happily_ever_after:181',
    conditions: { voice: 'opportunist' },
  })
  let parlor = initial
  for (const ref of [181, 251, 387]) parlor = choose(route, parlor, 'happily_ever_after:' + ref)
  const options = (note) => currentWalkActions(route, note).map(({ option }) => option)
  assert.ok(!options(parlor).includes('happily_ever_after:615'))
  let ate = choose(route, choose(route, parlor, 'happily_ever_after:787'), 'happily_ever_after:880')
  assert.ok(!options(ate).includes('happily_ever_after:664'))
  ate = choose(route, ate, 'happily_ever_after:615')
  assert.deepEqual(options(ate), ['event:ACH_HAPPY_GAMES'])
  let shadow = parlor
  for (const ref of [1306, 1280, 736, 553, 793, 854, 664])
    shadow = choose(route, shadow, 'happily_ever_after:' + ref)
  assert.deepEqual(options(shadow), ['event:ACH_HAPPY_GAMES'])
  let skeptic = startWalkAt(undefined, steps, steps.length - 1, {
    menu: 'happily_ever_after:181',
    option: 'happily_ever_after:181',
    conditions: { voice: 'skeptic' },
  })
  for (const ref of [181, 251, 387, 793, 854, 1225])
    skeptic = choose(route, skeptic, 'happily_ever_after:' + ref)
  assert.deepEqual(options(skeptic), [])

  const started = startWalkAt(undefined, steps, steps.length - 1, {
    menu: 'event:ACH_HAPPY_GAMES',
    option: 'event:ACH_HAPPY_GAMES',
    conditions: { voice: 'opportunist' },
  })
  assert.deepEqual(options(started), ['event:ACH_HAPPY_GAMES'])
  assert.equal(choose(route, started, 'event:ACH_HAPPY_GAMES').cursor, null)
})

test('火炬在款待后才能熄灭，从对应原文接续可直接开始棋局', () => {
  const context = { key: 'happy', origin: 'damsel', track: { kind: 'achievement', id: 'ACH_HAPPY_GAMES' } }
  const steps = sharedSteps({
    ...context,
    target: achievements.get(context.track.id),
    targetId: context.track.id,
  })
  const route = createWalkRoute(context, steps, () => lookup)
  const torch = 'happily_ever_after:615'
  const anchor = { menu: 'happily_ever_after:498', option: torch, conditions: { voice: 'opportunist' } }
  const atTorch = startWalkAt(undefined, steps, steps.length - 1, anchor)
  assert.ok(!currentWalkActions(route, atTorch).some(({ option }) => option === torch))
  const afterDinner = startWalkAt(undefined, steps, steps.length - 1, {
    ...anchor,
    conditions: { ...anchor.conditions, hospitality: 'refused' },
  })
  const results = action(route, afterDinner, torch).outcomes
  assert.deepEqual(
    new Set(results.map((row) => row.observed)),
    new Set(['happily_ever_after:498', 'happily_ever_after:1458']),
  )
  for (const { observed } of results) {
    assert.deepEqual(
      currentWalkActions(route, choose(route, afterDinner, torch, observed)).map(({ option }) => option),
      ['event:ACH_HAPPY_GAMES'],
    )
  }
})

test('从款待或已开局接续时先核对声音，重载后仍按已知声音提供操作', async () => {
  const context = { key: 'happy', origin: 'damsel', track: { kind: 'achievement', id: 'ACH_HAPPY_GAMES' } }
  const steps = sharedSteps({
    ...context,
    target: achievements.get(context.track.id),
    targetId: context.track.id,
  })
  const route = createWalkRoute(context, steps, () => lookup)
  const key = walkContextKey(context)
  const award = 'event:ACH_HAPPY_GAMES'
  const afterDinner = startWalkAt(undefined, steps, steps.length - 1, {
    menu: 'happily_ever_after:498',
    option: 'happily_ever_after:1225',
    conditions: { hospitality: 'refused' },
  })
  const joined = choose(route, afterDinner, 'happily_ever_after:1225')
  const started = startWalkAt(undefined, steps, steps.length - 1, {
    menu: award,
    option: award,
    conditions: {},
  })
  for (const note of [joined, started]) {
    const next = currentWalkActions(route, note)
    assert.equal(
      next.some(({ option }) => option === award),
      false,
    )
    for (const voice of ['opportunist', 'skeptic']) {
      const verify = next.find(({ after }) => after.voice === voice)
      assert.ok(verify)
      const recorded = confirmWalkAction(route, note, verify)
      assert.equal(recorded.cursor, note.cursor)
      assert.equal(recorded.history.at(-1).after.voice, voice)
      const saved = parseWalkNotes(JSON.parse(JSON.stringify({ [key]: recorded })))[key]
      const restored = await validateBackupWalk(key, saved, () => lookup)
      assert.deepEqual(
        currentWalkActions(route, restored).map(({ option }) => option),
        voice === 'opportunist' ? [award] : [],
      )
    }
  }
})
