import assert from 'node:assert/strict'
import test from 'node:test'
import {
  beginReturnWalk,
  chooseReturnOption,
  isReturnGoal,
  reportBlockedReturn,
  returnCandidates,
  returnChoicesMatchActive,
  returnPrompt,
  undoReturnOption,
} from '../src/domain/return-guide.ts'
import { returnRewards } from '../src/domain/return-rewards.ts'
import { blankProgress } from '../src/domain/catalog.ts'
import { targetRunCondition } from '../src/domain/collection.ts'
import { exportNotes, readFileData } from '../src/domain/import.ts'
import {
  canUse,
  deliveryKnowledge,
  encountered,
  projectState,
  RETURN_LIMIT,
  startRun,
} from '../src/domain/planner.ts'
import { leaveDisposition, leaveSites } from '../src/domain/leave.ts'
import { recordReturn, undoReturn } from '../src/domain/return-progress.ts'

const FULL = 4
const pick = (run, key, origin = key) =>
  returnCandidates(run, FULL).find((route) => route.key === key && route.origin === origin)
const choices = (run) => returnPrompt(run).options.map(({ id }) => id)

test('七项目标共用六次结果，章节与来路遵循剧透范围', () => {
  const milestones = [
    ['ACH_VOID1'],
    ['ACH_VOID2'],
    ['ACH_VOID3'],
    ['ACH_VOID4'],
    ['ACH_VOID5'],
    ['ztlq_9', 'ACH_END_VOID'],
  ]
  assert.deepEqual(returnRewards, milestones)
  for (const [index, ids] of milestones.entries()) {
    for (const id of ids) {
      const goal = { kind: id.startsWith('ACH_') ? 'achievement' : 'memory', id }
      const condition = (empty) => targetRunCondition({ ...startRun(), empty }, goal)
      assert.equal(condition(index).required, index + 1, id)
      assert.equal(condition(index).state, 'conflict', id)
      assert.equal(condition(index + 1).state, 'met', id)
    }
  }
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

test('陌生人在零次交付时没有离开选项，一次时可空返，两次时回到树林菜单', () => {
  const initial = startRun()
  assert.equal(pick(initial, 'stranger').availability.reason, 'strangerFirst')
  const delivered = { ...initial, unresolvedSlots: 1 }
  const stranger = pick(delivered, 'stranger')
  let run = beginReturnWalk(delivered, stranger)
  assert.deepEqual(choices(run), ['stranger_1_start:152'])
  run = chooseReturnOption(run, 'stranger_1_start:152')
  assert.equal(returnPrompt(run).canConfirm, true)
  const blocked = { ...delivered, unresolvedSlots: RETURN_LIMIT }
  assert.equal(canUse(blocked, 'stranger', 'stranger', true), 'returnLimit')
  run = beginReturnWalk(blocked, pick(blocked, 'stranger'))
  assert.deepEqual(choices(run), ['stranger_1_start:152'])
  run = chooseReturnOption(run, 'stranger_1_start:152')
  assert.equal(returnPrompt(run).menu, 'stranger_1_start:42')
  assert.equal(returnPrompt(run).result, 'blocked')
  assert.deepEqual(choices(run), [])
  assert.equal(recordReturn(run, 'stranger', 'stranger'), run)
  assert.equal(run.empty, 0)
})

test('亡灵同时核对来路和已经探究的问法，澄明时分保留等待次序', () => {
  const initial = { ...startRun(), empty: 3 }
  let run = beginReturnWalk(initial, pick(initial, 'wraith', 'spectre'))
  assert.deepEqual(choices(run), ['wraith_start:269', 'wraith_start:313'])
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

test('澄明时分按存档的等待状态提示下一步并检查手记顺序', () => {
  const wait = 'nightmare_2_start:246'
  const leave = 'nightmare_2_start:290'
  for (const [waited, expected] of [
    [undefined, [wait, leave]],
    [false, [wait]],
    [true, [leave]],
  ]) {
    const run = projectState({ current_princess: 'clarity', nightmare_2_wait_attempt: waited })
    const route = pick(run, 'clarity', 'nightmare')
    const started = beginReturnWalk(run, route)
    assert.equal(run.active.clarityWaited, waited)
    assert.deepEqual(choices(started), expected)
    const matches = (choices) => returnChoicesMatchActive({ ...started.returnWalk, choices }, run.active)
    assert.equal(matches([]), true)
    assert.equal(matches([leave]), waited !== false)
    assert.equal(matches([wait, leave]), true)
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

test('所有林中离开场景区分可见性、成功、拦截、已拦截和未知事实', () => {
  assert.equal(leaveSites.length, 18)
  assert.equal(leaveSites.flatMap(({ leave }) => leave).length, 19)
  for (const site of leaveSites) {
    for (const [index, id] of site.leave.entries()) {
      const facts = { canAttemptFlee: true, wraithExplored: index === 0 }
      const min = site.minimumVessels ?? 0
      assert.deepEqual(leaveDisposition(id, { ...facts, deliveries: min }), {
        visibility: 'visible',
        result: 'emptyReturn',
        menu: site.blockedMenu ?? site.menu,
        success: site.success,
      })
      assert.equal(leaveDisposition(id, { ...facts, deliveries: RETURN_LIMIT }).visibility, 'visible')
      assert.equal(leaveDisposition(id, { ...facts, deliveryMinimum: RETURN_LIMIT }).result, 'blocked')
      assert.equal(
        leaveDisposition(id, { ...facts, deliveries: min, canAttemptFlee: false }).visibility,
        'hidden',
      )
      assert.equal(leaveDisposition(id, {}).visibility, 'unknown')
      assert.equal(leaveDisposition(id, { ...facts, deliveryMinimum: min }).result, 'unknown')
      if (site.explore)
        assert.equal(
          leaveDisposition(id, { ...facts, wraithExplored: !facts.wraithExplored }).visibility,
          'hidden',
        )
      for (const source of site.origins) {
        const origin = source || site.chapter
        let run = { ...startRun(), unresolvedSlots: RETURN_LIMIT }
        run = beginReturnWalk(run, pick(run, site.chapter, origin))
        for (const prepare of site.prepare ?? []) run = chooseReturnOption(run, prepare)
        if (site.explore && index === 0) run = chooseReturnOption(run, site.explore)
        assert.ok(choices(run).includes(id))
        const blocked = chooseReturnOption(run, id)
        assert.equal(returnPrompt(blocked).menu, site.blockedMenu ?? site.menu)
        assert.equal(returnPrompt(blocked).canConfirm, false)
        assert.deepEqual(choices(blocked), [])
        assert.equal(blocked.canAttemptFlee, false)
        assert.equal(blocked.active.key, site.chapter)
        assert.equal(chooseReturnOption(blocked, id), blocked)
        assert.equal(recordReturn(blocked, origin, site.chapter), blocked)
      }
    }
  }
})

test('第一章确定走向后，空返被拦截或撤销时按实际进章情况恢复相遇状态', () => {
  const fields = { current_princess: 'razor', razor_encountered: false, mound_can_attempt_flee: true }
  const selected = projectState({ ...fields, loops_finished: 0, loops_destroyed: 0 })
  const noted = recordReturn(selected, 'razor', 'razor')
  assert.equal(encountered(noted, 'razor'), true)
  assert.equal(encountered(undoReturn(noted), 'razor'), false)
  const later = projectState({ ...fields, loops_finished: RETURN_LIMIT })
  const route = pick(later, 'razor')
  const blocked = chooseReturnOption(beginReturnWalk(later, route), route.site.leave[0])
  assert.equal(blocked.canAttemptFlee, false)
  assert.equal(encountered(blocked, 'razor'), true)
})

test('已知至少交付一次的陌生人可以尝试，结果须根据游戏画面确认', () => {
  const start = projectState({ first_mound: 'wildnerves', mound_can_attempt_flee: true })
  const route = pick(start, 'stranger')
  const walking = beginReturnWalk(start, route)
  assert.equal(returnPrompt(walking).options[0].visibility, 'visible')
  assert.equal(recordReturn(walking, 'stranger', 'stranger'), walking)
  const attempted = chooseReturnOption(walking, route.site.leave[0])
  assert.equal(returnPrompt(attempted).result, 'unknown')
  assert.equal(returnPrompt(attempted).canReportBlocked, true)
  const stopped = reportBlockedReturn(attempted)
  assert.equal(returnPrompt(stopped).menu, route.site.menu)
  assert.equal(recordReturn(stopped, 'stranger', 'stranger'), stopped)
  assert.equal(recordReturn(attempted, 'stranger', 'stranger').away.at(-1), 'stranger')
})

test('陌生人实际空手返回可确认唯一可能的交付次数，撤销后恢复未知', () => {
  const start = projectState({ mound_can_attempt_flee: true })
  const route = pick(start, 'stranger')
  const walking = beginReturnWalk(start, route)
  assert.equal(returnPrompt(walking).options[0].visibility, 'unknown')
  const attempted = chooseReturnOption(walking, route.site.leave[0])
  assert.deepEqual(deliveryKnowledge(attempted), {})
  const recorded = recordReturn(attempted, 'stranger', 'stranger')
  assert.deepEqual(deliveryKnowledge(recorded), { deliveries: 1 })
  assert.deepEqual(recorded.slots, [])
  assert.deepEqual(undoReturn(recorded), attempted)
})
