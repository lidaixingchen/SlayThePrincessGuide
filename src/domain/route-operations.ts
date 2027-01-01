import pathRules from '../data/map-path-rules.json' with { type: 'json' }
import graph from '../data/route-stops.json' with { type: 'json' }
import { menuOperations, optionOperations } from './route-bindings.ts'
import type { LocatedOperation } from './route-bindings.ts'
import { applyEffect, checkGuard, underGuard } from './route-conditions.ts'
import type {
  ActionFacts,
  FactConstraint,
  FactTest,
  OrderedEffect,
  RouteGuard,
} from './route-conditions.ts'
import type { MapConditions, MapValue, ConditionResult } from './map-path.ts'
import { BETWEEN, FINALE, START } from './catalog.ts'
import { restartChapter } from './route-stage.ts'

export interface RouteContext extends ActionFacts {
  origin: string
  position: string
  phase: string
  menu: string
  occurrence: number
}
export interface ActionSelection {
  operationId: string
  menu: string
  option: string
  occurrence: number
  from?: string
  position?: string
}
export interface AvailableAction extends ActionSelection {
  from: string
  position: string
  visibility: 'visible' | 'unknown'
  when: RouteGuard
}
export interface RouteStop {
  kind: 'menu' | 'chapter' | 'stage' | 'ending'
  ref: string
}
export interface ActionOutcome {
  assumptions: MapConditions
  constraints: readonly FactConstraint[]
  after: MapConditions
  chapterHistory?: MapConditions
  events: readonly string[]
  destination: string
  stop: RouteStop
  preview: boolean
}
interface Transition {
  when: RouteGuard
  variants?: Readonly<Record<string, RouteGuard>>
  next: string
  to: string
}
type TransitionNode =
  | { stop: RouteStop }
  | { when: RouteGuard; yes: string; no: string }
  | { next: string; effects?: readonly OrderedEffect[]; events?: readonly string[]; loop?: boolean }
interface Program {
  nodes: Readonly<Record<string, TransitionNode>>
  entries: Readonly<Record<string, string>>
  bounds: Readonly<Record<string, FactTest>>
  destinations: Readonly<Record<string, readonly string[]>>
  defaults: MapConditions
}
interface Execution extends ActionFacts {
  events: readonly string[]
  ref: string
}

const program: Program = graph as unknown as Program
const transitions: Readonly<Record<string, Transition>> = pathRules.transitions as unknown as Readonly<
  Record<string, Transition>
>
const firstPosition: string = program.destinations.start![0]!

// 攻略会省略对话。只在确认下一项可用时检查中间菜单，不把推测的选择记入进度。
// 同一个脚本位置只保留每条来路共有的事实，循环重入时条件只会放宽，搜索会自然结束。
export function canFollowMenu(stop: RouteStop, menu: string, facts: MapConditions): boolean {
  if (stop.ref === menu) return true
  const states: Map<string, MapConditions> = new Map()
  const pending: Set<string> = new Set()
  function enqueue(ref: string, values: MapConditions): void {
    const prior: MapConditions | undefined = states.get(ref)
    if (prior) {
      const changed: string[] = Object.keys(prior).filter(
        (key: string): boolean => prior[key] !== values[key],
      )
      if (!changed.length) return
      const shared: Partial<Record<string, MapValue>> = { ...prior }
      for (const key of changed) delete shared[key]
      values = shared
    }
    states.set(ref, values)
    pending.add(ref)
  }
  function follow(next: RouteStop, values: MapConditions): boolean {
    if (next.kind === 'menu') {
      if (next.ref === menu) return true
      for (const action of menuOperations(next.ref)) {
        const step: Transition = transitions[action.id]!
        const visible: boolean = action.options.some(
          (ref: string): boolean =>
            checkGuard({ facts: values }, step.variants?.[ref] ?? step.when) !== 'conflict',
        )
        if (visible) enqueue(step.next, values)
      }
    } else if (next.kind !== 'ending' && next.ref !== 'start') {
      const entry: string | undefined = program.entries[next.ref]
      if (entry) enqueue(entry, values)
    }
    return false
  }
  if (follow(stop, facts)) return true
  for (const ref of pending) {
    pending.delete(ref)
    const node: TransitionNode = program.nodes[ref]!
    const current: MapConditions = states.get(ref)!
    if ('stop' in node) {
      if (follow(node.stop, current)) return true
    } else if ('when' in node) {
      const status: ConditionResult = checkGuard({ facts: current }, node.when)
      if (status !== 'conflict') enqueue(node.yes, current)
      if (status !== 'satisfied') enqueue(node.no, current)
    } else {
      let state: ActionFacts = { facts: current }
      for (const effect of node.effects ?? []) {
        // 中途接续时，缺失的值也可能来自两条分支的合流，不能用 default 覆盖。
        if (effect.initial === undefined) state = applyEffect(state, effect, ref)
      }
      enqueue(node.next, state.facts)
    }
  }
  return false
}

