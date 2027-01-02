import type { Pair, Step } from './catalog.ts'
import type { ChoiceLookup, ChoiceSet } from './choices.ts'
import type { BladeState, MenuGroup, MenuItem, MenuPlan } from './menu-spec.ts'
import { walkMenu } from './walk-menu.ts'
import { repeatedFarewell, farewellOptions } from './menu-meeting.ts'
import { prisonerDescent } from './menu-prisoner.ts'
import { optionLabel } from './route-reading.ts'
import { walkSource, startWalkAt } from './walk-progress.ts'
import type { WalkContext, WalkNote, WalkSource } from './walk-progress.ts'
import type { RecordedTransition } from './route-session.ts'
import { applyTransition, knownFacts, sameTransition, beginOpening } from './route-session.ts'
import conditionalMenus from '../data/conditional-menus.json' with { type: 'json' }
import { guideAnchor, walkState, walkOutcomes, sharedTransition } from './walk-transitions.ts'
import { sharedFacts } from './walk-links.ts'
import type { WalkState, WalkArrival } from './walk-transitions.ts'
import { optionOperations } from './route-bindings.ts'
import { positionBinding, positionIndex } from './map-positions.ts'
import type { MapConditions, MapValue } from './map-path.ts'

const continueId: string = 'continue'
export const walkContinueLabel: Pair = ['继续', 'Continue']

export interface WalkConditions {
  blade?: BladeState
  hospitality?: 'ate' | 'refused'
  voice?: 'opportunist' | 'skeptic'
}

export interface WalkActionIdentity {
  transition?: RecordedTransition
  observed?: string
  stepId: string
  scene: string
  origin: string
  menu: string
  option: string
  occurrence: number
  before: WalkConditions
}

export interface WalkActionRecord extends WalkActionIdentity {
  after: WalkConditions
  nextStepId: string | null
}

export interface WalkAction extends WalkActionIdentity {
  outcomes?: readonly WalkAction[]
  item: MenuItem
  after: WalkConditions
  completesStep: boolean
}
export interface WalkMenuStart {
  menu: string
  option?: string
  conditions: WalkConditions
}

interface MenuSlot {
  arrival?: string
  items: readonly MenuItem[]
  after?: string
}
type WalkPath = readonly MenuSlot[]

export interface WalkRoute {
  facts: MapConditions
  context: WalkContext
  steps: readonly Step[]
  choices: (source: WalkSource) => ChoiceLookup | undefined
}

export function beginForestWalk(steps: readonly Step[]): WalkNote {
  const start: WalkNote = beginOpening()
  const stepId: string = steps[0]!.id!
  return { revision: 0, start: { kind: 'route', stepId, at: start.start.at }, cursor: stepId, history: [] }
}

export function createWalkRoute(
  context: WalkContext,
  steps: readonly Step[],
  choices: WalkRoute['choices'],
  facts: MapConditions = {},
): WalkRoute {
  return { context, steps, choices, facts }
}

export function menuForWalkStep(
  route: WalkRoute,
  index: number,
  facts: MapConditions = route.facts,
): MenuPlan | undefined {
  const step: Step | undefined = route.steps[index]
  if (!step) return
  const source: WalkSource = walkSource(route.context, index)
  const choices: ChoiceSet | undefined = route.choices(source)?.(step, source.key, source.origin)
  return choices && walkMenu(choices, route.context, facts)
}

function slots(group: MenuGroup, before: WalkConditions): MenuSlot[] {
  const items: MenuItem[] = group.options
    .filter(
      (item: MenuItem): boolean =>
        !(before.blade === 'armed' && item.id === item.menu && item.bladeAfter === 'armed') &&
        (!item.bladeBefore || !before.blade || item.bladeBefore === before.blade),
    )
    .map(
      (item: MenuItem): MenuItem =>
        item.bladeBefore && item.bladeBefore === before.blade ? { ...item, optional: false } : item,
    )
  if (group.kind === 'choose') {
    if (!items.length) return []
    const menu: string | undefined = items[0]?.menu ?? items[0]?.id
    return [
      {
        items: items.map((item: MenuItem): MenuItem => ({ ...item, menu: item.menu ?? menu })),
        after: group.after,
      },
    ]
  }
  return items.flatMap((item: MenuItem): MenuSlot[] =>
    Array.from({ length: item.repeat ?? 1 }, (): MenuSlot => ({ items: [item], after: group.after })),
  )
}

