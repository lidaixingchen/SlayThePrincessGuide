import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { searchGuide } from '../src/domain/search.ts'
import { indexOptions } from './sections.mjs'
import { ALL, START, achievements, chapters, memories, variants } from '../src/domain/catalog.ts'
import { eventTarget, eventsFor } from '../src/domain/map-events.ts'
import { mapRoute } from '../src/domain/navigation.ts'
import { sharedRoute, sharedSteps } from '../src/domain/sharing.ts'
import { indexChoices } from '../src/domain/choices.ts'
import { walkOutcomeLabel } from '../src/domain/route-reading.ts'
import { walkState } from '../src/domain/walk-transitions.ts'
import { startRun } from '../src/domain/planner.ts'
import { creditOptions, galleryAudit } from '../src/domain/checklist.ts'
import {
  beginReturnWalk,
  chooseReturnOption,
  firstReturnOptions,
  isReturnGoal,
  returnCandidates,
  returnPrompt,
  returnVesselLimit,
} from '../src/domain/return-guide.ts'
import { returnRewards } from '../src/domain/return-rewards.ts'
import {
  completeVoidEnding,
  recordReturn,
  repeatVoidChoice,
  returnPhase,
  selectDissolution,
} from '../src/domain/return-progress.ts'
import {
  confirmWalkAction,
  createWalkRoute,
  currentWalkActions,
  menuForWalkStep,
  resolvedWalkActions,
  walkStepState,
} from '../src/domain/walk-actions.ts'
import choices from '../src/data/choices.json' with { type: 'json' }
import conditional from '../src/data/conditional-menus.json' with { type: 'json' }

const STATE_LIMIT = 10_000
const DEFAULT_REPORT = 'artifacts/分步攻略验收/操作核对.json'
const FULL_STORY = 4
const lookup = indexChoices(choices)

function signature(route, note) {
  const { cursor, history } = note ?? { cursor: route.steps[0]?.id, history: [] }
  const last = history.at(-1)
  const move = history.findLast(({ transition }) => transition)?.transition
  const state = walkState(route, note)
  return JSON.stringify([
    cursor,
    last?.scene,
    last?.after,
    move?.position,
    move?.destination,
    move?.stop,
    state,
    history.filter(({ observed }) => observed).map(({ option, observed }) => [option, observed]),
    history.filter(({ option }) => option.startsWith('event:')).map(({ option }) => option),
    history
      .filter(({ stepId }) => stepId === cursor)
      .map(({ menu, option, before }) => [menu, option, before]),
  ])
}

function details({ stepId, menu, option, observed }) {
  return { stepId, menu, option, ...(observed && { observed }) }
}

function issuesInAction(action, catalog) {
  const source = catalog[action.option]?.label
  const actual = action.item.label
  if (!Array.isArray(actual) || actual.length !== 2 || !actual.every((text) => text?.trim()))
    return 'missing-label'
  if (source && source.some((label, index) => label !== actual[index])) return 'source-mismatch'
  if (!source && /:\d+$/.test(action.option)) return 'missing-source'
}

function declaredActions(route) {
  return route.steps.flatMap((step, index) =>
    (menuForWalkStep(route, index)?.groups ?? [])
      .filter(({ kind }) => kind !== 'reference')
      .flatMap(({ options }) =>
        options
          .filter(({ resumeOnly, voiceUnknown }) => !resumeOnly && !voiceUnknown)
          .map(({ id }) => ({ stepId: step.id, option: id })),
      ),
  )
}

function separateChoices(route) {
  const peers = new Map()
  for (const [index, step] of route.steps.entries()) {
    const groups = menuForWalkStep(route, index)?.groups ?? []
    const counts = Map.groupBy(
      groups.flatMap(({ options }) => options),
      ({ id }) => id,
    )
    for (const { kind, options } of groups) {
      if (kind !== 'choose') continue
      const unique = options.filter(({ id, stayInMenu }) => !stayInMenu && counts.get(id).length === 1)
      for (const { id } of unique) {
        peers.set(
          JSON.stringify([step.id, id]),
          new Set(unique.filter((item) => item.id !== id).map((item) => item.id)),
        )
      }
    }
  }
  return peers
}

