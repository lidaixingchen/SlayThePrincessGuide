import { branches, outcomes, roots, states, variants } from './catalog.ts'
import type { Chapter, Outcome, Variant } from './catalog.ts'
import type { ReturnHistory, ReturnWalk } from './return-progress.ts'
import { returnRewards } from './return-rewards.ts'
import type { MapConditions, PathRule } from './map-path.ts'
import menus from '../data/conditional-menus.json' with { type: 'json' }
import pathRules from '../data/map-path-rules.json' with { type: 'json' }
import script from '../data/route-stops.json' with { type: 'json' }

export const CAPACITY: number = 5
export const LAST_EMPTY: number = returnRewards.length
export const RETURN_LIMIT: number = menus.emptyReturn.vesselLimit
export const CRUEL_THRESHOLD: number = 2
export const FIELDS: string[] = [
  'first_mound',
  'second_mound',
  'third_mound',
  'fourth_mound',
  'fifth_mound',
]
const STRANGER: string = 'stranger'
const RETURN_CHAPTERS: ReadonlySet<string> = new Set(
  menus.emptyReturn.sites.map(({ chapter }: { chapter: string }): string => chapter),
)
// 只有进章时会置真的相遇标记才能作证。棘刺和针眼的字段一直保留初始值。
type PointEffect = Pick<PathRule, 'ref' | 'set'>
const points: readonly PointEffect[] = Object.values(pathRules.points)
const ENCOUNTER_CHAPTERS: readonly string[] = Object.keys(variants).filter((key: string): boolean =>
  points.some((point: PointEffect): boolean => point.set?.[key + 'Encountered'] === true),
)
export type Status =
  | 'open'
  | 'full'
  | 'used'
  | 'shared'
  | 'origin'
  | 'strangerFirst'
  | 'returnLimit'
  | 'oblivion'
  | 'stayOnRoute'
  | 'inProgress'
export type Ending =
  | 'good'
  | 'oblivion'
  | 'annihilation'
  | 'liberation'
  | 'leave'
  | 'loop'
  | 'slay'
  | 'slay_whoops'
interface RouteOrigin {
  origin: string
  possibleOrigins?: string[]
}
export interface Slot extends RouteOrigin {
  id: string
  state: string
  key: string
  red: boolean
  certain: boolean
}
export interface ActiveRoute extends RouteOrigin {
  key: string
  state: string
  entryPending?: true
  wraithExplored?: boolean
  clarityWaited?: boolean
}
export type RunStatus = 'unrecorded' | 'started' | 'imported'
export type FirstPrincess = 'gentle' | 'harsh' | 'stranger'
export function knownPrincess(value: unknown): value is FirstPrincess {
  return value === 'gentle' || value === 'harsh' || value === 'stranger'
}
export interface Run {
  source: RunStatus
  slots: Slot[]
  unresolvedSlots: number
  deliveryCountComplete?: true
  deliveryLayout?: (string | null)[]
  firstPrincess?: FirstPrincess
  finalOffer?: boolean
  away: string[]
  locks: string[]
  knownEncounters: string[]
  empty: number | null
  cruel: number | null
  canAttemptFlee?: boolean
  active?: ActiveRoute
  returnHistory?: ReturnHistory
  returnWalk?: ReturnWalk
}
export type RunCounter = 'empty' | 'cruel'
export type RunCondition = 'met' | 'conflict' | 'unknown'
export type EntryReason = Status | 'unrecorded' | 'originUnknown' | 'runIncomplete' | 'openingChoice'
export interface EntryAvailability {
  key: string
  origin: string
  state: 'open' | 'blocked' | 'unknown'
  reason: EntryReason
}
export interface Forecast {
  endings: Ending[]
  possibleEndings: Ending[]
  canReturn: boolean
  special: boolean
  eligible: boolean
  ready: boolean
  remaining: number | null
  blocked: Slot[]
}
export interface Suggestion extends Outcome {
  origin: string
}
export type Flags = Record<string, unknown>
export const blankRun = (): Run => ({
  source: 'unrecorded',
  slots: [],
  unresolvedSlots: 0,
  away: [],
  locks: [],
  knownEncounters: [],
  empty: null,
  cruel: null,
})
export const startRun = (): Run => ({ ...blankRun(), source: 'started', empty: 0, cruel: 0 })
export const deliveryCount = (run: Run): number => run.slots.length + run.unresolvedSlots
export interface DeliveryKnowledge {
  deliveries?: number
  deliveryMinimum?: number
}

