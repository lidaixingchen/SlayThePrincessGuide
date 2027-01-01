import menuData from '../data/conditional-menus.json' with { type: 'json' }
import { optionLabel } from './route-reading.ts'
import { atTier } from './catalog.ts'
import type { Pair, Tier } from './catalog.ts'
import { entryAvailability, runCount, runMapConditions } from './planner.ts'
import type { ActiveRoute, EntryAvailability, Run } from './planner.ts'
import type { ReturnWalk } from './return-progress.ts'
import { requiredReturns, returnRewards } from './return-rewards.ts'
import { deliveriesAtLeast, leaveDisposition, leaveSites } from './leave.ts'
import type { LeaveResult, LeaveSite, LeaveVisibility } from './leave.ts'
import type { MapConditions } from './map-path.ts'

export interface ReturnRoute {
  key: string
  origin: string
  site: LeaveSite
  availability: EntryAvailability
  conditions: MapConditions
  active?: ActiveRoute
}

export interface ReturnOption {
  id: string
  label: Pair
  visibility?: LeaveVisibility
}

interface ReturnPrompt {
  options: ReturnOption[]
  canConfirm: boolean
  result?: LeaveResult
  menu?: string
  canReportBlocked?: boolean
}

const { emptyReturn }: typeof menuData = menuData
const menus: Readonly<Record<string, readonly string[]>> = menuData.menus

export const firstReturnOptions: readonly string[] = menus[emptyReturn.first]!
const [repeatExistence, dissolve]: readonly string[] = menus[emptyReturn.sixth]!
export const repeatReturnOption: string = repeatExistence!
export const dissolveReturnOption: string = dissolve!
export const returnVesselLimit: number = emptyReturn.vesselLimit

export interface EmptyReturnSummary {
  count: number | null
  blocked: boolean
  next: readonly string[]
}

export function emptyReturnSummary(run: Run): EmptyReturnSummary {
  const count: number | null = runCount(run, 'empty')
  const conditions: MapConditions = runMapConditions(run)
  const blocked: boolean =
    conditions.canAttemptFlee === false || deliveriesAtLeast(conditions, returnVesselLimit) === true
  return { count, blocked, next: blocked || count === null ? [] : (returnRewards[count] ?? []) }
}

const returnChoiceIds: ReadonlySet<string> = new Set([
  ...emptyReturn.secondChapter,
  ...firstReturnOptions,
  ...leaveSites.flatMap((site: LeaveSite): string[] => [
    ...site.leave,
    ...(site.prepare ?? []),
    ...(site.explore ? [site.explore] : []),
  ]),
])

export function isReturnChoice(id: string): boolean {
  return returnChoiceIds.has(id)
}

export function isReturnGoal(id: string): boolean {
  return requiredReturns(id) > 0
}

export function returnOption(id: string): ReturnOption {
  return { id, label: optionLabel(id) }
}

function returnAvailability(
  entry: EntryAvailability,
  active: ActiveRoute | undefined,
  minimumMet: boolean | undefined,
): EntryAvailability {
  if (entry.state === 'blocked') return entry
  if (active?.state) return { ...entry, state: 'blocked', reason: 'stayOnRoute' }
  if (minimumMet === false) return { ...entry, state: 'blocked', reason: 'strangerFirst' }
  if (minimumMet === undefined && entry.state === 'open')
    return { ...entry, state: 'unknown', reason: 'runIncomplete' }
  return entry
}

function routeFor(run: Run, key: string, origin: string): ReturnRoute | undefined {
  const site: LeaveSite | undefined = leaveSites.find(
    (candidate: LeaveSite): boolean =>
      candidate.chapter === key &&
      candidate.origins.some((from: string): boolean => (from || key) === origin),
  )
  if (site) {
    const active: ActiveRoute | undefined = run.active?.key === key ? run.active : undefined
    const time: MapConditions = runMapConditions(run)
    const conditions: MapConditions = !active && site.explore ? { ...time, wraithExplored: false } : time
    const entry: EntryAvailability = entryAvailability(run, origin, key)
    const minimum: boolean | undefined = deliveriesAtLeast(conditions, site.minimumVessels ?? 0)
    const availability: EntryAvailability = returnAvailability(entry, active, minimum)
    return { key, origin, site, availability, conditions, active }
  }
}

