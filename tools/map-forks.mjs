import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chapter, variants } from '../src/domain/catalog.ts'
import { encounterInputs, phaseFor } from '../src/domain/route-operations.ts'
import { runMapConditions, startRun } from '../src/domain/planner.ts'
import { routeDependencies, traceStates, stepState, routeStateKey } from './route-dependencies.mjs'
import { stablePosition } from '../src/domain/map-positions.ts'
import { branchOperations, operationsAt } from '../src/domain/route-bindings.ts'
import {
  captions,
  mapLinksFrom,
  mapRoute,
  marks,
  routeExits,
  vertices,
  visible,
} from '../src/domain/navigation.ts'
import { branchTrail, comparisonLocations, forkChoices } from '../src/map/inspector.ts'
import links from './route-links.json' with { type: 'json' }
import pathRules from '../src/data/map-path-rules.json' with { type: 'json' }

const levels = [1, 2, 3, 4]
const full = levels.at(-1)
const sources = vertices.flatMap((_, point) => (mapLinksFrom(point).length ? [point] : []))
const forks = sources.filter((point) => mapLinksFrom(point).length > 1)
const text = (point, language = 0) => captions[vertices[point].n][language].replace(/\s+/g, '')
const repeated = (list) => new Set(list).size !== list.length
const entries = Object.entries(variants).flatMap(([key, paths]) =>
  paths.map(({ origin }) => mapRoute(key, origin)),
)
const { graph, incoming } = entries[0].plan

function chapterEntry(id) {
  return links.chapters[id] ?? (links.entrances[id] && links.entrances[id] + '_1_start')
}

// 共用区域可以包含另一章的开头，沿实际来路回溯到最近的入口。
function scriptEntries(point) {
  const visited = new Set([point])
  const labels = new Set()
  for (const current of visited) {
    const id = stablePosition(current)
    const entry = chapterEntry(id)
    const stages = entry ? [entry] : links.stages[id]
    if (stages) {
      for (const stage of stages) labels.add(stage)
    } else {
      for (const edge of incoming.get(current) ?? []) visited.add(edge.from)
    }
  }
  return [...labels]
}

function readsAt(point) {
  const fields = new Set()
  function read(test) {
    if (!test || typeof test !== 'object') return
    if (test.name) fields.add(test.name)
    if (test.left) {
      fields.add(test.left)
      fields.add(test.above)
    }
    if (test.not) read(test.not)
    for (const term of test.all ?? test.any ?? []) read(term)
  }
  for (const link of mapLinksFrom(point)) {
    for (const operation of branchOperations(stablePosition(link.option), stablePosition(point))) {
      read(operation.locate)
      read(pathRules.transitions[operation.id].when)
      for (const field of encounterInputs(operation.id)) fields.add(field)
    }
  }
  return fields
}

const needs = routeDependencies(graph, new Map(sources.map((point) => [point, readsAt(point)])))
const starts = new Map()
for (const point of sources) {
  const id = stablePosition(point)
  const chapter = chapterEntry(id)
  const labels = chapter ? [chapter] : links.stages[id]
  if (labels) starts.set(point, labels)
}

function routeIdentity(point, previous) {
  const id = stablePosition(point)
  const before = previous?.identity
  const start = starts.get(point)
  const history = start?.includes('start')
    ? !before
      ? 'opening'
      : before.entry?.includes('mirror_start')
        ? 'delivery'
        : 'empty'
    : before?.history
  const actions = operationsAt(id).filter((action) => action.role !== 'guide')
  const ordered = actions.filter((action) => action.order > 1)
  const first = actions.filter((action) => !action.order || action.order === 1)
  return {
    history,
    origin: start ? before?.entry : before?.origin,
    entry: start ?? before?.entry,
    phase: phaseFor(vertices[point].key),
    last: first.length ? first.map((a) => a.id) : before?.last,
    pending: ordered.length ? ordered.map((a) => a.id) : undefined,
  }
}