export function auditWalkRoute(
  route,
  { catalog = choices.options, stateLimit = STATE_LIMIT, goalAction } = {},
) {
  const opening = signature(route, undefined)
  const queue = [{ note: undefined, key: opening }]
  const pending = new Set([opening])
  const result = {
    states: 0,
    transitions: 0,
    merged: 0,
    terminals: 0,
    checks: 0,
    operations: [],
    issues: [],
  }
  const explored = new Set()
  const peers = separateChoices(route)
  const operations = new Map()
  const problems = new Map()
  const issue = (code, evidence) => problems.set(JSON.stringify([code, evidence]), { code, ...evidence })
  const hasReachableTerminal = new Set()
  const stopped = new Map()
  const observations = new Map()
  const sources = new WeakMap()
  const graph = new Map()
  for (let index = 0; index < queue.length; index++) {
    if (result.states >= stateLimit) {
      result.truncated = queue.length - index
      issue('state-limit', { stateLimit })
      break
    }
    const { note, key } = queue[index]
    result.states++
    const { actions, blocked } = walkStepState(route, note)
    if (note?.cursor === null) {
      result.terminals++
      hasReachableTerminal.add(key)
      result.example ??= note.history.map(details)
      if (actions.length) issue('actions-after-terminal', {})
      continue
    }
    if (!actions.length) {
      if (blocked.length && note?.history.some((item) => item.observed)) {
        stopped.set(key, { history: note.history, blocked })
        continue
      }
      issue('no-action', {
        stepId: note?.cursor ?? route.steps[0]?.id,
        after: note?.history.at(-1)?.option,
      })
      continue
    }
    for (const pending of actions.filter((item) => item.outcomes)) {
      result.checks++
      if (confirmWalkAction(route, note, pending) !== note) issue('unconfirmed-advance', details(pending))
      const labels = pending.outcomes.map((item) => walkOutcomeLabel(item.transition, FULL_STORY))
      if (labels.some((pair) => !pair?.every((part) => part.trim())))
        issue('missing-outcome-label', details(pending))
      else if ([0, 1].some((index) => new Set(labels.map((pair) => pair[index])).size !== labels.length))
        issue('ambiguous-outcome-label', details(pending))
    }
    for (const action of resolvedWalkActions(actions)) {
      const info = details(action)
      const operation = JSON.stringify([action.stepId, action.option])
      explored.add(operation)
      const labelIssue = issuesInAction(action, catalog)
      if (labelIssue) issue(labelIssue, info)
      const next = confirmWalkAction(route, note, action)
      if (!next || next === note || next.history.length !== action.occurrence + 1) {
        issue('cannot-confirm', info)
        continue
      }
      if (confirmWalkAction(route, next, action) !== next) issue('duplicate-confirmation', info)
      const alternatives = peers.get(operation)
      if (next.cursor === action.stepId && alternatives?.size) {
        const exposed = currentWalkActions(route, next).filter(({ option }) => alternatives.has(option))
        if (exposed.length)
          issue('mutually-exclusive-operation', { ...info, exposed: exposed.map(details) })
      }
      const actual = next.history.at(-1)
      const nextStep = route.steps[route.steps.findIndex(({ id }) => id === action.stepId) + 1]?.id
      if (next.cursor !== (action.completesStep ? (nextStep ?? null) : action.stepId))
        issue('step-order', info)
      if (
        action.completesStep &&
        action.stepId === 'goal-' + route.context.track?.id &&
        goalAction?.steps.length
      ) {
        const picks = next.history
          .filter(({ stepId }) => stepId === action.stepId)
          .map(({ option }) => option)
        if (
          picks.length !== goalAction.steps.length ||
          picks.some((option, index) => !goalAction.steps[index].includes(option))
        )
          issue('goal-menu-order', { ...info, picks, expected: goalAction.steps })
      }
      if (
        action.item.checkpoint &&
        !note?.history.some(({ option }) => option === 'event:' + action.item.checkpoint)
      )
        issue('early-checkpoint', info)
      result.transitions++
      const edge = {
        ...info,
        nextStepId: actual.nextStepId,
        before: actual.before,
        after: actual.after,
        ...(action.item.checkpoint && { checkpoint: action.item.checkpoint }),
      }
      operations.set(JSON.stringify(edge), edge)
      const target = signature(route, next)
      if (action.observed) {
        const source = JSON.stringify([key, action.menu, action.option])
        sources.set(actual, source)
        const siblings = observations.get(source) ?? new Map()
        siblings.set(action.observed, target)
        observations.set(source, siblings)
      }
      const predecessors = graph.get(target) ?? new Set()
      predecessors.add(key)
      graph.set(target, predecessors)
      if (pending.has(target)) result.merged++
      else {
        pending.add(target)
        queue.push({ note: next, key: target })
      }
    }
  }
  for (const key of hasReachableTerminal) {
    for (const predecessor of graph.get(key) ?? []) hasReachableTerminal.add(predecessor)
  }
  // 从首个偏离目标的停点定位分歧。同一来路和选项必须有另一个可完成目标的结果。
  result.diversions = []
  const accounted = new Set(hasReachableTerminal)
  for (const [key, { history, blocked }] of stopped) {
    const evidence = { after: history.at(-1).option, blocked }
    for (const selected of history) {
      if (!selected.observed) continue
      const siblings = observations.get(sources.get(selected))
      if (!siblings?.has(selected.observed) || hasReachableTerminal.has(siblings.get(selected.observed)))
        continue
      const onward = [...siblings].filter(([, destination]) => hasReachableTerminal.has(destination))
      if (!onward.length) break
      result.diversions.push({
        ...evidence,
        selection: details(selected),
        onward: onward.map(([ref]) => ref),
      })
      accounted.add(key)
      break
    }
    if (!accounted.has(key)) issue('no-action', evidence)
  }
  for (const key of accounted) {
    for (const predecessor of graph.get(key) ?? []) accounted.add(predecessor)
  }
  result.nonCompletingStates = result.states - accounted.size
  if (!result.terminals) issue('missing-target', {})
  if (result.nonCompletingStates) issue('cannot-reach-terminal', { states: result.nonCompletingStates })
  for (const { stepId, option } of declaredActions(route)) {
    if (!explored.has(JSON.stringify([stepId, option]))) issue('option-unreachable', { stepId, option })
  }
  result.operations = [...operations.values()]
  result.issues = [...problems.values()]
  return result
}

