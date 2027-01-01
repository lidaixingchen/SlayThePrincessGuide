import { applyPathRule, checkRequirement } from './map-path.ts'
import type { ConditionResult, MapConditions, MapValue, PathRequirement } from './map-path.ts'
import { booleanFact, numericFact } from './route-facts.ts'

export interface FactTest extends Pick<PathRequirement, 'name' | 'value' | 'min' | 'max'> {
  truthy?: boolean
}
export type RouteGuard =
  | boolean
  | FactTest
  | { left: string; above: string }
  | { not: RouteGuard }
  | { all: RouteGuard[] }
  | { any: RouteGuard[] }
export interface FactConstraint extends FactTest {
  exclude?: boolean
}
export interface ActionFacts {
  facts: MapConditions
  chapterHistory?: MapConditions
  assumptions?: MapConditions
  constraints?: readonly FactConstraint[]
  preview?: boolean
}
export interface OrderedEffect {
  name: string
  initial?: MapValue
  copy?: string
  or?: string
  set?: MapValue
  add?: number
  unknown?: boolean
}

export function projectedFacts(state: ActionFacts): MapConditions {
  if (!state.assumptions || !Object.keys(state.assumptions).length) return state.facts
  const result: Partial<Record<string, MapValue>> = { ...state.facts, ...state.assumptions }
  if (state.assumptions.deliveries !== undefined) delete result.deliveryMinimum
  else if (state.assumptions.deliveryMinimum !== undefined) delete result.deliveries
  return result
}

function scriptValue(value: MapValue | undefined): number | string | undefined {
  return typeof value === 'boolean' ? Number(value) : value
}

function checkFact(state: ActionFacts, test: FactTest): ConditionResult {
  const facts: MapConditions = projectedFacts(state)
  // Ren'Py 按 Python 的数值规则比较布尔值，真和假也可表示一和零。
  const actual: MapValue | undefined = facts[test.name]
  if (test.truthy !== undefined && actual !== undefined)
    return Boolean(actual) === test.truthy ? 'satisfied' : 'conflict'
  if (typeof actual === 'number' && typeof test.value === 'boolean')
    return actual === Number(test.value) ? 'satisfied' : 'conflict'
  if (
    typeof actual === 'boolean' &&
    (typeof test.value === 'number' || test.min !== undefined || test.max !== undefined)
  )
    return checkRequirement({ [test.name]: Number(actual) }, test)
  const known: ConditionResult = test.truthy === undefined ? checkRequirement(facts, test) : 'unknown'
  if (known !== 'unknown') return known
  let lower: number =
    test.name === 'deliveries' && typeof facts.deliveryMinimum === 'number'
      ? facts.deliveryMinimum
      : -Infinity
  let upper: number = Infinity
  const excluded: Set<number | string> = new Set()
  const target: number | string | undefined = scriptValue(test.value)
  for (const constraint of state.constraints ?? []) {
    if (constraint.name !== test.name) continue
    const value: number | string | undefined = scriptValue(constraint.value)
    if (constraint.exclude && value !== undefined) excluded.add(value)
    else if (typeof value === 'number') {
      lower = Math.max(lower, value)
      upper = Math.min(upper, value)
    }
    if (constraint.truthy !== undefined) {
      if (test.truthy !== undefined) return constraint.truthy === test.truthy ? 'satisfied' : 'conflict'
      if (test.value !== undefined && Boolean(test.value) !== constraint.truthy) return 'conflict'
      if (numericFact(test.name)) {
        if (constraint.truthy) excluded.add(0)
        else {
          lower = Math.max(lower, 0)
          upper = Math.min(upper, 0)
        }
      }
    }
    if (constraint.min !== undefined) lower = Math.max(lower, constraint.min)
    if (constraint.max !== undefined) upper = Math.min(upper, constraint.max)
  }
  if (target !== undefined && excluded.has(target)) return 'conflict'
  while (excluded.has(lower)) lower++
  while (excluded.has(upper)) upper--
  if (test.truthy !== undefined) {
    if (lower > 0 || upper < 0 || (excluded.has(0) && numericFact(test.name)))
      return test.truthy ? 'satisfied' : 'conflict'
    if (lower === 0 && upper === 0) return test.truthy ? 'conflict' : 'satisfied'
  }
  if (typeof target === 'number') {
    if (target < lower || target > upper) return 'conflict'
    if (lower === upper) return 'satisfied'
  }
  if (test.min !== undefined || test.max !== undefined) {
    const min: number = test.min ?? -Infinity
    const max: number = test.max ?? Infinity
    let first: number = Math.max(lower, min)
    while (excluded.has(first)) first++
    if (first > Math.min(upper, max)) return 'conflict'
    if (lower >= min && upper <= max) return 'satisfied'
  }
  return 'unknown'
}

