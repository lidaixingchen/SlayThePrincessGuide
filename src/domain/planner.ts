import { branches, outcomes, roots, states, variants } from './catalog.ts'
import type { Chapter, Outcome, Variant } from './catalog.ts'

export const CAPACITY: number = 5
export const LAST_EMPTY: number = 6
export const RETURN_LIMIT: number = 2
export const CRUEL_THRESHOLD: number = 2
export const FIELDS: string[] = [
  'first_mound',
  'second_mound',
  'third_mound',
  'fourth_mound',
  'fifth_mound',
]
const STRANGER: string = 'stranger'
const RETURN_CHAPTERS: Set<string> = new Set([
  'needle',
  'den',
  'clarity',
  'cage',
  'fury',
  'grey',
  'wraith',
  'thorn',
])
const SHARED: string[] = Object.keys(variants).filter((key: string): boolean => variants[key]!.length > 1)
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
export interface Slot {
  id: string
  state: string
  key: string
  origin: string
  red: boolean
  certain: boolean
}
export interface ActiveRoute {
  key: string
  origin: string
  state: string
}
export interface Run {
  slots: Slot[]
  away: string[]
  locks: string[]
  empty: number
  cruel: number
  active?: ActiveRoute
}
export interface Forecast {
  endings: Ending[]
  canReturn: boolean
  special: boolean
  eligible: boolean
  ready: boolean
  remaining: number
  blocked: Slot[]
}
export interface Suggestion extends Outcome {
  origin: string
}
export type Flags = Record<string, unknown>
export const blankRun = (): Run => ({ slots: [], away: [], locks: [], empty: 0, cruel: 0 })
export const emptyKey = (run: Run): boolean => run.empty >= LAST_EMPTY
export const full = (run: Run): boolean => run.slots.length >= CAPACITY
export const used = (run: Run): string[] => [
  ...run.locks,
  ...run.away,
  ...run.slots.flatMap((s: Slot): string[] => [s.origin, s.key]),
]
export const specialCabin = (run: Run): boolean => run.slots[0]?.state === STRANGER
export const matchesState = (run: Run, outcome: Outcome): boolean =>
  !run.active?.state || run.active.state === outcome.state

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
    (active.origin !== origin ||
      (active.key !== origin && active.key !== key) ||
      (active.state && key !== active.key))
  )
    return 'inProgress'
  if (leaving) {
    if (run.slots.length >= RETURN_LIMIT) return 'returnLimit'
    if (active?.state || (origin !== key && !RETURN_CHAPTERS.has(key))) return 'stayOnRoute'
    if (origin === STRANGER && !run.slots.length) return 'strangerFirst'
  }
  return 'open'
}
export function record(run: Run, id: string, origin?: string): Run {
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
  delete next.active
  return next
}
export function reserve(run: Run, origin: string, key: string = origin): Run {
  const status: Status = canUse(run, origin, key, true)
  if (status !== 'open') throw new Error(status)
  const next: Run = {
    ...run,
    empty: run.empty + 1,
    away: [...run.away, origin],
    locks: key !== origin ? [...run.locks, key] : run.locks,
  }
  delete next.active
  return next
}
export const redRounds = (run: Run): Slot[] => run.slots.slice(specialCabin(run) ? 1 : 0).reverse()
export function forecast(run: Run): Forecast {
  const endings: Ending[] = []
  const ready: boolean = full(run)
  const blocked: Slot[] = redRounds(run).filter((s: Slot): boolean => !s.red)
  const eligible: boolean = !blocked.length
  if (emptyKey(run)) endings.push('oblivion')
  else if (ready) {
    if (eligible) endings.push('annihilation')
    endings.push('liberation', 'leave', 'loop', run.cruel >= CRUEL_THRESHOLD ? 'slay_whoops' : 'slay')
  } else if (!run.slots.length && !run.active) endings.push('good')
  return {
    endings,
    canReturn: run.slots.length < RETURN_LIMIT && !emptyKey(run),
    special: specialCabin(run),
    eligible,
    ready,
    remaining: CAPACITY - run.slots.length,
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
    const origin: string | undefined = b.origins.find(
      (o: string): boolean => canUse(run, o, b.key) === 'open',
    )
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
  return run.slots.length + '|' + used(run).sort().join(',') + '|' + run.empty
}
// 先安置入口最受限的目标，周目数从容量下界开始试排。已占用章节相同的空位只试一次。
export function buildItinerary(missing: string[], current: Run): Run[] {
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
  const occupied: number = emptyKey(current) ? CAPACITY : current.slots.length
  const minByRoot: number = Math.max(
    ...roots.map(
      (g: Chapter): number => demand.get(g.key)! + Number(canUse(current, g.key, g.key) !== 'open'),
    ),
  )
  const lower: number = Math.max(minByRoot, Math.ceil((tasks.length + occupied) / CAPACITY))
  for (let count: number = lower; count <= tasks.length + 1; count++) {
    const bins: Run[] = Array.from(
      { length: count },
      (_: unknown, i: number): Run => (i === 0 ? current : blankRun()),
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
const sourceKey = (key: string, flags: Flags): string => {
  const value: unknown = flags[key + '_source']
  if (key === 'fury' && value && value !== 'tower') return 'adversary'
  return typeof value === 'string' ? value : ''
}
function activeRoute(flags: Flags, taken: string[]): ActiveRoute | undefined {
  const value: unknown = flags.current_princess
  if (typeof value !== 'string' || !value) return
  const match: Outcome | undefined = states.find((o: Outcome): boolean => o.state === value)
  const key: string = match?.key ?? value
  if (!Object.hasOwn(variants, key)) return
  const origins: string[] = variants[key]!.map((v: Variant): string => v.origin || key)
  const source: string = sourceKey(key, flags)
  const origin: string | undefined =
    origins.find((k: string): boolean => k === source) ??
    origins.find((k: string): boolean => flags[k + '_encountered'] === true && !taken.includes(k))
  if (!origin || taken.includes(origin) || taken.includes(key)) return
  return { key, origin, state: match && value !== key ? value : '' }
}
export function projectState(flags: Flags): Run {
  const run: Run = blankRun()
  run.cruel = Number(flags.mirror_n_cruel_count ?? 0)
  run.empty = Number(flags.loops_destroyed ?? 0)
  FIELDS.forEach((field: string): void => {
    const list: Outcome[] = branches.filter((b: Outcome): boolean => b.state === flags[field])
    if (!list.length) return
    const specific: Outcome[] = list.filter((b: Outcome): boolean => flags[b.flag] === b.value)
    const possible: Outcome[] = specific.length ? specific : list
    const b: Outcome = possible[0]!
    const certain: boolean = possible.length === 1
    const origin: string =
      b.origins.find((o: string): boolean => sourceKey(b.key, flags) === o) ?? b.origins[0]!
    const red: boolean = possible.every((o: Outcome): boolean => o.red)
    run.slots.push({ origin, id: b.id, key: b.key, state: b.state, certain, red })
  })
  const taken: string[] = used(run)
  // 章节开场已写入 encountered，交付时才进入 first_mound 等字段。
  const active: ActiveRoute | undefined = activeRoute(flags, taken)
  if (active && !full(run) && !emptyKey(run)) {
    run.active = active
    taken.push(active.origin, active.key)
  }
  run.locks = [...roots.map((c: Chapter): string => c.key), ...SHARED].filter(
    (k: string): boolean => flags[k + '_encountered'] === true && !taken.includes(k),
  )
  return run
}
