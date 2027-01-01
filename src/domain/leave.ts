import data from '../data/conditional-menus.json' with { type: 'json' }
import type { MapConditions } from './map-path.ts'
import { availableActions, chooseAction, menuContext } from './route-operations.ts'
import type { ActionOutcome, AvailableAction, RouteContext } from './route-operations.ts'
import { operationsAt } from './route-bindings.ts'

export interface LeaveSite {
  chapter: string
  origins: readonly string[]
  menu: string
  blockedMenu?: string
  leave: readonly string[]
  success: string
  minimumVessels?: number
  explore?: string
  prepare?: readonly string[]
}

export type LeaveVisibility = 'visible' | 'hidden' | 'unknown'
export type LeaveResult = 'emptyReturn' | 'blocked' | 'unknown'
export interface LeaveDisposition {
  visibility: LeaveVisibility
  result: LeaveResult
  menu: string
  success: string
}
export interface LeaveExit extends LeaveDisposition {
  options: string[]
}

export const leaveSites: readonly LeaveSite[] = data.emptyReturn.sites
const sitesByOption: ReadonlyMap<string, LeaveSite> = new Map(
  leaveSites.flatMap((site: LeaveSite): [string, LeaveSite][] =>
    site.leave.map((id: string): [string, LeaveSite] => [id, site]),
  ),
)

export function deliveriesAtLeast(conditions: MapConditions, minimum: number): boolean | undefined {
  const exact: unknown = conditions.deliveries
  if (typeof exact === 'number') return exact >= minimum
  const lower: unknown = conditions.deliveryMinimum
  if (minimum === 0 || (typeof lower === 'number' && lower >= minimum)) return true
  return undefined
}

export function leaveDisposition(id: string, conditions: MapConditions): LeaveDisposition | undefined {
  const site: LeaveSite | undefined = sitesByOption.get(id)
  if (!site) return

  const context: RouteContext = menuContext(id, conditions)!
  const choice: AvailableAction | undefined = availableActions(context).find(
    (action: AvailableAction): boolean => action.option === id,
  )
  const outcomes: ActionOutcome[] = choice ? chooseAction(context, choice) : []
  const blocked: ActionOutcome | undefined = outcomes.find(
    (outcome: ActionOutcome): boolean =>
      outcome.stop.kind === 'menu' && outcome.after.canAttemptFlee === false,
  )
  const success: boolean = outcomes.some(
    (outcome: ActionOutcome): boolean => outcome.stop.ref === site.success,
  )
  const result: LeaveResult =
    blocked && !success ? 'blocked' : success && !blocked ? 'emptyReturn' : 'unknown'
  return {
    visibility: choice?.visibility ?? 'hidden',
    result,
    menu: blocked?.stop.ref ?? site.blockedMenu ?? site.menu,
    success: site.success,
  }
}

export function leaveExit(from: string, position: string, facts: MapConditions): LeaveExit | undefined {
  let exit: LeaveExit | undefined
  for (const action of operationsAt(position)) {
    if (action.from !== from) continue
    for (const option of action.options) {
      const disposition: LeaveDisposition | undefined = leaveDisposition(option, facts)
      if (!disposition) continue
      exit ??= { ...disposition, options: [] }
      if (disposition.visibility === 'hidden') continue
      if (!exit.options.length) exit = { ...disposition, options: [] }
      exit.options.push(option)
    }
  }
  return exit
}
