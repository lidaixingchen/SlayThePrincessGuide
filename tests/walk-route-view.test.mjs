import test from 'node:test'
import assert from 'node:assert/strict'
import { START, detailSteps, variants } from '../src/domain/catalog.ts'
import { mapRoute } from '../src/domain/navigation.ts'
import { createWalkRoute, currentWalkActions, confirmWalkAction } from '../src/domain/walk-actions.ts'
import { routeStepPoint, sharedRoute, sharedSteps } from '../src/domain/sharing.ts'
import { availableActions } from '../src/domain/route-operations.ts'
import { walkReportTargets } from '../tools/walk-report.mjs'
import {
  parseWalkNotes,
  previousWalkNote,
  startWalkAt,
  walkContextKey,
} from '../src/domain/walk-progress.ts'
import { beginScriptWalk, restoreScriptWalk, scriptTurns } from '../src/domain/route-session.ts'
import { validateBackupWalk } from '../src/domain/walk-backup.ts'
import { indexChoices } from '../src/domain/choices.ts'
import choices from '../src/data/choices.json' with { type: 'json' }
import {
  walkArrival,
  walkChoiceExits,
  routeStepEvents,
  verifiedWalkEvents,
  walkMenus,
} from '../src/domain/walk-route-view.ts'
import { pointOperations, confirmedMapRoute } from '../src/domain/walk-map.ts'

const context = { key: START, origin: '', track: null }
const steps = detailSteps(START)
const lookup = indexChoices(choices)
const following = createWalkRoute(context, steps, () => lookup)
test('周目里未知的相遇条件在跨窗读写前后保留同一接续菜单', () => {
  const route = createWalkRoute(context, steps, () => lookup, { strangerEncountered: undefined })
  const next = confirmWalkAction(route, undefined, currentWalkActions(route)[0])
  const menus = (note) => walkMenus(route, note, currentWalkActions(route, note), 4)
  const opened = menus(next)
  assert.equal(opened[0].menu, 'script:2071')
  assert.deepEqual(opened, menus(JSON.parse(JSON.stringify(next))))
})

const plan = mapRoute(START)
const table = steps[1]
const point = routeStepPoint(START, '', '', table, 1)
const visit = confirmWalkAction(following, undefined, currentWalkActions(following)[0])
const actions = currentWalkActions(following, visit)

test('从终局镜前的多结果步骤接续到真实菜单，各个结果仍需自行选择', () => {
  const route = createWalkRoute(
    { key: 'zfinale', origin: '', track: null },
    detailSteps('zfinale'),
    () => lookup,
  )
  const index = route.steps.findIndex(({ id }) => id === 'zfinale-speak-at-final-mirror')
  const note = startWalkAt(undefined, route.steps, index)
  const actions = currentWalkActions(route, note)
  const option = actions.find(({ option }) => option === 'mirror:395')
  assert.ok(option?.outcomes?.length > 1)
  const menus = walkMenus(route, note, actions, 4)
  assert.deepEqual(
    menus.map(({ menu }) => menu),
    ['mirror:212'],
  )
  const script = beginScriptWalk(menus[0])
  const turns = scriptTurns(restoreScriptWalk(script)).filter(
    ({ action }) => action?.option === option.option,
  )
  assert.ok(turns.length > 1)
  assert.deepEqual(script.history, [])
})

test('章节与收集走法中的多结果步骤均可从指定步骤接到真实操作', () => {
  const routes = Object.entries(variants).flatMap(([key, entries]) =>
    entries.map(({ origin }) => ({ key, origin, track: null, steps: detailSteps(key, origin) })),
  )
  for (const { key, origin, kind, id, action, category } of walkReportTargets()) {
    if (category !== 'ordinary') continue
    const reader = sharedRoute({ kind, id, origin, action })
    assert.ok(reader, [key, origin, id, action].join(' · '))
    routes.push({ key, origin, track: { kind, id, action }, steps: sharedSteps(reader) })
  }
  for (const { key, origin, track, steps } of routes) {
    const route = createWalkRoute({ key, origin, track }, steps, () => lookup)
    for (const [index, { id }] of steps.entries()) {
      const note = startWalkAt(undefined, steps, index)
      const choices = currentWalkActions(route, note)
      const multiple = choices.flatMap(({ outcomes }) => outcomes ?? [])
      if (!multiple.length) continue
      const menus = walkMenus(route, note, choices, 4)
      for (const { transition } of multiple) {
        if (!transition?.operationId) continue
        const entry = menus.find(({ menu }) => menu === transition.menu)
        const where = [key, origin, track?.id, track?.action, id, transition.menu].join(' · ')
        assert.ok(entry, where)
        const { context } = restoreScriptWalk(beginScriptWalk(entry))
        assert.ok(
          availableActions(context).some(({ operationId }) => operationId === transition.operationId),
          where,
        )
      }
    }
  }
})