export function deliveryKnowledge(run: Run): DeliveryKnowledge {
  if (run.source === 'unrecorded') return {}
  const count: number = deliveryCount(run)
  if (run.source === 'started' || run.deliveryCountComplete || count === CAPACITY)
    return { deliveries: count }
  return count ? { deliveryMinimum: count } : {}
}

export function firstDeliveryComplete({
  deliveries,
  deliveryMinimum,
}: DeliveryKnowledge): boolean | undefined {
  if (deliveries !== undefined) return deliveries > 0
  if ((deliveryMinimum ?? 0) > 0) return true
}

export function remainingDeliveries(run: Run): number | null {
  const { deliveries }: DeliveryKnowledge = deliveryKnowledge(run)
  return deliveries === undefined ? null : CAPACITY - deliveries
}

function deliveryLayout(run: Run): (string | null)[] | undefined {
  const keys: string[] = run.slots.map((slot: Slot): string => slot.key)
  if (!run.unresolvedSlots) return keys
  if (!run.deliveryLayout) return

  // 编辑使用已辨认容器的列表。换序沿用这些容器占用的位置，删除会留下原有的未知容器。
  const retained: Set<string> = new Set(keys)
  const layout: (string | null)[] = run.deliveryLayout.filter(
    (key: string | null): boolean => key === null || retained.has(key),
  )
  let index: number = 0
  return layout
    .map((key: string | null): string | null => (key === null ? null : keys[index++]!))
    .concat(keys.slice(index))
}
export function deliveryOrder(run: Run, key: string): number | undefined {
  const index: number | undefined = deliveryLayout(run)?.indexOf(key)
  if (index !== undefined && index >= 0) return index + 1
}
export function firstVessel(run: Run): string | undefined {
  return deliveryLayout(run)?.[0] ?? undefined
}
export interface DeliveryPosition {
  order?: number
  slot?: Slot
}
export function deliveryPositions(run: Run): DeliveryPosition[] {
  const layout: (string | null)[] | undefined = deliveryLayout(run)
  return Array.from({ length: deliveryCount(run) }, (_: unknown, index: number): DeliveryPosition => {
    if (!layout) return { slot: run.slots[index] }
    return { order: index + 1, slot: run.slots.find((slot: Slot): boolean => slot.key === layout[index]) }
  })
}
export const runStatus = (run: Run): RunStatus => run.source
export function editSlots(run: Run, slots: Slot[]): Run {
  const next: Run = { ...run, slots }
  if (run.deliveryLayout) next.deliveryLayout = deliveryLayout(next)
  if (slots[0]?.key !== run.slots[0]?.key && run.slots[0] && deliveryOrder(run, run.slots[0].key) === 1)
    delete next.firstPrincess
  delete next.finalOffer
  return next
}
export const runCount = (run: Run, counter: RunCounter): number | null => run[counter]
function requireRun(run: Run): void {
  if (run.source === 'unrecorded') throw new Error('unrecorded')
}
export function setCruelReplies(run: Run, count: number | null): Run {
  requireRun(run)
  return { ...run, cruel: count }
}
export function cruelReplyCondition(run: Run, atLeastThreshold: boolean): RunCondition {
  const count: number | null = runCount(run, 'cruel')
  if (count === null) return 'unknown'
  return count >= CRUEL_THRESHOLD === atLeastThreshold ? 'met' : 'conflict'
}
export const emptyKey = (run: Run): boolean => (runCount(run, 'empty') ?? run.away.length) >= LAST_EMPTY
export const full = (run: Run): boolean => deliveryCount(run) >= CAPACITY
export const used = (run: Run): string[] => [
  ...run.locks,
  ...run.away,
  ...run.slots.flatMap((s: Slot): string[] => (s.origin ? [s.origin, s.key] : [s.key])),
]
type EncounterTiming = 'current' | 'beforeActive'