function routeStates() {
  const roots = new Set(entries.map((route) => route.nodes[0]))
  const standalone = sources.filter((p) => !incoming.has(p) && !roots.has(p))
  function enter(state) {
    if (!starts.get(state.point)?.includes('start')) return state
    if (state.identity.history === 'opening') return { ...state, conditions: runMapConditions(startRun()) }
    if (state.identity.history === 'delivery')
      return { ...state, conditions: { deliveryMinimum: 1, canAttemptFlee: true } }
    return { ...state, conditions: { canAttemptFlee: true } }
  }
  return traceStates(graph, needs, roots, standalone, routeIdentity, enter)
}

function walkTo(state) {
  const path = []
  for (let row = state; row; row = row.previous) path.push(row.point)
  return path.reverse()
}

export function* mapChoicePaths() {
  const { states } = routeStates()
  for (const point of sources) {
    for (const state of states.get(point) ?? []) yield walkTo(state)
  }
}

function viewAt(state) {
  const { point } = state
  const conditions = { ...state.conditions, ...state.assumptions }
  const route = entries.find((entry) => entry.key === vertices[point].key)
  return {
    ...route,
    clue: true,
    target: point,
    nodes: [point],
    visits: [{ point, conditions, next: 0 }],
    segments: [],
    plan: { ...route.plan, waypoints: [], targets: [point] },
  }
}

function atPoint(point) {
  return {
    id: stablePosition(point),
    point,
    chapter: chapter(vertices[point].key).title[0],
    label: text(point),
  }
}

// 每次进章保留会影响本章选择的条件。章内只截断当前来路中重复的状态，汇合后仍分别走完全程。
export function chapterTrails() {
  const { states } = routeStates()
  const trails = []

  function walk(trail, state, visited) {
    const { point, conditions } = state
    const key = routeStateKey(state, needs)
    const cycle = visited.has(key)
    const stop = trail.path.length ? starts.get(point) : undefined
    const exits = cycle || stop ? [] : routeExits(viewAt(state), 0, full)
    if (!exits.length) {
      trails.push({ ...trail, end: point, conditions, stop, cycle })
      return
    }
    visited.add(key)
    const links = mapLinksFrom(point)
    for (const { option, via, destination, segments, conditions: checks, history } of exits) {
      if (!segments.length) continue
      let cursor = state
      for (const segment of segments) {
        cursor = stepState(cursor, segment)
        if (!cursor) break
        if (via.includes(segment.to)) {
          const repetitions = via.filter((step) => step === segment.to).length
          if (repetitions > 1) {
            const repeats = graph
              .get(segment.to)
              .filter((edge) => edge.to === segment.to && edge.rule?.count)
            if (repeats.length !== 1)
              throw new Error('重复操作缺少唯一计数规则 ' + stablePosition(segment.to))
            for (let count = 1; count < repetitions && cursor; count++)
              cursor = stepState(cursor, repeats[0])
          }
        }
        if (!cursor) break
      }
      if (!cursor) continue
      const unknown = checks.filter((item) => item.status === 'unknown').map((item) => item.name)
      const next = {
        ...trail,
        path: [...trail.path, ...via, destination],
        forks: links.length > 1 ? [...trail.forks, [point, option]] : trail.forks,
        unknown: [...trail.unknown, ...unknown],
        firstVisits:
          history?.kind === 'unknown'
            ? [...new Set([...trail.firstVisits, history.field])]
            : trail.firstVisits,
      }
      cursor.identity = routeIdentity(destination, { identity: routeIdentity(option, state) })
      walk(next, cursor, visited)
    }
    visited.delete(key)
  }
  for (const [start, entry] of starts) {
    const seen = new Set()
    for (const state of states.get(start) ?? []) {
      const key = routeStateKey(state, needs)
      if (seen.has(key)) continue
      seen.add(key)
      const prefix = walkTo(state).map(stablePosition)
      walk(
        {
          start,
          entry,
          prefix,
          identity: state.identity,
          initial: state.conditions,
          assumptions: state.assumptions,
          constraints: state.constraints,
          path: [],
          forks: [],
          unknown: [],
          firstVisits: [],
        },
        state,
        new Set(),
      )
    }
  }
  return trails
}

