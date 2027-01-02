import assert from 'node:assert/strict'
import test from 'node:test'
import { sharedSteps, routeStepPoint } from '../src/domain/sharing.ts'
import { mapRoute, nextRouteBranch, routeExits } from '../src/domain/navigation.ts'
import { eventsAt, eventTarget } from '../src/domain/map-events.ts'
import { memories } from '../src/domain/catalog.ts'
import { locateMapVisit } from '../src/map/visits.ts'
import {
  branchTrail,
  currentActionLabel,
  comparisonLocations,
  displayedSteps,
  exitAtPoint,
  exitInScope,
  forkChoices,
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

test('剃刀分岔按拿刀状态显示一次情境，操作与下一章声音对应且遵守剧透范围', () => {
  function fork(target, level) {
    const route = mapRoute('razor', '', target)
    const index = route.nodes.indexOf(135)
    return forkChoices(routeExits(route, index, level), level)
  }
  const unarmed = fork(135, allSpoilers)
  assert.deepEqual(unarmed.context, ['空手进入地下室', 'Entered the basement unarmed'])
  assert.deepEqual(
    unarmed.choices.map(({ title, voice }) => [title[0], voice[0]]),
    [
      ['继续交谈', '崩坏的声音'],
      ['靠近公主', '崩坏的声音'],
      ['转身离开／上楼取刀', '偏执的声音'],
    ],
  )
  assert.ok(unarmed.choices.every((entry) => !entry.conditions.length))
  assert.ok(fork(135, 2).choices.every((entry) => !entry.voice))
  const armed = fork(137, allSpoilers)
  assert.equal(armed.context[0], '持刀进入地下室')
  assert.equal(armed.choices[0].voice[1], 'Voice of the Stubborn')
  assert.equal(armed.choices.find(({ exit }) => exit.option === 1036).title[0], '转身离开')
})

test('分岔预览保留到达分岔前的路线，只点亮所选箭头，不改动追踪路径', () => {
  const route = mapRoute('thorn', 'witch', undefined, thorn)
  const fork = nextRouteBranch(route, route.nodes.indexOf(kissPoint), -1, allSpoilers)
  const alternative = fork.exits.find((exit) => exit.option === ordinaryRelease)
  const preview = branchTrail(route, fork.index, alternative)
  assert.deepEqual(preview.nodes.slice(-3), [511, ordinaryRelease, 513])
  assert.ok(preview.arrows.includes(595))
  assert.ok(!preview.arrows.includes(1257))
  assert.deepEqual(route.nodes.slice(-3), [511, 935, kissPoint])
  assert.ok(route.arrows.includes(1257))

  const blade = mapRoute('razor', '', 135)
  const index = blade.nodes.indexOf(135)
  const options = routeExits(blade, index, allSpoilers)
  for (const [option, arrow] of [
    [142, 156],
    [143, 157],
  ]) {
    const branch = branchTrail(
      blade,
      index,
      options.find((item) => item.option === option),
    )
    assert.deepEqual(branch.nodes.slice(-3), [135, option, 141])
    assert.deepEqual(branch.arrows, [...blade.arrows, arrow])
  }
})

test('同章对照只列出可以辨别的走法，通用标注和范围外结果不参与', () => {
  for (const point of [135, 133, 134, 137, 139, 66, 70, 68, 857]) {
    assert.deepEqual(comparisonLocations(point, allSpoilers), [], String(point))
  }
  const doors = comparisonLocations(423, allSpoilers)
  assert.deepEqual(doors, [
    { point: 321, destination: 322, origin: 'damsel' },
    { point: 423, destination: 422, origin: 'prisoner' },
  ])
  assert.deepEqual(comparisonLocations(321, allSpoilers), doors)
  assert.deepEqual(comparisonLocations(321, 2), [])
  assert.deepEqual(
    comparisonLocations(321, allSpoilers, (id) => id !== 422),
    [],
  )
  assert.deepEqual(comparisonLocations(59, 1), [])
  assert.deepEqual(
    comparisonLocations(59, 2).map((row) => row.destination),
    [350, 28],
  )
})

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
  const route = mapRoute(key, origin, undefined, targetId)
  const unknown = displayedSteps(steps, locate, locateMapVisit(route, sharedPoint, {}), following)
  assert.ok(unknown.filter((step) => step.here).length >= 2)
  assert.equal(unknown.filter((step) => step.current).length, 0)
  const selected = displayedSteps(
    steps,
    locate,
    locateMapVisit(route, sharedPoint, { stepId: steps[last].id }),
    following,
  )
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