function actionPaths(plan: MenuPlan | undefined, conditions: WalkConditions): WalkPath[] {
  const groups: MenuGroup[] =
    plan?.groups.filter((group: MenuGroup): boolean => group.kind !== 'reference') ?? []
  let paths: WalkPath[] = [[]]
  for (let i: number = 0; i < groups.length; ) {
    const group: MenuGroup = groups[i++]!
    let variants: WalkPath[]
    if (group.blade) {
      const branches: Map<BladeState, MenuSlot[]> = new Map()
      let current: MenuGroup | undefined = group
      while (current?.blade) {
        const branch: MenuSlot[] = branches.get(current.blade) ?? []
        branches.set(current.blade, [...branch, ...slots(current, conditions)])
        current = groups[i]?.blade ? groups[i++] : undefined
      }
      variants =
        conditions.blade && branches.has(conditions.blade)
          ? [branches.get(conditions.blade)!]
          : [...branches.values()]
    } else if (group.alternative) {
      variants = [slots(group, conditions)]
      while (groups[i]?.alternative) variants.push(slots(groups[i++]!, conditions))
    } else variants = [slots(group, conditions)]
    paths = paths.flatMap((path: WalkPath): WalkPath[] =>
      variants.map((suffix: WalkPath): WalkPath => [...path, ...suffix]),
    )
  }
  return paths.map(
    (path: WalkPath): WalkPath =>
      path.flatMap((slot: MenuSlot, index: number): MenuSlot[] => {
        if (
          index === path.length - 1 ||
          !slot.items.some((item: MenuItem): boolean => item.id === prisonerDescent.downstairs)
        )
          return [slot]
        return [
          slot,
          ...prisonerDescent.menus.map((options: readonly string[]): MenuSlot => {
            const menu: string = optionOperations(options[0]!)[0]!.menu
            return {
              arrival: menu,
              items: options.map(
                (id: string): MenuItem => ({ id, label: optionLabel(id), menu, optional: true }),
              ),
            }
          }),
        ]
      }),
  )
}

function continueItem(menu: string): MenuItem {
  return { id: continueId, menu, label: walkContinueLabel }
}

function allowsItem(
  item: MenuItem,
  before: WalkConditions,
  previous: readonly WalkActionRecord[],
  anchor?: WalkMenuStart,
): boolean {
  const meal: MenuItem['hospitalityBefore'] = item.hospitalityBefore
  if (
    (meal === 'decided' && !before.hospitality) ||
    ((meal === 'ate' || meal === 'refused') && meal !== before.hospitality)
  )
    return false
  if ((item.voiceBefore && item.voiceBefore !== before.voice) || (item.voiceUnknown && before.voice))
    return false
  const resumed: boolean = item.id === anchor?.option && (item.menu ?? item.id) === anchor.menu
  return (
    (!item.once || !previous.some((action: WalkActionRecord): boolean => action.option === item.id)) &&
    (!item.requiresOption ||
      resumed ||
      previous.some((action: WalkActionRecord): boolean => action.option === item.requiresOption))
  )
}