// 从这一次真正选中的分支出发，保留汇合前的选择，避免把另一条路的选项配到这里。
function continuation(exit) {
  let point = exit.destination
  let conditions = exit.outcome
  const visited = new Set()
  while (!visited.has(point)) {
    visited.add(point)
    const entry = chapterEntry(stablePosition(point))
    if (entry) return { chapterEntry: entry }
    const next = mapLinksFrom(point)
    if (!next.length) return {}
    const choices = routeExits(viewAt({ point, conditions }), 0, full)
    if (!choices.length) return { blocked: point }
    if (next.length > 1) return { nextFork: point, nextOptions: choices.map((item) => item.option) }
    point = choices[0].destination
    conditions = choices[0].outcome
  }
  return { loop: point }
}

function auditState(state, issues, displays, optionsByPoint) {
  const route = viewAt(state)
  const point = state.point
  const issue = (kind, level, options) => issues.push({ kind, point, level, options, path: walkTo(state) })
  const complete = routeExits(route, 0, full)
  if (!complete.length) issue('可到达的分岔缺少后续走法', full, [])
  for (const level of levels) {
    if (!visible(point, level)) continue
    const exits = level === full ? complete : routeExits(route, 0, level)
    const { choices } = forkChoices(exits, level)
    const options = exits.map((exit) => exit.option)
    displays.add(JSON.stringify([point, level, options]))
    for (const language of [0, 1]) {
      const titles = choices.map(({ title }) => title[language].replace(/\s+/g, '').toLowerCase())
      if (repeated(titles)) issue(language === 0 ? '中文选项重名' : '英文选项重名', level, options)
    }
    for (const { exit, title, voice, leadsTo } of choices) {
      if (level === full) {
        const item = optionsByPoint.get(exit.option)
        item.title = title
        item.voice = voice
        item.leadsTo = leadsTo
        item.reached = true
        const next = continuation(exit)
        if (next.blocked !== undefined) issue('连续走法中断', level, [exit.option, next.blocked])
        if (next.loop !== undefined) issue('单向路线循环', level, [exit.option, next.loop])
        if (next.chapterEntry) item.chapterEntry = next.chapterEntry
        if (next.nextFork !== undefined) {
          item.nextFork = next.nextFork
          item.nextOptions = [...new Set([...(item.nextOptions ?? []), ...next.nextOptions])]
        }
      }
      const trail = branchTrail(route, 0, exit)
      if (!trail.nodes.every((id) => visible(id, level))) issue('超出剧透范围', level, [exit.option])
      if (
        trail.nodes.at(-1) !== exit.destination ||
        !trail.nodes.includes(exit.option) ||
        exit.arrows.some((arrow) => !trail.arrows.includes(arrow)) ||
        choices.some(
          (other) =>
            other.exit.option !== exit.option &&
            other.exit.arrows.some((arrow) => trail.arrows.includes(arrow)),
        )
      ) {
        issue('预览与分支箭头不符', level, [exit.option])
      }
    }
  }
  return complete.map((exit) => exit.option)
}

// 箭头按文字位置拆段。不同箭头共用中间点会让求路器在选项处换线。
function auditArrowLabels(issues) {
  const owners = new Map()
  for (const source of sources) {
    for (const { destination, segments } of mapLinksFrom(source)) {
      for (const { to, arrow } of segments) {
        if (arrow < 0 || to === destination) continue
        const previous = owners.get(to)
        if (previous !== undefined && previous !== arrow)
          issues.push({ kind: '选项图元跨接两条箭头', point: to, arrows: [previous, arrow] })
        owners.set(to, arrow)
      }
    }
  }
  return owners.size
}

