import { applyPathRule, checkRequirement } from './map-path.ts'
import type { ConditionResult, MapConditions, MapValue, PathRequirement } from './map-path.ts'

export type FactTest = Pick<PathRequirement, 'name' | 'value' | 'min' | 'max'>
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

function checkFact(state: ActionFacts, test: FactTest): ConditionResult {
  const facts: MapConditions = projectedFacts(state)
  // Ren'Py 按 Python 的数值规则比较布尔值，真和假也可表示一和零。
  const actual: MapValue | undefined = facts[test.name]
  if (typeof actual === 'number' && typeof test.value === 'boolean')
    return actual === Number(test.value) ? 'satisfied' : 'conflict'
  if (
    typeof actual === 'boolean' &&
    (typeof test.value === 'number' || test.min !== undefined || test.max !== undefined)
  )
    return checkRequirement({ [test.name]: Number(actual) }, test)
  const known: ConditionResult = checkRequirement(facts, test)
  if (known !== 'unknown') return known
  let lower: number =
    test.name === 'deliveries' && typeof facts.deliveryMinimum === 'number'
      ? facts.deliveryMinimum
      : -Infinity
  let upper: number = Infinity
  for (const constraint of state.constraints ?? []) {
    if (constraint.name !== test.name) continue
    if (constraint.exclude && constraint.value === test.value) return 'conflict'
    if (constraint.min !== undefined) lower = Math.max(lower, constraint.min)
    if (constraint.max !== undefined) upper = Math.min(upper, constraint.max)
  }
  if (typeof test.value === 'number') {
    if (test.value < lower || test.value > upper) return 'conflict'
    if (lower === upper) return 'satisfied'
  }
  if (test.min !== undefined || test.max !== undefined) {
    const min: number = test.min ?? -Infinity
    const max: number = test.max ?? Infinity
    if (upper < min || lower > max) return 'conflict'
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
  const { name, value, min, max }: FactTest = test
  if (value !== undefined && (truth || typeof value === 'boolean')) {
    return {
      ...state,
      preview: true,
      assumptions: { ...state.assumptions, [name]: truth ? value : !value },
    }
  }
  const inverse: FactConstraint =
    min !== undefined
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
    ? prior === true || other === true
      ? true
      : prior === false && other === false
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
      if (typeof test.value === 'number') constraints.push({ ...test, value: test.value + add })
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
