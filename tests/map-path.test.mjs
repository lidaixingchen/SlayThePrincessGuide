import assert from 'node:assert/strict'
import test from 'node:test'
import rules from '../src/data/map-path-rules.json' with { type: 'json' }
import { achievements, awards, detailSteps, memories, variants } from '../src/domain/catalog.ts'
import { checkRequirement, findMapPath } from '../src/domain/map-path.ts'
import { eventPoint, eventStatus, eventTarget } from '../src/domain/map-events.ts'
import { routeStepPoint, sharedSteps } from '../src/domain/sharing.ts'
import {
  arcPath,
  edges,
  fromGroup,
  locateRouteStep,
  mapLinksFrom,
  mapRoute,
  mapSaveBefore,
  rankRouteOccurrences,
  routeExits,
  walkMapRoute,
  vertices,
} from '../src/domain/navigation.ts'

const full = 4
const pointByStableId = new Map(vertices.map((vertex, index) => [vertex.id, index]))

test('按稳定位置恢复来路只接受条件允许且能唯一定位的图线', () => {
  const route = mapRoute('beast', '', 301)
  const track = route.nodes.map((point) => vertices[point].id)
  const end = route.segments.at(-1)
  const graph = new Map(route.plan.graph)
  const conflict = { ...end, rule: { ref: 'other', requires: [{ name: 'beastDigs', max: 0 }] } }
  const copy = { ...route, plan: { ...route.plan, graph } }
  graph.set(end.from, [conflict, ...route.plan.graph.get(end.from)])
  const replay = walkMapRoute(copy, track)
  assert.notEqual(replay, copy)
  assert.equal(replay.segments.at(-1), end)
  graph.set(end.from, [{ ...end, arrow: -1 }, ...route.plan.graph.get(end.from)])
  assert.equal(walkMapRoute(copy, track), copy)
})
const indexEdges = (segments, side) => {
  const result = new Map()
  for (const edge of segments) {
    const list = result.get(edge[side]) ?? []
    list.push(edge)
    result.set(edge[side], list)
  }
  return result
}

function inOrder(points, expected, label) {
  let last = -1
  for (const point of expected) {
    last = points.indexOf(point, last + 1)
    assert.ok(last >= 0, label + ' / ' + point)
  }
}

test('游戏之夜与同章的小游戏记忆只沿楼上提议留下的曲线进入下一章', () => {
  const upstairs = pointByStableId.get('pgoH0SAzVvD7gT4cm6b5D')
  const basement = pointByStableId.get('TVjlNu5duPfcxWBNhik9l')
  const stay = pointByStableId.get('GGr5cQoLx6rDPLF5UF5NP')
  const wait = pointByStableId.get('CV6s8oVLMWfxV5B_dPjRY')
  const joint = pointByStableId.get('WLXm6aMbUIgxoM2MZJaIM')
  const branch = (point) => mapLinksFrom(point).find((link) => link.destination === joint)
  for (const id of ['ACH_HAPPY_GAMES', 'happy_5']) {
    const route = mapRoute('happy', 'damsel', undefined, id)
    const arrows = route.segments.filter((edge) => edge.from === upstairs || edge.to === joint)
    assert.deepEqual(
      arrows.map((edge) => edge.arrow),
      branch(upstairs).segments.map((edge) => edge.arrow),
      id,
    )
    inOrder(route.nodes, [upstairs, stay, joint], id)
    assert.ok(!route.nodes.includes(wait), id)
    assert.ok(!route.arrows.includes(branch(basement).segments[0].arrow), id)
    const choice = routeExits(route, route.nodes.indexOf(upstairs), full).find((exit) => exit.recommended)
    assert.equal(choice.option, stay)
  }
  assert.equal(branch(basement).option, wait)
})

test('游戏之夜在一起玩游戏时获胜，记忆在随后解锁，两个目标都需要投机者的声音', () => {
  const game = pointByStableId.get('TWMOHEmbOZrfZJe0rbls4')
  const skeptic = mapRoute('happy', 'damsel', undefined, 'happy_3').visits.at(-1).conditions
  assert.equal(skeptic.happyVoice, 'skeptic')
  for (const id of ['ACH_HAPPY_GAMES', 'happy_5']) {
    const route = mapRoute('happy', 'damsel', undefined, id)
    const target = eventTarget(id, 'damsel')
    assert.equal(route.status, 'complete', id)
    assert.equal(route.target, game, id)
    assert.deepEqual(
      target.items.map((item) => item.id),
      [id],
    )
    assert.equal(eventStatus(target), 'unknown')
    assert.equal(eventStatus(target, { path: skeptic }), 'conflict')
    assert.equal(eventStatus(target, { path: route.visits.at(-1).conditions }), 'satisfied')
  }
  assert.deepEqual(eventTarget('ACH_HAPPY_GAMES', 'damsel').marks, [
    pointByStableId.get('iO9HgethGvh2Sp9UvFXFS'),
  ])
})

