import pathRules from '../data/map-path-rules.json' with { type: 'json' }
import graph from '../data/route-stops.json' with { type: 'json' }
import passages from '../data/walk-passages.json' with { type: 'json' }
import { menuOperations } from './route-bindings.ts'
import { applyEffect, checkGuard } from './route-conditions.ts'
import type { ActionFacts, RouteGuard } from './route-conditions.ts'
import { requirementInputs } from './map-path.ts'
import type { MapConditions, MapValue, ConditionResult } from './map-path.ts'
import type { Program, RouteStop, Transition, TransitionNode } from './route-operations.ts'

interface Passage {
  option: string
  when: RouteGuard
  next: string
}
interface WalkPassages {
  menus: Readonly<Record<string, readonly Passage[]>>
  nodes: Program['nodes']
  boundaries: Readonly<Record<string, readonly string[]>>
}
const extra: WalkPassages = passages as unknown as WalkPassages
const program: Program = graph as unknown as Program
const transitions: Readonly<Record<string, Transition>> = pathRules.transitions as unknown as Readonly<
  Record<string, Transition>
>
const menus: Map<string, Passage[]> = new Map()
const initialized: Set<string> = new Set()
const predecessors: Map<string, Set<string>> = new Map()
const corridors: Map<string, Set<string>> = new Map()

export function possibleStop(option: string, stop: RouteStop): boolean {
  return !extra.boundaries[option]?.includes(stop.kind + '/' + stop.ref)
}

function menuChoices(menu: string): Passage[] {
  const cached: Passage[] | undefined = menus.get(menu)
  if (cached) return cached
  const choices: Map<string, Passage> = new Map()
  for (const action of menuOperations(menu)) {
    const step: Transition = transitions[action.id]!
    for (const option of action.options)
      choices.set(option, { option, next: step.next, when: step.variants?.[option] ?? step.when })
  }
  const options: Passage[] = [...choices.values(), ...(extra.menus[menu] ?? [])]
  menus.set(menu, options)
  return options
}

function entry(stop: RouteStop): string | undefined {
  if (stop.kind === 'menu') return stop.ref
  if (stop.kind !== 'ending' && stop.ref !== 'start') return program.entries[stop.ref]
}

// 从要接回的菜单反向查找，只沿可能回到此处的剧情继续。跨章时仍执行该章的入口。
function corridor(menu: string): Set<string> {
  const cached: Set<string> | undefined = corridors.get(menu)
  if (cached) return cached
  if (!predecessors.size) {
    function link(from: string, to: string | undefined): void {
      if (!to) return
      const previous: Set<string> = predecessors.get(to) ?? new Set()
      previous.add(from)
      predecessors.set(to, previous)
    }
    for (const [ref, node] of Object.entries({ ...program.nodes, ...extra.nodes })) {
      if ('stop' in node) {
        link(ref, entry(node.stop))
        if (node.stop.kind === 'menu')
          for (const option of menuChoices(node.stop.ref)) link(node.stop.ref, option.next)
      } else if ('when' in node) {
        link(ref, node.yes)
        link(ref, node.no)
      } else {
        for (const effect of node.effects ?? [])
          if (effect.initial !== undefined) initialized.add(effect.name)
        link(ref, node.next)
      }
    }
  }
  const allowed: Set<string> = new Set([menu])
  for (const ref of allowed) for (const previous of predecessors.get(ref) ?? []) allowed.add(previous)
  corridors.set(menu, allowed)
  return allowed
}

// 同一菜单可能由多条来路到达。只对中间段会读写的条件计算一次，其余事实各自保留。
const fieldsByPassage: Map<string, Set<string>> = new Map()
const approaches: WeakMap<object, Map<string, MapConditions | undefined>> = new WeakMap()

function passageFields(stop: RouteStop, menu: string): Set<string> {
  const allowed: Set<string> = corridor(menu)
  const names: Set<string> = new Set()
  function include(name: string): void {
    names.add(name)
    for (const dependency of requirementInputs(name)) names.add(dependency)
  }
  function inspect(guard: RouteGuard): void {
    if (typeof guard === 'boolean') return
    if ('name' in guard) include(guard.name)
    else if ('above' in guard) {
      include(guard.left)
      include(guard.above)
      include(guard.left + '>' + guard.above)
    } else if ('not' in guard) inspect(guard.not)
    else for (const part of 'any' in guard ? guard.any : guard.all) inspect(part)
  }
  const pending: Set<string> = new Set()
  function reach(next: RouteStop): void {
    if (next.kind === 'menu') {
      if (next.ref === menu) return
      for (const step of menuChoices(next.ref)) {
        if (!allowed.has(step.next)) continue
        inspect(step.when)
        pending.add(step.next)
      }
    } else {
      const first: string | undefined = entry(next)
      if (first) pending.add(first)
    }
  }
  reach(stop)
  for (const ref of pending) {
    if (!allowed.has(ref)) continue
    const node: TransitionNode = program.nodes[ref] ?? extra.nodes[ref]!
    if ('stop' in node) reach(node.stop)
    else if ('when' in node) {
      inspect(node.when)
      pending.add(node.yes)
      pending.add(node.no)
    } else {
      if (node.loop && program.bounds[ref]) inspect(program.bounds[ref]!)
      for (const effect of node.effects ?? []) {
        include(effect.name)
        if (effect.copy) include(effect.copy)
        if (effect.or) include(effect.or)
      }
      pending.add(node.next)
    }
  }
  return names
}

