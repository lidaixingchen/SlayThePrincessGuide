import assert from 'node:assert/strict'
import test from 'node:test'
import { branches, roots } from '../src/domain/catalog.ts'
import { blankRun, projectState, runCount, startRun } from '../src/domain/planner.ts'
import {
  canUndoReturn,
  completeVoidEnding,
  confirmVoidChoice,
  reconcileReturnSave,
  recordReturn,
  repeatVoidChoice,
  returnPhase,
  returnTally,
  rewindReturnSave,
  selectDissolution,
  undoReturn,
} from '../src/domain/return-progress.ts'

const checkpoint = (count, fields = {}) =>
  projectState({ loops_finished: 0, loops_destroyed: count, ...fields })

test('第 4 次手记只记一次，旧存档继续时保留并在存档证据齐全时吸收', () => {
  const earlier = checkpoint(3, { current_princess: 'prisoner', prisoner_encountered: true })
  const noted = recordReturn(earlier, 'prisoner', 'prisoner')
  assert.equal(recordReturn(noted, 'prisoner', 'prisoner'), noted)
  assert.equal(runCount(noted, 'empty'), 4)
  assert.deepEqual(returnTally(noted), { reported: 3, pending: 1 })
  const continued = reconcileReturnSave(noted, earlier)
  assert.equal(continued.status, 'ready')
  assert.equal(runCount(continued.run, 'empty'), 4)
  assert.equal(continued.run.active, undefined)
  assert.equal(canUndoReturn(continued.run), true)
  const later = checkpoint(4, { prisoner_encountered: true })
  const reflected = reconcileReturnSave(continued.run, later)
  assert.equal(reflected.status, 'ready')
  assert.equal(runCount(reflected.run, 'empty'), 4)
  assert.deepEqual(returnTally(reflected.run), { reported: 4, pending: 0 })
  assert.equal(canUndoReturn(reflected.run), false)
  assert.equal(reconcileReturnSave(reflected.run, earlier).status, 'earlier')
  const rewind = rewindReturnSave(earlier)
  assert.equal(runCount(rewind, 'empty'), 3)
  assert.deepEqual(rewind.active, earlier.active)
  assert.equal(runCount(recordReturn(rewind, 'prisoner', 'prisoner'), 'empty'), 4)
})

test('同次数与充分章节证据分别核对，无法验证的增量保留手记', () => {
  const noted = recordReturn(checkpoint(3), 'prisoner', 'prisoner')
  assert.equal(reconcileReturnSave(noted, checkpoint(4)).status, 'unclear')
  assert.equal(
    reconcileReturnSave(noted, checkpoint(4, { prisoner_encountered: false })).status,
    'mismatch',
  )
  assert.equal(
    reconcileReturnSave(noted, checkpoint(4, { current_princess: 'prisoner' })).status,
    'mismatch',
  )
  assert.equal(runCount(noted, 'empty'), 4)
})

test('重开后的存档保留曾进入可空手离开的第三章的证据', () => {
  for (const [origin, key] of [
    ['prisoner', 'cage'],
    ['beast', 'den'],
    ['nightmare', 'clarity'],
  ]) {
    const visited = { [origin + '_encountered']: true, [key + '_encountered']: true }
    const prior = checkpoint(3, { ...visited, current_princess: key })
    const noted = recordReturn(prior, origin, key)
    assert.deepEqual(returnTally(noted), { reported: 3, pending: 1 })
    const saved = checkpoint(4, visited)
    assert.ok(saved.locks.includes(key))
    const applied = reconcileReturnSave(noted, saved)
    assert.equal(applied.status, 'ready')
    assert.deepEqual(returnTally(applied.run), { reported: 4, pending: 0 })
  }
})

