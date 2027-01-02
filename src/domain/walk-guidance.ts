import prompts from '../data/walk-prompts.json' with { type: 'json' }
import conditional from '../data/conditional-menus.json' with { type: 'json' }
import examples from '../data/walk-examples.json' with { type: 'json' }
import { optionLabel } from './route-reading.ts'
import type { Pair, Step } from './catalog.ts'
import type { Alternative } from './choices.ts'
import type { MenuGroup, MenuItem, MenuPlan } from './menu-spec.ts'
import { cageCutTargets } from './menu-prisoner.ts'
import { optionOperations } from './route-bindings.ts'
import type { LocatedOperation } from './route-bindings.ts'
import type { WalkAction, WalkActionRecord, WalkRoute, WalkStepState } from './walk-actions.ts'
import type { WalkNote } from './walk-progress.ts'
import { followsExample, walkOutcomes, walkState } from './walk-transitions.ts'
import type { WalkState } from './walk-transitions.ts'

interface Recovery {
  message: 'needBlade' | 'gameNightNeedsVoice'
  index: number
}
export interface WalkGuidance {
  plan?: MenuPlan
  others: Alternative[]
  blocked: MenuItem[]
  recovery?: Recovery
  prerequisite?: MenuItem
  intermediate?: Pair[]
  warning?: { option: string; message: 'stayForGame' | 'leaveCabin' }
}

// 步骤可能跨越多个菜单。用脚本中的菜单身份判断此刻是否真的能改选。
function alternativeHere(
  option: string,
  actions: WalkAction[],
  state: WalkState,
  note?: WalkNote,
): boolean {
  const locations: readonly LocatedOperation[] = optionOperations(option)
  return actions.some((action: WalkAction): boolean => {
    if (
      !action.transition ||
      !locations.some((location: LocatedOperation): boolean => location.menu === action.transition?.menu)
    )
      return false
    return walkOutcomes({ id: option }, action.origin, action.before, state, note?.history ?? []).length > 0
  })
}

type Example = (typeof examples)[number]

function intermediateOptions(
  note: WalkNote | undefined,
  state: WalkState,
  actions: WalkAction[],
): Pair[] | undefined {
  if (!note || !actions.length || actions.some((action: WalkAction): boolean => !action.transition)) return
  const previous: WalkActionRecord | undefined = note.history.findLast(
    (entry: WalkActionRecord): boolean => !!entry.transition,
  )
  if (!previous) return
  const candidates: Example[] = examples.filter(
    (row: Example): boolean =>
      row.previous === previous.option &&
      actions.some((action: WalkAction): boolean => row.current === action.option),
  )
  const path: string[] | undefined = candidates[0]?.options
  if (
    !path ||
    candidates.some(
      (row: Example): boolean =>
        row.options.length !== path.length ||
        row.options.some((id: string, index: number): boolean => id !== path[index]),
    )
  )
    return
  if (followsExample(state, path, actions, note.history)) return path.map(optionLabel)
}

export function walkGuidance(
  route: WalkRoute,
  note: WalkNote | undefined,
  index: number,
  step: WalkStepState,
): WalkGuidance {
  const state: WalkState = walkState(route, note)
  const plan: MenuPlan | undefined = step.plan
  const options: MenuItem[] = plan?.groups.flatMap((group: MenuGroup): MenuItem[] => group.options) ?? []
  const blocked: MenuItem[] = options.filter((item: MenuItem): boolean => step.blocked.includes(item.id))
  const others: Alternative[] =
    plan?.others.filter((item: Alternative): boolean =>
      alternativeHere(item.option, step.actions, state, note),
    ) ?? []
  const result: WalkGuidance = {
    plan,
    others,
    blocked,
    intermediate: intermediateOptions(note, state, step.actions),
  }
  const target: string | undefined = route.context.track?.id
  if (!target) return result
  const choices: Set<string> = new Set(step.actions.map((action: WalkAction): string => action.option))
  const available: Set<string> = new Set(others.map((item: Alternative): string => item.option))
  const { game, cabin, cage } = prompts
  if (choices.has(cabin.refuse) && available.has(cabin.stay))
    result.warning = { option: cabin.stay, message: 'leaveCabin' }
  if (conditional.gameNight.goals.includes(target)) {
    if (choices.has(game.stay) && available.has(game.leave))
      result.warning = { option: game.leave, message: 'stayForGame' }
    const voice: unknown =
      step.actions[0]?.before.voice ??
      note?.history.at(-1)?.after.voice ??
      note?.start.anchor?.conditions.voice ??
      state.facts.happyVoice
    const fork: number = route.steps.findIndex((candidate: Step): boolean => candidate.id === game.choice)
    if (voice === 'skeptic' && fork >= 0 && index > fork)
      result.recovery = { message: 'gameNightNeedsVoice', index: fork }
  }
  if (cageCutTargets.has(target)) {
    const fork: number = route.steps.findIndex((candidate: Step): boolean => candidate.id === cage.entry)
    if (state.facts.cageBladeThrown === true && fork >= 0 && index >= fork) {
      result.recovery = { message: 'needBlade', index: fork }
      return result
    }
    const cut: number = cage.cutSequence.findIndex(
      (option: string): boolean => choices.has(option) || step.blocked.includes(option),
    )
    if (cut > 0)
      result.prerequisite = options.find((item: MenuItem): boolean => item.id === cage.cutSequence[cut - 1])
  }
  return result
}
