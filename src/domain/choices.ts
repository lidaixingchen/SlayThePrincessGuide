import type { Pair, Step, Tier } from './catalog.ts'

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
  const choices: Map<string, ChoiceSet> = new Map(
    catalog.routes.map((row: ChoiceRow): [string, ChoiceSet] => [
      signature(row.chapter, row.origin, row.step),
      {
        pickIds: row.picks,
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
    const id: string | undefined = step.id
    if (!id) return undefined
    const exact: ChoiceSet | undefined = choices.get(signature(key, origin, id))
    return exact ?? (origin ? choices.get(signature(origin, '', id)) : undefined)
  }
}