test('陌生人观察到继续远离小屋，接续预览保留来路，重载与撤销重放原记录', async () => {
  const route = createWalkRoute(
    { key: 'stranger', origin: '', track: null },
    detailSteps('stranger'),
    () => lookup,
  )
  const index = route.steps.findIndex(({ id }) => id === 'stranger-walk-away')
  let note = startWalkAt(undefined, route.steps, index)
  for (const option of ['script:1628', 'script:1745']) {
    note = confirmWalkAction(
      route,
      note,
      currentWalkActions(route, note).find((action) => action.option === option),
    )
  }
  const before = note
  const turnBack = currentWalkActions(route, before).find(({ option }) => option === 'script:1840')
  const direct = confirmWalkAction(route, before, turnBack)
  const choices = turnBack.outcomes
  const observed = choices.find(({ observed }) => observed === 'script:1845')
  assert.ok(choices.some(({ observed }) => observed === 'caught_start'))
  note = confirmWalkAction(route, before, observed)

  const key = walkContextKey(route.context)
  const restored = await validateBackupWalk(
    key,
    parseWalkNotes(JSON.parse(JSON.stringify({ [key]: note })))[key],
    async () => lookup,
  )
  for (const entry of [note, restored, direct, structuredClone(direct)]) {
    const [menu] = walkMenus(route, entry, currentWalkActions(route, entry), 4)
    assert.equal(menu.menu, 'script:1845')
    const turns = scriptTurns({ context: menu }).filter(({ action }) => action?.option === 'script:1862')
    assert.deepEqual(
      turns.map(({ result }) => result.stop.ref),
      ['script:1928'],
    )
    assert.throws(() => beginScriptWalk(menu), /steps/)
    const onward = currentWalkActions(route, entry).find(({ option }) => option === 'script:1862')
    assert.notEqual(confirmWalkAction(route, entry, onward), entry)
  }
  const undone = previousWalkNote(restored)
  assert.deepEqual(undone, before)
  assert.deepEqual(
    currentWalkActions(route, undone).find(({ option }) => option === 'script:1840').outcomes,
    choices,
  )
})

test('攻略接续先展示上一操作后的真实菜单，保留起点已确认事实', () => {
  const [crossing] = walkMenus(following, visit, actions, 4)
  assert.equal(crossing.menu, visit.history.at(-1).transition.stop.ref)
  assert.equal(crossing.menu, 'script:2071')
  const blade = actions.find((item) => item.option === 'script:2125')
  const armed = confirmWalkAction(following, visit, blade)
  const [room] = walkMenus(following, armed, currentWalkActions(following, armed), 4)
  assert.equal(room.facts.blade, true)
  assert.equal(room.menu, 'script:2122')
  assert.ok(verifiedWalkEvents(visit.history).has('zch1_2'))
})

test('林间小路的分支包含沿途触发的记忆，只提示当前选项对应的操作与去向', () => {
  const choices = currentWalkActions(following)
  const step = steps[0].id
  const point = plan.steps.find((item) => item.id === step).point
  const exits = walkChoiceExits({ plan, step, point, actions: choices, level: 4 })
  const input = { context, point, mode: 'full', preview: false, level: 4 }
  const present = routeStepEvents(input)
  assert.deepEqual(
    present.map(({ entry, timing }) => [entry.item.id, timing]),
    [['zch1_1', 'check']],
  )
  for (const [choice, action, next] of [
    ['script:1625', 'opening-walk-to-cabin', 'zch1_3'],
    ['script:1628', 'opening-keep-walking-away', 'zch1_14'],
  ]) {
    const exit = exits.get(choices.find(({ option }) => option === choice))
    const entries = routeStepEvents({ ...input, exit })
    const upcoming = entries.filter(({ timing }) => timing === 'next')
    assert.deepEqual(
      upcoming.map(({ entry }) => entry.item.id),
      ['zch1_2', next],
    )
    assert.equal(upcoming[0].entry.event.action.id, action)
    assert.deepEqual(
      entries.filter(({ timing }) => timing === 'check'),
      present,
    )
    assert.deepEqual(routeStepEvents({ ...input, mode: 'first', exit }), [])
    assert.equal(
      routeStepEvents({ ...input, preview: true, exit }).some(({ timing }) => timing === 'next'),
      false,
    )
  }
})