function activePath(
  path: WalkPath,
  previous: readonly WalkActionRecord[],
  event: string,
  anchor?: WalkMenuStart,
): MenuSlot[] | undefined {
  const slots: MenuSlot[] = []
  let confirmed: number = 0
  menu: for (const slot of path) {
    if (
      slot.after &&
      !previous.some((operation: WalkActionRecord): boolean => operation.option === slot.after)
    ) {
      if (confirmed === previous.length && slots.length) slots.push(slot)
      continue
    }
    while (confirmed < previous.length) {
      const operation: WalkActionRecord = previous[confirmed]!
      const earlier: WalkActionRecord[] = previous.slice(0, confirmed)
      const item: MenuItem | undefined = slot.items.find(
        (choice: MenuItem): boolean =>
          choice.id === operation.option &&
          (choice.menu ?? choice.id) === operation.menu &&
          allowsItem(choice, operation.before, earlier, anchor),
      )
      if (!item) {
        if (slot.items[0]?.optional) continue menu
        return
      }
      confirmed++
      if (!item.stayInMenu) continue menu
    }
    slots.push(slot)
  }
  if (confirmed !== previous.length) return
  if (!path.length) return [{ items: [continueItem(event)] }]
  if (slots[0]?.items[0]?.optional && slots.every((slot: MenuSlot): boolean => !!slot.items[0]?.optional)) {
    slots.push({ items: [continueItem(slots[0].items[0]!.menu ?? slots[0].items[0]!.id)] })
  }
  return slots
}

function startInMenu(path: WalkPath, start: WalkMenuStart | undefined): WalkPath | undefined {
  if (!start) return path
  const at: number = path.findIndex((slot: MenuSlot): boolean =>
    slot.items.some(
      (item: MenuItem): boolean =>
        (start.option === undefined || item.id === start.option) && (item.menu ?? item.id) === start.menu,
    ),
  )
  if (at < 0) return
  return path
    .slice(at)
    .map((slot: MenuSlot, index: number): MenuSlot => (index === 0 ? { items: slot.items } : slot))
}

export function walkMenuStart(group: MenuGroup, item: MenuItem): WalkMenuStart {
  const menu: string =
    item.menu ??
    (group.kind === 'choose' ? (group.options[0]?.menu ?? group.options[0]?.id) : undefined) ??
    item.id
  const hospitality: MenuItem['hospitalityBefore'] = item.hospitalityBefore
  return {
    menu,
    option: item.id,
    conditions: {
      ...(group.blade &&
        item.id !== item.menu &&
        group.options[0]?.id === item.id && { blade: group.blade }),
      ...(hospitality === 'ate' || hospitality === 'refused' ? { hospitality } : {}),
    },
  }
}

// 分享只指向本步的公开菜单。选项和适用条件由接收方加载的攻略确定。
export function locateWalkMenu(route: WalkRoute, index: number, menu: string): WalkMenuStart | undefined {
  const plan: MenuPlan | undefined = menuForWalkStep(route, index)
  let anchor: WalkMenuStart | undefined
  for (const group of plan?.groups ?? []) {
    if (group.kind === 'reference') continue
    for (const item of group.options) {
      const location: WalkMenuStart = walkMenuStart(group, item)
      if (location.menu !== menu || item.id.startsWith('event:')) continue
      if (!anchor) anchor = location
      else {
        if (anchor.option !== location.option) delete anchor.option
        if (anchor.conditions.blade !== location.conditions.blade) delete anchor.conditions.blade
        if (anchor.conditions.hospitality !== location.conditions.hospitality)
          delete anchor.conditions.hospitality
      }
    }
  }
  if (!anchor) return
  const reading: WalkNote | undefined = startWalkAt(undefined, route.steps, index, anchor)
  if (currentWalkActions(route, reading).some((action: WalkAction): boolean => action.menu === menu))
    return anchor
}

function equalConditions(a: WalkConditions, b: WalkConditions): boolean {
  return a.blade === b.blade && a.hospitality === b.hospitality && a.voice === b.voice
}

function sameActualAction(a: WalkActionIdentity, b: WalkActionIdentity): boolean {
  return (
    a.option === b.option &&
    a.observed === b.observed &&
    a.menu === b.menu &&
    a.scene === b.scene &&
    a.origin === b.origin &&
    a.occurrence === b.occurrence &&
    sameTransition(a.transition, b.transition) &&
    equalConditions(a.before, b.before)
  )
}