export function returnCandidates(run: Run, level: Tier): ReturnRoute[] {
  return leaveSites.flatMap((site: LeaveSite): ReturnRoute[] =>
    site.origins.flatMap((from: string): ReturnRoute[] => {
      const origin: string = from || site.chapter
      return atTier(origin, level) && atTier(site.chapter, level)
        ? [routeFor(run, site.chapter, origin)!]
        : []
    }),
  )
}

export function beginReturnWalk(run: Run, route: ReturnRoute): Run {
  const current: ReturnRoute | undefined = routeFor(run, route.key, route.origin)
  if (run.source === 'unrecorded' || !current || current.availability.state === 'blocked') return run
  if (run.returnWalk?.key === route.key && run.returnWalk.origin === route.origin) return run
  if (!initialReturnOptions(current).length) return run
  return { ...run, returnWalk: { key: route.key, origin: route.origin, choices: [] } }
}

export function initialReturnOptions({ site, active, conditions }: ReturnRoute): ReturnOption[] {
  if (conditions.canAttemptFlee === false) return []
  const leave: ReturnOption[] = possibleLeaveOptions(site, conditions)
  if (site.explore) {
    leave.reverse()
    if (active?.wraithExplored !== true) leave.unshift(returnOption(site.explore))
    return leave
  }
  const prepare: string | undefined = active?.clarityWaited ? undefined : site.prepare?.[0]
  if (!prepare) return leave
  const wait: ReturnOption = returnOption(prepare)
  return active && active.clarityWaited === undefined ? [wait, ...leave] : [wait]
}

function possibleLeaveOptions(site: LeaveSite, conditions: MapConditions): ReturnOption[] {
  return site.leave.flatMap((id: string): ReturnOption[] => {
    const visibility: LeaveVisibility = leaveDisposition(id, conditions)!.visibility
    return visibility === 'hidden' ? [] : [{ ...returnOption(id), visibility }]
  })
}

export function returnExample(route: ReturnRoute): ReturnOption[][] {
  const leave: ReturnOption[][] = route.site.prepare
    ? [
        ...route.site.prepare.map((id: string): ReturnOption[] => [returnOption(id)]),
        route.site.leave.map(returnOption),
      ]
    : [initialReturnOptions(route)]
  if (route.site.success === 'turn_and_leave_join')
    leave.push(...emptyReturn.secondChapter.map((id: string): ReturnOption[] => [returnOption(id)]))
  return [...leave, firstReturnOptions.map(returnOption)]
}