test('先保留汇合处的持刀候选，再完成后续门槛与重复操作', () => {
  const ordinary = (from, to) => ({ from, to, arrow: to })
  const requirement = (name, constraint) => ({ name, ...constraint, label: [name, name] })
  const segments = [
    ordinary(0, 2),
    { ...ordinary(0, 1), rule: { set: { blade: true }, ref: 'take' } },
    ordinary(1, 2),
    ordinary(2, 2),
    {
      ...ordinary(2, 3),
      rule: {
        requires: [requirement('blade', { value: true })],
        set: { tries: 0, blade: false },
        ref: 'give',
      },
    },
    { ...ordinary(3, 3), rule: { count: { name: 'tries', limit: 2 }, ref: 'answer' } },
    {
      ...ordinary(3, 4),
      rule: { requires: [requirement('tries', { min: 2 })], ref: 'continue' },
    },
  ]
  const plan = {
    graph: indexEdges(segments, 'from'),
    incoming: indexEdges(segments, 'to'),
    waypoints: [{ id: 'table', scene: 'one', points: [2] }],
    targets: [4],
    allows: () => true,
  }
  const solved = findMapPath(plan, { point: 0, next: 0, conditions: { blade: false } })
  assert.deepEqual(
    solved.visits.map(({ point }) => point),
    [0, 1, 2, 3, 3, 3, 4],
  )
  assert.equal(solved.visits.at(-1).conditions.tries, 2)
  assert.equal(solved.visits.at(-1).conditions.blade, false)
  assert.equal(findMapPath({ ...plan, targets: [9] }, { point: 0, next: 0, conditions: {} }), undefined)
})

test('未知次数满足连续下界时，预览能抵达目标且保留未核实的事实', () => {
  const segments = [1, 2].map((min, from) => ({
    from,
    to: from + 1,
    arrow: from,
    rule: {
      ref: String(min),
      requires: [{ name: 'tries', min, preview: true, label: ['尝试次数', 'Attempts'] }],
    },
  }))
  const plan = {
    graph: indexEdges(segments, 'from'),
    incoming: indexEdges(segments, 'to'),
    waypoints: [],
    targets: [2],
    allows: () => true,
  }
  const known = findMapPath(plan, { point: 0, next: 0, conditions: { tries: 2 } })
  assert.equal(known?.complete, true)
  assert.equal(known.uncertain, false)
  assert.equal(findMapPath(plan, { point: 0, next: 0, conditions: { tries: 1 } }), undefined)
  const unknown = findMapPath(plan, { point: 0, next: 0, conditions: {} })
  assert.equal(unknown?.complete, true)
  assert.equal(unknown.uncertain, true)
  assert.deepEqual(
    unknown.visits.map(({ point, conditions }) => [point, conditions.tries]),
    [
      [0, 2],
      [1, 2],
      [2, 2],
    ],
  )
  assert.deepEqual(unknown.visits[0].beforeChoice, {})
  assert.deepEqual(unknown.visits[0].assumptions, { tries: 2 })
})

test('预览先反推累加前的次数，并遵守已有上界和重设次数', () => {
  const label = ['尝试次数', 'Attempts']
  const lower = { name: 'tries', min: 1, max: 3, preview: true, label }
  const count = { name: 'tries', limit: 4 }
  function find(first, change, last) {
    const segments = [first, change, last].map((rule, from) => ({
      from,
      to: from + 1,
      arrow: from,
      rule: { ...rule, ref: String(from) },
    }))
    return findMapPath(
      {
        graph: indexEdges(segments, 'from'),
        incoming: indexEdges(segments, 'to'),
        waypoints: [],
        targets: [segments.length],
        allows: () => true,
      },
      { point: 0, next: 0, conditions: {} },
    )
  }
  const first = { requires: [lower] }
  const last = { requires: [{ ...lower, min: 4, max: undefined, preview: false }] }
  const adjusted = find(first, { count }, last)
  assert.deepEqual(
    adjusted?.visits.map(({ conditions }) => conditions.tries),
    [3, 3, 4, 4],
  )
  assert.equal(adjusted.uncertain, true)
  assert.equal(find({ requires: [{ ...lower, max: 2 }] }, { count }, last), undefined)
  assert.equal(find(first, { set: { tries: 1 }, count }, last), undefined)
  const upper = (max) => ({ requires: [{ name: 'tries', max, preview: true, label }] })
  const reduced = find(upper(4), { count }, upper(2))
  assert.deepEqual(
    reduced?.visits.map(({ conditions }) => conditions.tries),
    [1, 1, 2, 2],
  )
  assert.equal(find(upper(4), { set: { tries: 3 } }, upper(2)), undefined)
  assert.equal(find(upper(4), { count }, upper(0)), undefined)
})