export function auditForks() {
  const { states, standalone, reached } = routeStates()
  const issues = []
  const displays = new Set()
  const rows = forks.map((point) => {
    const origins = scriptEntries(point)
    if (!origins.length) issues.push({ kind: '分岔缺少章节入口', point })
    const options = mapLinksFrom(point).map(({ option, destination, segments }) => {
      const id = stablePosition(option)
      const actions = branchOperations(id, stablePosition(point))
      const script = actions.map((operation) => operation.options[0])
      const scene = [...(links.checkpoints[id] ?? []), ...(links.scenes[id] ?? [])]
      const rules = [...new Set(segments.flatMap(({ rule }) => (rule ? [rule.ref] : [])))]
      if (!script.length && !scene.length && !rules.length)
        issues.push({ kind: '缺少脚本出处', point, option })
      if (!segments.every((edge) => reached.has(edge)))
        issues.push({ kind: '分支路径未覆盖', point, option })
      return {
        ...atPoint(option),
        destination,
        arrows: [...new Set(segments.map((edge) => edge.arrow).filter((id) => id >= 0))],
        script,
        operations: operationsAt(id)
          .filter(
            (action) => action.role === 'guide' || action.role === 'follow' || actions.includes(action),
          )
          .map((action) => action.id),
        scene,
        rules,
        reached: false,
      }
    })
    const visits = states.get(point) ?? []
    if (!visits.length) issues.push({ kind: '分岔未覆盖', point })
    const optionsByPoint = new Map(options.map((item) => [item.point, item]))
    const contexts = visits.map((state) => ({
      conditions: state.conditions,
      identity: state.identity,
      prefix: walkTo(state).map(stablePosition),
      assumptions: state.assumptions,
      constraints: state.constraints,
      unconfirmed: state.unconfirmed,
      options: auditState(state, issues, displays, optionsByPoint),
    }))
    for (const option of options) {
      if (!option.reached) issues.push({ kind: '分支未在卡片中出现', point, option: option.point })
    }
    return {
      ...atPoint(point),
      entries: origins,
      duplicate: [0, 1].some((language) => repeated(options.map((item) => text(item.point, language)))),
      converging: repeated(options.map((item) => item.destination)),
      options,
      contexts,
    }
  })
  const names = [...marks]
    .filter(([, points]) => points.length > 1)
    .map(([id, points]) => ({
      title: captions[id],
      count: points.length,
      comparisons: points.filter((p) => comparisonLocations(p, full).length).map(stablePosition),
    }))
    .sort((a, b) => b.count - a.count)
  const options = rows.flatMap((row) => row.options)
  const stats = {
    章节: Object.keys(variants).length,
    选项图元: auditArrowLabels(issues),
    分岔: rows.length,
    分支: options.length,
    原图同名分岔: rows.filter((row) => row.duplicate).length,
    同终点分岔: rows.filter((row) => row.converging).length,
    条件组合: rows.reduce((sum, row) => sum + row.contexts.length, 0),
    剧透范围与选项组合: displays.size,
    同名标注组: names.length,
    有操作绑定: options.filter((item) => item.script.length).length,
    有条件引用: options.filter((item) => item.rules.length).length,
    有场景引用: options.filter((item) => item.scene.length).length,
    直达章节: options.filter((item) => item.chapterEntry).length,
    待核对: issues.length,
  }
  return { stats, standalone: standalone.map(atPoint), names, rows, issues }
}

export async function writeForkReport(positionLinks) {
  const report = auditForks()
  for (const row of report.rows) {
    row.link = positionLinks[row.point]
    for (const option of row.options) option.link = positionLinks[option.point]
  }
  const folder = join('artifacts', '路线图验收', '分岔')
  await mkdir(folder, { recursive: true })
  await writeFile(join(folder, '全图排查.json'), JSON.stringify(report, null, 2) + '\n')
  console.log('全图分岔', JSON.stringify(report.stats))
  if (report.issues.length) throw new Error(JSON.stringify(report.issues))
}

if (import.meta.main) {
  const { rows, issues } = auditForks()
  if (issues.length) throw new Error(JSON.stringify(issues))
  process.stdout.write(JSON.stringify({ rows, trails: chapterTrails() }))
}
