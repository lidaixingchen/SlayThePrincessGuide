import assert from 'node:assert/strict'
import test from 'node:test'
import { beginScriptWalk, scriptTurns } from '../src/domain/route-session.ts'
import { menuContext, openingContext } from '../src/domain/route-operations.ts'
import { stablePosition } from '../src/domain/map-positions.ts'
import { projectedFacts } from '../src/domain/route-conditions.ts'
import {
  alternateHistories,
  menuPreview,
  localMenus,
  readableActions,
  stagePreview,
} from '../src/domain/route-reading.ts'

test('回到同一菜单时只预览本次袭击后的选项，原存档事实保持不变', () => {
  const position = stablePosition(326)
  const facts = {
    prisonerPosition: 'start',
    prisonerLocked: true,
    blade: true,
    greyEncountered: true,
    prisonerCanSlayAttempt: true,
  }
  const menu = localMenus(position, 4, facts).find((entry) => entry.menu === 'prisoner_1_encounter:8')
  const after = { ...facts, prisonerCanSlayAttempt: false }
  const preview = menuPreview(menu, after)
  assert.ok(preview.context.preview)
  assert.equal(projectedFacts(preview.context).prisonerCanSlayAttempt, false)
  assert.equal(menu.facts.prisonerCanSlayAttempt, true)
  assert.throws(() => beginScriptWalk(preview.context), /steps/)
  const before = readableActions(menu, 4).map((action) => action.option)
  const remaining = readableActions(preview.context, 4).map((action) => action.option)
  assert.ok(before.length > remaining.length)
  assert.ok(remaining.length > 0)
})

test('历史改道抵达镜前，先经过镜前阶段再显示对应菜单，整段仅可预览', () => {
  const position = stablePosition(524)
  const stage = stagePreview(
    position,
    'mirror_start',
    {},
    { ...openingContext().facts, deliveries: 0, currentPrincess: 'damsel' },
  )
  assert.equal(stage.boundary.stop.ref, 'mirror_start')
  assert.deepEqual(
    scriptTurns(stage).map((turn) => turn.result.stop.ref),
    ['mirror_intro_join:78'],
  )
  assert.ok(scriptTurns(stage).every((turn) => turn.result.preview))
  assert.throws(() => beginScriptWalk(stage.context), /steps/)
})

test('经历对照只列出当前菜单和其后操作实际读取、且剧透范围允许的章节', () => {
  const context = menuContext('beast_1_encounter:859', {
    wildEncountered: false,
    greyEncountered: true,
    stairsGuarded: false,
  })
  assert.deepEqual(alternateHistories(context, 4), ['wildEncountered'])
  assert.deepEqual(alternateHistories(context, 2), [])
  const fresh = openingContext()
  assert.ok(
    alternateHistories(fresh, 4).length <
      Object.keys(fresh.facts).filter((key) => key.endsWith('Encountered')).length,
  )
})

test('预览中交付的精确值和下界互斥，回看保留原始记录', () => {
  const menu = { ...openingContext(), facts: { deliveryMinimum: 2 } }
  assert.deepEqual(projectedFacts(menuPreview(menu, { deliveries: 3 }).context), { deliveries: 3 })
  assert.deepEqual(menu.facts, { deliveryMinimum: 2 })
  const exact = { ...menu, facts: { deliveries: 1 } }
  assert.deepEqual(projectedFacts(menuPreview(exact, { deliveryMinimum: 3 }).context), {
    deliveryMinimum: 3,
  })
  assert.deepEqual(exact.facts, { deliveries: 1 })
})