test('汇合时预览保留不同的可行区间，求路结果与入队顺序无关', () => {
  const label = ['尝试次数', 'Attempts']
  const broad = { name: 'tries', min: 1, preview: true, label }
  const permission = { name: 'allowed', value: true, preview: true, label: ['许可', 'Permission'] }
  const flexible = { requires: [permission, broad] }
  for (const [name, restrictive, narrowing, minimum] of [
    ['赋值', { requires: [permission], set: { tries: 1 } }, undefined, 2],
    ['一开始有限制', { requires: [permission, { ...broad, max: 1 }] }, undefined, 2],
    ['中途收窄', flexible, { requires: [{ ...broad, max: 2 }], ref: 'narrow' }, 3],
  ]) {
    for (const flexibleFirst of [false, true]) {
      const entries = [
        { from: 0, to: 1, arrow: 1, rule: { ...restrictive, ref: 'restrictive' } },
        { from: 0, to: 2, arrow: 2, rule: { ...flexible, ref: 'flexible' } },
      ]
      const segments = [
        ...(flexibleFirst ? entries.reverse() : entries),
        { from: 1, to: 3, arrow: 3, rule: narrowing },
        { from: 2, to: 3, arrow: 3 },
        { from: 3, to: 4, arrow: 4, rule: { requires: [{ ...broad, min: minimum }], ref: 'continue' } },
      ]
      const route = findMapPath(
        {
          graph: indexEdges(segments, 'from'),
          incoming: indexEdges(segments, 'to'),
          waypoints: [],
          targets: [4],
          allows: () => true,
        },
        { point: 0, next: 0, conditions: {} },
      )
      assert.deepEqual(
        route?.visits.map(({ point }) => point),
        [0, 2, 3, 4],
        `${name} / ${flexibleFirst}`,
      )
      assert.equal(route.uncertain, true)
      assert.equal(route.visits[0].assumptions.tries, minimum)
    }
  }
})

test('连续限制以区间端点求解，相邻边之间的值域大小不增加搜索步数', () => {
  const maximum = Number.MAX_SAFE_INTEGER
  const label = ['尝试次数', 'Attempts']
  const segments = [
    {
      from: 0,
      to: 1,
      arrow: 1,
      rule: { requires: [{ name: 'tries', min: 1, preview: true, label }], ref: 'begin' },
    },
    { from: 1, to: 2, arrow: 2, rule: { count: { name: 'tries', limit: maximum }, ref: 'count' } },
    { from: 2, to: 3, arrow: 3, rule: { requires: [{ name: 'tries', min: maximum, label }], ref: 'end' } },
  ]
  let edgeChecks = 0
  const route = findMapPath(
    {
      graph: indexEdges(segments, 'from'),
      incoming: indexEdges(segments, 'to'),
      waypoints: [],
      targets: [3],
      allows: () => {
        edgeChecks++
        assert.ok(edgeChecks <= 2 * segments.length)
        return true
      },
    },
    { point: 0, next: 0, conditions: {} },
  )
  assert.equal(route?.complete, true)
  assert.equal(route.visits[0].assumptions.tries, maximum - 1)
  assert.equal(route.visits.at(-1).conditions.tries, maximum)
})

test('棘刺 19 格和 5 项成就沿亲吻、普通松绑、抛下、刺杀或交付分别求路', () => {
  const samples = [
    { ids: ['thorn_1'], end: 403 },
    { ids: ['thorn_2', 'thorn_3'], end: 504, through: [403, 503] },
    { ids: ['thorn_4'], end: 507, through: [403] },
    { ids: ['thorn_5', 'thorn_6', 'ACH_THORN_TRAP'], end: 520, through: [508, 509, 510] },
    { ids: ['thorn_7'], end: 522, through: [519] },
    { ids: ['ACH_THORN_ABANDON'], end: 519 },
    {
      ids: [
        'thorn_8',
        'thorn_9',
        'thorn_10',
        'thorn_11',
        'thorn_12',
        'thorn_13',
        'thorn_14',
        'ACH_THORN_LEAF',
      ],
      end: 513,
      through: [508, 509, 510, 512],
      excluded: [934, 935],
    },
    {
      ids: ['thorn_15', 'thorn_16', 'ACH_THORN_KISS'],
      end: 934,
      through: [405, 935],
      excluded: [407, 512],
    },
    { ids: ['thorn_17', 'thorn_18', 'thorn_19', 'ACH_THORN'], end: 514 },
  ]
  assert.equal(samples.flatMap(({ ids }) => ids).length, 24)
  for (const { ids, end, through = [], excluded = [] } of samples) {
    for (const id of ids) {
      const path = mapRoute('thorn', 'witch', undefined, id)
      inOrder(path.nodes, [256, 258, 257, 260, 390, ...through], id)
      assert.equal(path.nodes.at(-1), end, id)
      for (const point of [259, ...excluded]) assert.ok(!path.nodes.includes(point), id + ' / ' + point)
      assert.equal(path.visits[path.nodes.indexOf(260)].conditions.blade, true, id)
      assert.equal(path.visits[path.nodes.indexOf(390)].conditions.blade, false, id)
      assert.ok(mapSaveBefore(path, path.nodes.indexOf(256)), id)
      assert.equal(path.status, 'complete', id)
    }
  }
})

