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
import { readWalkProgress, startWalkAt, parseWalkNotes } from '../src/domain/walk-progress.ts'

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

function choose(route, note, option) {
  const result = confirmWalkAction(route, note, action(route, note, option))
  assert.ok(result && result !== note)
  return result
}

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
  const gameRoute = createWalkRoute(game, gameSteps, () => lookup)
  const memoryRoute = createWalkRoute(memory, memorySteps, () => lookup)
  for (const [hospitality, followup] of [
    ['880', '1038'],
    ['854', '1225'],
  ]) {
    let note = startWalkAt(undefined, gameSteps, gameSteps.length - 1)
    for (const line of ['181', '251', '387', '787', hospitality]) {
      note = choose(gameRoute, note, 'happily_ever_after:' + line)
    }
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
  const route = createWalkRoute(context, steps, () => lookup)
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

test('从实际出现的未款待火炬选项进入晚餐，同一句在款待后直接开始棋局', () => {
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
  const atDinner = choose(route, atTorch, torch)
  assert.deepEqual(
    currentWalkActions(route, atDinner).map(({ option }) => option),
    ['happily_ever_after:854', 'happily_ever_after:880'],
  )
  const refused = choose(route, atDinner, 'happily_ever_after:854')
  assert.ok(!currentWalkActions(route, refused).some(({ option }) => option === torch))
  const afterDinner = startWalkAt(undefined, steps, steps.length - 1, {
    ...anchor,
    conditions: { ...anchor.conditions, hospitality: 'refused' },
  })
  assert.deepEqual(
    currentWalkActions(route, choose(route, afterDinner, torch)).map(({ option }) => option),
    ['event:ACH_HAPPY_GAMES'],
  )
})

test('从款待或已开局接续时，声音未知先核对，已知怀疑时不会给出获胜操作', () => {
  const context = { key: 'happy', origin: 'damsel', track: { kind: 'achievement', id: 'ACH_HAPPY_GAMES' } }
  const steps = sharedSteps({
    ...context,
    target: achievements.get(context.track.id),
    targetId: context.track.id,
  })
  const route = createWalkRoute(context, steps, () => lookup)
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
      assert.deepEqual(
        currentWalkActions(route, recorded).map(({ option }) => option),
        voice === 'opportunist' ? [award] : [],
      )
      assert.deepEqual(
        currentWalkActions(route, parseWalkNotes({ saved: recorded }).saved),
        currentWalkActions(route, recorded),
      )
    }
  }
})
