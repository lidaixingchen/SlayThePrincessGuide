import assert from 'node:assert/strict'
import test from 'node:test'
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
  }
  const key = routeStateKey(state, needs)
  assert.equal(key, routeStateKey({ ...state, conditions: { unrelated: 'reply' } }, needs))
  for (const fields of [{ origin: 'right' }, { last: ['b'] }, { phase: 'meeting' }, { pending: ['ask'] }])
    assert.notEqual(key, routeStateKey({ ...state, identity: { ...state.identity, ...fields } }, needs))
  assert.notEqual(key, routeStateKey({ ...state, assumptions: { answer: false } }, needs))
})