export function currentWalkActions(route: WalkRoute, note?: WalkNote): WalkAction[] {
  return walkStepState(route, note).actions
}

export interface WalkStepState {
  plan?: MenuPlan
  actions: WalkAction[]
  blocked: string[]
}

// 同一句可能通往多个章节。只有当前章的来路参与推荐，点击前不据此确认进章。
function sceneFacts(state: WalkState, scene: string): MapConditions {
  if (!state.paths || state.paths.length === 1) return state.facts
  const paths: WalkArrival[] = state.paths.filter(
    (path: WalkArrival): boolean =>
      !!path.position && positionBinding(positionIndex(path.position)!)?.key === scene,
  )
  return paths.length && paths.length < state.paths.length
    ? sharedFacts(paths.map((path: WalkArrival): MapConditions => path.facts))
    : state.facts
}

export function walkStepState(route: WalkRoute, note?: WalkNote): WalkStepState {
  const cursor: string | undefined = note ? (note.cursor ?? undefined) : route.steps[0]?.id
  const index: number = route.steps.findIndex((step: Step): boolean => !!cursor && step.id === cursor)
  if (!cursor || index < 0) return { actions: [], blocked: [] }
  const step: Step = route.steps[index]!
  const source: WalkSource = walkSource(route.context, index)
  if (!route.choices(source)) return { actions: [], blocked: [] }
  const scene: string = step.scene ?? source.key
  const origin: string = scene === route.context.key ? route.context.origin : source.origin
  const history: readonly WalkActionRecord[] = note?.history ?? []
  const state: WalkState = walkState(route, note)
  const facts: MapConditions = state.facts
  const last: WalkActionRecord | undefined = history.at(-1)
  const previous: WalkActionRecord[] = history.filter(
    (action: WalkActionRecord): boolean => action.stepId === cursor,
  )
  const manual: boolean =
    note?.start.kind === 'manual' && note.start.stepId === cursor && !note.start.anchor
  const first: WalkActionRecord | undefined = previous[0]
  const resumedMeal: WalkMenuStart | undefined =
    manual && first?.before.hospitality
      ? { menu: first.menu, option: first.option, conditions: first.before }
      : undefined
  const anchor: WalkMenuStart | undefined =
    note?.start.stepId === cursor ? (note.start.anchor ?? resumedMeal) : undefined
  const before: WalkConditions =
    !last && anchor
      ? anchor.conditions
      : last?.scene === scene
        ? last.after
        : { ...(last?.after.voice && { voice: last.after.voice }) }
  const initial: WalkConditions = previous[0]?.before ?? before
  const event: string = step.action ?? cursor
  const plan: MenuPlan | undefined = menuForWalkStep(route, index, sceneFacts(state, scene))
  const paths: WalkPath[] = actionPaths(plan, initial)
  const actions: Map<string, WalkAction> = new Map()
  const blocked: Set<string> = new Set()
  for (const full of paths) {
    const path: WalkPath | undefined = startInMenu(full, anchor)
    const active: MenuSlot[] | undefined = path && activePath(path, previous, event, anchor)
    if (!active) continue
    for (const [slot, { items, arrival }] of active.entries()) {
      if (arrival && !state.paths?.some((path: WalkArrival): boolean => path.stop?.ref === arrival))
        continue
      for (const item of items) {
        if (!allowsItem(item, before, previous, anchor)) continue
        if (
          item.id === repeatedFarewell &&
          !farewellOptions.some(
            (id: string): boolean => walkOutcomes({ id }, origin, before, state, history).length > 0,
          )
        )
          continue
        const moves: RecordedTransition[] = walkOutcomes(item, origin, before, state, history)
        if (!moves.length && optionOperations(item.id).length) {
          blocked.add(item.id)
          continue
        }
        const menu: string = item.menu ?? item.id
        const choice: (transition?: RecordedTransition) => WalkAction = (
          transition?: RecordedTransition,
        ): WalkAction => {
          const after: WalkConditions = {
            ...before,
            ...(item.bladeAfter && { blade: item.bladeAfter }),
            ...(typeof transition?.set.blade === 'boolean' && {
              blade: transition.set.blade ? ('armed' as const) : ('unarmed' as const),
            }),
            ...(item.voiceAfter && { voice: item.voiceAfter }),
          }
          if (transition?.stop?.ref === 'happy_start') {
            const voice: MapValue | undefined = applyTransition(facts, transition).happyVoice
            if (voice === 'opportunist' || voice === 'skeptic') after.voice = voice
          }
          if (transition?.menu === conditionalMenus.gameNight.hospitality) {
            const meal: MapConditions = applyTransition(facts, transition)
            if (meal.happyEaten) after.hospitality = 'ate'
            else if (meal.happyRefusedFood) after.hospitality = 'refused'
          }
          if (transition?.cleared.includes('blade')) delete after.blade
          const nextScene: string | undefined = route.steps[index + 1]?.scene
          const arrived: boolean =
            transition?.stop?.kind === 'chapter' &&
            !!nextScene &&
            nextScene !== scene &&
            positionBinding(positionIndex(transition.destination)!)?.key === nextScene
          const completesStep: boolean =
            !item.stayInMenu &&
            (arrived ||
              item.id === continueId ||
              !active
                .slice(slot + 1)
                .some(
                  (later: MenuSlot): boolean =>
                    later.items.some((item: MenuItem): boolean => item.id !== continueId) &&
                    (!later.after ||
                      later.after === item.id ||
                      previous.some(
                        (operation: WalkActionRecord): boolean => operation.option === later.after,
                      )),
                ))
          return {
            ...(transition && { transition }),
            ...(moves.length > 1 && transition?.stop && { observed: transition.stop.ref }),
            stepId: cursor,
            scene,
            origin,
            menu,
            option: item.id,
            occurrence: history.length,
            before,
            after,
            item,
            completesStep,
          }
        }
        const action: WalkAction =
          moves.length > 1
            ? {
                ...choice(sharedTransition(moves, facts)),
                outcomes: moves.map((move: RecordedTransition): WalkAction => choice(move)),
              }
            : choice(moves[0])
        const key: string = JSON.stringify([menu, item.id])
        const prior: WalkAction | undefined = actions.get(key)
        if (!prior || !action.completesStep) actions.set(key, action)
      }
      if (items[0]?.optional !== true || (arrival && state.menu === arrival)) break
    }
  }
  // 从本步中途接续时，画面上的问法本身可以说明玩家是否接受了款待。
  if (manual && !history.length && note) {
    for (const group of plan?.groups ?? []) {
      for (const item of group.options) {
        if (item.hospitalityBefore !== 'ate' && item.hospitalityBefore !== 'refused') continue
        const start: WalkNote = { ...note, start: { ...note.start, anchor: walkMenuStart(group, item) } }
        const choice: WalkAction | undefined = currentWalkActions(route, start).find(
          (op: WalkAction): boolean => op.option === item.id,
        )
        if (choice) actions.set(item.id, choice)
      }
    }
  }
  return { plan, actions: [...actions.values()], blocked: actions.size ? [] : [...blocked] }
}