export function encountered(
  run: Run,
  key: string,
  timing: EncounterTiming = 'current',
): boolean | undefined {
  if (run.source === 'unrecorded') return undefined
  if (used(run).includes(key)) return true
  if (run.active?.key === key || run.active?.origin === key) {
    if (run.active.entryPending) return false
    // 读档时已经进章，只能证明当前的经历。
    if (timing === 'beforeActive') return run.source === 'started' ? false : undefined
    return true
  }
  if (run.source === 'started' || run.knownEncounters.includes(key)) return false
  return undefined
}
export function runMapConditions(run: Run, timing: EncounterTiming = 'current'): MapConditions {
  const current: boolean = timing === 'current' || !run.active
  return {
    ...deliveryKnowledge(run),
    ...Object.fromEntries(
      ENCOUNTER_CHAPTERS.map((key: string): [string, boolean | undefined] => [
        key + 'Encountered',
        encountered(run, key, timing),
      ]),
    ),
    cruelMirrorReplies: run.cruel ?? undefined,
    emptyReturns: run.empty ?? undefined,
    canAttemptFlee:
      (current ? run.canAttemptFlee : undefined) ?? (run.source === 'started' ? true : undefined),
    wraithExplored: current ? run.active?.wraithExplored : undefined,
    clarityWaited: current ? run.active?.clarityWaited : undefined,
  }
}
export const specialCabin = (run: Run): boolean => firstVessel(run) === STRANGER
export const matchesState = (run: Run, outcome: Outcome): boolean =>
  !run.active?.state || run.active.state === outcome.state

// 动手后先写入幽灵，怀疑公主还有后手、检查脉搏时才会改写为剃刀。
function awaitingOpeningChoice(run: Run): boolean {
  return run.active?.entryPending === true && run.active.key === menus.openingDecision.provisional
}

export function openingAlternative(run: Run): string | undefined {
  const { alternative }: typeof menus.openingDecision = menus.openingDecision
  if (awaitingOpeningChoice(run) && encountered(run, alternative) !== true) return alternative
}

// 第一章接受奖励和进入幽灵都要先选择相信公主已死。
export function rewardOpportunity(run: Run): RunCondition {
  const visited: boolean | undefined = encountered(run, menus.openingDecision.provisional)
  if (full(run) || emptyKey(run) || visited === true) return 'conflict'
  if (run.active) return awaitingOpeningChoice(run) ? 'unknown' : 'conflict'
  const empty: number | null = runCount(run, 'empty')
  if (empty === null || (empty > 0 && visited === undefined)) return 'unknown'
  return 'met'
}

