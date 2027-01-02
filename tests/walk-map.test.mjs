import assert from 'node:assert/strict'
import test from 'node:test'
import data from '../src/data/choices.json' with { type: 'json' }
import { achievements, memories, variants, detailSteps, START } from '../src/domain/catalog.ts'
import { eventsFor, eventTarget } from '../src/domain/map-events.ts'
import { arcPath, mapRoute, originAt, routeExits, vertices } from '../src/domain/navigation.ts'
import { positionIndex } from '../src/domain/map-positions.ts'
import { optionOperations } from '../src/domain/route-bindings.ts'
import { chapterDirections } from '../src/domain/chapter-directions.ts'
import { indexChoices } from '../src/domain/choices.ts'
import {
  branchAtMenu,
  createWalkRoute,
  currentWalkActions,
  confirmWalkAction,
} from '../src/domain/walk-actions.ts'
import { routeStepPoint, sharedRoute, sharedSteps } from '../src/domain/sharing.ts'
import {
  actionForExit,
  exitForAction,
  confirmedMapRoute,
  pointOperations,
  alignWalkMenu,
} from '../src/domain/walk-map.ts'
import { chapterOneBlade, chapterOneBasement, woodsCabin } from '../src/domain/menu-opening.ts'
import { walkReportTargets } from '../tools/walk-report.mjs'

const route = createWalkRoute({ key: START, origin: '', track: null }, detailSteps(START), () =>
  indexChoices(data),
)
const map = mapRoute(START, '')
const table = map.steps.find((step) => step.id === 'zch1-cabin-blade')
assert.ok(table, '第一章路线图应包含桌边拿刀步骤')
const exits = routeExits(map, table.index, 4)
const approach = currentWalkActions(route).find((action) => action.option === woodsCabin)
assert.ok(approach, '第一章攻略应包含前往小屋的操作')
const cabin = confirmWalkAction(route, undefined, approach)
const choices = currentWalkActions(route, cabin)
const armExit = exits.find((exit) => pointOperations(exit.option).includes(chapterOneBlade))
const bareExit = exits.find((exit) => pointOperations(exit.option).includes(chapterOneBasement))
assert.ok(armExit, '桌边路线图应包含拿刀分岔')
assert.ok(bareExit, '桌边路线图应包含空手下楼分岔')

test('第一章的下楼原文按已经确认的拿刀操作定位，保留空手入口', () => {
  const visited = new Set()
  for (const path of chapterDirections(START, '', 4)) {
    const index = path.steps.findIndex((step) => step.choice === chapterOneBasement)
    if (index < 0) continue
    const armed = path.steps[index - 1]?.choice === chapterOneBlade
    const step = path.steps[index]
    assert.equal(routeStepPoint(START, '', '', step, index), armed ? armExit.option : table.point, path.id)
    visited.add(armed)
  }
  assert.deepEqual(visited, new Set([false, true]))
})

test('同文操作有多处标注时，前一步唯一能到达的位置优先', () => {
  const checked = new Set()
  for (const [key, entries] of Object.entries(variants)) {
    for (const { origin } of entries) {
      for (const { id, steps } of chapterDirections(key, origin, 4)) {
        for (const [index, step] of steps.entries()) {
          if (!index) continue
          const prior = new Set(optionOperations(steps[index - 1].choice).map((op) => op.position))
          if (prior.size !== 1) continue
          const start = positionIndex([...prior][0])
          if (vertices[start]?.key !== key) continue
          const points = new Set(
            optionOperations(step.choice)
              .map((op) => positionIndex(op.from))
              .filter((point) => vertices[point]?.key === key && originAt(point, origin) === origin),
          )
          if (points.size < 2) continue
          const available = [...points].filter((point) => {
            const trail = arcPath(start, point).nodes
            return trail.length && trail.every((item) => vertices[item].key === key)
          })
          if (available.length !== 1) continue
          const label = [key, origin, id, step.choice].join(' / ')
          assert.equal(routeStepPoint(key, origin, '', step, index), available[0], label)
          checked.add(key)
        }
      }
    }
  }
  assert.ok(checked.has('tower'))
  assert.ok(checked.has('cage'))
})

