import menuData from '../data/conditional-menus.json' with { type: 'json' }
import choiceData from '../data/choices.json' with { type: 'json' }
import { atTier } from './catalog.ts'
import type { Pair, Tier } from './catalog.ts'
import { deliveryCount, entryAvailability, runCount } from './planner.ts'
import type { ActiveRoute, EntryAvailability, Run } from './planner.ts'
import type { ReturnWalk } from './return-progress.ts'

interface ReturnSite {
  chapter: string
  origins: readonly string[]
  menu: string
  leave: readonly string[]
  success: string
  explore?: string
  prepare?: readonly string[]
}

export interface ReturnRoute {
  key: string
  origin: string
  site: ReturnSite
  availability: EntryAvailability
  active?: ActiveRoute
}

export interface ReturnOption {
  id: string
  label: Pair
}

interface ReturnPrompt {
  options: ReturnOption[]
  canConfirm: boolean
}

const { emptyReturn }: typeof menuData = menuData
const sites: readonly ReturnSite[] = emptyReturn.sites
const menus: Readonly<Record<string, readonly string[]>> = menuData.menus
const options: Readonly<Record<string, { label: string[] }>> = choiceData.options

export const returnRewards: readonly (readonly string[])[] = [
  ['ACH_VOID1'],
  ['ACH_VOID2'],
  ['ACH_VOID3'],
  ['ACH_VOID4'],
  ['ACH_VOID5'],
  ['ztlq_9', 'ACH_END_VOID'],
]

export const firstReturnOptions: readonly string[] = menus[emptyReturn.first]!
const [repeatExistence, dissolve]: readonly string[] = menus[emptyReturn.sixth]!
export const repeatReturnOption: string = repeatExistence!
export const dissolveReturnOption: string = dissolve!
export const returnVesselLimit: number = emptyReturn.vesselLimit

const returnChoiceIds: ReadonlySet<string> = new Set([
  ...emptyReturn.secondChapter,
  ...firstReturnOptions,
  ...sites.flatMap((site: ReturnSite): string[] => [
    ...site.leave,
    ...(site.prepare ?? []),
    ...(site.explore ? [site.explore] : []),
  ]),
])

export function isReturnChoice(id: string): boolean {
  return returnChoiceIds.has(id)
}

export function isReturnGoal(id: string): boolean {
  return returnRewards.some((rewards: readonly string[]): boolean => rewards.includes(id))
}

export function returnOption(id: string): ReturnOption {
  const [zh, en]: string[] = options[id]!.label
  return { id, label: [zh!, en!] }
}

function routeFor(run: Run, key: string, origin: string): ReturnRoute | undefined {
  const site: ReturnSite | undefined = sites.find(
    (candidate: ReturnSite): boolean =>
      candidate.chapter === key &&
      candidate.origins.some((from: string): boolean => (from || key) === origin),
  )
  if (site) {
    const active: ActiveRoute | undefined = run.active?.key === key ? run.active : undefined
    return { key, origin, site, availability: entryAvailability(run, origin, key, true), active }
  }
}

export function returnCandidates(run: Run, level: Tier): ReturnRoute[] {
  return sites.flatMap((site: ReturnSite): ReturnRoute[] =>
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
  return { ...run, returnWalk: { key: route.key, origin: route.origin, choices: [] } }
}

export function initialReturnOptions({ site, active }: ReturnRoute): ReturnOption[] {
  if (site.explore) {
    const [explored, direct]: readonly string[] = site.leave
    if (active?.wraithExplored === true) return [returnOption(explored!)]
    if (active?.wraithExplored === false) return [site.explore, direct!].map(returnOption)
    return [site.explore, direct!, explored!].map(returnOption)
  }
  const prepare: string | undefined = active?.clarityWaited ? undefined : site.prepare?.[0]
  return (prepare ? [prepare] : site.leave).map(returnOption)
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

  const { site }: ReturnRoute = route
  const picked: string[] = walk.choices
  const prepare: string | undefined = route.active?.clarityWaited
    ? undefined
    : site.prepare?.find((id: string): boolean => !picked.includes(id))
  if (prepare) return { options: [returnOption(prepare)], canConfirm: false }
  if (picked.length === 0) return { options: initialReturnOptions(route), canConfirm: false }
  if (!picked.some((id: string): boolean => site.leave.includes(id))) {
    const leave: readonly string[] = site.explore ? site.leave.slice(0, 1) : site.leave
    return { options: leave.map(returnOption), canConfirm: false }
  }
  if (site.success === 'turn_and_leave_join') {
    const next: string | undefined = emptyReturn.secondChapter.find(
      (id: string): boolean => !picked.includes(id),
    )
    if (next) return { options: [returnOption(next)], canConfirm: false }
  }
  const count: number | null = runCount(run, 'empty')
  const needsFirstResponse: boolean =
    !deliveryCount(run) && (count === null || count === 0) && !picked.some(isFirstReturnOption)
  return {
    options: needsFirstResponse ? firstReturnOptions.map(returnOption) : [],
    canConfirm: !needsFirstResponse || count === null,
  }
}

export function isFirstReturnOption(id: string): boolean {
  return firstReturnOptions.includes(id)
}

export function chooseReturnOption(run: Run, id: string): Run {
  const walk: Run['returnWalk'] = run.returnWalk
  if (!walk || !returnPrompt(run).options.some((option: ReturnOption): boolean => option.id === id))
    return run
  return { ...run, returnWalk: { ...walk, choices: [...walk.choices, id] } }
}

export function undoReturnOption(run: Run): Run {
  const walk: Run['returnWalk'] = run.returnWalk
  if (!walk?.choices.length) return run
  return { ...run, returnWalk: { ...walk, choices: walk.choices.slice(0, -1) } }
}

export function returnChoicesMatchActive(walk: ReturnWalk, active: ActiveRoute | undefined): boolean {
  if (!active || walk.key !== active.key) return true
  const site: ReturnSite | undefined = sites.find(
    ({ chapter }: ReturnSite): boolean => chapter === walk.key,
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
