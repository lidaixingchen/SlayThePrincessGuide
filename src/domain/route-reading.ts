import text from '../data/choices.json' with { type: 'json' }
import { atTier, chapters, START } from './catalog.ts'
import type { Pair, Tier } from './catalog.ts'
import { positionBinding, positionIndex } from './map-positions.ts'
import { departingOperations, menuOperations, operationsAt } from './route-bindings.ts'
import type { LocatedOperation, RouteOperation } from './route-bindings.ts'
import { availableActions, encounterInputs, phaseFor } from './route-operations.ts'
import type { AvailableAction, RouteContext } from './route-operations.ts'
import type { MapConditions, MapValue } from './map-path.ts'
import type { RecordedTransition, RouteFrame } from './route-session.ts'
import { observedMenuNames, routeChoiceText, routeStageNames } from '../i18n/route-choices.ts'
import { walkLabels } from '../i18n/walk.ts'
import { visible } from './navigation.ts'

const vocabulary: Readonly<Record<string, { label: string[] }>> = text.options
export function optionLabel(id: string): Pair {
  const label: string[] = vocabulary[id]!.label
  return [label[0]!, label[1]!]
}

export function readableOperation(position: string, tier: Tier): boolean {
  const point: number | undefined = positionIndex(position)
  return point !== undefined && visible(point, tier) && atTier(positionBinding(point)!.key, tier)
}

export function walkOutcomeLabel(move: RecordedTransition, tier: Tier): Pair | undefined {
  const stop: RecordedTransition['stop'] = move.stop
  if (!stop) return
  if (stop.kind === 'menu') {
    const first: LocatedOperation | undefined = menuOperations(stop.ref).find(
      (item: LocatedOperation): boolean => readableOperation(item.position, tier),
    )
    if (!first) return
    const specific: Pair | undefined = observedMenuNames[stop.ref]
    if (specific) return specific
    const option: Pair = optionLabel(first.options[0]!)
    return [
      walkLabels.nextMenu[0].replace('{option}', option[0]),
      walkLabels.nextMenu[1].replace('{option}', option[1]),
    ]
  }
  if (stop.kind === 'ending') return routeChoiceText.end
  if (!readableOperation(move.destination, tier)) return
  const label: Pair | undefined = routeStageNames[stop.ref]
  if (label) return label
  const key: string = positionBinding(positionIndex(move.destination)!)!.key
  const title: Pair | undefined = chapters.get(key)?.title
  if (title)
    return [routeChoiceText.chapter[0] + ' · ' + title[0], routeChoiceText.chapter[1] + ' · ' + title[1]]
}

export function readableActions(context: RouteContext, tier: Tier): AvailableAction[] {
  if (!readableOperation(context.position, tier)) return []
  const shown: Set<string> = new Set()
  // 同文朗读变体在原菜单中重复出现。显示一次，实际确认保留具体引用。
  return availableActions(context).filter((action: AvailableAction): boolean => {
    if (shown.has(action.operationId) || !readableOperation(action.position, tier)) return false
    shown.add(action.operationId)
    return true
  })
}

export function localMenus(position: string, tier: Tier, facts: MapConditions): RouteContext[] {
  const contexts: Map<string, RouteContext> = new Map()
  const local: readonly RouteOperation[] = [...departingOperations(position), ...operationsAt(position)]
  for (const operation of local) {
    if (contexts.has(operation.menu)) continue
    const context: RouteContext = {
      position: operation.from,
      origin: operation.origin,
      phase: phaseFor(operation.origin),
      menu: operation.menu,
      facts,
      occurrence: 1,
    }
    if (readableActions(context, tier).length) contexts.set(operation.menu, context)
  }
  return [...contexts.values()]
}

export function encounterKey(field: string): string | undefined {
  if (!field.endsWith('Encountered')) return
  const key: string = field.slice(0, -'Encountered'.length)
  if (key !== START && chapters.has(key)) return key
}

export function alternateHistories(context: RouteContext, tier: Tier): string[] {
  const names: Set<string> = new Set()
  for (const operation of menuOperations(context.menu)) {
    if (operation.origin !== context.origin || !readableOperation(operation.position, tier)) continue
    for (const name of encounterInputs(operation.id, true)) {
      const chapter: string | undefined = encounterKey(name)
      if (chapter && atTier(chapter, tier) && typeof context.facts[name] === 'boolean') names.add(name)
    }
  }
  return [...names]
}

export function menuPreview(here: RouteContext, changes: MapConditions): RouteFrame {
  const assumptions: Partial<Record<string, MapValue>> = { ...here.assumptions }
  for (const [key, value] of Object.entries(changes)) {
    if (value === undefined) continue
    if (value === here.facts[key]) delete assumptions[key]
    else assumptions[key] = value
  }
  return { context: { ...here, assumptions, preview: true } }
}

export function stagePreview(
  position: string,
  ref: string,
  facts: MapConditions,
  changes: MapConditions,
): RouteFrame {
  const origin: string = positionBinding(positionIndex(position)!)!.key
  const { context }: RouteFrame = menuPreview(
    { origin, position, menu: ref, phase: 'stage', facts, occurrence: 1 },
    changes,
  )
  return {
    context,
    boundary: {
      stop: { kind: 'stage', ref },
      after: facts,
      assumptions: context.assumptions!,
      constraints: [],
      destination: position,
      events: [],
      preview: true,
    },
  }
}