const encounterFields: Map<string, readonly string[]> = new Map()

// 分岔只比较选择后的经历。菜单对照还需考虑本次操作能否显示。
export function encounterInputs(operationId: string, includeMenu: boolean = false): readonly string[] {
  const transition: Transition = transitions[operationId]!
  const start: string = transition.next
  const key: string = includeMenu ? operationId : start
  const cached: readonly string[] | undefined = encounterFields.get(key)
  if (cached) return cached
  const names: Set<string> = new Set()
  const pending: Set<string> = new Set([start])
  function collect(guard: RouteGuard): void {
    if (typeof guard === 'boolean' || 'above' in guard) return
    if ('name' in guard) {
      if (guard.name.endsWith('Encountered')) names.add(guard.name)
    } else if ('not' in guard) collect(guard.not)
    else for (const part of 'all' in guard ? guard.all : guard.any) collect(part)
  }
  if (includeMenu) {
    collect(transition.when)
    for (const guard of Object.values(transition.variants ?? {})) collect(guard)
  }
  for (const ref of pending) {
    const node: TransitionNode = program.nodes[ref]!
    if ('when' in node) {
      collect(node.when)
      pending.add(node.yes)
      pending.add(node.no)
    } else if ('next' in node) pending.add(node.next)
  }
  const fields: readonly string[] = [...names]
  encounterFields.set(key, fields)
  return fields
}

// 开场在第一个菜单前已经执行了赋值，包含英雄之声等本轮事实。
export function openingContext(facts: MapConditions = {}): RouteContext {
  const start: RouteContext = {
    origin: START,
    phase: 'stage',
    menu: 'start',
    position: firstPosition,
    occurrence: 0,
    facts: { ...program.defaults, ...facts },
  }
  const results: ActionOutcome[] = execute(start, firstPosition, program.entries.start!, true)
  const context: RouteContext | undefined =
    results.length === 1 ? nextActionContext(start, results[0]!) : undefined
  if (!context || context.preview) throw new Error('steps')
  return context
}

export function phaseFor(origin: string): string {
  if (origin === BETWEEN) return 'meeting'
  if (origin === FINALE) return 'finale'
  return 'chapter'
}

export function menuContext(
  option: string,
  facts: MapConditions,
  position?: string,
  origin?: string,
  occurrence: number = 1,
  phase?: string,
): RouteContext | undefined {
  const locations: readonly LocatedOperation[] = optionOperations(option)
  const action: LocatedOperation | undefined = locations.find(
    (item: LocatedOperation): boolean =>
      (!position || item.position === position || item.from === position) &&
      (!origin || origin === item.origin),
  )
  if (!action) return
  return {
    origin: action.origin,
    position: action.from,
    phase: phase ?? phaseFor(action.origin),
    menu: action.menu,
    facts,
    occurrence,
  }
}

