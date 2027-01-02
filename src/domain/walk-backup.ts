import { atTier, visibleAward, visibleMemory, START, STRANGER } from './catalog.ts'
import type { Step, Tier } from './catalog.ts'
import type { ChoiceLookup } from './choices.ts'
import type { MenuGroup } from './menu-spec.ts'
import { visibleFact } from './navigation.ts'
import { directionFor } from './chapter-directions.ts'
import { sharedRoute, sharedSteps } from './sharing.ts'
import type { Destination, SharedRoute } from './sharing.ts'
import {
  beginForestWalk,
  confirmWalkAction,
  createWalkRoute,
  currentWalkActions,
  locateWalkMenu,
  menuForWalkStep,
  walkMenuStart,
} from './walk-actions.ts'
import type { WalkActionRecord, WalkConditions, WalkMenuStart, WalkRoute } from './walk-actions.ts'
import { walkContextKey, walkSource } from './walk-progress.ts'
import type { WalkContext, WalkNote, WalkSource } from './walk-progress.ts'
import { restoreScriptWalk, scriptWalkKey, validAnchor } from './route-session.ts'

export type LoadWalkChoices = (key: string) => ChoiceLookup | Promise<ChoiceLookup>
type WalkKey = [
  string,
  string,
  'memory' | 'achievement' | 'fact' | null,
  string | null,
  (string | null)?,
  string?,
]
const tiers: readonly Tier[] = [4, 3, 2, 1]

function conditionsMatch(a: WalkConditions, b: WalkConditions): boolean {
  return a.blade === b.blade && a.hospitality === b.hospitality && a.voice === b.voice
}

function verifiedAnchor(route: WalkRoute, index: number, anchor: WalkMenuStart): WalkMenuStart | undefined {
  const shared: WalkMenuStart | undefined = locateWalkMenu(route, index, anchor.menu)
  if (shared && shared.option === anchor.option && conditionsMatch(shared.conditions, anchor.conditions))
    return shared
  const groups: MenuGroup[] = menuForWalkStep(route, index)?.groups ?? []
  for (const group of groups) {
    for (const item of group.options) {
      const candidate: WalkMenuStart = walkMenuStart(group, item)
      if (
        anchor.menu === candidate.menu &&
        anchor.option === candidate.option &&
        conditionsMatch(anchor.conditions, candidate.conditions)
      )
        return candidate
    }
  }
}

function replay(route: WalkRoute, incoming: WalkNote): WalkNote | number | undefined {
  const index: number = route.steps.findIndex((step: Step): boolean => step.id === incoming.start.stepId)
  if (index < 0 || (incoming.start.kind === 'route' && index !== 0)) return
  const revision: number = incoming.revision
  const at: WalkNote['start']['at'] = incoming.start.at
  if (at && (!validAnchor(at) || incoming.start.facts)) return
  if (at?.opening) {
    if (
      incoming.start.kind !== 'route' ||
      route.context.track ||
      ![START, STRANGER].includes(route.context.key)
    )
      return
    const opening: WalkNote['start']['at'] = beginForestWalk(route.steps).start.at!
    if (
      Object.keys(at.facts).length ||
      at.position !== opening.position ||
      at.menu !== opening.menu ||
      at.origin !== opening.origin ||
      at.phase !== opening.phase
    )
      return
  }
  const first: WalkActionRecord | undefined = incoming.history.find(
    (row: WalkActionRecord): boolean => !!row.transition,
  )
  if (
    first &&
    (!at ||
      at.menu !== first.transition?.menu ||
      at.origin !== first.transition.origin ||
      at.phase !== first.transition.phase ||
      at.position !== first.transition.from)
  )
    return incoming.history.indexOf(first)
  const requested: WalkMenuStart | undefined = incoming.start.anchor
  const anchor: WalkMenuStart | undefined = requested && verifiedAnchor(route, index, requested)
  if (requested && !anchor) return
  const start: WalkNote['start'] = {
    stepId: incoming.start.stepId,
    kind: incoming.start.kind,
    ...(at && { at }),
    ...(incoming.start.facts && { facts: incoming.start.facts }),
    ...(anchor && { anchor }),
  }
  let live: WalkNote = { revision, start, cursor: start.stepId, history: [] }
  if (anchor && !currentWalkActions(route, live).length) return
  for (const entry of incoming.history) {
    const next: WalkNote | undefined = confirmWalkAction(route, live, entry)
    const confirmed: WalkActionRecord | undefined = next?.history.at(-1)
    if (
      !next ||
      next === live ||
      !confirmed ||
      confirmed.nextStepId !== entry.nextStepId ||
      !conditionsMatch(confirmed.after, entry.after)
    )
      return live.history.length
    live = next
  }
  if (live.cursor === incoming.cursor) return live
  return live.history.length
}

function visibleAt(route: SharedRoute, tier: Tier): boolean {
  if (!atTier(route.key, tier) || (route.origin && !atTier(route.origin, tier))) return false
  const target: SharedRoute['target'] = route.target
  if (!target) return true
  if ('body' in target) return visibleFact(target, tier)
  if ('cell' in target) return visibleAward(target, tier)
  return visibleMemory(target, tier)
}

export async function validateBackupWalk(
  identifier: string,
  incoming: WalkNote,
  load?: LoadWalkChoices,
): Promise<WalkNote> {
  if (identifier === scriptWalkKey || incoming.start.kind === 'script') {
    if (identifier !== scriptWalkKey || incoming.start.kind !== 'script') throw new Error('steps')
    restoreScriptWalk(incoming)
    return incoming
  }
  const [key, origin, kind, id, action, branch]: WalkKey = JSON.parse(identifier)
  const destination: Destination = {
    kind: kind ?? 'route',
    id: id ?? key,
    origin,
    action: kind ? (action ?? undefined) : undefined,
    page: 'guide',
    lang: 'zh',
  }
  const route: SharedRoute | null = sharedRoute(destination)
  const context: WalkContext = {
    key,
    origin,
    track: kind && id ? { kind, id, ...(action && { action }) } : null,
    direction: !kind && action ? action : undefined,
    branch,
  }
  if (!route || route.key !== key || route.origin !== origin || walkContextKey(context) !== identifier)
    throw new Error('steps')
  const seen: Set<string> = new Set()
  let matched: number | undefined
  for (const tier of tiers) {
    if (!visibleAt(route, tier)) continue
    const steps: Step[] = context.direction
      ? (directionFor(context, tier)?.steps ?? [])
      : sharedSteps(route, tier)
    const signature: string = JSON.stringify(steps.map((step: Step): string | undefined => step.id))
    if (seen.has(signature)) continue
    seen.add(signature)
    if (!steps.some((step: Step): boolean => step.id === incoming.start.stepId)) continue
    const sources: Set<string> = new Set(
      steps.map((_: Step, index: number): string => walkSource(context, index).key),
    )
    const needsChoices: boolean = !!(incoming.history.length || incoming.start.anchor)
    if (needsChoices && !load) throw new Error('steps')
    const catalogs: Map<string, ChoiceLookup> = new Map(
      needsChoices && load
        ? await Promise.all(
            [...sources].map(
              async (source: string): Promise<[string, ChoiceLookup]> => [source, await load(source)],
            ),
          )
        : [],
    )
    const verified: WalkNote | number | undefined = replay(
      createWalkRoute(context, steps, (source: WalkSource): ChoiceLookup | undefined =>
        catalogs.get(source.key),
      ),
      incoming,
    )
    if (typeof verified === 'number') matched = Math.max(matched ?? 0, verified)
    else if (verified) return verified
  }
  throw new Error('steps', { cause: matched })
}