export function resolvedWalkActions(actions: readonly WalkAction[]): WalkAction[] {
  return actions.flatMap((action: WalkAction): readonly WalkAction[] => action.outcomes ?? [action])
}

function actualActions(actions: WalkAction[], expected: WalkActionIdentity): WalkAction[] {
  return expected.observed ? resolvedWalkActions(actions) : actions
}

export function confirmWalkAction(
  route: WalkRoute,
  note: WalkNote | undefined,
  expected: WalkActionIdentity,
): WalkNote | undefined {
  const actions: WalkAction[] = currentWalkActions(route, note)
  const action: WalkAction | undefined = actualActions(actions, expected).find(
    (candidate: WalkAction): boolean =>
      candidate.stepId === expected.stepId && sameActualAction(candidate, expected),
  )
  if (!action) return note
  const index: number = route.steps.findIndex((step: Step): boolean => step.id === action.stepId)
  const nextStepId: string | null = action.completesStep
    ? (route.steps[index + 1]?.id ?? null)
    : action.stepId
  const {
    item: _item,
    completesStep: _completesStep,
    outcomes: _outcomes,
    ...identity
  }: WalkAction = action
  const entry: WalkActionRecord = { ...identity, nextStepId }
  const start: WalkNote['start'] = { ...(note?.start ?? { stepId: action.stepId, kind: 'route' }) }
  if (!start.at && action.transition) {
    start.at = guideAnchor(action.transition, start.facts ?? route.facts, action.before)
    delete start.facts
  } else if (!start.at && !start.facts) start.facts = knownFacts(route.facts)
  return {
    revision: note?.revision ?? 0,
    start,
    cursor: nextStepId,
    history: [...(note?.history ?? []), entry],
  }
}