function localActions(context: RouteContext, position?: string): readonly LocatedOperation[] {
  if (
    context.phase !== phaseFor(context.origin) ||
    !Number.isSafeInteger(context.occurrence) ||
    context.occurrence < 1
  )
    return []
  const options: readonly LocatedOperation[] = menuOperations(context.menu)
  if (
    !options.some(
      (item: LocatedOperation): boolean =>
        item.origin === context.origin &&
        (item.from === context.position || item.position === context.position),
    )
  )
    return []
  // 同一脚本选项可能画在不同来路上。先匹配指定的图线，再按选择前的事实定位。
  const selected: Map<string, LocatedOperation> = new Map()
  const local: (action: LocatedOperation) => boolean = (action: LocatedOperation): boolean =>
    action.from === context.position || action.position === context.position
  const located: (action: LocatedOperation) => boolean = (action: LocatedOperation): boolean =>
    action.locate !== undefined && checkGuard(context, action.locate) === 'satisfied'
  for (const action of options) {
    if (action.origin !== context.origin) continue
    if (action.locate !== undefined && checkGuard(context, action.locate) === 'conflict') continue
    const key: string = action.options[0]!
    const prior: LocatedOperation | undefined = selected.get(key)
    if (prior && prior.position === position) continue
    if (
      !prior ||
      action.position === position ||
      (located(action) !== located(prior) ? located(action) : local(action) && !local(prior))
    )
      selected.set(key, action)
  }
  return [...selected.values()]
}

export function availableActions(context: RouteContext, position?: string): AvailableAction[] {
  const choices: AvailableAction[] = []
  for (const action of localActions(context, position)) {
    const transition: Transition = transitions[action.id]!
    for (const option of action.options) {
      const when: RouteGuard = transition.variants?.[option] ?? transition.when
      const status: ConditionResult = checkGuard(context, when)
      if (status === 'conflict') continue
      choices.push({
        operationId: action.id,
        menu: action.menu,
        option,
        occurrence: context.occurrence,
        from: context.position,
        position: action.position,
        visibility: status === 'unknown' ? 'unknown' : 'visible',
        when,
      })
    }
  }
  return choices
}

function menuPosition(menu: string, to: string, origin: string): string {
  const group: readonly LocatedOperation[] = menuOperations(menu)
  const next: LocatedOperation | undefined =
    group.find((act: LocatedOperation): boolean => act.origin === origin && act.from === to) ??
    group.find((act: LocatedOperation): boolean => act.origin === origin && act.position === to) ??
    group.find((act: LocatedOperation): boolean => act.origin === origin) ??
    group[0]
  return next?.from ?? to
}

function destinationFor(context: RouteContext, to: string, stop: RouteStop): string {
  if (stop.kind === 'menu') {
    if (
      stop.ref === context.menu &&
      !menuOperations(stop.ref).some(
        (operation: LocatedOperation): boolean =>
          operation.from === to && operation.origin === context.origin,
      )
    )
      return context.position
    return menuPosition(stop.ref, to, context.origin)
  }
  const targets: readonly string[] | undefined = program.destinations[stop.ref]
  if (stop.ref === 'grey_start' && context.origin === 'prisoner') return targets!.at(-1)!
  return targets?.[0] ?? to
}

function incomingVoice(stop: RouteStop, facts: MapConditions): MapConditions {
  switch (stop.ref) {
    case 'happy_start':
      if (facts.traitOpportunist) return { happyVoice: 'opportunist' }
      if (facts.traitSkeptic) return { happyVoice: 'skeptic' }
      break
    case 'beast_2_start':
      if (facts.traitSkeptic) return { denVoice: 'skeptic' }
      if (facts.traitStubborn) return { denVoice: 'stubborn' }
      break
    case 'adversary_2_start':
      if (facts.traitHunted) return { needleVoice: 'hunted' }
      if (facts.traitSkeptic) return { needleVoice: 'skeptic' }
      break
    case 'wraith_start':
      if (facts.wraithSource === 'nightmare' && facts.wraithBonusVoice)
        return { wraithVoice: facts.wraithBonusVoice }
      if (facts.traitCheated) return { wraithVoice: 'cheated' }
      if (facts.traitParanoid) return { wraithVoice: 'paranoid' }
      break
    case 'wild_start':
      if (facts.wildBonusVoice) return { wildVoice: facts.wildBonusVoice }
      break
    case 'witch_2_start':
      if (facts.witch2Voice) return { thornVoice: facts.witch2Voice }
      break
  }
  return {}
}