test('只初始化相遇标记的章节按入口和空返次数保留待核手记', () => {
  for (const [origin, key] of [
    ['witch', 'thorn'],
    ['adversary', 'needle'],
  ]) {
    const fields = { [origin + '_encountered']: true, [key + '_encountered']: false }
    const noted = recordReturn(checkpoint(0, { ...fields, current_princess: key }), origin, key)
    assert.deepEqual(returnTally(noted), { reported: 0, pending: 1 })
    const later = checkpoint(1, fields)
    assert.equal(reconcileReturnSave(noted, later).status, 'unclear')
    const other = checkpoint(1, { ...fields, [origin + '_encountered']: false })
    assert.equal(reconcileReturnSave(noted, other).status, 'mismatch')
  }
})

test('第一章转向剃刀只接受脚本允许的来路与阶段', () => {
  const pending = checkpoint(0, { current_princess: 'spectre', spectre_encountered: false })
  const spectre = checkpoint(0, { current_princess: 'spectre', spectre_encountered: true })
  const razor = checkpoint(0, { current_princess: 'razor', razor_encountered: true })
  const tower = checkpoint(0, { current_princess: 'tower', tower_encountered: true })
  assert.equal(reconcileReturnSave(pending, razor).status, 'ready')
  assert.equal(reconcileReturnSave(pending, tower).status, 'mismatch')
  assert.equal(reconcileReturnSave(spectre, razor).status, 'mismatch')
  assert.equal(reconcileReturnSave(razor, pending).status, 'mismatch')
})

function chapterSave(origin, key = origin, state = key) {
  return checkpoint(0, {
    current_princess: state,
    [origin + '_encountered']: true,
    [key + '_encountered']: true,
    [key + '_source']: origin,
  })
}

test('进章和确定交付形态都能从同一来路续读，倒读和跨来路须另行确认', () => {
  for (const { id, key, origins, state } of branches) {
    for (const origin of origins) {
      const root = chapterSave(origin)
      const chapter = chapterSave(origin, key)
      const resolved = chapterSave(origin, key, state)
      const branch = id + ' / ' + origin
      assert.equal(resolved.active?.origin, origin, branch)
      assert.equal(resolved.active.key, key, branch)
      for (const [before, after] of [
        [root, chapter],
        [root, resolved],
        [chapter, resolved],
      ]) {
        const next = reconcileReturnSave(before, after)
        assert.equal(next.status, 'ready', branch)
        assert.deepEqual(next.run.active, after.active, branch)
        if (before.active.key !== after.active.key || before.active.state !== after.active.state)
          assert.equal(reconcileReturnSave(after, before).status, 'mismatch', branch)
      }
      for (const other of roots) {
        if (other.key !== origin)
          assert.equal(reconcileReturnSave(chapterSave(other.key), resolved).status, 'mismatch', branch)
      }
    }
  }
})

test('同来路的互斥章节、已定形态与空返手记分别约束后续导入', () => {
  const prisoner = chapterSave('prisoner')
  const cage = chapterSave('prisoner', 'cage')
  const grey = chapterSave('prisoner', 'grey', 'greyprisoner')
  const head = chapterSave('prisoner', 'prisoner', 'prisonerhead')
  const hand = chapterSave('spectre', 'dragon', 'dragonhand')
  const fused = chapterSave('spectre', 'dragon', 'dragonfused')
  assert.equal(reconcileReturnSave(cage, grey).status, 'mismatch')
  assert.equal(reconcileReturnSave(head, cage).status, 'mismatch')
  assert.equal(reconcileReturnSave(hand, fused).status, 'mismatch')
  const pending = checkpoint(0, { current_princess: 'prisoner', prisoner_encountered: false })
  assert.equal(reconcileReturnSave(prisoner, pending).status, 'mismatch')
  const noted = recordReturn(prisoner, 'prisoner', 'prisoner')
  assert.equal(reconcileReturnSave(noted, cage).status, 'mismatch')
  const following = { ...prisoner, returnWalk: { key: 'prisoner', origin: 'prisoner', choices: [] } }
  assert.equal(reconcileReturnSave(following, cage).status, 'mismatch')
})