// 一条目标攻略可能从另一章的菜单中途开始。只有同一场景、来路和条件下的唯一选项可以另开走法。
export function branchAtMenu(
  route: WalkRoute,
  active: readonly WalkAction[],
  option: string,
): WalkNote | undefined {
  if (!active.length || active.some((choice: WalkAction): boolean => choice.option === option)) return
  const matches: WalkNote[] = []
  for (const [index, step] of route.steps.entries()) {
    if (!step.id) continue
    const start: WalkNote | undefined = startWalkAt(undefined, route.steps, index)
    if (!start) continue
    for (const candidate of currentWalkActions(route, start)) {
      if (
        candidate.option !== option ||
        !active.some(
          (choice: WalkAction): boolean =>
            choice.scene === candidate.scene &&
            choice.origin === candidate.origin &&
            choice.menu === candidate.menu &&
            equalConditions(choice.before, candidate.before),
        )
      )
        continue
      const next: WalkNote | undefined = confirmWalkAction(route, start, candidate)
      if (next && next !== start) matches.push(next)
    }
  }
  return matches.length === 1 ? matches[0] : undefined
}

export function copyWalkPrefix(source: WalkRoute, note: WalkNote, target: WalkRoute): WalkNote | undefined {
  if (!source.steps.some((step: Step): boolean => step.id === note.start.stepId)) return
  let copy: WalkNote | undefined
  if (note.start.kind === 'manual') {
    const first: WalkActionRecord | undefined = note.history[0]
    if (!first) return
    const commonStep: boolean = target.steps.some((step: Step): boolean => step.id === note.start.stepId)
    // 目标专属步骤的名称会变化。只有第一次实际操作能唯一定位到同场景的菜单时才接续。
    const starts: WalkNote[] = []
    for (const step of target.steps) {
      if (!step.id || (commonStep && step.id !== note.start.stepId)) continue
      const start: WalkNote = {
        revision: 0,
        start: { ...note.start, stepId: step.id },
        cursor: step.id,
        history: [],
      }
      if (
        actualActions(currentWalkActions(target, start), first).some(
          (action: WalkAction): boolean =>
            sameActualAction(first, action) && equalConditions(first.after, action.after),
        )
      )
        starts.push(start)
    }
    if (starts.length !== 1) return
    copy = starts[0]
  }
  for (const entry of note.history) {
    const compatible: WalkAction | undefined = actualActions(currentWalkActions(target, copy), entry).find(
      (action: WalkAction): boolean =>
        sameActualAction(entry, action) && equalConditions(entry.after, action.after),
    )
    if (!compatible) break
    copy = confirmWalkAction(target, copy, compatible)
  }
  return copy?.history.length ? copy : undefined
}