export function approachMenu(
  stop: RouteStop,
  menu: string,
  facts: MapConditions,
  source: object = facts,
): MapConditions | undefined {
  if (stop.kind === 'menu' && stop.ref === menu) return facts
  const id: string = [stop.kind, stop.ref, menu].join('/')
  const fields: Set<string> = fieldsByPassage.get(id) ?? passageFields(stop, menu)
  fieldsByPassage.set(id, fields)
  const input: Partial<Record<string, MapValue>> = {}
  for (const name of fields) if (facts[name] !== undefined) input[name] = facts[name]
  const key: string = id + JSON.stringify(input)
  const cached: Map<string, MapConditions | undefined> = approaches.get(source) ?? new Map()
  if (!cached.has(key)) {
    cached.set(key, traceMenu(stop, menu, input))
    approaches.set(source, cached)
  }
  const reached: MapConditions | undefined = cached.get(key)
  if (!reached) return
  const after: Partial<Record<string, MapValue>> = { ...facts, ...reached }
  for (const name of Object.keys(input)) if (reached[name] === undefined) delete after[name]
  return after
}

interface PassageState {
  ref: string
  values: MapConditions
  option?: string
}

function traceMenu(stop: RouteStop, menu: string, facts: MapConditions): MapConditions | undefined {
  let reached: MapConditions | undefined
  const allowed: Set<string> = corridor(menu)
  const states: Map<string, PassageState> = new Map()
  const pending: Set<string> = new Set()
  function enqueue(ref: string, values: MapConditions, option?: string): void {
    if (!allowed.has(ref)) return
    // 合流前保留本次选择的停点约束，抵达菜单或章节后再按新选择计算。
    const key: string = option ? option + '/' + ref : ref
    const prior: MapConditions | undefined = states.get(key)?.values
    if (prior) {
      const changed: string[] = Object.keys(prior).filter(
        (key: string): boolean => prior[key] !== undefined && prior[key] !== values[key],
      )
      for (const key of Object.keys(values))
        if (initialized.has(key) && !Object.hasOwn(prior, key)) changed.push(key)
      if (!changed.length) return
      const shared: Partial<Record<string, MapValue>> = { ...prior }
      // default 只在首次经过时赋值。把合流后不确定的值与尚未初始化分开。
      for (const key of changed) {
        if (initialized.has(key)) shared[key] = undefined
        else delete shared[key]
      }
      values = shared
    }
    states.set(key, { ref, values, option })
    pending.add(key)
  }
  function follow(next: RouteStop, values: MapConditions): void {
    if (next.kind === 'menu') {
      if (next.ref === menu) {
        reached = reached ? sharedFacts([reached, values]) : values
        return
      }
      for (const step of menuChoices(next.ref))
        if (allowed.has(step.next) && checkGuard({ facts: values }, step.when) !== 'conflict')
          enqueue(step.next, values, extra.boundaries[step.option] ? step.option : undefined)
    } else {
      const start: string | undefined = entry(next)
      if (start) enqueue(start, values)
    }
  }
  follow(stop, facts)
  for (const key of pending) {
    pending.delete(key)
    const { ref, values: current, option }: PassageState = states.get(key)!
    const node: TransitionNode = program.nodes[ref] ?? extra.nodes[ref]!
    if ('stop' in node) {
      if (!option || possibleStop(option, node.stop)) follow(node.stop, current)
    } else if ('when' in node) {
      const status: ConditionResult = checkGuard({ facts: current }, node.when)
      if (status !== 'conflict') enqueue(node.yes, current, option)
      if (status !== 'satisfied') enqueue(node.no, current, option)
    } else {
      const bound: RouteGuard | undefined = node.loop ? program.bounds[ref] : undefined
      if (bound && checkGuard({ facts: current }, bound) === 'conflict') continue
      let state: ActionFacts = { facts: current }
      for (const effect of node.effects ?? []) {
        if (effect.initial === undefined || !Object.hasOwn(state.facts, effect.name))
          state = applyEffect(state, effect, ref)
      }
      enqueue(node.next, state.facts, option)
    }
  }
  return (
    reached &&
    Object.fromEntries(
      Object.entries(reached).filter(
        ([, value]: [string, MapValue | undefined]): boolean => value !== undefined,
      ),
    )
  )
}

export function sharedFacts(sources: readonly MapConditions[]): MapConditions {
  if (sources.length === 1) return sources[0]!
  return Object.fromEntries(
    Object.entries(sources[0] ?? {}).filter(([key, value]: [string, MapValue | undefined]): boolean =>
      sources.every((source: MapConditions): boolean => source[key] === value),
    ),
  )
}
