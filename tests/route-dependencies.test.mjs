import assert from 'node:assert/strict'
import test from 'node:test'
import { findMapPath } from '../src/domain/map-path.ts'
import { routeDependencies, routeStateKey, traceStates } from '../tools/route-dependencies.mjs'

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

test('枚举具体次数，对照预览求路与分岔遍历对连续门槛的判断', () => {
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
  for (const first of guards)
    for (const middle of guards)
      for (const effect of [{}, { count }, { set: { [name]: 1 }, count }]) {
        const possible = values
          .filter((n) => matches(n, first) && matches(n, middle))
          .map((n) => (effect.count ? Math.min(limit, (effect.set?.[name] ?? n) + 1) : n))
        for (const final of guards) {
          const graph = network([
            [0, 1, { requires: requires(first) }],
            [1, 2, { requires: requires(middle), ...effect }],
            [2, 3, { requires: requires(final) }],
          ])
          const expected = possible.some((n) => matches(n, final))
          const plan = { graph, incoming: new Map(), waypoints: [], targets: [3], allows: () => true }
          const route = findMapPath(plan, start)
          const { states } = traceStates(graph, routeDependencies(graph), [start.point])
          const example = JSON.stringify({ first, middle, effect, final })
          assert.equal(!!route?.complete, expected, '预览 ' + example)
          assert.equal(states.has(3), expected, '分岔 ' + example)
        }
      }
})
