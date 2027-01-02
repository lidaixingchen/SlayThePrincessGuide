import assert from 'node:assert/strict'
import test from 'node:test'
import { findMapPath } from '../src/domain/map-path.ts'
import { mapRoute, routeExits, vertices, walkMapRoute } from '../src/domain/navigation.ts'
import { routeDependencies, routeStateKey, stepState, traceStates } from '../tools/route-dependencies.mjs'

function network(edges) {
  const graph = new Map()
  for (const [from, to, rule] of edges) {
    if (!graph.has(from)) graph.set(from, [])
    graph.get(from).push({ from, to, rule })
  }
  return graph
}

test('两条来路汇合时分别验证，只有获得许可的来路能通过后续菜单', () => {
  const graph = network([
    ['start', 'wait', { set: { allowed: false } }],
    ['start', 'ask', { set: { allowed: true } }],
    ['wait', 'chapter'],
    ['ask', 'chapter'],
    ['chapter', 'house'],
    ['house', 'exit', { requires: [{ name: 'allowed', value: true }] }],
  ])
  const needs = routeDependencies(graph)
  const { states } = traceStates(graph, needs, ['start'], [], (point, previous) => ({
    origin: point === 'ask' || point === 'wait' ? point : previous?.identity.origin,
  }))
  assert.deepEqual(
    states.get('chapter').map((state) => state.identity.origin),
    ['wait', 'ask'],
  )
  assert.deepEqual(
    states.get('house').map((state) => state.conditions.allowed),
    [false, true],
  )
  assert.deepEqual(
    states.get('exit').map((state) => state.identity.origin),
    ['ask'],
  )
  assert.ok(!needs.get('start').has('allowed'))
})

test('旧值在明确赋值处停止传播，自增需要读到此前计数，未知条件只能沿相容的分支推进', () => {
  const graph = network([
    ['entry', 'table', { set: { blade: true, stage: 0 } }],
    ['table', 'room', { count: { name: 'stage', limit: 2 } }],
    [
      'room',
      'offer',
      {
        requires: [
          { name: 'blade', value: true },
          { name: 'deliveries', min: 2 },
        ],
      },
    ],
    ['offer', 'closed', { requires: [{ name: 'deliveries', max: 1 }] }],
    ['offer', 'open', { requires: [{ name: 'deliveries', min: 2 }] }],
  ])
  const needs = routeDependencies(graph)
  assert.ok(needs.get('table').has('stage'))
  assert.ok(needs.get('entry').has('deliveryMinimum'))
  assert.ok(!needs.get('entry').has('blade'))
  assert.ok(!needs.get('entry').has('stage'))
  const { states } = traceStates(graph, needs, ['entry'])
  assert.ok(!states.has('closed'))
  assert.equal(states.get('open').length, 1)
  assert.ok(states.get('open')[0].unconfirmed)
})

test('进章和地图遍历共用状态比较，入口、上次操作、阶段、待执行操作与互斥假设分别保留', () => {
  const needs = new Map([['room', new Set(['answer'])]])
  const state = {
    point: 'room',
    identity: { origin: 'left', last: ['a'], phase: 'chapter', pending: ['give'] },
    conditions: { unrelated: 'question' },
    assumptions: { answer: true },
    constraints: [],
    unconfirmed: false,
  }
  const key = routeStateKey(state, needs)
  assert.equal(key, routeStateKey({ ...state, conditions: { unrelated: 'reply' } }, needs))
  for (const fields of [{ origin: 'right' }, { last: ['b'] }, { phase: 'meeting' }, { pending: ['ask'] }])
    assert.notEqual(key, routeStateKey({ ...state, identity: { ...state.identity, ...fields } }, needs))
  assert.notEqual(key, routeStateKey({ ...state, assumptions: { answer: false } }, needs))
  assert.notEqual(key, routeStateKey({ ...state, constraints: [{ name: 'answer', value: true }] }, needs))
  assert.notEqual(key, routeStateKey({ ...state, unconfirmed: true }, needs))
})

