import assert from 'node:assert/strict'
import test from 'node:test'
import { sharedSteps, routeStepPoint } from '../src/domain/sharing.ts'
import { mapRoute, nextRouteBranch, routeExits } from '../src/domain/navigation.ts'
import { eventsAt, eventTarget } from '../src/domain/map-events.ts'
import { memories } from '../src/domain/catalog.ts'
import {
  currentActionLabel,
  displayedSteps,
  exitAtPoint,
  exitInScope,
  groupMapItems,
  inspectorNoteRole,
  inspectorItems,
  thornReleaseContext,
} from '../src/map/inspector.ts'

const allSpoilers = 4
const thorn = 'thorn_15'
const kissPoint = 934
const ordinaryRelease = 512
const answerWitch = 405

test('共用图元的攻略步骤仅在明确选中时标记为正在查看', () => {
  const key = 'clarity'
  const origin = 'nightmare'
  const targetId = 'clarity_1'
  const steps = sharedSteps({ key, origin, target: memories.get(targetId), targetId })
  const locate = (step, index) => routeStepPoint(key, origin, targetId, step, index)
  const last = steps.length - 1
  const sharedPoint = locate(steps[last - 1], last - 1)
  assert.equal(sharedPoint, locate(steps[last], last))
  const following = { index: 2, complete: [1] }
  const unknown = displayedSteps(steps, locate, sharedPoint, undefined, following)
  assert.ok(unknown.filter((step) => step.here).length >= 2)
  assert.equal(unknown.filter((step) => step.current).length, 0)
  const selected = displayedSteps(steps, locate, sharedPoint, steps[last].id, following)
  assert.deepEqual(
    selected.filter((step) => step.current).map((step) => step.index),
    [last],
  )
  assert.deepEqual(
    selected.filter((step) => step.following).map((step) => step.index),
    [2],
  )
  assert.deepEqual(
    selected.filter((step) => step.complete).map((step) => step.index),
    [1],
  )
})

test('棘刺亲吻节点及星标分别保留当前目标与同次可核对项', () => {
  const runEvidence = { level: allSpoilers, origin: 'witch', smitten: true }
  for (const point of [kissPoint, 683]) {
    const items = groupMapItems(eventsAt(point, runEvidence), thorn)
    assert.equal(items.current?.item.id, thorn)
    assert.deepEqual(
      items.related.map((item) => item.item.id),
      ['thorn_16', 'ACH_THORN_KISS'],
    )
  }
})

test('棘刺普通解救出口明确跳过亲吻，并能回看女巫的回答', () => {
  const route = mapRoute('thorn', 'witch', undefined, thorn)
  const branch = nextRouteBranch(route, route.nodes.indexOf(kissPoint), -1, allSpoilers)
  const exits = routeExits(route, branch.index, allSpoilers)
  const plain = exits.find((exit) => exit.option === ordinaryRelease)
  const recommended = exits.find((exit) => exit.recommended)
  assert.ok(plain)
  assert.equal(recommended?.destination, kissPoint)
  assert.deepEqual(thornReleaseContext(branch.point, plain, allSpoilers), {
    kiss: kissPoint,
    review: answerWitch,
    skipsKiss: true,
  })
  const lockHer = exits.find((exit) => exit.option === 517)
  assert.equal(thornReleaseContext(branch.point, lockHer, allSpoilers), undefined)
  assert.equal(thornReleaseContext(branch.point, plain, 1), undefined)
})

test('直接点击箭头选项使用该分岔当时的条件与实际出口', () => {
  const route = mapRoute('thorn', 'witch', undefined, thorn)
  const read = exitAtPoint(route, ordinaryRelease, allSpoilers)
  assert.equal(read?.source.point, 511)
  assert.equal(read?.exit.destination, 513)
  assert.equal(read?.exit.returnsToTarget, 'no')
  assert.equal(exitAtPoint(route, kissPoint, allSpoilers), undefined)
  assert.equal(exitAtPoint(route, ordinaryRelease, 1), undefined)
})

test('图例位置使用独立主题，同时有操作的声音标注保留分岔详情', () => {
  for (const point of [915, 916, 917, 918, 919, 920])
    assert.equal(inspectorNoteRole(point, allSpoilers), 'legend')
  assert.equal(inspectorNoteRole(915, 3), undefined)
  assert.equal(inspectorNoteRole(45, allSpoilers), 'voice')
  assert.equal(inspectorNoteRole(935, allSpoilers), 'location')
  const route = mapRoute('thorn', 'witch', undefined, thorn)
  assert.equal(exitAtPoint(route, 935, allSpoilers)?.exit.destination, kissPoint)
})

test('出口必须同时满足当处、选项和去向的可见范围', () => {
  assert.equal(exitInScope(511, { option: 935, destination: kissPoint }, 3), true)
  assert.equal(exitInScope(511, { option: 935, destination: kissPoint }, 2), false)
  assert.equal(exitInScope(511, { option: 935, destination: 915 }, 3), false)
  assert.equal(exitInScope(915, { option: 935, destination: kissPoint }, 3), false)
})

test('首次游玩时显示完整的当前选择', () => {
  const route = mapRoute('thorn', 'witch', undefined, thorn)
  const option = exitAtPoint(route, 935, allSpoilers).exit
  assert.deepEqual(currentActionLabel(option), ['割断束缚，解救她', 'Cut Her free'])
  assert.deepEqual(
    currentActionLabel({ ...option, label: ['和她一起\n离开小屋', 'Leave the\nCabin with Her'] }),
    ['和她一起离开小屋', 'Leave the Cabin with Her'],
  )
  assert.equal(currentActionLabel({ ...option, option: option.destination }), undefined)
})

test('未核实的目标仅作待核对线索，同节点已核实的收集事件照常展示', () => {
  const items = eventsAt(kissPoint, { origin: 'witch', level: allSpoilers, smitten: true })
  const event = eventTarget(thorn, 'witch', allSpoilers)
  assert.deepEqual(inspectorItems(items, thorn, event), items)
  const uncertain = inspectorItems(items, thorn, { ...event, verified: false })
  assert.equal(uncertain.find((item) => item.item.id === thorn)?.relation, 'clue')
  assert.equal(uncertain.find((item) => item.item.id === thorn)?.status, 'unknown')
  assert.deepEqual(
    uncertain.filter((item) => item.item.id !== thorn),
    items.filter((item) => item.item.id !== thorn),
  )
})
