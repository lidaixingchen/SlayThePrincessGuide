import assert from 'node:assert/strict'
import test from 'node:test'
import {
  beginReturnWalk,
  chooseReturnOption,
  isReturnGoal,
  returnCandidates,
  returnPrompt,
  returnRewards,
  undoReturnOption,
} from '../src/domain/return-guide.ts'
import { blankProgress } from '../src/domain/catalog.ts'
import { exportNotes, readFileData } from '../src/domain/import.ts'
import { projectState, startRun } from '../src/domain/planner.ts'

const FULL = 4
const pick = (run, key, origin = key) =>
  returnCandidates(run, FULL).find((route) => route.key === key && route.origin === origin)
const choices = (run) => returnPrompt(run).options.map(({ id }) => id)

test('七项目标共用六次结果，章节与来路遵循剧透范围', () => {
  const rewards = returnRewards.flat()
  assert.equal(rewards.length, 7)
  assert.ok(rewards.every(isReturnGoal))
  assert.equal(isReturnGoal('ACH_HAPPY_GAMES'), false)
  assert.deepEqual(returnCandidates(startRun(), 1), [])
  assert.equal(pick(startRun(), 'fury', 'tower').availability.state, 'open')
  assert.equal(pick(startRun(), 'fury', 'adversary').availability.state, 'open')
})

test('普通第二章的离开顺序和首次回应在刷新后保留', () => {
  const initial = startRun()
  let run = beginReturnWalk(initial, pick(initial, 'prisoner'))
  for (const option of ['prisoner_1_start:244', 'script:1745', 'script:1840']) {
    assert.deepEqual(choices(run), [option])
    assert.equal(chooseReturnOption(run, 'caught:154'), run)
    run = JSON.parse(JSON.stringify(chooseReturnOption(run, option)))
    assert.equal(run.empty, 0)
  }
  assert.deepEqual(choices(run), ['caught:154', 'caught:163'])
  assert.deepEqual(choices(undoReturnOption(run)), ['script:1840'])
  for (const option of choices(run)) {
    const confirmed = chooseReturnOption(run, option)
    assert.equal(returnPrompt(confirmed).canConfirm, true)
    assert.equal(confirmed.returnWalk.choices.at(-1), option)
  }
  assert.equal(returnPrompt(run).canConfirm, false)
})

test('陌生人要求一次交付，第二次交付后停止提供可跟随入口', () => {
  const initial = startRun()
  assert.equal(pick(initial, 'stranger').availability.reason, 'strangerFirst')
  const delivered = { ...initial, unresolvedSlots: 1 }
  const stranger = pick(delivered, 'stranger')
  let run = beginReturnWalk(delivered, stranger)
  assert.deepEqual(choices(run), ['stranger_1_start:152'])
  run = chooseReturnOption(run, 'stranger_1_start:152')
  assert.equal(returnPrompt(run).canConfirm, true)
  const blocked = { ...delivered, unresolvedSlots: 2 }
  assert.equal(pick(blocked, 'prisoner').availability.reason, 'returnLimit')
  assert.equal(beginReturnWalk(blocked, pick(blocked, 'prisoner')), blocked)
})

test('亡灵同时核对来路和已经探究的问法，澄明时分保留等待次序', () => {
  const initial = { ...startRun(), empty: 3 }
  let run = beginReturnWalk(initial, pick(initial, 'wraith', 'spectre'))
  assert.deepEqual(choices(run), ['wraith_start:269', 'wraith_start:313', 'wraith_start:310'])
  run = chooseReturnOption(run, 'wraith_start:269')
  assert.deepEqual(choices(run), ['wraith_start:310'])
  assert.equal(returnPrompt(chooseReturnOption(run, 'wraith_start:310')).canConfirm, true)
  let clarity = beginReturnWalk(initial, pick(initial, 'clarity', 'nightmare'))
  assert.deepEqual(choices(clarity), ['nightmare_2_start:246'])
  assert.equal(chooseReturnOption(clarity, 'nightmare_2_start:290'), clarity)
  clarity = chooseReturnOption(clarity, 'nightmare_2_start:246')
  const resumed = JSON.parse(JSON.stringify(clarity))
  assert.deepEqual(choices(resumed), ['nightmare_2_start:290'])
  assert.equal(returnPrompt(chooseReturnOption(resumed, 'nightmare_2_start:290')).canConfirm, true)
})

test('灰公主开场两种形态标志对应来路，林中仍可离开', () => {
  for (const origin of ['damsel', 'prisoner']) {
    const saved = projectState({ loops_destroyed: 3, current_princess: `grey${origin}` })
    assert.equal(saved.active.origin, origin)
    const route = pick(saved, 'grey', origin)
    assert.equal(route.availability.state, 'open')
    assert.deepEqual(choices(beginReturnWalk(saved, route)), ['grey_start:324'])
  }
})

test('存档已确认的第二道菜单和亡灵探究状态在攻略备份往返后生效', async () => {
  const cases = [
    [
      'wraith',
      'spectre',
      { wraith_source: 'spectre', wraith_woods_leave_explore: true },
      ['wraith_start:310'],
    ],
    [
      'wraith',
      'spectre',
      { wraith_source: 'spectre', wraith_woods_leave_explore: false },
      ['wraith_start:269', 'wraith_start:313'],
    ],
    ['clarity', 'nightmare', { nightmare_2_wait_attempt: true }, ['nightmare_2_start:290']],
  ]
  for (const [key, origin, fields, expected] of cases) {
    const run = projectState({ loops_destroyed: 3, current_princess: key, ...fields })
    const backup = exportNotes(blankProgress(), run, {})
    const restored = (await readFileData(new TextEncoder().encode(backup))).run
    assert.deepEqual(restored.active, run.active)
    const candidate = pick(restored, key, origin)
    assert.deepEqual(choices(beginReturnWalk(restored, candidate)), expected)
  }
})

test('次数未知只记录已核对的路线，不推断次序', () => {
  const initial = { ...startRun(), source: 'imported', empty: null }
  const route = pick(initial, 'needle', 'adversary')
  assert.equal(route.availability.state, 'unknown')
  const run = chooseReturnOption(beginReturnWalk(initial, route), 'adversary_2_start:187')
  assert.equal(returnPrompt(run).canConfirm, true)
  assert.deepEqual(choices(run), ['caught:154', 'caught:163'])
  assert.equal(run.empty, null)
})