test('巢穴持刀组与野兽反击组逐步定位，空手对照必须走空手出口', () => {
  const den = new Map([
    ['den_4', 293],
    ['den_5', 293],
    ['den_6', 292],
    ['den_7', 292],
    ['den_17', 292],
    ['ACH_DEN_STRIKE', 294],
    ['ACH_DEN_EAT', 295],
  ])
  for (const [id, ending] of den) {
    const path = mapRoute('den', 'beast', undefined, id)
    inOrder(path.nodes, [237, 239, 253, 254, 262, 266, 267, 287, 288, ending], id)
    assert.equal(path.visits[path.nodes.indexOf(254)].conditions.blade, false, id)
    assert.ok(!path.nodes.includes(268), id)
    assert.ok(!path.nodes.includes(289), id)
  }
  for (const id of [...den.keys(), 'den_16']) {
    assert.equal(locateRouteStep('den', 'beast', id, 'den-wait-and-counterattack'), 253, id)
    const path = mapRoute('den', 'beast', undefined, id)
    assert.ok(path.nodes.indexOf(239) < path.nodes.indexOf(253), id)
    assert.ok(path.nodes.indexOf(253) < path.nodes.indexOf(254), id)
    assert.ok(path.nodes.indexOf(906) < path.nodes.indexOf(239), id)
  }
  const empty = mapRoute('den', 'beast', undefined, 'den_3')
  inOrder(empty.nodes, [253, 254, 262, 268, 287, 289, 290], '空手')
  assert.ok(!empty.nodes.includes(288))
  assert.deepEqual(
    routeExits(empty, empty.nodes.indexOf(287), full).map(({ option }) => option),
    [289],
  )
  const skeptic = mapRoute('den', 'beast', undefined, 'den_12')
  inOrder(skeptic.nodes, [247, 254, 268, 270, 275, 278, 283], '怀疑之声空手解救')
})

test('重复追问保留实际次数，镜前残酷回应只按已知次数决定终局出口', () => {
  const damsel = mapRoute('damsel', '', undefined, 'damsel_11')
  inOrder(damsel.nodes, [94, 96, 96, 97, 98], '少女')
  assert.equal(damsel.visits.at(-1).conditions.damselQuestions, 4)
  assert.equal(routeExits(damsel, damsel.nodes.indexOf(95), full)[0].returnsToTarget, 'yes')
  for (const [cruelMirrorReplies, expected] of [
    [1, [548]],
    [2, [549]],
    [undefined, [548, 549]],
  ]) {
    const path = mapRoute('zfinale', '', 546, '', { conditions: { cruelMirrorReplies } })
    const exits = routeExits(path, path.nodes.indexOf(546), full)
    assert.deepEqual(
      exits.map(({ option }) => option),
      expected,
    )
    assert.ok(
      exits.every(
        ({ conditions }) =>
          conditions[0].status === (cruelMirrorReplies === undefined ? 'unknown' : 'satisfied'),
      ),
    )
  }
  const unknown = mapRoute('zfinale', '', undefined, 'ACH_END_SLAY_ALT')
  assert.equal(unknown.issue, 'unknown')
  assert.equal(unknown.blocked.point, 549)
  assert.equal(unknown.blocked.from, 546)
  const conflict = mapRoute('zfinale', '', undefined, 'ACH_END_SLAY_ALT', {
    conditions: { cruelMirrorReplies: 1 },
  })
  assert.equal(conflict.issue, 'conflict')
  assert.equal(conflict.blocked.conditions[0].status, 'conflict')
})

test('灰公主八组重名位置都按当前入口排序', () => {
  const pairs = [
    [0, 438, 416],
    [1, 819, 419],
    [4, 436, 418],
    [19, 319, 420],
    [21, 822, 421],
    [40, 437, 417],
    [184, 320, 424],
    [185, 321, 423],
  ]
  for (const [anchor, damsel, prisoner] of pairs) {
    assert.deepEqual(
      rankRouteOccurrences(anchor, 'grey', 'damsel', full, mapRoute('grey', 'damsel', damsel)).filter(
        (point) => vertices[point].key === 'grey',
      ),
      [damsel, prisoner],
    )
    assert.deepEqual(
      rankRouteOccurrences(anchor, 'grey', 'prisoner', full, mapRoute('grey', 'prisoner', prisoner)).filter(
        (point) => vertices[point].key === 'grey',
      ),
      [prisoner, damsel],
    )
  }
})