function auditSpecialTargets() {
  const episodes = []
  const issues = []
  const { emptyReturn } = conditional
  const sites = returnCandidates(startRun(), FULL_STORY)
  for (const route of sites) {
    const site = emptyReturn.sites.find(({ chapter }) => chapter === route.key)
    const start = { ...startRun(), unresolvedSlots: site.minimumVessels ?? 0 }
    const [selected] = returnCandidates(start, FULL_STORY).filter(
      ({ key, origin }) => key === route.key && origin === route.origin,
    )
    const initial = beginReturnWalk(start, selected)
    const queue = [initial]
    const sequences = []
    const routeIssues = []
    for (let index = 0; index < queue.length; index++) {
      if (queue.length > STATE_LIMIT) {
        routeIssues.push('state-limit')
        break
      }
      const run = queue[index]
      const { canConfirm, options } = returnPrompt(run)
      const picked = run.returnWalk?.choices ?? []
      if (canConfirm) {
        const leaveIndex = picked.findIndex((id) => site.leave.includes(id))
        const aftermath = picked.slice(leaveIndex + 1)
        const continuation = site.success === 'turn_and_leave_join' ? emptyReturn.secondChapter : []
        const expectedCount = continuation.length + (start.unresolvedSlots ? 0 : 1)
        if (leaveIndex < 0 || (site.prepare ?? []).some((id) => !picked.slice(0, leaveIndex).includes(id)))
          routeIssues.push('return-menu-before-preparation')
        if (
          aftermath.length !== expectedCount ||
          continuation.some((id, at) => aftermath[at] !== id) ||
          (!start.unresolvedSlots && !firstReturnOptions.includes(aftermath.at(-1)))
        )
          routeIssues.push('return-menu-order')
        const confirmed = recordReturn(run, route.origin, route.key)
        if (confirmed.empty !== 1 || recordReturn(confirmed, route.origin, route.key) !== confirmed)
          routeIssues.push('return-confirmation')
        sequences.push(picked)
      }
      if (!canConfirm && !options.length) routeIssues.push('no-action')
      for (const option of options) {
        if (issuesInAction({ option: option.id, item: option }, choices.options))
          routeIssues.push('missing-label')
        const next = chooseReturnOption(run, option.id)
        if (next === run) routeIssues.push('cannot-confirm')
        else queue.push(next)
      }
    }
    const limitedRun = { ...startRun(), unresolvedSlots: returnVesselLimit }
    const limited = returnCandidates(limitedRun, FULL_STORY).find(
      ({ key, origin }) => key === route.key && origin === route.origin,
    )
    const attempts = new Set()
    for (const picked of sequences) {
      const attempt = picked.slice(0, picked.findIndex((id) => site.leave.includes(id)) + 1)
      if (!limited || !attempt.length || attempts.has(attempt.at(-1))) continue
      const blocked = attempt.reduce(chooseReturnOption, beginReturnWalk(limitedRun, limited))
      const prompt = returnPrompt(blocked)
      if (
        prompt.result !== 'blocked' ||
        prompt.menu !== (site.blockedMenu ?? site.menu) ||
        prompt.canConfirm ||
        prompt.options.length ||
        blocked.canAttemptFlee !== false ||
        blocked.empty !== limitedRun.empty ||
        recordReturn(blocked, route.origin, route.key) !== blocked
      )
        routeIssues.push('return-delivery-limit')
      attempts.add(attempt.at(-1))
    }
    if (attempts.size !== site.leave.length) routeIssues.push('return-attempt-coverage')
    for (const code of new Set(routeIssues)) issues.push({ code, key: route.key, origin: route.origin })
    episodes.push({ key: route.key, origin: route.origin, sequences, blocked: [...attempts] })
  }
  let run = startRun()
  const progression = []
  for (const rewards of returnRewards) {
    const next = returnCandidates(run, FULL_STORY).find(
      ({ key, origin, availability }) => key === origin && availability.state === 'open',
    )
    if (!next) {
      issues.push({ code: 'return-missing-next-entry', rewards })
      break
    }
    run = recordReturn(run, next.origin, next.key)
    progression.push({ count: run.empty, phase: returnPhase(run), rewards })
  }
  const repeated = repeatVoidChoice(run)
  const dissolved = selectDissolution(repeated)
  const completed = completeVoidEnding(dissolved)
  const phases = [returnPhase(run), returnPhase(repeated), returnPhase(dissolved), returnPhase(completed)]
  if (
    phases.join('/') !== 'awaitingChoice/awaitingChoice/dissolved/completed' ||
    repeated.empty !== run.empty
  )
    issues.push({ code: 'return-ending-order', phases })

  const credits = creditOptions(startRun(), FULL_STORY).map(({ id, result, readiness }) => ({
    id,
    result,
    readiness,
  }))
  if (!credits.some(({ result }) => result === 'oblivion') || credits.some(({ id }) => id === 'ACH_GOOD'))
    issues.push({ code: 'credits-conditions' })
  const allCells = [...memories.keys()]
  const cumulative = galleryAudit(allCells, undefined, FULL_STORY, ALL)
  const localSummary = {
    menu: 'open',
    groups: Object.fromEntries([...chapters.keys()].map((key) => [key, 'open'])),
    cells: Object.fromEntries(allCells.map((id) => [id, 'open'])),
  }
  const verified = galleryAudit([], localSummary, FULL_STORY, ALL)
  if (!cumulative.complete || cumulative.verified || !verified.verified || verified.complete)
    issues.push({ code: 'gallery-evidence' })
  return {
    episodes,
    progression,
    phases,
    credits,
    gallery: { cells: allCells.length, cumulative: cumulative.complete, singleFile: verified.verified },
    issues,
  }
}

