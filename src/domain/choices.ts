import type { Pair, Step, Tier } from './catalog.ts'

interface Consequence {
  result: Pair
  key?: string
  tier?: Tier
}
export interface Alternative extends Consequence {
  label: Pair
}

export interface ChoiceSet {
  picks: Pair[]
  others: Alternative[]
}

interface ChoiceRow {
  chapter: string
  origin: string
  anchor: number
  step: string
  picks: string[]
  others: (Consequence & { option: string })[]
}

export interface ChoiceCatalog {
  options: Record<string, { label: Pair }>
  routes: ChoiceRow[]
}

export type ChoiceLookup = (step: Step, key: string, origin: string) => ChoiceSet | undefined
const signature = (key: string, origin: string, anchor: number, text: string): string =>
  JSON.stringify([key, origin, anchor, text])

export function indexChoices(catalog: ChoiceCatalog): ChoiceLookup {
  const choices: Map<string, ChoiceSet> = new Map(
    catalog.routes.map((row: ChoiceRow): [string, ChoiceSet] => [
      signature(row.chapter, row.origin, row.anchor, row.step),
      {
        picks: row.picks.map((id: string): Pair => catalog.options[id]!.label),
        others: row.others.map((item: ChoiceRow['others'][number]): ChoiceSet['others'][number] => ({
          label: catalog.options[item.option]!.label,
          result: item.result,
          key: item.key,
          tier: item.tier,
        })),
      },
    ]),
  )

  return function choiceFor(step: Step, key: string, origin: string): ChoiceSet | undefined {
    const exact: ChoiceSet | undefined = choices.get(signature(key, origin, step.anchor, step.text[1]))
    return exact ?? (origin ? choices.get(signature(origin, '', step.anchor, step.text[1])) : undefined)
  }
}