test('地图上的拿刀只确认桌边的第一次操作，第二次下楼仍沿持刀路线', () => {
  const take = actionForExit(armExit, choices)
  assert.equal(take.option, chapterOneBlade)
  assert.equal(exitForAction(exits, take), armExit)
  assert.equal(actionForExit(bareExit, choices).option, chapterOneBasement)
  const armed = confirmWalkAction(route, cabin, take)
  const remaining = currentWalkActions(route, armed)
  assert.equal(actionForExit(bareExit, remaining), undefined)
  assert.equal(actionForExit(armExit, remaining).option, chapterOneBasement)
  assert.equal(exitForAction(exits, remaining[0]), armExit)
})

test('查阅其他分岔或同一菜单无法唯一定位操作时保持查阅', () => {
  const direct = actionForExit(bareExit, choices)
  assert.equal(exitForAction(exits, direct), bareExit)
  assert.equal(actionForExit(armExit, [direct]), undefined)
  assert.equal(actionForExit(armExit, currentWalkActions(route)), undefined)
  assert.equal(actionForExit(bareExit, [direct, { ...direct, menu: 'another' }]), undefined)
  assert.equal(exitForAction([bareExit, { ...bareExit }], direct), undefined)
})

test('两种下楼操作都能把路线图和步骤定位带到相应的初见', () => {
  const direct = confirmWalkAction(route, cabin, actionForExit(bareExit, choices))
  const armed = confirmWalkAction(route, cabin, actionForExit(armExit, choices))
  const holding = confirmWalkAction(route, armed, currentWalkActions(route, armed)[0])
  for (const [record, door, other] of [
    [direct, bareExit, armExit],
    [holding, armExit, bareExit],
  ]) {
    const plan = confirmedMapRoute(map, record)
    const encounter = plan.steps.find((step) => step.id === record.cursor)
    assert.ok(encounter, '路线图缺少下楼后的当前步骤 ' + record.cursor)
    const next = currentWalkActions(route, record)
    assert.ok(plan.nodes.includes(door.destination))
    assert.ok(!plan.nodes.includes(other.destination))
    assert.equal(plan.nodes[encounter.index], encounter.point)
    assert.ok(next.some((action) => pointOperations(encounter.point).includes(action.option)))
    assert.equal(plan.status, 'complete')
  }
  assert.equal(confirmedMapRoute(map, undefined), map)
  assert.ok(!map.nodes.includes(bareExit.destination))
})

test('改走持刀分支只借用当前菜单，不补写森林中的选择，原目标保持空手', () => {
  const target = { kind: 'achievement', id: 'ACH_HAPPY_GAMES' }
  const request = sharedRoute(target)
  const tracked = createWalkRoute(
    { key: request.key, origin: request.origin, track: target },
    sharedSteps(request),
    () => indexChoices(data),
  )
  const current = currentWalkActions(tracked)
  const left = branchAtMenu(route, current, chapterOneBlade)
  assert.ok(left)
  assert.equal(left.start.kind, 'manual')
  assert.equal(left.start.stepId, table.id)
  assert.deepEqual(
    left.history.map((row) => row.option),
    [chapterOneBlade],
  )
  assert.equal(currentWalkActions(route, left)[0].before.blade, 'armed')
  assert.deepEqual(
    currentWalkActions(tracked).map((row) => row.option),
    [chapterOneBasement],
  )
  assert.equal(branchAtMenu(route, current, woodsCabin), undefined)
  assert.equal(branchAtMenu(route, current, chapterOneBasement), undefined)
  const next = confirmWalkAction(tracked, undefined, current[0])
  assert.equal(branchAtMenu(route, currentWalkActions(tracked, next), chapterOneBlade), undefined)
})