function optionKey({ option, key, origin, menu, point, destination }) {
  return JSON.stringify([
    option,
    key,
    origin,
    menu,
    point,
    destination.kind,
    destination.id,
    destination.action,
    destination.stepId,
  ])
}

function auditMenuSearch() {
  const options = indexOptions(choices)
  const indexed = new Set(options.map(({ option }) => option))
  const ids = Object.keys(choices.options)
  const issues = ids
    .filter((id) => !indexed.has(id))
    .map((option) => ({ code: 'missing-option-index', option }))
  const totals = { options: ids.length, locations: options.length }
  for (const [index, language] of ['zh', 'en'].entries()) {
    const queries = Map.groupBy(options, ({ label }) => label[index])
    let matched = 0
    for (const [text, rows] of queries) {
      const results = searchGuide(text, {
        key: START,
        origin: '',
        mode: 'full',
        level: FULL_STORY,
        options,
      })
      const hits = new Set(results.filter(({ kind }) => kind === 'option').map(optionKey))
      for (const row of rows) {
        if (hits.has(optionKey(row))) matched++
        else issues.push({ code: 'missing-option-result', language, ...row })
      }
    }
    totals[language] = { queries: queries.size, matched }
  }
  return { totals: { ...totals, issues: issues.length }, issues }
}