export function checkGuard(state: ActionFacts, guard: RouteGuard): ConditionResult {
  if (typeof guard === 'boolean') return guard ? 'satisfied' : 'conflict'
  if ('above' in guard) {
    const facts: MapConditions = projectedFacts(state)
    const left: MapValue | undefined = facts[guard.left]
    const right: MapValue | undefined = facts[guard.above]
    if (typeof left === 'number' && typeof right === 'number')
      return left > right ? 'satisfied' : 'conflict'
    return checkFact(state, { name: guard.left + '>' + guard.above, value: true })
  }
  if ('name' in guard) return checkFact(state, guard)
  if ('not' in guard) {
    const result: ConditionResult = checkGuard(state, guard.not)
    return result === 'unknown' ? result : result === 'satisfied' ? 'conflict' : 'satisfied'
  }
  const all: boolean = 'all' in guard
  const tests: RouteGuard[] = 'all' in guard ? guard.all : guard.any
  const decisive: ConditionResult = all ? 'conflict' : 'satisfied'
  let result: ConditionResult = all ? 'satisfied' : 'conflict'
  for (const test of tests) {
    const status: ConditionResult = checkGuard(state, test)
    if (status === decisive) return status
    if (status === 'unknown') result = 'unknown'
  }
  return result
}

function assume<T extends ActionFacts>(state: T, test: FactTest, truth: boolean): T {
  const { name, min, max, truthy }: FactTest = test
  // 只有取值限于真假的标记才能直接取反。计数器不等于一时仍可能是二。
  const flag: boolean = booleanFact(name)
  const value: MapValue | undefined = flag ? (test.value ?? truthy) : test.value
  if (value !== undefined && (truth || (flag && typeof value === 'boolean'))) {
    return {
      ...state,
      preview: true,
      assumptions: { ...state.assumptions, [name]: truth ? value : !value },
    }
  }
  const inverse: FactConstraint =
    truthy !== undefined
      ? { name, truthy: !truthy }
      : min !== undefined
        ? { name, max: min - 1 }
        : max !== undefined
          ? { name, min: max + 1 }
          : { name, value, exclude: true }
  return { ...state, preview: true, constraints: [...(state.constraints ?? []), truth ? test : inverse] }
}

// “甲或乙”在甲为真时无需假定乙。第二组只保留甲为假且乙为真的来路。
export function underGuard<T extends ActionFacts>(state: T, guard: RouteGuard, truth: boolean): T[] {
  const result: ConditionResult = checkGuard(state, guard)
  if (result !== 'unknown') return (result === 'satisfied') === truth ? [state] : []
  if (typeof guard === 'boolean') return []
  if ('above' in guard) return [assume(state, { name: guard.left + '>' + guard.above, value: true }, truth)]
  if ('name' in guard) {
    if (!truth && guard.min !== undefined && guard.max !== undefined)
      return underGuard(
        state,
        {
          all: [
            { name: guard.name, min: guard.min },
            { name: guard.name, max: guard.max },
          ],
        },
        false,
      )
    return [assume(state, guard, truth)]
  }
  if ('not' in guard) return underGuard(state, guard.not, !truth)
  const requireEvery: boolean = 'all' in guard === truth
  const terms: RouteGuard[] = 'all' in guard ? guard.all : guard.any
  const accepted: T[] = []
  let pending: T[] = [state]
  for (const term of terms) {
    if (!requireEvery) accepted.push(...pending.flatMap((item: T): T[] => underGuard(item, term, truth)))
    pending = pending.flatMap((item: T): T[] => underGuard(item, term, requireEvery ? truth : !truth))
    if (!pending.length) break
  }
  return requireEvery ? pending : accepted
}