export function canUse(run: Run, origin: string, key: string, leaving: boolean = false): Status {
  if (emptyKey(run)) return 'oblivion'
  if (full(run)) return 'full'
  if (
    !variants[key]?.some((v: Variant): boolean => (v.origin || key) === origin) ||
    !roots.some((r: Chapter): boolean => r.key === origin)
  )
    return 'origin'
  const occupied: string[] = used(run)
  if (occupied.includes(origin)) return 'used'
  if (occupied.includes(key)) return 'shared'
  const active: ActiveRoute | undefined = run.active
  if (
    active &&
    origin !== openingAlternative(run) &&
    ((active.origin ? active.origin !== origin : !active.possibleOrigins?.includes(origin)) ||
      (active.key !== origin && active.key !== key) ||
      (active.state && key !== active.key))
  )
    return 'inProgress'
  if (leaving) {
    if (deliveryCount(run) >= RETURN_LIMIT) return 'returnLimit'
    if (active?.state || (origin !== key && !RETURN_CHAPTERS.has(key))) return 'stayOnRoute'
    if (origin === STRANGER && !deliveryCount(run)) return 'strangerFirst'
  }
  return 'open'
}
export function entryAvailability(
  run: Run,
  origin: string,
  key: string,
  leaving: boolean = false,
): EntryAvailability {
  const reason: Status = canUse(run, origin, key, leaving)
  if (reason !== 'open') return { key, origin, state: 'blocked', reason }
  if (runStatus(run) === 'unrecorded') return { key, origin, state: 'unknown', reason: 'unrecorded' }
  if (run.active) {
    if (!run.active.origin) return { key, origin, state: 'unknown', reason: 'originUnknown' }
    if (origin !== run.active.origin) return { key, origin, state: 'unknown', reason: 'openingChoice' }
    return { key, origin, state: 'open', reason }
  }
  if (run.slots.some((slot: Slot): boolean => slot.possibleOrigins?.includes(origin) === true))
    return { key, origin, state: 'unknown', reason: 'originUnknown' }
  const empty: number | null = runCount(run, 'empty')
  const occupied: Set<string> = new Set(used(run))
  const entered: number = roots.filter((root: Chapter): boolean => occupied.has(root.key)).length
  const unidentified: number = run.slots.filter(
    (slot: Slot): boolean =>
      slot.possibleOrigins?.every((candidate: string): boolean => !occupied.has(candidate)) === true,
  ).length
  if (empty === null || empty + deliveryCount(run) > entered + unidentified)
    return { key, origin, state: 'unknown', reason: 'runIncomplete' }
  return { key, origin, state: 'open', reason }
}
export function entryOptions(run: Run, key: string, fixedOrigin: string = ''): EntryAvailability[] {
  const origins: string[] = fixedOrigin
    ? [fixedOrigin]
    : (variants[key] ?? []).map((v: Variant): string => v.origin || key)
  return origins.map((origin: string): EntryAvailability => entryAvailability(run, origin, key))
}
export function record(run: Run, id: string, origin?: string): Run {
  requireRun(run)
  const outcome: Outcome = outcomes.get(id)!
  const parent: string =
    origin ??
    outcome.origins.find((o: string): boolean => canUse(run, o, outcome.key) === 'open') ??
    outcome.origins[0]!
  const status: Status = canUse(run, parent, outcome.key)
  if (status !== 'open' || !outcome.origins.includes(parent))
    throw new Error(status === 'open' ? 'origin' : status)
  if (!matchesState(run, outcome)) throw new Error('inProgress')
  const slot: Slot = {
    id,
    state: outcome.state,
    key: outcome.key,
    origin: parent,
    red: outcome.red,
    certain: true,
  }
  const next: Run = { ...run, slots: [...run.slots, slot] }
  if (run.unresolvedSlots) {
    const layout: (string | null)[] | undefined = deliveryLayout(run)
    if (layout) next.deliveryLayout = [...layout, slot.key]
  }
  delete next.active
  if (run.canAttemptFlee === false) next.canAttemptFlee = true
  return next
}
export function reserve(run: Run, origin: string, key: string = origin): Run {
  requireRun(run)
  const status: Status = canUse(run, origin, key, true)
  if (status !== 'open') throw new Error(status)
  const empty: number | null = runCount(run, 'empty')
  const away: string[] = [...run.away, origin]
  const next: Run = {
    ...run,
    empty: empty === null ? (away.length >= LAST_EMPTY ? LAST_EMPTY : null) : empty + 1,
    away,
    locks: key !== origin ? [...run.locks, key] : run.locks,
  }
  delete next.active
  return next
}
export const redRounds = (run: Run): Slot[] => run.slots.slice(specialCabin(run) ? 1 : 0).reverse()
export function forecast(run: Run): Forecast {
  const endings: Ending[] = []
  const possibleEndings: Ending[] = []
  const ready: boolean = full(run)
  const blocked: Slot[] = redRounds(run).filter(
    (slot: Slot, index: number, rounds: Slot[]): boolean =>
      !slot.red && !(run.unresolvedSlots && slot.state === STRANGER && index === rounds.length - 1),
  )
  const eligible: boolean = !run.unresolvedSlots && !blocked.length
  if (emptyKey(run)) endings.push('oblivion')
  else if (ready) {
    if (eligible) endings.push('annihilation')
    else if (!blocked.length) possibleEndings.push('annihilation')
    endings.push('liberation', 'leave', 'loop')
    const cruelty: RunCondition = cruelReplyCondition(run, true)
    if (cruelty === 'unknown') possibleEndings.push('slay', 'slay_whoops')
    else endings.push(cruelty === 'met' ? 'slay_whoops' : 'slay')
  } else if (!deliveryCount(run)) {
    const reward: RunCondition = rewardOpportunity(run)
    if (reward === 'met' && deliveryKnowledge(run).deliveries === 0) endings.push('good')
    else if (reward !== 'conflict') possibleEndings.push('good')
  }
  return {
    endings,
    possibleEndings,
    canReturn: deliveryCount(run) < RETURN_LIMIT && !emptyKey(run),
    special: specialCabin(run),
    eligible,
    ready,
    remaining: remainingDeliveries(run),
    blocked,
  }
}
export function suggest(run: Run, missing: string[], redOnly: boolean = false): Suggestion[] {
  const available: Suggestion[] = []
  const seen: Set<string> = new Set()
  const options: Outcome[] = branches
    .filter((b: Outcome): boolean => (!redOnly || b.red) && matchesState(run, b))
    .sort(
      (a: Outcome, b: Outcome): number =>
        Number(missing.includes(b.state)) - Number(missing.includes(a.state)) ||
        Number(b.red) - Number(a.red),
    )
  options.forEach((b: Outcome): void => {
    const origin: string | undefined =
      b.origins.find((o: string): boolean => entryAvailability(run, o, b.key).state === 'open') ??
      b.origins.find((o: string): boolean => canUse(run, o, b.key) === 'open')
    if (origin && !seen.has(b.state)) {
      available.push({ ...b, origin })
      seen.add(b.state)
    }
  })
  return available
}