test('相同来路与已知事实下，互斥的数值约束仍各自走到相符出口', () => {
  const lower = { name: 'deliveries', min: 2 }
  const upper = { name: 'deliveries', max: 1 }
  const graph = network([
    ['start', 'menu', { requires: [lower] }],
    ['start', 'menu', { requires: [upper] }],
    ['menu', 'blocked', { requires: [lower] }],
    ['menu', 'caught', { requires: [upper] }],
  ])
  const { states } = traceStates(graph, routeDependencies(graph), ['start'])
  assert.deepEqual(
    states
      .get('menu')
      .map(({ conditions, assumptions, unconfirmed }) => [conditions, assumptions, unconfirmed]),
    [
      [{}, {}, true],
      [{}, {}, true],
    ],
  )
  for (const [point, constraint] of [
    ['blocked', lower],
    ['caught', upper],
  ]) {
    assert.deepEqual(
      states
        .get(point)
        .map(({ previous }) => previous.constraints.map(({ name, min, max }) => [name, min, max])),
      [[[constraint.name, constraint.min, constraint.max]]],
      point,
    )
  }
})

test('交锋计数清除旧的完成标记，同时保留下一轮重新判断所读的事实', () => {
  const graph = network([
    ['before', 'counted', { count: { name: 'fightRound', limit: 5 } }],
    ['counted', 'exit', { requires: [{ name: 'fightComplete', value: true }] }],
  ])
  const needs = routeDependencies(graph)
  assert.ok(needs.get('counted').has('fightComplete'))
  assert.deepEqual(needs.get('before'), new Set(['fightRound', 'firstMound']))
})

test('分岔遍历在累加后按新次数选择出口，假设、区间和重设均遵守计数上限', () => {
  const name = 'tries'
  const count = { name, limit: 3 }
  const values = [0, 1, 2, 3, 4]
  for (const [guards, rule, expected] of [
    [[{ value: 2 }], { count }, [3]],
    [[{ min: 2, max: 3 }], { count }, [3]],
    [[{ min: 1 }, { max: 2 }], { count }, [2, 3]],
    [[{ max: 1 }], { count }, [1, 2]],
    [[{ min: 2 }], { set: { tries: 0 }, count }, [1]],
    [[{ value: 3 }], { count }, [3]],
  ]) {
    const graph = network([
      ['start', 'first', { requires: guards.map((guard) => ({ name, ...guard })) }],
      ['first', 'next', rule],
      ...values.map((value) => ['next', value, { requires: [{ name, value }] }]),
    ])
    const { states } = traceStates(graph, routeDependencies(graph), ['start'])
    assert.deepEqual(
      values.filter((value) => states.has(value)),
      expected,
      JSON.stringify({ guards, rule }),
    )
    assert.ok(states.get('next')[0].unconfirmed)
  }
})

test('枚举具体次数，对照预览求路、来路恢复与分岔遍历对连续门槛的判断', () => {
  const name = 'tries'
  const limit = 3
  const count = { name, limit }
  const values = Array.from({ length: limit + 2 }, (_, n) => n)
  const guards = [
    {},
    ...values.flatMap((n) => [{ value: n }, { min: n }, { max: n }, { min: n, max: n + 1 }]),
  ]
  const matches = (n, { min = 0, max = Infinity, value = n }) => n >= min && n <= max && n === value
  const requires = (guard) => (Object.keys(guard).length ? [{ name, preview: true, ...guard }] : [])
  const start = { point: 0, next: 0, conditions: {} }
  const positions = [0, 1, 2, 3].map((point) => vertices[point].id)
  const effects = [{}, { count }, { set: { [name]: 1 } }, { set: { [name]: 1 }, count }]
  const cases = guards.flatMap((guard) => effects.map((effect) => ({ guard, effect })))
  function advance(input, { guard, effect }) {
    return input
      .filter((n) => matches(n, guard))
      .map((n) => effect.set?.[name] ?? n)
      .map((n) => (effect.count ? Math.min(limit, n + 1) : n))
  }
  for (const first of cases) {
    const initial = advance(values, first)
    for (const middle of cases) {
      const possible = advance(initial, middle)
      for (const final of guards) {
        const graph = network([
          [0, 1, { requires: requires(first.guard), ...first.effect }],
          [1, 2, { requires: requires(middle.guard), ...middle.effect }],
          [2, 3, { requires: requires(final) }],
        ])
        const outcomes = possible.filter((n) => matches(n, final))
        const expected = outcomes.length > 0
        const plan = { graph, incoming: new Map(), waypoints: [], targets: [3], allows: () => true }
        const route = findMapPath(plan, start)
        const original = { plan, target: plan.targets[0], visits: [start] }
        const restored = walkMapRoute(original, positions)
        const { states } = traceStates(graph, routeDependencies(graph), [start.point])
        const example = JSON.stringify({ first, middle, final })
        assert.equal(!!route?.complete, expected, '预览 ' + example)
        assert.equal(states.has(3), expected, '分岔 ' + example)
        assert.equal(restored !== original, expected, '恢复 ' + example)
        const sample = route?.visits.at(-1)?.conditions[name]
        if (sample !== undefined) assert.ok(outcomes.includes(sample), '示例次数 ' + example)
      }
    }
  }
})