test('同次数换存档不会将同名共享章的不同来路或阶段合在一起', () => {
  const fromDamsel = checkpoint(3, { current_princess: 'greydamsel', grey_source: 'damsel' })
  const fromPrisoner = checkpoint(3, { current_princess: 'greyprisoner', grey_source: 'prisoner' })
  const following = { ...fromDamsel, returnWalk: { key: 'grey', origin: 'damsel', choices: [] } }
  assert.equal(reconcileReturnSave(following, fromPrisoner).status, 'mismatch')
  assert.equal(reconcileReturnSave({ ...following, active: undefined }, fromPrisoner).status, 'mismatch')
  const noted = recordReturn(fromDamsel, 'damsel', 'grey')
  assert.equal(noted.empty, 4)
  assert.equal(reconcileReturnSave(noted, fromPrisoner).status, 'mismatch')

  const wraith = (explored) =>
    checkpoint(3, {
      current_princess: 'wraith',
      wraith_source: 'spectre',
      wraith_woods_leave_explore: explored,
    })
  assert.equal(reconcileReturnSave(wraith(false), wraith(true)).status, 'mismatch')
  assert.equal(reconcileReturnSave(wraith(false), wraith(false)).status, 'ready')
  assert.equal(
    reconcileReturnSave(recordReturn(wraith(false), 'spectre', 'wraith'), wraith(true)).status,
    'mismatch',
  )
  const chosenWithoutSave = {
    ...checkpoint(3),
    returnWalk: { key: 'wraith', origin: 'spectre', choices: ['wraith_start:313'] },
  }
  assert.equal(reconcileReturnSave(chosenWithoutSave, wraith(true)).status, 'mismatch')
  assert.equal(reconcileReturnSave(chosenWithoutSave, wraith(false)).status, 'ready')
})

test('撤销最新返回恢复共享章占用与活动入口，拦截不写入', () => {
  const before = checkpoint(2, {
    current_princess: 'fury',
    adversary_encountered: true,
    tower_encountered: false,
    fury_encountered: true,
  })
  const noted = recordReturn(before, 'adversary', 'fury')
  assert.deepEqual(noted.away, ['adversary'])
  assert.deepEqual(noted.locks, ['fury'])
  assert.deepEqual(undoReturn(noted), before)
  const blocked = projectState({ loops_finished: 2, loops_destroyed: 3 })
  assert.equal(recordReturn(blocked, 'prisoner', 'prisoner'), blocked)
})

test('次数未知和已知零次分别处理，第六次循环不变更次数且片尾分阶段', () => {
  const unknown = checkpoint(undefined)
  const evidence = recordReturn(unknown, 'prisoner', 'prisoner')
  assert.equal(runCount(blankRun(), 'empty'), null)
  assert.equal(runCount(startRun(), 'empty'), 0)
  assert.equal(runCount(evidence, 'empty'), null)
  assert.deepEqual(returnTally(evidence), { reported: null, pending: 1 })

  let run = startRun()
  for (const chapter of ['prisoner', 'damsel', 'tower', 'beast', 'witch', 'adversary'])
    run = recordReturn(run, chapter, chapter)
  assert.equal(runCount(run, 'empty'), 6)
  assert.equal(returnPhase(run), 'awaitingChoice')
  assert.equal(confirmVoidChoice(run), run)
  run = repeatVoidChoice(repeatVoidChoice(run))
  assert.equal(runCount(run, 'empty'), 6)
  assert.equal(run.returnHistory.repeats, 2)
  assert.equal(recordReturn(run, 'adversary', 'adversary'), run)
  assert.equal(returnPhase(checkpoint(6)), 'unknown')
  assert.equal(returnPhase(confirmVoidChoice(checkpoint(6))), 'awaitingChoice')
  assert.equal(returnPhase(checkpoint(6, { final_ending: 'oblivion' })), 'dissolved')
  assert.equal(completeVoidEnding(run), run)
  run = selectDissolution(run)
  assert.equal(returnPhase(run), 'dissolved')
  assert.equal(canUndoReturn(run), false)
  assert.equal(returnPhase(completeVoidEnding(run)), 'completed')
})
