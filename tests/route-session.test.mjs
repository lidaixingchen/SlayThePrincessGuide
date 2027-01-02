import assert from 'node:assert/strict'
import test from 'node:test'
import graph from '../src/data/route-stops.json' with { type: 'json' }
import histories from '../tools/route-histories.json' with { type: 'json' }
import { menuOperations } from '../src/domain/route-bindings.ts'
import { availableActions, menuContext } from '../src/domain/route-operations.ts'
import { localMenus } from '../src/domain/route-reading.ts'
import { projectState, runMapConditions } from '../src/domain/planner.ts'
import {
  scriptWalkKey,
  beginScriptWalk,
  beginOpening,
  restoreScriptWalk,
  confirmScriptTurn,
  scriptTurns,
  previewTurn,
  rewindScriptWalk,
} from '../src/domain/route-session.ts'
import { parseWalkNotes } from '../src/domain/walk-progress.ts'
import { validateBackupWalk } from '../src/domain/walk-backup.ts'
import { routeValueLabel } from '../src/i18n/route-choices.ts'

test('每个菜单停点包含可供继续的真实操作', () => {
  for (const { stop } of Object.values(graph.nodes)) {
    if (stop?.kind === 'menu') assert.ok(menuOperations(stop.ref).length, stop.ref)
  }
})

test('地图公开的每个本地菜单都能以已知周目事实建立并恢复起点', async () => {
  const positions = new Set()
  for (const { stop } of Object.values(graph.nodes)) {
    if (stop?.kind !== 'menu') continue
    for (const action of menuOperations(stop.ref)) positions.add(action.from)
  }
  assert.ok(positions.size > 0)
  const facts = runMapConditions(projectState({ current_princess: 'wild', wild_source: 'witch' }))
  for (const position of positions) {
    for (const context of localMenus(position, 4, facts)) {
      const note = beginScriptWalk(context)
      const restored = await restore(note)
      assert.deepEqual(restored, note, position)
      assert.equal(restoreScriptWalk(restored).context.menu, context.menu)
    }
  }
})

test('平台和朗读设置只参与情景预览，建立手记时识别外部条件', () => {
  for (const external of [{ platform: 'console' }, { selfVoicing: false }, { selfVoicing: true }]) {
    const context = menuContext('quiet_1:583', external)
    assert.ok(availableActions(context).length > 0)
    assert.throws(() => beginScriptWalk(context), /steps/)
  }
})

test('静谧会面中平台假设和排除条件使用相同的双语值', () => {
  const context = menuContext('quiet_1:583', {})
  assert.equal(context?.menu, 'quiet_1:581')
  const results = scriptTurns({ context })
    .filter(({ action }) => action?.option === 'quiet_1:583')
    .map(({ result }) => result)
  const assumption = results.find(({ assumptions }) => assumptions.platform !== undefined)?.assumptions
    .platform
  const exclusion = results
    .flatMap(({ constraints }) => constraints)
    .find(({ name, exclude }) => name === 'platform' && exclude)
  assert.equal(assumption, 'console')
  assert.equal(exclusion?.value, assumption)
  assert.deepEqual(routeValueLabel('platform', assumption), ['游戏主机', 'Console'])
  assert.deepEqual(routeValueLabel(exclusion.name, exclusion.value), ['游戏主机', 'Console'])
})

test('囚徒距离的各个脚本值都有双语说明', () => {
  const distanceLabels = {
    start: ['保持距离', 'Keep your distance'],
    close: ['靠近', 'Close'],
    tooclose: ['靠得太近', 'Too close'],
    attack: ['近身攻击', 'Close enough to attack'],
  }
  const values = new Set()
  for (const { effects, when } of Object.values(graph.nodes)) {
    if (when?.name === 'prisonerPosition') values.add(when.value)
    for (const effect of effects ?? []) {
      if (effect.name === 'prisonerPosition') values.add(effect.set ?? effect.initial)
    }
  }
  assert.deepEqual(values, new Set(Object.keys(distanceLabels)))
  for (const value of values)
    assert.deepEqual(routeValueLabel('prisonerPosition', value), distanceLabels[value])
})

test('跟随起点保留已知事实，拒绝预览条件、错误类型和互相冲突的计数', async () => {
  const facts = { blade: true, deliveryMinimum: 1 }
  const start = menuContext('spectre_encounter:1910', facts)
  const note = beginScriptWalk(start)
  const { context } = restoreScriptWalk(await restore(note))
  assert.equal(context.menu, start.menu)
  assert.equal(context.position, start.position)
  assert.equal(context.origin, start.origin)
  assert.deepEqual(context.facts, facts)
  for (const change of [
    { assumptions: { wildEncountered: true } },
    { preview: true },
    { facts: { deliveries: 1, deliveryMinimum: 1 } },
    { facts: { deliveries: -1 } },
    { facts: { blade: 'armed' } },
    { facts: { wildEncountered: 'false' } },
    { facts: { imaginaryKey: true } },
  ]) {
    const bad = structuredClone(note)
    Object.assign(bad.start.at, change)
    await assert.rejects(restore(bad), /steps/)
  }
  await assert.rejects(restore({ ...note, start: { ...note.start, facts: { blade: false } } }), /steps/)
})

