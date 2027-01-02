import type { Pair, Step, Tier } from './catalog.ts'
import { actionFor, actionLabels } from './map-actions.ts'
import conditional from '../data/conditional-menus.json' with { type: 'json' }
import type { MapAction } from './map-actions.ts'

interface Consequence {
  result: Pair
  key?: string
  tier?: Tier
}
export interface Alternative extends Consequence {
  option: string
  label: Pair
}

export interface ChoiceSet {
  picks: Pair[]
  pickIds: string[]
  others: Alternative[]
  groups?: readonly (readonly string[])[]
  labels?: ReadonlyMap<string, Pair>
}

interface ChoiceRow {
  chapter: string
  origin: string
  step: string
  picks: string[]
  others: (Consequence & { option: string })[]
}

export interface ChoiceCatalog {
  options: Record<string, { label: Pair }>
  routes: ChoiceRow[]
}

export type ChoiceLookup = (step: Step, key: string, origin: string) => ChoiceSet | undefined
const signature = (key: string, origin: string, id: string): string => JSON.stringify([key, origin, id])

export function indexChoices(catalog: ChoiceCatalog): ChoiceLookup {
  const { gameNight }: typeof conditional = conditional
  const menus: Record<string, string[]> = conditional.menus
  const labels: Map<string, Pair> = new Map()
  for (const menu of [gameNight.parlor, gameNight.hospitality]) {
    for (const option of menus[menu]!) {
      const label: Pair | undefined = catalog.options[option]?.label
      if (label) labels.set(option, label)
    }
  }
  const choices: Map<string, ChoiceSet> = new Map(
    catalog.routes.map((row: ChoiceRow): [string, ChoiceSet] => [
      signature(row.chapter, row.origin, row.step),
      {
        pickIds: row.picks,
        ...(gameNight.goals.some((goal: string): boolean => row.step === 'goal-' + goal) && { labels }),
        picks: row.picks.map((id: string): Pair => catalog.options[id]!.label),
        others: row.others.map((item: ChoiceRow['others'][number]): ChoiceSet['others'][number] => ({
          option: item.option,
          label: catalog.options[item.option]!.label,
          result: item.result,
          key: item.key,
          tier: item.tier,
        })),
      },
    ]),
  )

  return function choiceFor(step: Step, key: string, origin: string): ChoiceSet | undefined {
    if (step.choice) {
      const line: Pair | undefined = catalog.options[step.choice]?.label
      if (line) return { picks: [line], pickIds: [step.choice], others: [], groups: [[step.choice]] }
      return
    }
    const id: string | undefined = step.id
    if (!id) return undefined
    if (id.startsWith('goal-')) {
      const action: MapAction | undefined = actionFor(id.slice('goal-'.length), origin, step.action)
      if (action && action.mode !== 'replay') {
        if (!action.steps.length) return
        const groups: readonly (readonly string[])[] = action.steps
        const pickIds: string[] = groups.flat()
        return {
          groups,
          pickIds,
          picks: pickIds.map((ref: string): Pair => catalog.options[ref]?.label ?? actionLabels[ref]!),
          others: [],
        }
      }
    }
    const exact: ChoiceSet | undefined = choices.get(signature(key, origin, id))
    return exact ?? (origin ? choices.get(signature(origin, '', id)) : undefined)
  }
}