function chapterTargets(goals, origin) {
  const targets = [null]
  for (const { id, origin: required } of goals) {
    if (required && required !== origin) continue
    const kind = memories.has(id) ? 'memory' : 'achievement'
    targets.push({ kind, id })
    if (kind === 'memory') {
      const main = eventTarget(id, origin)
      for (const site of eventsFor(id, { origin })) {
        if (site.action && site.id !== main?.id) targets.push({ kind, id, action: site.action.id })
      }
    }
  }
  return targets
}

test('走法报告和地图对照覆盖同一批目标、来路与备选操作', () => {
  const targetId = ({ key, origin, kind, id, action }) => JSON.stringify([key, origin, kind, id, action])
  const reportTargets = [...walkReportTargets()].map(targetId)
  const goals = [...memories.values(), ...achievements.values()]
  const mapTargets = new Set()
  for (const [key, entries] of Object.entries(variants)) {
    const selected = goals.filter((item) => (item.target ?? item.key) === key)
    for (const { origin } of entries) {
      for (const track of chapterTargets(selected, origin)) {
        if (track) mapTargets.add(targetId({ key, origin, ...track }))
      }
    }
  }
  assert.deepEqual(new Set(reportTargets), mapTargets)
  assert.equal(reportTargets.length, mapTargets.size)
})

test('章节、收集目标及其备选走法在下楼前定位到桌边，确认后才走向初见', () => {
  const lookup = indexChoices(data)
  const all = [...memories.values(), ...achievements.values()]
  const seen = new Set()
  for (const [key, origins] of Object.entries(variants)) {
    const goals = all.filter((entry) => (entry.target ?? entry.key) === key)
    for (const { origin } of origins) {
      for (const track of chapterTargets(goals, origin)) {
        const reader = track && sharedRoute({ ...track, origin })
        if (track) assert.ok(reader, track.id)
        const steps = reader ? sharedSteps(reader) : detailSteps(key, origin)
        const walk = createWalkRoute({ key, origin, track }, steps, () => lookup)
        const choices = currentWalkActions(walk)
        if (!choices.some(({ option }) => [chapterOneBlade, chapterOneBasement].includes(option))) continue
        const plan = mapRoute(key, origin, undefined, track?.id, { action: track?.action })
        const anchor = plan.steps.find((step) => step.id === choices[0].stepId)
        assert.ok(anchor, track?.id ?? key)
        const position = (note) => {
          const active = currentWalkActions(walk, note)
          const current = alignWalkMenu(confirmedMapRoute(plan, note), active, 4)
          assert.equal(current.nodes, plan.nodes)
          const location = current.steps.find((step) => step.id === active[0]?.stepId)
          if (location) assert.equal(current.nodes[location.index], location.point)
          return location?.point
        }
        const initial = anchor.point
        assert.equal(position(), table.point, anchor.id)
        const first = choices[0]
        seen.add(first.option)
        let note = confirmWalkAction(walk, undefined, first)
        if (first.option === chapterOneBlade) {
          assert.equal(position(note), table.point, anchor.id)
          const stairs = currentWalkActions(walk, note).find(({ option }) => option === chapterOneBasement)
          assert.ok(stairs, anchor.id)
          note = confirmWalkAction(walk, note, stairs)
        }
        assert.notEqual(position(note), table.point, anchor.id)
        assert.equal(anchor.point, initial)
        assert.equal(alignWalkMenu(plan, [], 4), plan)
      }
    }
  }
  assert.deepEqual(seen, new Set([chapterOneBlade, chapterOneBasement]))
})

test('只在有唯一出处时移动跟随位置，保留分岔本身已对应当前菜单的节点', () => {
  const after = confirmWalkAction(route, cabin, actionForExit(bareExit, choices))
  const plan = confirmedMapRoute(map, after)
  const next = currentWalkActions(route, after)
  assert.equal(alignWalkMenu(plan, next, 4), plan)
  const unrelated = choices.map((action) => ({ ...action, option: 'unknown' }))
  assert.equal(alignWalkMenu(map, unrelated, 4), map)
})