export function applyEffect<T extends ActionFacts>(input: T, effect: OrderedEffect, ref: string): T {
  const { name, add }: OrderedEffect = effect
  const prior: MapValue | undefined = projectedFacts(input)[name]
  if (
    effect.initial !== undefined &&
    (prior !== undefined || input.constraints?.some((item: FactConstraint): boolean => item.name === name))
  )
    return input
  if (input.chapterHistory?.[name] !== undefined) {
    const history: Partial<Record<string, MapValue>> = { ...input.chapterHistory }
    delete history[name]
    input = { ...input, chapterHistory: history }
  }
  const other: MapValue | undefined = effect.or ? projectedFacts(input)[effect.or] : undefined
  const value: MapValue | undefined = effect.or
    ? Boolean(prior) || Boolean(other)
      ? true
      : prior !== undefined && other !== undefined
        ? false
        : undefined
    : effect.copy
      ? projectedFacts(input)[effect.copy]
      : add === undefined
        ? (effect.set ?? effect.initial)
        : typeof prior === 'number' || typeof prior === 'boolean'
          ? Number(prior) + add
          : undefined
  const assumptions: Partial<Record<string, MapValue>> = { ...input.assumptions }
  const assumed: boolean =
    (add !== undefined && input.assumptions?.[name] !== undefined) ||
    (!!effect.copy && input.assumptions?.[effect.copy] !== undefined) ||
    (!!effect.or &&
      (input.assumptions?.[effect.or] !== undefined || input.assumptions?.[name] !== undefined))
  const facts: Partial<Record<string, MapValue>> =
    value === undefined || name === 'deliveries' || assumed ? { ...input.facts } : input.facts
  delete assumptions[name]
  for (const key of Object.keys(assumptions)) {
    if (key.includes('>') && key.split('>').includes(name)) delete assumptions[key]
  }
  if (name === 'deliveries') {
    if (value === undefined && add !== undefined && typeof assumptions.deliveryMinimum === 'number') {
      assumptions.deliveryMinimum += add
      delete facts.deliveryMinimum
    } else {
      delete assumptions.deliveryMinimum
      if (value === undefined && add !== undefined && typeof facts.deliveryMinimum === 'number')
        facts.deliveryMinimum += add
      else delete facts.deliveryMinimum
    }
  }
  const constraints: FactConstraint[] = []
  for (const test of input.constraints ?? []) {
    if (test.name !== name) constraints.push(test)
    else if (add !== undefined && value === undefined) {
      if (test.min !== undefined) constraints.push({ name, min: test.min + add })
      if (test.max !== undefined) constraints.push({ name, max: test.max + add })
      // 加法只接受数值。真假约束分别排除或限定旧值为零，再平移到新值。
      const numeric: number | string | undefined = scriptValue(test.value)
      if (test.truthy !== undefined) constraints.push({ name, value: add, exclude: test.truthy })
      else if (typeof numeric === 'number')
        constraints.push({ name, value: numeric + add, exclude: test.exclude })
    }
  }
  if (value === undefined) delete facts[name]
  else if (assumed) {
    delete facts[name]
    assumptions[name] = value
  } else
    return {
      ...input,
      facts: applyPathRule(facts, { ref, set: { [name]: value } }),
      assumptions,
      constraints,
    }
  return { ...input, facts, assumptions, constraints }
}