function outcome(context: RouteContext, execution: Execution, to: string, stop: RouteStop): ActionOutcome {
  const state: ActionFacts = stop.ref === 'start' ? restartChapter(execution) : execution
  const after: MapConditions =
    stop.kind === 'chapter' ? { ...state.facts, ...incomingVoice(stop, state.facts) } : state.facts
  return {
    assumptions: state.assumptions ?? {},
    constraints: state.constraints ?? [],
    after,
    chapterHistory: state.chapterHistory,
    events: execution.events,
    stop,
    destination: destinationFor(context, to, stop),
    preview: state.preview ?? false,
  }
}

function execute(context: RouteContext, to: string, ref: string, guard: RouteGuard): ActionOutcome[] {
  const outcomes: ActionOutcome[] = []
  const start: Execution = {
    ref,
    facts: context.facts,
    chapterHistory: context.chapterHistory,
    assumptions: context.assumptions,
    constraints: context.constraints,
    events: [],
    preview: Boolean(
      context.preview || context.constraints?.length || Object.keys(context.assumptions ?? {}).length,
    ),
  }
  const queue: Execution[] = underGuard(start, guard, true)
  for (const state of queue) {
    const node: TransitionNode = program.nodes[state.ref]!
    if ('stop' in node) {
      outcomes.push(outcome(context, state, to, node.stop))
    } else if ('when' in node) {
      for (const truth of [true, false]) {
        for (const result of underGuard(state, node.when, truth)) {
          queue.push({ ...result, ref: truth ? node.yes : node.no })
        }
      }
    } else {
      // 生成时逐条验证回路的计数方向。中途进入时也只从脚本允许的计数范围继续。
      const bound: FactTest | undefined = node.loop ? program.bounds[state.ref] : undefined
      let next: Execution | undefined = bound ? underGuard(state, bound, true)[0] : state
      if (!next) continue
      for (const effect of node.effects ?? []) next = applyEffect(next, effect, state.ref)
      const events: readonly string[] = node.events ? [...next.events, ...node.events] : next.events
      queue.push({ ...next, ref: node.next, events })
    }
  }
  return outcomes
}

export function chooseAction(context: RouteContext, selection: ActionSelection): ActionOutcome[] {
  if (
    selection.menu !== context.menu ||
    selection.occurrence !== context.occurrence ||
    (selection.from !== undefined && selection.from !== context.position)
  )
    return []
  const action: AvailableAction | undefined = availableActions(context, selection.position).find(
    (item: AvailableAction): boolean =>
      item.operationId === selection.operationId &&
      item.option === selection.option &&
      (selection.position === undefined || item.position === selection.position),
  )
  if (!action) return []
  const transition: Transition = transitions[action.operationId]!
  return execute(context, transition.to, transition.next, action.when)
}

export function nextActionContext(context: RouteContext, result: ActionOutcome): RouteContext | undefined {
  if (result.stop.kind !== 'menu') return
  const group: readonly LocatedOperation[] = menuOperations(result.stop.ref)
  const next: LocatedOperation | undefined =
    group.find(
      (item: LocatedOperation): boolean =>
        item.from === result.destination && item.origin === context.origin,
    ) ?? group.find((item: LocatedOperation): boolean => item.from === result.destination)
  return {
    position: result.destination,
    origin: next?.origin ?? context.origin,
    phase: phaseFor(next?.origin ?? context.origin),
    menu: result.stop.ref,
    facts: result.after,
    chapterHistory: result.chapterHistory,
    assumptions: result.assumptions,
    constraints: result.constraints,
    occurrence: context.occurrence + 1,
    preview: result.preview,
  }
}

export function enterChapter(context: RouteContext, result: ActionOutcome): ActionOutcome[] {
  if (result.stop.kind !== 'chapter') return []
  return continueRoute(context, result)
}

export function continueRoute(context: RouteContext, result: ActionOutcome): ActionOutcome[] {
  if (result.stop.kind !== 'chapter' && result.stop.kind !== 'stage') return []
  const ref: string | undefined = program.entries[result.stop.ref]
  if (!ref) return []
  return execute(
    {
      ...context,
      position: result.destination,
      menu: '',
      facts: result.after,
      assumptions: result.assumptions,
      constraints: result.constraints,
      chapterHistory: result.chapterHistory,
      preview: result.preview,
    },
    result.destination,
    ref,
    true,
  )
}