test('45 个标注组合使用核实过的操作或保留说明位置', () => {
  const samples = [
    ['spectre_11', 'spectre', 184, 188],
    ['spectre_12', 'spectre', 184, 188],
    ['witch_11', '', 618, 400],
    ['damsel_16', 'damsel', 944, 812],
    ['apotheosis_3', 'tower', 654, 788],
    ['apotheosis_4', 'tower', 787, 985],
    ['apotheosis_5', 'tower', 787, 985],
    ['apotheosis_6', 'tower', 787, 787],
    ['ACH_ADV_FREE', 'adversary', 718, 638],
    ['ACH_ADV_AGILE', 'adversary', 758, 632],
    ['ACH_BEAST_DUSTIN', '', 1023, 249],
    ['ACH_NIGHT_FALL', '', 691, 869],
    ['ACH_NIGHT_STUCK', '', 878, 877],
    ['ACH_PRISONER_RESTLESS', '', 557, 450],
    ['ACH_STRANGER_FINISH', '', 674],
    ['ACH_TOWER_OBEDIENT', '', 677, 663],
    ['ACH_TOWER_SLAY', '', 706, 943],
    ['ACH_WITCH_BETRAY', '', 618, 400],
    ['ACH_WITCH_FOOL', '', 684, 397],
    ['ACH_WITCH_ATTACK', '', 686, 685],
    ['ACH_WILD_FREE', 'beast', 875, 305],
    ['ACH_WILD_FREE', 'witch', 875, 305],
    ['ACH_WILD_RIFT', 'beast', 874, 307],
    ['ACH_WILD_RIFT', 'witch', 874, 307],
    ['ACH_EXORCIST_III', 'nightmare', 990, 500],
    ['ACH_EXORCIST_III', 'spectre', 990, 500],
    ['ACH_PASSENGER', 'nightmare', 681, 494],
    ['ACH_PASSENGER', 'spectre', 681, 494],
    ['ACH_THORN_KISS', 'witch', 683, 934],
    ['ACH_THORN_TRAP', 'witch', 873, 520],
    ['ACH_THORN_ABANDON', 'witch', 682, 519],
    ['ACH_THORN_LEAF', 'witch', 762, 513],
    ['ACH_CAGE_RIDDLE', 'prisoner', 753, 735],
    ['ACH_CAGE_TRAP', 'prisoner', 756, 740],
    ['ACH_CAGE_DROP', 'prisoner', 754, 751],
    ['ACH_CAGE_FREE', 'prisoner', 755, 748],
    ['ACH_DRAGON_ABANDON', 'spectre', 693, 479],
    ['ACH_DRAGON_LOOP', 'spectre', 558],
    ['ACH_DRAGON_FREE', 'spectre', 764, 477],
    ['ACH_DRAGON_OOPS', 'spectre', 694, 974],
    ['ACH_HAPPY_FLAMES', 'damsel', 698, 115],
    ['ACH_APOTH_BLIND', 'tower', 984, 789],
    ['ACH_APOTH_BATTLE', 'tower', 986, 787],
    ['ACH_APOTH_BOUND', 'tower', 881, 797],
    ['ACH_APOTH_GRACE', 'tower', 761, 713],
  ]
  assert.equal(samples.length, 45)
  for (const [id, origin, annotation, operation] of samples) {
    const item = memories.get(id) ?? achievements.get(id)
    const key = item.target ?? item.key
    if (annotation === 787) assert.ok(arcPath(fromGroup(key, origin), annotation).nodes.length, id)
    else assert.equal(arcPath(fromGroup(key, origin), annotation).nodes.length, 0, id)
    const path = mapRoute(key, origin, undefined, id)
    if (operation === undefined) assert.ok(!path.nodes.includes(annotation), id)
    assert.equal(path.target, operation ?? annotation, id)
    assert.equal(path.status, operation === undefined ? 'note' : 'complete', id)
    if (operation !== undefined) assert.equal(path.nodes.at(-1), operation, id)
  }
  const global = mapRoute('zfinale', '', undefined, 'ACH_GALLERY_FIXED')
  assert.equal(global.status, 'collection')
  assert.deepEqual(global.nodes, [])
})

