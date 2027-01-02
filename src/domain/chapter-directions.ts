import paths from '../data/chapter-directions.json' with { type: 'json' }
import instructions from '../data/direction-steps.json' with { type: 'json' }
import { atTier, cell, chapter, outcomes, variant, visibleMemory } from './catalog.ts'
import type { Outcome, Pair, Step, Tier } from './catalog.ts'
import { vertices } from './navigation.ts'
import { directionPoints } from './walk-map.ts'
import { eventsFor } from './map-events.ts'
import type { MapEvent } from './map-events.ts'
import type { WalkContext } from './walk-progress.ts'
import { directionLabels as labels, directionHints } from '../i18n/directions.ts'

interface DirectionRecipe {
  key: string
  origin?: string
  id: string
  options: string[]
  items: Record<string, string[]>
}

interface Instruction {
  options: string[]
  title: Pair
  tip?: Pair
  part?: 'blade' | 'stairs'
}

export interface ChapterDirection {
  id: string
  key: string
  origin: string
  title: Pair
  hint: Pair
  next?: string
  outcome?: Outcome
  delivery: string[]
  downstairs?: { index: number; armed: boolean }
  steps: Step[]
}

const recipes: readonly DirectionRecipe[] = paths as unknown as DirectionRecipe[]
const actions: Map<string, Instruction> = new Map(
  (instructions as unknown as Instruction[]).flatMap((entry: Instruction): [string, Instruction][] =>
    entry.options.map((id: string): [string, Instruction] => [id, entry]),
  ),
)
const compiled: WeakMap<DirectionRecipe, ChapterDirection> = new WeakMap()

function chapterLabel(label: Pair, key: string): Pair {
  const title: Pair = chapter(key).title
  return [label[0].replace('{chapter}', title[0]), label[1].replace('{chapter}', title[1])]
}

function buildDirection(recipe: DirectionRecipe): ChapterDirection {
  const saved: ChapterDirection | undefined = compiled.get(recipe)
  if (saved) return saved
  const { key, origin = '', id, options, items }: DirectionRecipe = recipe
  const outcome: Outcome | undefined = outcomes.get(id)
  const single: boolean =
    !!outcome &&
    !recipes.some(
      (row: DirectionRecipe): boolean =>
        row.key === key && (row.origin ?? '') === origin && row.id !== id && outcomes.has(row.id),
    )
  const title: Pair = !outcome
    ? chapterLabel(labels.go, id)
    : single
      ? chapterLabel(labels.give, key)
      : outcome.title
  const hint: Pair = directionHints[key + '-' + id] ?? directionHints[id]!
  const stairs: number = options.findIndex(
    (option: string): boolean => actions.get(option)!.part === 'stairs',
  )
  const armed: boolean =
    stairs > 0 &&
    options.slice(0, stairs).some((option: string): boolean => actions.get(option)!.part === 'blade')
  const start: Step | undefined = variant(key, origin).steps.find(
    (step: Step): boolean => step.scene === key,
  )
  const points: number[] = directionPoints(key, origin, options)
  const delivery: MapEvent | undefined = outcome
    ? eventsFor(outcome.achievement).find((event: MapEvent): boolean => event.kind === 'delivery')
    : undefined
  const steps: Step[] = options.map((choice: string, index: number): Step => {
    const action: Instruction = actions.get(choice)!
    const point: number = points[index]!
    const unarmed: boolean = action.part === 'stairs' && index === 0
    const title: Pair = unarmed ? labels.descend : action.title
    let text: Pair = action.tip ?? (index === 0 ? hint : title)
    if (unarmed) text = labels.leaveBlade
    else if (index === 0 && action.part === 'blade') text = labels.takeBlade
    else if (action.part === 'stairs' && armed) text = labels.carryBlade
    return {
      id: ['path', id, choice, index].join('-'),
      scene: key,
      choice,
      title,
      text,
      anchor: vertices[point]!.n,
      mapPosition: vertices[point]!.id,
      saveBefore: index === 0 ? start?.saveBefore : undefined,
      items: items[index] ?? [],
      resultItems: items[index + 1] ?? [],
    }
  })
  const path: ChapterDirection = {
    id,
    key,
    origin,
    title,
    hint,
    delivery: delivery?.items.map((item: MapEvent['items'][number]): string => item.id) ?? [],
    steps,
    ...(outcome ? { outcome } : { next: id }),
    ...(stairs >= 0 && stairs + 1 < steps.length && { downstairs: { index: stairs + 1, armed } }),
  }
  compiled.set(recipe, path)
  return path
}

export function chapterDirections(key: string, origin: string, level: Tier): ChapterDirection[] {
  if (!atTier(key, level) || (origin && !atTier(origin, level))) return []
  return recipes
    .filter((recipe: DirectionRecipe): boolean => {
      if (recipe.key !== key || (recipe.origin ?? '') !== origin) return false
      const outcome: Outcome | undefined = outcomes.get(recipe.id)
      return outcome ? visibleMemory(cell(outcome.cell), level) : atTier(recipe.id, level)
    })
    .map(buildDirection)
}

export function directionFor(context: WalkContext, level: Tier): ChapterDirection | undefined {
  if (!context.direction || context.track) return
  return chapterDirections(context.key, context.origin, level).find(
    (route: ChapterDirection): boolean => route.id === context.direction,
  )
}