test('脚本跟随按第一处错误标出需要核对的操作', async () => {
  const note = play(
    play(
      beginScriptWalk(
        menuContext('spectre_encounter:1910', {
          blade: true,
          spectreParanoidOverride: true,
          traitCold: true,
          wraithWoodsWhyHelpExplore: false,
        }),
      ),
      'spectre_encounter:1910',
    ),
    'spectre_encounter:1821',
  )
  for (const change of [
    { occurrence: 0 },
    { before: { preview: true } },
    {
      transition: { ...note.history[1].transition, assumptions: { traitCheated: false } },
    },
  ]) {
    const bad = structuredClone(note)
    Object.assign(bad.history[1], change)
    await assert.rejects(restore(bad), { message: 'steps', cause: 1 })
  }
})

function play(note, option) {
  const frame = restoreScriptWalk(note)
  const turn = scriptTurns(frame).find((item) => item.action?.option === option)
  assert.ok(turn, frame.context.menu + ' → ' + option)
  const next = confirmScriptTurn(note, turn)
  assert.notEqual(next, note, option)
  assert.equal(confirmScriptTurn(next, turn), next)
  return next
}

async function restore(note) {
  const copy = parseWalkNotes(JSON.parse(JSON.stringify({ [scriptWalkKey]: note })))
  return validateBackupWalk(scriptWalkKey, copy[scriptWalkKey])
}

test('幽灵从同一菜单开始，回退重选、刷新和备份都按操作标识恢复', async () => {
  const context = menuContext('spectre_encounter:1910', {
    blade: true,
    spectreParanoidOverride: true,
    traitCold: true,
    wraithWoodsWhyHelpExplore: false,
  })
  const start = beginScriptWalk(context)
  const ready = play(start, 'spectre_encounter:1910')
  const first = play(ready, 'spectre_encounter:1776')
  const original = await restore(first)
  const previous = rewindScriptWalk(original)
  assert.deepEqual(previous, ready)
  const second = await restore(play(previous, 'spectre_encounter:1821'))
  assert.equal(restoreScriptWalk(original).context.facts.wraithVoice, 'cheated')
  assert.equal(restoreScriptWalk(second).context.facts.wraithVoice, 'paranoid')
  const a = first.history.at(-1).transition
  const b = second.history.at(-1).transition
  assert.equal(a.position, b.position)
  assert.equal(a.destination, b.destination)
  assert.notEqual(a.operationId, b.operationId)
  assert.deepEqual(a.events, ['spectre_9', 'spectre_10', 'ACH_SPECTRE_HEART'])
  assert.deepEqual(a.events, b.events)
  for (const patch of [
    { events: [] },
    { operationId: a.operationId },
    { destination: 'other' },
    { stop: { kind: 'stage', ref: 'start' } },
    { set: { wraithVoice: 'cheated' } },
  ]) {
    const changed = structuredClone(second)
    Object.assign(changed.history.at(-1).transition, patch)
    await assert.rejects(restore(changed), /steps/)
  }
})

test('野兽在未知经历下可预览两种互斥结果，预览与后继均不会进入确认历史', () => {
  const context = menuContext('beast_1_encounter:859', {
    stairsGuarded: false,
    beastWounded: false,
    traitStubborn: false,
  })
  const start = beginScriptWalk(context)
  const frame = restoreScriptWalk(start)
  const turns = scriptTurns(frame).filter((turn) => turn.action?.option === 'beast_1_encounter:859')
  assert.equal(turns.length, 2)
  const escape = turns.find((turn) => turn.result.assumptions.wildEncountered)
  assert.equal(confirmScriptTurn(start, escape), start)
  const next = previewTurn(frame, escape)
  assert.equal(availableActions(next.context)[0].option, 'beast_1_encounter:1095')
  const dodge = scriptTurns(next)[0]
  assert.equal(dodge.result.after.denVoice, 'skeptic')
  assert.equal(confirmScriptTurn(start, dodge), start)
  assert.equal(restoreScriptWalk(start).context.facts.denVoice, undefined)
})

test('从第一章连续跟随到交付和重启，每个阶段等待继续，保留完整交付历史', async () => {
  const example = histories.deliveries.wild.witch
  let note = beginOpening()
  let index = 0
  const stages = []
  while (index < example.choices.length || restoreScriptWalk(note).boundary?.stop.ref !== 'start') {
    const frame = restoreScriptWalk(note)
    if (frame.boundary) {
      stages.push(frame.boundary.stop.ref)
      assert.ok(stages.length <= Object.keys(graph.entries).length)
      note = play(note, undefined)
    } else note = play(note, example.choices[index++])
  }
  assert.ok(stages.includes('mirror_start') && stages.includes('restart_start'))
  const renewed = play(await restore(note), undefined)
  const { context } = restoreScriptWalk(renewed)
  assert.equal(context.menu, 'script:1498')
  assert.equal(context.facts.firstMound, example.vessel)
  assert.equal(context.facts.deliveries, 1)
  assert.equal(context.facts.wildEncountered, true)
  assert.equal(context.facts.blade, false)
  assert.equal(context.facts.canAttemptFlee, true)
  assert.ok(!('wildEncountered' in renewed.start.at.facts))
})