test('全部目标与入口组合的红线与步骤均保留原方向、连通性和已满足条件', () => {
  const authored = new Set()
  for (const [source, destination, arrow, ...tags] of edges) {
    let from = source
    for (const to of [...tags.filter((point) => point !== source && point !== destination), destination]) {
      authored.add([from, to, arrow].join('/'))
      from = to
    }
  }
  const stablePoints = [
    ...Object.keys(rules.points),
    ...Object.keys(rules.saveHints),
    ...Object.values(rules.stepPoints).flat(),
    ...Object.values(rules.stepConsequences),
    ...Object.values(rules.corridorPoints).flat(),
    ...Object.values(rules.anchorPoints),
    ...rules.semanticLinks.flat(),
    ...rules.repeatPoints,
    ...Object.values(rules.menuPoints),
    ...rules.goals.flatMap(({ point, through = [] }) => (point ? [point, ...through] : through)),
  ]
  for (const stable of stablePoints) assert.ok(pointByStableId.has(stable), stable)
  for (const stable of rules.repeatPoints) {
    const point = pointByStableId.get(stable)
    assert.ok(rules.points[stable]?.count, stable)
    authored.add([point, point, -1].join('/'))
  }

  let count = 0
  for (const item of [...memories.values(), ...awards]) {
    const key = item.target ?? item.key
    for (const { origin } of variants[key]) {
      if (item.origin && item.origin !== origin) continue
      count++
      const path = mapRoute(key, origin, undefined, item.id)
      const label = [key, origin, item.id].join('/')
      assert.equal(path.origin, origin, label)
      assert.deepEqual(
        path.nodes,
        path.visits.map(({ point }) => point),
        label,
      )
      assert.equal(path.segments.length, Math.max(0, path.nodes.length - 1), label)
      for (const [index, { from, to, arrow, rule }] of path.segments.entries()) {
        assert.equal(path.nodes[index], from, label)
        assert.equal(path.nodes[index + 1], to, label)
        assert.ok(authored.has([from, to, arrow].join('/')), label)
        for (const requirement of rule?.requires ?? [])
          assert.equal(checkRequirement(path.visits[index].conditions, requirement), 'satisfied', label)
      }
      const indices = path.steps
        .filter(({ id }) => id !== 'goal-' + item.id)
        .map(({ id, point, index }) => {
          assert.ok(
            detailSteps(key, origin, item.id).some((step) => step.id === id),
            label + ' / ' + id,
          )
          assert.equal(path.nodes[index], point, label)
          return index
        })
      assert.deepEqual(
        indices,
        [...indices].sort((a, b) => a - b),
        label,
      )
      if (path.status === 'complete') assert.equal(path.nodes.at(-1), path.target, label)
    }
  }
  assert.equal(count, 609)
})

test('追踪、事件详情与分享末步指向同一操作，完整画廊和正常片尾直接打开清单', () => {
  for (const item of [...memories.values(), ...awards]) {
    const key = item.target ?? item.key
    for (const { origin } of variants[key]) {
      if (item.origin && item.origin !== origin) continue
      const event = eventTarget(item.id, origin)
      const path = mapRoute(key, origin, undefined, item.id)
      if (event.kind === 'global') {
        assert.equal(path.status, 'collection', item.id)
        assert.deepEqual(path.nodes, [])
        continue
      }
      const steps = sharedSteps({ key, origin, target: item, targetId: item.id })
      const end = routeStepPoint(key, origin, item.id, steps.at(-1), steps.length - 1)
      assert.equal(end, eventPoint(event), item.id)
      assert.equal(path.target, end, item.id)
    }
  }
})

test('塔楼弑神要始终反抗，到达操作即达成该路线目标', () => {
  for (const id of ['tower_8', 'tower_9', 'tower_10', 'ACH_TOWER_SLAY']) {
    const path = mapRoute('tower', '', undefined, id, { conditions: { furyEncountered: false } })
    inOrder(path.nodes, [383, 899, 656, 943], id)
    assert.equal(path.status, 'complete')
    assert.ok(!path.nodes.includes(858))
    const slay = routeExits(path, path.nodes.indexOf(657), full).find((exit) => exit.option === 943)
    assert.equal(slay?.recommended, true)
    assert.equal(slay.returnsToTarget, 'yes')
    const drop = routeExits(path, path.nodes.indexOf(650), full).find((exit) => exit.option === 858)
    assert.equal(drop?.returnsToTarget, 'no')
  }
  inOrder(mapRoute('tower', '', undefined, 'tower_4').nodes, [383, 657, 648], '接受最后一次效忠')
})

