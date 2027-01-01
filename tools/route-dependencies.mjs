import { applyPathRule, requirementInputs } from '../src/domain/map-path.ts'
import { checkGuard, underGuard } from '../src/domain/route-conditions.ts'

// 沿每一条边反向传递后续读到的事实。只有与旧值无关的赋值才能截断依赖。
export function routeDependencies(graph, reads = new Map()) {
  const needs = new Map()
  function fields(point) {
    if (!needs.has(point)) needs.set(point, new Set(reads.get(point)))
    return needs.get(point)
  }
  for (const [point, edges] of graph) {
    const names = fields(point)
    for (const { to, rule } of edges) {
      fields(to)
      for (const { name } of rule?.requires ?? []) {
        names.add(name)
        for (const input of requirementInputs(name)) names.add(input)
      }
      if (rule?.count && rule.set?.[rule.count.name] === undefined) names.add(rule.count.name)
    }
  }
  let changed
  do {
    changed = false
    for (const [source, edges] of graph) {
      const names = needs.get(source)
      const before = names.size
      for (const { to, rule } of edges)
        for (const name of needs.get(to)) if (rule?.set?.[name] === undefined) names.add(name)
      if (names.size !== before) changed = true
    }
  } while (changed)
  return needs
}

function projection(fields, names) {
  return Object.fromEntries(
    Object.entries(fields ?? {})
      .filter(([name]) => names?.has(name))
      .sort(),
  )
}

export function requiredState(state, needs) {
  const names = needs.get(state.point)
  return {
    ...state,
    conditions: projection(state.conditions, names),
    assumptions: projection(state.assumptions, names),
    constraints: (state.constraints ?? []).filter((test) => names?.has(test.name)),
  }
}

export function routeStateKey(state, needs) {
  const { point, conditions, assumptions, constraints, identity, unconfirmed } = requiredState(state, needs)
  return JSON.stringify([point, conditions, assumptions, constraints, identity, unconfirmed])
}

// 条件不全时只保留使这条边成立的假设。事实被覆写后，之前对它的限制随之失效。
export function stepState(state, edge) {
  let current = { facts: state.conditions, assumptions: state.assumptions, constraints: state.constraints }
  let unconfirmed = state.unconfirmed
  for (const { name, value, min, max } of edge.rule?.requires ?? []) {
    const test = { name, value, min, max }
    const status = checkGuard(current, test)
    if (status === 'conflict') return
    if (status === 'unknown') {
      unconfirmed = true
      ;[current] = underGuard(current, test, true)
    }
  }
  const assumptions = { ...current.assumptions }
  const written = new Set(Object.keys(edge.rule?.set ?? {}))
  if (edge.rule?.count?.name === 'fightRound') written.add('fightComplete')
  for (const key of written) delete assumptions[key]
  return {
    point: edge.to,
    conditions: applyPathRule(current.facts, edge.rule),
    unconfirmed,
    assumptions,
    constraints: (current.constraints ?? []).filter(({ name }) => !written.has(name)),
  }
}

export function traceStates(
  graph,
  needs,
  roots,
  standalone = [],
  identify = () => ({}),
  enter = (state) => state,
) {
  const visited = new Set()
  const queue = []
  const reached = new Set()
  function enqueue(next, previous) {
    const identity = identify(next.point, previous, next)
    const state = requiredState(enter({ ...next, identity }, previous), needs)
    const key = routeStateKey(state, needs)
    if (visited.has(key)) return
    visited.add(key)
    queue.push({ ...state, previous })
  }
  for (const point of roots) enqueue({ point, conditions: {}, unconfirmed: false })
  for (const point of standalone) enqueue({ point, conditions: {}, unconfirmed: true })
  for (const state of queue) {
    for (const edge of graph.get(state.point) ?? []) {
      const next = stepState(state, edge)
      if (!next) continue
      reached.add(edge)
      enqueue(next, state)
    }
  }
  return { states: Map.groupBy(queue, (state) => state.point), standalone, reached }
}
