import script from '../data/route-stops.json' with { type: 'json' }
import rules from '../data/map-path-rules.json' with { type: 'json' }
import { CAPACITY, LAST_EMPTY } from './planner.ts'
import type { MapConditions, MapValue, PathRule } from './map-path.ts'
import type { OrderedEffect } from './route-conditions.ts'

// 存档中既有脚本变量，也有图上的同行声音和计数。按赋值来源识别各自允许的类型。
function factTypes(): Map<string, Set<string>> {
  const types: Map<string, Set<string>> = new Map()
  function register(name: string, sample: MapValue): void {
    const accepted: Set<string> = types.get(name) ?? new Set()
    accepted.add(typeof sample)
    types.set(name, accepted)
  }
  function registerFacts(facts: MapConditions): void {
    for (const [name, value] of Object.entries(facts)) if (value !== undefined) register(name, value)
  }
  registerFacts(script.defaults)
  const nodes: readonly { effects?: readonly OrderedEffect[] }[] = Object.values(script.nodes) as {
    effects?: OrderedEffect[]
  }[]
  for (const node of nodes) {
    for (const effect of node.effects ?? []) {
      // 脚本允许先用布尔值初始化，随后累加为数字。
      if (effect.initial !== undefined) register(effect.name, effect.initial)
      if (effect.set !== undefined) register(effect.name, effect.set)
      if (effect.add !== undefined) register(effect.name, effect.add)
    }
  }
  const points: PathRule[] = Object.values(rules.points) as unknown as PathRule[]
  const edges: PathRule[] = Object.values(rules.connections).flatMap((group: object): PathRule[] =>
    Object.values(group),
  )
  for (const rule of [...points, ...edges]) {
    if (rule.set) registerFacts(rule.set)
    if (rule.count) register(rule.count.name, rule.count.limit)
    for (const req of rule.requires ?? []) register(req.name, req.value ?? req.min ?? req.max!)
  }
  registerFacts({ deliveryMinimum: 0, clarityWaited: false, wraithVoice: '', wildVoice: '' })
  return types
}

let acceptedTypes: Map<string, Set<string>> | undefined

export function booleanFact(name: string): boolean {
  acceptedTypes ??= factTypes()
  const types: Set<string> | undefined = acceptedTypes.get(name)
  return types?.size === 1 && types.has('boolean')
}

export function numericFact(name: string): boolean {
  acceptedTypes ??= factTypes()
  const types: Set<string> | undefined = acceptedTypes.get(name)
  return types !== undefined && types.has('number') && !types.has('string')
}

export function validRouteFacts(facts: MapConditions): boolean {
  if (!facts || typeof facts !== 'object' || Array.isArray(facts)) return false
  acceptedTypes ??= factTypes()
  for (const [key, value] of Object.entries(facts)) {
    if (
      !acceptedTypes.get(key)?.has(typeof value) ||
      (typeof value === 'number' && !Number.isSafeInteger(value))
    )
      return false
  }
  const { deliveries, deliveryMinimum, emptyReturns, cruelMirrorReplies }: MapConditions = facts
  if (deliveries !== undefined && deliveryMinimum !== undefined) return false
  const count: MapValue | undefined = deliveries ?? deliveryMinimum
  if (typeof count === 'number' && (count < 0 || count > CAPACITY)) return false
  if (typeof emptyReturns === 'number' && (emptyReturns < 0 || emptyReturns > LAST_EMPTY)) return false
  return typeof cruelMirrorReplies !== 'number' || cruelMirrorReplies >= 0
}
