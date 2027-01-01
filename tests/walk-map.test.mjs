import assert from 'node:assert/strict'
import test from 'node:test'
import data from '../src/data/choices.json' with { type: 'json' }
import { achievements, memories, variants, detailSteps, START } from '../src/domain/catalog.ts'
import { eventsFor, eventTarget } from '../src/domain/map-events.ts'
import { mapRoute, routeExits } from '../src/domain/navigation.ts'
import { indexChoices } from '../src/domain/choices.ts'
import {
  branchAtMenu,
  createWalkRoute,
  currentWalkActions,
  confirmWalkAction,
} from '../src/domain/walk-actions.ts'
import { sharedRoute, sharedSteps } from '../src/domain/sharing.ts'
import {
  actionForExit,
  exitForAction,
  confirmedMapRoute,
  pointOperations,
  alignWalkMenu,
} from '../src/domain/walk-map.ts'
import { chapterOneBlade, chapterOneBasement, woodsCabin } from '../src/domain/menu-opening.ts'

const route = createWalkRoute({ key: START, origin: '', track: null }, detailSteps(START), () =>
  indexChoices(data),
)
const map = mapRoute(START, '')
const table = map.steps.find((step) => step.id === 'zch1-cabin-blade')
const exits = routeExits(map, table.index, 4)
const cabin = confirmWalkAction(
  route,
  undefined,
  currentWalkActions(route).find((action) => action.option === woodsCabin),
)
const choices = currentWalkActions(route, cabin)
const yes = exits.find((exit) => exit.label[0] === '是')
const no = exits.find((exit) => exit.label[0] === '否')

test('地图上的拿刀只确认桌边的第一次操作，第二次下楼仍沿持刀路线', () => {
  const take = actionForExit(yes, choices)
  assert.equal(take.option, chapterOneBlade)
  assert.equal(exitForAction(exits, take), yes)
  assert.equal(actionForExit(no, choices).option, chapterOneBasement)
  const armed = confirmWalkAction(route, cabin, take)
  const remaining = currentWalkActions(route, armed)
  assert.equal(actionForExit(no, remaining), undefined)
  assert.equal(actionForExit(yes, remaining).option, chapterOneBasement)
  assert.equal(exitForAction(exits, remaining[0]), yes)
})

test('查阅其他分岔或同一菜单无法唯一定位操作时保持查阅', () => {
  const direct = actionForExit(no, choices)
  assert.equal(exitForAction(exits, direct), no)
  assert.equal(actionForExit(yes, [direct]), undefined)
  assert.equal(actionForExit(yes, currentWalkActions(route)), undefined)
  assert.equal(actionForExit(no, [direct, { ...direct, menu: 'another' }]), undefined)
  assert.equal(exitForAction([no, { ...no }], direct), undefined)
})

test('两种下楼操作都能把路线图和步骤定位带到相应的初见', () => {
  const direct = confirmWalkAction(route, cabin, actionForExit(no, choices))
  const armed = confirmWalkAction(route, cabin, actionForExit(yes, choices))
  const holding = confirmWalkAction(route, armed, currentWalkActions(route, armed)[0])
  for (const [record, door, other] of [
    [direct, no, yes],
    [holding, yes, no],
  ]) {
    const plan = confirmedMapRoute(map, record)
    const encounter = plan.steps.find((step) => step.id === record.cursor)
    const next = currentWalkActions(route, record)
    assert.ok(plan.nodes.includes(door.destination))
    assert.ok(!plan.nodes.includes(other.destination))
    assert.equal(plan.nodes[encounter.index], encounter.point)
    assert.ok(next.some((action) => pointOperations(encounter.point).includes(action.option)))
    assert.equal(plan.status, 'complete')
  }
  assert.equal(confirmedMapRoute(map, undefined), map)
  assert.ok(!map.nodes.includes(no.destination))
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
  const after = confirmWalkAction(route, cabin, actionForExit(no, choices))
  const plan = confirmedMapRoute(map, after)
  const next = currentWalkActions(route, after)
  assert.equal(alignWalkMenu(plan, next, 4), plan)
  const unrelated = choices.map((action) => ({ ...action, option: 'unknown' }))
  assert.equal(alignWalkMenu(map, unrelated, 4), map)
})
