import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chapter, variants } from '../src/domain/catalog.ts'
import { applyPathRule, checkRequirement } from '../src/domain/map-path.ts'
import { stablePosition } from '../src/domain/map-positions.ts'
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
import scenarios from './route-scenarios.json' with { type: 'json' }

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

// 反向传播仍会影响后续分岔的条件。途中被覆盖的值无需带入下一轮遍历。
function neededConditions(observed = Object.keys(scenarios.menuConditions)) {
  const needs = new Map([...graph.keys()].map((point) => [point, new Set()]))
  for (const point of forks) {
    for (const name of observed) needs.get(point).add(name)
  }
  let changed
  do {
    changed = false
    for (const [source, edges] of graph) {
      const names = needs.get(source)
      const before = names.size
      for (const { to, rule } of edges) {
        for (const { name } of rule?.requires ?? []) names.add(name)
        for (const name of needs.get(to) ?? []) if (rule?.set?.[name] === undefined) names.add(name)
      }
      if (names.size !== before) changed = true
    }
  } while (changed)
  return needs
}

function routeStates() {
  const needs = neededConditions()
  const queue = []
  const visited = new Set()
  const reached = new Set()
  const roots = new Set(entries.map((route) => route.nodes[0]))
  const standalone = sources.filter((p) => !incoming.has(p) && !roots.has(p))
  function add(point, input, previous, unconfirmed) {
    const conditions = Object.fromEntries(
      Object.entries(input)
        .filter(([name]) => needs.get(point)?.has(name))
        .sort(),
    )
    const id = JSON.stringify([point, conditions, unconfirmed])
    if (visited.has(id)) return
    visited.add(id)
    queue.push({ point, conditions, previous, unconfirmed })
  }
  for (const point of roots) add(point, {}, undefined, false)
  for (const point of standalone) add(point, {}, undefined, true)
  for (const state of queue) {
    for (const edge of graph.get(state.point) ?? []) {
      const checks = edge.rule?.requires?.map((rule) => checkRequirement(state.conditions, rule)) ?? []
      if (checks.includes('conflict')) continue
      reached.add(edge)
      add(
        edge.to,
        applyPathRule(state.conditions, edge.rule),
        state,
        state.unconfirmed || checks.includes('unknown'),
      )
    }
  }
  return { states: Map.groupBy(queue, (row) => row.point), standalone, reached }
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
  const { point, conditions } = state
  const route = entries.find((entry) => entry.key === vertices[point].key)
  return {
    ...route,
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
  const needs = neededConditions([])
  const stages = new Map()
  for (const point of sources) {
    const id = stablePosition(point)
    const chapter = chapterEntry(id)
    const labels = chapter ? [chapter] : links.stages[id]
    if (labels) stages.set(point, labels)
  }
  const trails = []
  function walk(trail, point, conditions, visited) {
    const key = JSON.stringify([point, Object.entries(conditions).sort()])
    const cycle = visited.has(key)
    const stop = trail.path.length ? stages.get(point) : undefined
    const exits = cycle || stop ? [] : routeExits(viewAt({ point, conditions }), 0, full)
    if (!exits.length) {
      trails.push({ ...trail, end: point, conditions, stop, cycle })
      return
    }
    visited.add(key)
    const fork = mapLinksFrom(point).length > 1
    for (const exit of exits) {
      const { option, via, destination, outcome } = exit
      const unknown = exit.conditions.filter((item) => item.status === 'unknown').map((item) => item.name)
      const next = {
        ...trail,
        path: [...trail.path, ...via, destination],
        forks: fork ? [...trail.forks, [point, option]] : trail.forks,
        unknown: [...trail.unknown, ...unknown],
      }
      walk(next, destination, outcome, visited)
    }
    visited.delete(key)
  }
  for (const [start, entry] of stages) {
    const seen = new Set()
    for (const { conditions } of states.get(start) ?? []) {
      const initial = Object.fromEntries(
        Object.entries(conditions).filter(([k]) => needs.get(start)?.has(k)),
      )
      const key = JSON.stringify(initial)
      if (seen.has(key)) continue
      seen.add(key)
      walk({ start, entry, initial, path: [], forks: [], unknown: [] }, start, initial, new Set())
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
      const script = [links.operations[id] ?? []].flat()
      const scene = [links.scenes[id] ?? []].flat()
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