test('徒手对手两次起身后进入逆反路线，主动选择死亡通向崩坏', () => {
  for (const id of ['', 'fury_1', 'fury_10', 'fury_11', 'fury_18', 'fury_19', 'ACH_FURY_UNARMED']) {
    const path = mapRoute('fury', 'adversary', undefined, id)
    inOrder(path.nodes, [357, 359, 373, 375, 373, 375, 373, 376, 380], id)
    assert.equal(path.nodes.filter((point) => point === 375).length, 2)
    assert.ok(!path.nodes.includes(374))
    assert.deepEqual(
      routeExits(path, path.nodes.indexOf(373), full).map((x) => x.option),
      [375, 374],
    )
    assert.deepEqual(
      routeExits(path, path.nodes.lastIndexOf(373), full).map((x) => x.option),
      [376],
    )
    if (path.nodes.includes(585)) assert.ok(path.nodes.includes(837))
  }
  inOrder(mapRoute('adversary', '', undefined, 'ACH_ADV_UNARMED').nodes, [375, 375, 376], '结束铃声尚未响')
  inOrder(mapRoute('fury', 'adversary', undefined, 'fury_16').nodes, [359, 374, 380], '崩坏')
  inOrder(mapRoute('adversary', '', undefined, 'adversary_7').nodes, [356, 361, 367], '携刀')
})

test('塔楼进入愤怒后空手直接解体，持刀可以反击或交谈后屈服', () => {
  const heart = mapRoute('fury', 'tower', undefined, 'ACH_FURY_HEART')
  const battle = mapRoute('fury', 'tower', undefined, 'ACH_FURY_TOWER')
  const submit = mapRoute('fury', 'tower', 841)
  const section = (path) => path.nodes.slice(path.nodes.indexOf(838))
  assert.deepEqual(section(heart), [838, 839, 601, 602, 600])
  assert.deepEqual(section(battle).slice(0, 5), [838, 843, 833, 840, 842])
  assert.deepEqual(section(submit), [838, 843, 833, 841])
  assert.deepEqual(
    routeExits(battle, battle.nodes.indexOf(833), full).map((exit) => exit.option),
    [840, 841],
  )
})

test('愤怒的三个来源分别保留战斗、解构和拾刀所需的前提', () => {
  for (const id of ['fury_12', 'fury_13', 'ACH_FURY_TOWER']) {
    const path = mapRoute('fury', 'tower', undefined, id)
    inOrder(path.nodes, [899, 670, 943, 380, 444, 838, 843, 847], id)
    assert.equal(path.nodes.includes(848), id !== 'fury_12', id)
    assert.ok(!path.nodes.includes(665), id)
    assert.ok(!path.nodes.includes(837))
  }
  inOrder(
    mapRoute('fury', 'tower', undefined, 'ACH_FURY_HEART').nodes,
    [943, 380, 446, 838, 839, 601, 600],
    '塔楼空手',
  )
  for (const id of ['fury_5', 'ACH_FURY_SAD_SLAY']) {
    const path = mapRoute('fury', 'adversary', undefined, id)
    inOrder(path.nodes, [862, 380, 444, 586, 588, 887], id)
    assert.ok(!path.nodes.includes(599))
  }
  assert.equal(mapRoute('fury', 'adversary', undefined, 'fury_3').status, 'note')
})

test('目标前缀和最终操作由分步攻略、地图和分享共同使用', () => {
  for (const [id, forbidden] of [
    ['spectre_11', 'dragon-reveal-identity'],
    ['spectre_12', 'dragon-reveal-identity'],
    ['damsel_16', 'happy-enter-happily-ever-after'],
  ]) {
    const target = memories.get(id)
    const key = target.target
    const origin = target.origin || variants[key][0].origin
    const steps = sharedSteps({ key, origin, targetId: id, target })
    assert.ok(!steps.some((step) => step.id === forbidden))
    assert.deepEqual(
      steps.map((s) => s.id),
      mapRoute(key, origin, undefined, id).steps.map((s) => s.id),
    )
  }
})

test('抵达小屋的记忆停在前往小屋的箭头，保留到达所需的分岔', () => {
  for (const [key, origin, id] of [
    ['thorn', 'witch', 'thorn_2'],
    ['den', 'beast', 'den_1'],
    ['grey', 'damsel', 'grey_2'],
  ]) {
    const route = mapRoute(key, origin, undefined, id)
    assert.equal(route.status, 'complete', id)
    assert.equal(route.action, eventTarget(id, origin).action.id)
    assert.equal(route.nodes.at(-1), eventPoint(eventTarget(id, origin)))
    const exits = route.visits.flatMap((_, index) => routeExits(route, index, full))
    assert.ok(exits.length > 0)
    assert.ok(
      exits.some((exit) => exit.recommended),
      id,
    )
  }
})