test('幽灵章从空手抓住她的分岔恢复后，只保留相容的出口，推定值不写进事实', () => {
  const route = mapRoute('spectre')
  const from = route.plan.graph
  const byRef = (ref) => [...from.values()].flat().find((edge) => edge.rule?.ref === ref)
  const grab = byRef('spectre_encounter:75-78')
  const armed = byRef('spectre_hostile:278-279')
  const unarmed = byRef('spectre_hostile:344-345')
  const trail = [grab.from, grab.to, armed.from].map((point) => vertices[point].id)
  const restored = walkMapRoute(mapRoute('spectre', '', armed.from), trail)
  assert.deepEqual(restored.nodes, [grab.from, grab.to, armed.from])
  assert.equal(restored.visits.at(-1).conditions.blade, undefined)
  const exits = routeExits(restored, restored.visits.length - 1, 4)
  assert.ok(exits.some((exit) => exit.option === unarmed.to))
  assert.ok(!exits.some((exit) => exit.option === armed.to))
  const target = mapRoute('spectre', '', armed.to)
  assert.ok(walkMapRoute(target, [...trail, vertices[armed.to].id]) === target)
})

test('按图线遍历同一条件在赋值前出现互斥要求的来路，三种判断都排除', () => {
  const { graph } = mapRoute('spectre').plan
  const checked = new Set()
  for (const first of [...graph.values()].flat()) {
    for (const { name, value } of first.rule?.requires ?? []) {
      const changes = (edge) => Object.hasOwn(edge.rule?.set ?? {}, name) || edge.rule?.count?.name === name
      if (value === undefined || changes(first)) continue
      const queue = [[first]]
      const seen = new Set([first.from, first.to])
      for (const path of queue) {
        for (const edge of graph.get(path.at(-1).to) ?? []) {
          const next = [...path, edge]
          if (
            edge.rule?.requires?.some((q) => q.name === name && q.value !== undefined && q.value !== value)
          ) {
            const points = [first.from, ...next.map((part) => part.to)]
            if (new Set(points).size !== points.length) continue
            const section = Map.groupBy(next, (part) => part.from)
            const target = edge.to
            const plan = {
              graph: section,
              incoming: new Map(),
              waypoints: [],
              targets: [target],
              allows: () => true,
            }
            const start = { point: first.from, next: 0, conditions: {} }
            const trail = points.map((point) => vertices[point].id)
            const original = { plan, target, visits: [start] }
            const label = [name, first.rule.ref, edge.rule.ref].join(' → ')
            assert.equal(findMapPath(plan, start, { allowUnknown: true }), undefined, label)
            assert.ok(walkMapRoute(original, trail) === original, label)
            const { states } = traceStates(section, routeDependencies(section), [first.from])
            assert.ok(!states.has(target), label)
            checked.add(name)
          }
          if (changes(edge) || seen.has(edge.to)) continue
          seen.add(edge.to)
          queue.push(next)
        }
      }
    }
  }
  assert.ok(checked.has('blade'))
  assert.ok(checked.has('prisonerPosition'))
})

test('起始次数未知时，只把沿途累加必然满足的门槛当作已知', () => {
  const name = 'tries'
  const limit = 2
  const count = { name, limit }
  const start = { point: 0, next: 0, conditions: {} }
  const counted = stepState(start, { to: 1, rule: { count } })
  for (const [test, expected] of [
    [{ min: 1 }, true],
    [{ value: limit }, false],
    [{ max: limit }, true],
  ]) {
    const rule = { requires: [{ name, ...test }] }
    const graph = network([
      [0, 1, { count }],
      [1, 2, rule],
    ])
    const plan = { graph, incoming: new Map(), waypoints: [], targets: [2], allows: () => true }
    const result = findMapPath(plan, start)
    const reached = stepState(counted, { to: 2, rule })
    assert.equal(!!result?.complete, expected, JSON.stringify(test))
    assert.equal(reached.unconfirmed, !expected)
    assert.equal(reached.conditions[name], undefined)
  }
  const capped = stepState(counted, { to: 2, rule: { count } })
  const final = stepState(capped, { to: 3, rule: { requires: [{ name, value: limit }] } })
  assert.equal(final.unconfirmed, false)
  assert.deepEqual(final.conditions, {})
})