interface Task {
  state: string
  choices: Suggestion[]
}
function choicesFor(state: string): Suggestion[] {
  const list: Outcome[] = branches
    .filter((b: Outcome): boolean => b.state === state)
    .sort((a: Outcome, b: Outcome): number => Number(b.red) - Number(a.red))
  const seen: Set<string> = new Set()
  return list.flatMap((b: Outcome): Suggestion[] =>
    b.origins
      .filter((o: string): boolean => !seen.has(o))
      .map((o: string): Suggestion => {
        seen.add(o)
        return { ...b, origin: o }
      }),
  )
}
function conflictKey(run: Run): string {
  return deliveryCount(run) + '|' + used(run).sort().join(',') + '|' + run.empty
}
// 先安置入口最受限的目标，周目数从容量下界开始试排。已占用章节相同的空位只试一次。
export function buildItinerary(missing: string[], recorded: Run): Run[] {
  const current: Run = recorded.source === 'unrecorded' ? startRun() : recorded
  const targets: string[] = Array.from(new Set(missing)).filter(
    (s: string): boolean =>
      states.some((b: Outcome): boolean => b.state === s) &&
      !current.slots.some((slot: Slot): boolean => slot.state === s),
  )
  if (!targets.length) return []
  if (current.active) {
    const next: Suggestion[] = suggest(current, targets)
    let best: Run[] = []
    for (const move of next) {
      const plan: Run[] = buildItinerary(targets, record(current, move.id, move.origin))
      if (!plan.length && targets.length === 1 && targets[0] === move.state)
        return [record(current, move.id, move.origin)]
      if (plan.length && (!best.length || plan.length < best.length)) best = plan
    }
    return best
  }
  const tasks: Task[] = targets.map((state: string): Task => ({ state, choices: choicesFor(state) }))
  const pressure = (origin: string): number =>
    tasks.filter((task: Task): boolean => task.choices.length === 1 && task.choices[0]!.origin === origin)
      .length
  const demand: Map<string, number> = new Map(
    roots.map((g: Chapter): [string, number] => [g.key, pressure(g.key)]),
  )
  tasks.sort(
    (a: Task, b: Task): number =>
      a.choices.length - b.choices.length ||
      demand.get(b.choices[0]!.origin)! - demand.get(a.choices[0]!.origin)!,
  )
  const occupied: number = emptyKey(current) ? CAPACITY : deliveryCount(current)
  const minByRoot: number = Math.max(
    ...roots.map(
      (g: Chapter): number => demand.get(g.key)! + Number(canUse(current, g.key, g.key) !== 'open'),
    ),
  )
  const lower: number = Math.max(minByRoot, Math.ceil((tasks.length + occupied) / CAPACITY))
  for (let count: number = lower; count <= tasks.length + 1; count++) {
    const bins: Run[] = Array.from(
      { length: count },
      (_: unknown, i: number): Run => (i === 0 ? current : startRun()),
    )
    function fit(i: number): boolean {
      if (i === tasks.length) return true
      const task: Task = tasks[i]!
      const tried: Set<string> = new Set()
      return bins.some((run: Run, pos: number): boolean => {
        const shape: string = conflictKey(run)
        if (tried.has(shape)) return false
        tried.add(shape)
        return task.choices.some((o: Suggestion): boolean => {
          if (canUse(run, o.origin, o.key) !== 'open') return false
          bins[pos] = record(run, o.id, o.origin)
          if (fit(i + 1)) return true
          bins[pos] = run
          return false
        })
      })
    }
    if (fit(0)) return bins
  }
  return []
}
const adversaryFuryOrigins: readonly string[] = [
  'death_downstairs',
  'death_upstairs',
  'pacifism',
  'unarmed',
]
const sourceKey = (key: string, flags: Flags): string => {
  const value: unknown = flags[key + '_source']
  if (key === 'fury' && typeof value === 'string' && adversaryFuryOrigins.includes(value))
    return 'adversary'
  return typeof value === 'string' ? value : ''
}
function routeOrigin(key: string, origins: string[], flags: Flags): RouteOrigin {
  const source: string = sourceKey(key, flags)
  if (origins.includes(source)) return { origin: source }
  const candidates: string[] = origins.filter(
    (origin: string): boolean => flags[origin + '_encountered'] !== false,
  )
  const possibleOrigins: string[] = candidates.length ? candidates : origins
  return possibleOrigins.length === 1 ? { origin: possibleOrigins[0]! } : { origin: '', possibleOrigins }
}
function activeRoute(flags: Flags, taken: string[]): ActiveRoute | undefined {
  const { provisional, alternative }: typeof menus.openingDecision = menus.openingDecision
  // 第一章写入幽灵时，若本周目此前已见过她，菜单只允许转入剃刀。
  const redirected: boolean =
    flags.current_loop === script.defaults.currentLoop &&
    flags.current_princess === provisional &&
    flags[provisional + '_encountered'] === true &&
    flags[alternative + '_encountered'] === false
  const value: unknown = redirected ? alternative : flags.current_princess
  if (typeof value !== 'string' || !value) return
  const match: Outcome | undefined = states.find((o: Outcome): boolean => o.state === value)
  const key: string = match?.key ?? value
  if (!Object.hasOwn(variants, key)) return
  const origins: string[] =
    match && value !== key
      ? [
          ...new Set(
            branches
              .filter((outcome: Outcome): boolean => outcome.state === value)
              .flatMap((outcome: Outcome): string[] => outcome.origins),
          ),
        ]
      : variants[key]!.map((v: Variant): string => v.origin || key)
  const available: string[] = origins.filter((origin: string): boolean => !taken.includes(origin))
  if (!available.length || taken.includes(key)) return
  // 灰公主在林中开场时按来路写入形态名。
  const state: string = match && value !== key && key !== 'grey' ? value : ''
  const active: ActiveRoute = { key, ...routeOrigin(key, available, flags), state }
  // 第一章先写入路线，第二章分派时才记录相遇。
  if (!state && active.origin === key && flags[key + '_encountered'] === false) active.entryPending = true
  if (key === 'wraith' && typeof flags.wraith_woods_leave_explore === 'boolean')
    active.wraithExplored = flags.wraith_woods_leave_explore
  if (key === 'clarity' && typeof flags.nightmare_2_wait_attempt === 'boolean')
    active.clarityWaited = flags.nightmare_2_wait_attempt
  return active
}
function knownCount(value: unknown, maximum: number = Infinity): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= maximum
    ? value
    : null
}
export function projectState(flags: Flags): Run {
  const run: Run = { ...blankRun(), source: 'imported' }
  const layout: (string | null)[] = FIELDS.map((): null => null)
  run.cruel = knownCount(flags.mirror_n_cruel_count)
  run.empty = knownCount(flags.loops_destroyed, LAST_EMPTY)
  if (run.empty === LAST_EMPTY && flags.final_ending === 'oblivion')
    run.returnHistory = { reported: LAST_EMPTY, pending: [], phase: 'dissolved' }
  FIELDS.forEach((field: string, index: number): void => {
    const list: Outcome[] = branches.filter((b: Outcome): boolean => b.state === flags[field])
    if (!list.length) return
    run.unresolvedSlots = index - run.slots.length
    const specific: Outcome[] = list.filter((b: Outcome): boolean => flags[b.flag] === b.value)
    const possible: Outcome[] = specific.length ? specific : list
    const key: string = possible[0]!.key
    layout[index] = key
    const origins: string[] = [
      ...new Set(possible.flatMap((outcome: Outcome): string[] => outcome.origins)),
    ]
    const route: RouteOrigin = routeOrigin(key, origins, flags)
    const paths: Outcome[] = route.origin
      ? possible.filter((b: Outcome): boolean => b.origins.includes(route.origin))
      : possible
    const b: Outcome = paths[0]!
    const certain: boolean = paths.length === 1
    const red: boolean = paths.every((o: Outcome): boolean => o.red)
    run.slots.push({ ...route, id: b.id, key, state: b.state, certain, red })
  })
  const finished: number | null = knownCount(flags.loops_finished, CAPACITY)
  if (finished !== null && finished >= deliveryCount(run)) {
    run.unresolvedSlots = finished - run.slots.length
    run.deliveryCountComplete = true
  }
  if (typeof flags.mound_can_attempt_flee === 'boolean') run.canAttemptFlee = flags.mound_can_attempt_flee
  if (flags.first_princess_set === true && knownPrincess(flags.first_princess))
    run.firstPrincess = flags.first_princess
  if (full(run) && typeof flags.final_offer === 'boolean') run.finalOffer = flags.final_offer
  if (run.unresolvedSlots) run.deliveryLayout = layout.slice(0, deliveryCount(run))
  // 第一个容器交付前使用另一组镜前选项，残酷回应的计数分支尚未开放。
  if (finished === 0 && !deliveryCount(run) && !Object.hasOwn(flags, 'mirror_n_cruel_count')) run.cruel = 0
  if (
    !Object.hasOwn(flags, 'loops_destroyed') &&
    !deliveryCount(run) &&
    roots.every((root: Chapter): boolean => flags[root.key + '_encountered'] === false)
  )
    run.empty = 0
  const taken: string[] = used(run)
  // 正在走的路线占用入口，交付时才进入 first_mound 等字段。
  const active: ActiveRoute | undefined = activeRoute(flags, taken)
  if (active && !full(run) && !emptyKey(run)) {
    run.active = active
    taken.push(active.key, ...(active.possibleOrigins ?? [active.origin]))
  }
  run.knownEncounters = ENCOUNTER_CHAPTERS.filter(
    (key: string): boolean => typeof flags[key + '_encountered'] === 'boolean',
  )
  run.locks = run.knownEncounters.filter(
    (key: string): boolean => flags[key + '_encountered'] === true && !taken.includes(key),
  )
  return run
}