export function returnPrompt(run: Run): ReturnPrompt {
  const walk: Run['returnWalk'] = run.returnWalk
  const route: ReturnRoute | undefined = walk && routeFor(run, walk.key, walk.origin)
  if (!walk || !route || route.availability.state === 'blocked') return { options: [], canConfirm: false }

  const { site, conditions }: ReturnRoute = route
  const picked: string[] = walk.choices
  if (conditions.canAttemptFlee === false)
    return { options: [], canConfirm: false, result: 'blocked', menu: site.blockedMenu ?? site.menu }

  if (picked.length === 0) return { options: initialReturnOptions(route), canConfirm: false }
  const attempted: string | undefined = picked.find((id: string): boolean => site.leave.includes(id))
  const menuConditions: MapConditions =
    site.explore && picked.includes(site.explore) ? { ...conditions, wraithExplored: true } : conditions
  if (!attempted) {
    const prepare: string | undefined = route.active?.clarityWaited
      ? undefined
      : site.prepare?.find((id: string): boolean => !picked.includes(id))
    if (prepare) return { options: [returnOption(prepare)], canConfirm: false }
    return { options: possibleLeaveOptions(site, menuConditions), canConfirm: false }
  }
  const { result, menu }: NonNullable<ReturnType<typeof leaveDisposition>> = leaveDisposition(
    attempted,
    menuConditions,
  )!
  if (result === 'blocked') return { options: [], canConfirm: false, result, menu }
  const canReportBlocked: boolean = result === 'unknown' && picked.at(-1) === attempted
  if (site.success === 'turn_and_leave_join') {
    const next: string | undefined = emptyReturn.secondChapter.find(
      (id: string): boolean => !picked.includes(id),
    )
    if (next) return { options: [returnOption(next)], canConfirm: false, result, canReportBlocked }
  }
  const count: number | null = runCount(run, 'empty')
  const delivered: boolean | undefined = deliveriesAtLeast(conditions, 1)
  const needsFirstResponse: boolean =
    delivered !== true &&
    !site.minimumVessels &&
    (count === null || count === 0) &&
    !picked.some(isFirstReturnOption)
  return {
    options: needsFirstResponse ? firstReturnOptions.map(returnOption) : [],
    canConfirm: !needsFirstResponse || count === null || delivered === undefined,
    result,
    canReportBlocked,
  }
}

export function isFirstReturnOption(id: string): boolean {
  return firstReturnOptions.includes(id)
}

export function chooseReturnOption(run: Run, id: string): Run {
  const walk: Run['returnWalk'] = run.returnWalk
  if (!walk || !returnPrompt(run).options.some((option: ReturnOption): boolean => option.id === id))
    return run
  const next: Run = { ...run, returnWalk: { ...walk, choices: [...walk.choices, id] } }
  return next.returnWalk && returnPrompt(next).result === 'blocked'
    ? markFleeBlocked(next, next.returnWalk)
    : next
}

function markFleeBlocked(run: Run, walk: ReturnWalk): Run {
  const site: LeaveSite | undefined = leaveSites.find(
    ({ chapter }: LeaveSite): boolean => chapter === walk.key,
  )
  const existing: ActiveRoute | undefined = run.active?.key === walk.key ? run.active : undefined
  const active: ActiveRoute = { ...existing, key: walk.key, origin: walk.origin, state: '' }
  delete active.entryPending
  delete active.possibleOrigins
  if (site?.explore) active.wraithExplored = walk.choices.includes(site.leave[0]!)
  if (site?.prepare) active.clarityWaited = true
  return { ...run, active, canAttemptFlee: false }
}

export function reportBlockedReturn(run: Run): Run {
  return run.returnWalk && returnPrompt(run).canReportBlocked ? markFleeBlocked(run, run.returnWalk) : run
}

export function undoReturnOption(run: Run): Run {
  const walk: Run['returnWalk'] = run.returnWalk
  if (!walk?.choices.length || returnPrompt(run).result === 'blocked') return run
  return { ...run, returnWalk: { ...walk, choices: walk.choices.slice(0, -1) } }
}

export function returnChoicesMatchActive(walk: ReturnWalk, active: ActiveRoute | undefined): boolean {
  if (!active || walk.key !== active.key) return true
  const site: LeaveSite | undefined = leaveSites.find(
    ({ chapter }: LeaveSite): boolean => chapter === walk.key,
  )
  if (site?.explore && active.wraithExplored !== undefined) {
    const [explored, direct]: readonly string[] = site.leave
    return active.wraithExplored
      ? !walk.choices.includes(direct!)
      : !walk.choices.includes(explored!) || walk.choices.includes(site.explore)
  }
  if (site?.prepare && active.clarityWaited === false)
    return (
      !site.leave.some((id: string): boolean => walk.choices.includes(id)) ||
      site.prepare.every((id: string): boolean => walk.choices.includes(id))
    )
  return true
}