test('回推一个计数的示例时，仍能依据另一计数已经保证的下界通过同一箭头', () => {
  const attempts = { name: 'attempts', min: 1, preview: true }
  const counted = { name: 'answers', limit: 2 }
  const graph = network([
    [0, 1, { count: counted }],
    [1, 2, { requires: [{ name: counted.name, min: 1 }, attempts] }],
    [2, 3, { requires: [{ ...attempts, min: 2 }] }],
    [3, 4, { requires: [{ ...attempts, min: 3 }] }],
  ])
  const plan = { graph, incoming: new Map(), waypoints: [], targets: [4], allows: () => true }
  const start = { point: 0, next: 0, conditions: {} }
  const result = findMapPath(plan, start)
  assert.ok(result?.complete)
  assert.deepEqual(result.visits[1].assumptions, { attempts: 3 })
  assert.equal(result.visits.at(-1).conditions.answers, undefined)
  assert.ok(traceStates(graph, routeDependencies(graph), [start.point]).states.has(4))
})

test('重复操作沿实际计数自环逐次推进，卡片合并反复核对过的同一个条件', () => {
  const { graph } = mapRoute('damsel').plan
  const edges = [...graph.values()].flat()
  const repeats = edges.filter((edge) => edge.from === edge.to && edge.rule?.count)
  assert.ok(repeats.length)
  for (const repeat of repeats) {
    const { name, limit } = repeat.rule.count
    const incoming = edges.find((edge) => edge.to === repeat.from && edge.from !== repeat.from)
    const point = incoming.from
    const entry = mapRoute(vertices[point].key, '', point)
    for (let count = 0; count < limit; count++) {
      const start = { point, next: 0, conditions: { blade: true, [name]: count } }
      const route = { ...entry, nodes: [point], visits: [start], segments: [], clue: true }
      const exit = routeExits(route, 0, 4).find((candidate) => candidate.option === repeat.from)
      assert.ok(exit, repeat.rule.ref)
      assert.deepEqual(
        exit.segments.map((part) => part.to),
        [...exit.via, exit.destination],
      )
      assert.equal(exit.segments.filter((part) => part === repeat).length, limit - count - 1)
      const guards = exit.conditions.map((item) => JSON.stringify(item))
      assert.equal(new Set(guards).size, guards.length, name)
      const enumerated = exit.segments.reduce(stepState, start)
      const trail = [point, ...exit.via, exit.destination].map((node) => vertices[node].id)
      const restored = walkMapRoute({ ...route, target: exit.destination }, trail)
      assert.equal(exit.outcome[name], limit)
      assert.deepEqual(restored.visits.at(-1).conditions, exit.outcome)
      assert.deepEqual(enumerated.conditions, exit.outcome)
    }
  }
})

test('同一图线的条件同时成立，改变持刀状态后可按新值前进', () => {
  const armed = { name: 'blade', value: true, preview: true }
  const unarmed = { ...armed, value: false }
  for (const [first, second, expected] of [
    [{ requires: [unarmed, armed] }, {}, false],
    [{ requires: [unarmed], set: { blade: true } }, { requires: [armed] }, true],
    [{ requires: [unarmed] }, { requires: [armed] }, false],
  ]) {
    const graph = network([
      [0, 1, first],
      [1, 2, second],
    ])
    const plan = { graph, incoming: new Map(), targets: [2], waypoints: [], allows: () => true }
    const start = { point: 0, next: 0, conditions: {} }
    const original = { plan, visits: [start], target: 2 }
    const path = [0, 1, 2].map((point) => vertices[point].id)
    assert.equal(!!findMapPath(plan, start)?.complete, expected)
    assert.equal(walkMapRoute(original, path) !== original, expected)
    assert.equal(traceStates(graph, routeDependencies(graph), [0]).states.has(2), expected)
  }
})