test('回放记忆先走到交付，再按对应结局定位到终局回合', () => {
  for (const [id, origin, end, via, avoid] of [
    ['razor_20', '', 159, [154, 158], []],
    ['stranger_12', '', 17, [14, 16], []],
    ['prisoner_17', '', 338, [335, 337], []],
    ['damsel_20', '', 89, [817], []],
    ['fury_20', 'tower', 592, [380], []],
    ['fury_20', 'adversary', 592, [380], []],
    ['dragon_20', 'spectre', 478, [476, 477], []],
    ['witch_19', '', 401, [395], [397]],
    ['witch_20', '', 401, [397], [395]],
    ['happy_19', 'damsel', 122, [115], [931]],
    ['happy_20', 'damsel', 122, [931], [115]],
  ]) {
    const path = mapRoute(memories.get(id).target, origin, undefined, id)
    assert.equal(path.nodes.at(-1), end, id)
    assert.equal(path.status, 'complete', id)
    assert.equal(eventTarget(id, origin).action.mode, 'replay', id)
    for (const point of via) assert.ok(path.nodes.includes(point), id + ' / ' + point)
    for (const point of avoid) assert.ok(!path.nodes.includes(point), id + ' / ' + point)
  }
})

test('囚徒及其后续入口从交谈、放下刀进入解救，保留带刀追问武器的分支', () => {
  for (const [key, origin, goal] of [
    ['prisoner', '', 'zch1_8'],
    ['prisoner', '', 'prisoner_4'],
    ['cage', 'prisoner', 'cage_5'],
    ['grey', 'prisoner', 'grey_1'],
  ]) {
    const path = mapRoute(key, origin, undefined, goal)
    inOrder(path.nodes, [26, 27, 30, 31, 32, 960, 965, 47], goal)
    assert.ok(!path.nodes.includes(29))
    assert.equal(locateRouteStep(key, origin, goal, 'prisoner-offer-rescue'), 32)
  }
  const question = mapRoute('zch1', '', 641)
  assert.ok(routeExits(question, question.nodes.indexOf(641), full).some((e) => e.destination === 852))
  const hesitation = mapRoute('zch1', '', 968)
  assert.ok(routeExits(hesitation, hesitation.nodes.indexOf(968), full).some((e) => e.destination === 31))
})

test('野兽第二次反击和牢笼空手交谈各自遵守当时的持刀状态', () => {
  const counter = pointByStableId.get('beast-counter-again')
  const attack = mapRoute('beast', '', counter)
  inOrder(attack.nodes, [237, 242, 243, 244, counter], '野兽持刀')
  const unarmed = mapRoute('beast', '', 244)
  assert.ok(!routeExits(unarmed, unarmed.nodes.indexOf(244), full).some((e) => e.option === counter))
  const talk = mapRoute('cage', 'prisoner', 980)
  inOrder(talk.nodes, [349, 447, 752, 738, 980], '牢笼空手')
  assert.deepEqual(
    routeExits(talk, talk.nodes.indexOf(738), full).map((e) => e.option),
    [980],
  )
  const armed = mapRoute('cage', 'prisoner', 741)
  assert.deepEqual(
    routeExits(armed, armed.nodes.indexOf(738), full).map((e) => e.option),
    [741],
  )
})

test('野兽第一次闪避后仍能通过下一次反击达成收集目标', () => {
  for (const goal of ['beast_13', 'ACH_BEAST_FIGHT']) {
    const path = mapRoute('beast', '', undefined, goal)
    const turn = path.nodes.indexOf(242)
    const dodge = (options) => routeExits(path, turn, full, options).find((exit) => exit.option === 243)
    assert.equal(dodge().returnsToTarget, 'yes', goal)
    assert.equal(dodge().recommended, false)
    const again = pointByStableId.get('beast-counter-again')
    const wounded = pointByStableId.get('beast-counter-after-wild')
    assert.equal(dodge({ allowed: (point) => point !== again }).returnsToTarget, 'unknown')
    assert.equal(dodge({ allowed: (point) => point !== again && point !== wounded }).returnsToTarget, 'no')
  }
})

test('野兽带刀受伤后，以本轮是否到过荒野判断反击的结果', () => {
  const follow = pointByStableId.get('beast-counter-after-wild')
  for (const wildEncountered of [true, false, undefined]) {
    const route = mapRoute('beast', '', follow, '', { conditions: { wildEncountered } })
    const before = route.nodes.indexOf(246)
    if (wildEncountered === undefined) assert.equal(route.issue, 'unknown')
    if (wildEncountered === false) assert.equal(route.issue, 'conflict')
    if (wildEncountered === true) {
      assert.equal(route.status, 'complete')
      inOrder(route.nodes, [237, 243, 245, 246, follow], '受伤后反击')
      const exits = routeExits(route, before, full)
      assert.ok(exits.some((exit) => exit.option === follow))
      assert.ok(!exits.some((exit) => exit.option === 252))
    }
  }
})