test('桌边的收集预览区分拿刀和空手，拿刀后下楼沿已选的持刀路线', () => {
  const input = { plan, step: table.id, point, actions, level: 4 }
  const exits = walkChoiceExits(input)
  const blade = actions.find(({ option }) => option === 'script:2125')
  const descend = actions.find(({ option }) => option === 'script:2139')
  const armed = confirmWalkAction(following, visit, blade)
  const remaining = currentWalkActions(following, armed)
  const holding = walkChoiceExits({ ...input, actions: remaining })
  assert.notEqual(exits.get(blade).option, exits.get(descend).option)
  assert.equal(holding.get(remaining[0]).option, exits.get(blade).option)
  assert.equal(armed.cursor, table.id)
  for (const exit of exits.values()) {
    const rows = routeStepEvents({ point, context, level: 4, mode: 'full', preview: false, exit })
    const branch = rows.filter(({ timing }) => timing === 'next')
    assert.deepEqual(
      branch.map(({ entry }) => entry.item.id),
      ['zch1_4'],
    )
    assert.equal(branch[0].entry.event.edge[1], exit.destination)
  }
  assert.equal(walkChoiceExits({ ...input, readable: () => false }).size, 0)
})

test('确认后可核对刚走过的记忆，桌边拿刀、手动接续和步骤预览不会补算下楼', () => {
  function list(note, preview = false) {
    const route = confirmedMapRoute(plan, note)
    const step = note?.cursor ?? table.id
    const point = route.steps.find(({ id }) => id === step).point
    const arrival = walkArrival(route, step, note?.history, 4)
    const rows = routeStepEvents({ context, point, arrival, mode: 'full', level: 4, preview })
    return rows.filter(({ timing }) => timing === 'check').map(({ entry }) => entry.item.id)
  }
  assert.deepEqual(list(undefined), ['zch1_3'])
  assert.deepEqual(list(visit), ['zch1_2', 'zch1_3'])
  assert.deepEqual(list(visit, true), [])
  const armed = confirmWalkAction(
    following,
    visit,
    actions.find(({ option }) => option === 'script:2125'),
  )
  assert.deepEqual(list(armed), ['zch1_2', 'zch1_3'])
  for (const from of [visit, armed]) {
    const descent = currentWalkActions(following, from).find(({ option }) => option === 'script:2139')
    const basement = confirmWalkAction(following, from, descent)
    assert.deepEqual(list(basement), ['zch1_4'])
    assert.deepEqual(list(basement, true), [])
  }
})

test('桌边只列该步核对条目，预览路线不产生可勾选结果', () => {
  const result = routeStepEvents({ point, context, level: 4, mode: 'full', preview: true })
  assert.ok(result.some(({ entry }) => entry.item.id === 'zch1_3'))
  assert.ok(result.every(({ timing }) => timing !== 'check'))
  assert.equal(
    result.some(({ entry }) => entry.item.id === 'zch1_13'),
    false,
  )
})

test('棋局的两次事件指向同一点，仍按独立的已确认记录开放', () => {
  const award = 'ACH_HAPPY_GAMES'
  const memory = 'happy_5'
  const happy = { key: 'happy', origin: 'damsel', track: { kind: 'memory', id: memory } }
  const slot = mapRoute(happy.key, happy.origin, undefined, memory).target
  const result = { point: slot, context: happy, mode: 'full', level: 4, preview: false }
  const pending = routeStepEvents({ ...result, events: new Set() })
  assert.equal(
    pending.some(({ entry }) => [award, memory].includes(entry.item.id)),
    false,
  )
  const observed = verifiedWalkEvents([{ option: 'event:' + award }])
  const now = routeStepEvents({ ...result, events: observed })
  assert.deepEqual(
    now
      .filter(({ entry }) => [award, memory].includes(entry.item.id))
      .map(({ entry, timing }) => [entry.item.id, timing]),
    [[award, 'check']],
  )
})

test('初见前的楼梯菜单仍定位到同一个分岔，不回退到上一条连线的起点', () => {
  for (const take of [false, true]) {
    const atTable = take
      ? confirmWalkAction(
          following,
          visit,
          actions.find((action) => action.option === 'script:2125'),
        )
      : visit
    const note = confirmWalkAction(
      following,
      atTable,
      currentWalkActions(following, atTable).find((action) => action.option === 'script:2139'),
    )
    const branch = confirmedMapRoute(plan, note)
    const encounter = branch.steps.find((location) => location.id === note.cursor)
    const command = currentWalkActions(following, note)
    assert.ok(pointOperations(encounter.point).includes(command[0].option))
    assert.equal(branch.nodes[encounter.index], encounter.point)
  }
})
