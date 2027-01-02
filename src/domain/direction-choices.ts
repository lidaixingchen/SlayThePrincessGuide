import type { Pair, Step } from './catalog.ts'
import type { ChapterDirection } from './chapter-directions.ts'
import type { ChoiceLookup } from './choices.ts'

export type ChoiceLocation = 'cabin' | 'armed' | 'unarmed'

export interface DirectionMatch {
  path: ChapterDirection
  start: number
  index: number
  label: Pair
}

export interface ChoiceGroup {
  id: string
  option: string
  label: Pair
  paths: DirectionMatch[]
}

function words(raw: string): string {
  return raw
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\p{P}\p{Z}\s]/gu, '')
}

function choiceAt(path: ChapterDirection, index: number, lookup: ChoiceLookup): Pair | undefined {
  const step: Step | undefined = path.steps[index]
  return step && lookup(step, path.key, path.origin)?.picks[0]
}

export function findChoices(
  paths: readonly ChapterDirection[],
  lookup: ChoiceLookup,
  place: ChoiceLocation,
  query: string,
): DirectionMatch[] {
  const term: string = words(query)
  const matches: DirectionMatch[] = []
  for (const path of paths) {
    const position: number | undefined =
      place === 'cabin'
        ? 0
        : path.downstairs?.armed === (place === 'armed')
          ? path.downstairs.index
          : undefined
    for (const index of path.steps.keys()) {
      if (!term && index !== position) continue
      const label: Pair | undefined = choiceAt(path, index, lookup)
      if (!label || (term && !label.some((line: string): boolean => words(line).includes(term)))) continue
      matches.push({ path, start: index, index, label })
    }
  }
  return matches
}

export function groupChoices(matches: readonly DirectionMatch[]): ChoiceGroup[] {
  const groups: Map<string, ChoiceGroup> = new Map()
  for (const match of matches) {
    const { path, index, label }: DirectionMatch = match
    const option: string = path.steps[index]!.choice!
    // 同一句可能在同一条走法出现多次。仅合并同一步的共同前缀，终点按去向保留。
    const id: string = [option, index, index + 1 === path.steps.length ? path.id : ''].join('/')
    const group: ChoiceGroup | undefined = groups.get(id)
    if (group) group.paths.push(match)
    else groups.set(id, { id, option, label, paths: [match] })
  }
  return [...groups.values()]
}

export function nextChoices(group: ChoiceGroup, lookup: ChoiceLookup): DirectionMatch[] {
  const matches: DirectionMatch[] = []
  for (const match of group.paths) {
    const index: number = match.index + 1
    const label: Pair | undefined = choiceAt(match.path, index, lookup)
    if (label) matches.push({ ...match, index, label })
  }
  return matches
}