export function* walkReportTargets() {
  const targets = [...memories.values(), ...achievements.values()]
  for (const item of targets) {
    const kind = memories.has(item.id) ? 'memory' : 'achievement'
    const key = item.target ?? item.key
    for (const { origin } of variants[key]) {
      if (item.origin && item.origin !== origin) continue
      const event = eventTarget(item.id, origin)
      const category =
        event?.kind === 'global' ? 'collection' : isReturnGoal(item.id) ? 'empty-return' : 'ordinary'
      const alternatives = eventsFor(item.id, { origin }).filter(
        (site) => kind === 'memory' && site.action && site.id !== event?.id,
      )
      for (const site of [undefined, ...alternatives]) {
        yield {
          id: item.id,
          kind,
          key,
          origin,
          category,
          action: site?.action?.id,
          site: site ?? event,
          event,
        }
      }
    }
  }
}

export function buildWalkReport() {
  const routes = []
  for (const { kind, id, key, origin, category, action, site, event } of walkReportTargets()) {
    const row = {
      id,
      kind,
      key,
      origin,
      category,
      status: mapRoute(key, origin, undefined, id).status,
      site: site?.id,
      verified: site?.verified,
      triggers: site?.items.find((item) => item.id === id)?.sources ?? [],
      ...(action && { action }),
    }
    if (category !== 'ordinary') {
      routes.push(row)
      continue
    }
    const reader = sharedRoute({ kind, id, origin, action })
    if (!reader || !event) {
      routes.push({ ...row, issues: [{ code: reader ? 'unmapped-event' : 'missing-route' }] })
      continue
    }
    const steps = sharedSteps(reader)
    const track = { kind, id, action }
    const route = createWalkRoute({ key, origin, track }, steps, () => lookup)
    const goalAction = site.action
    routes.push({
      ...row,
      steps: steps.map(({ id }) => id),
      ...auditWalkRoute(route, { goalAction: goalAction?.mode === 'replay' ? undefined : goalAction }),
    })
  }
  const origins = routes.filter(({ action }) => !action)
  const groups = Object.groupBy(origins, ({ category }) => category)
  const ordinary = new Set((groups.ordinary ?? []).map(({ id }) => id))
  const special = auditSpecialTargets()
  const search = auditMenuSearch()
  const locations = Object.groupBy(origins, (row) => row.status)
  const missingEvents = routes.filter((row) => !row.verified || !row.triggers.length)
  const totalTargets = memories.size + achievements.size
  for (const row of missingEvents) (row.issues ??= []).push({ code: 'missing-event-source' })
  return {
    stateLimit: STATE_LIMIT,
    summary: {
      targets: totalTargets,
      ordinaryTargets: ordinary.size,
      specialTargets: totalTargets - ordinary.size,
      origins: origins.length,
      locationTotals: Object.fromEntries(
        Object.entries(locations).map(([status, group]) => [status, group.length]),
      ),
      missingEvents: missingEvents.length,
      nonCompletingStates: routes.reduce((total, row) => total + (row.nonCompletingStates ?? 0), 0),
      search: search.totals,
      ordinaryOrigins: groups.ordinary?.length ?? 0,
      specialOrigins: (groups.collection?.length ?? 0) + (groups['empty-return']?.length ?? 0),
      alternateActions: routes.length - origins.length,
      checkedRoutes: routes.filter(({ states }) => states > 0).length,
      completedRoutes: routes.filter(({ terminals }) => terminals > 0).length,
      routesWithIssues: routes.filter(({ issues }) => issues?.length).length,
      returnEntries: special.episodes.length,
      specialIssues: special.issues.length,
      transitions: routes.reduce((sum, { transitions = 0 }) => sum + transitions, 0),
      checks: routes.reduce((sum, { checks = 0 }) => sum + checks, 0),
      diversions: routes.reduce((sum, { diversions = [] }) => sum + diversions.length, 0),
      mergedStates: routes.reduce((sum, { merged = 0 }) => sum + merged, 0),
      truncated: routes.filter(({ truncated }) => truncated).length,
    },
    routes,
    special,
    searchIssues: search.issues,
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const report = buildWalkReport()
  const output = resolve(process.argv[2] ?? DEFAULT_REPORT)
  await mkdir(dirname(output), { recursive: true })
  await writeFile(output, JSON.stringify(report, null, 2) + '\n')
  console.log(JSON.stringify(report.summary, null, 2))
  console.log(output)
  if (report.summary.routesWithIssues || report.summary.specialIssues || report.summary.search.issues)
    process.exitCode = 1
}
