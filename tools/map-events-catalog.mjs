import { readFileSync, writeFileSync } from 'node:fs'
import chart from '../src/data/chart.json' with { type: 'json' }
import rules from '../src/data/map-path-rules.json' with { type: 'json' }
import { awards, chapter, memories, variant, variants } from '../src/domain/catalog.ts'
import eventData from '../src/data/map-events.json' with { type: 'json' }
import actions from '../src/data/map-actions.json' with { type: 'json' }
import entryMenus from '../src/data/map-entry-menus.json' with { type: 'json' }
import choices from '../src/data/choices.json' with { type: 'json' }
import { positionIndex, stablePosition, strokeElement } from '../src/domain/map-positions.ts'
import evidence from '../src/data/map-events-evidence.json' with { type: 'json' }

const data = new URL('../src/data/map-events-catalog.json', import.meta.url)

const { edges, vertices } = chart
const scene = JSON.parse(readFileSync(new URL('../public/guide.excalidraw', import.meta.url), 'utf8'))
const actionPoints = {}
const actionLabels = {}
const { opening, advance } = eventData.replay
for (const ref of [...opening, ...advance, ...Object.values(entryMenus).flat()])
  actionLabels[ref] = choices.options[ref].label
if (new Set(advance.map((ref) => JSON.stringify(actionLabels[ref]))).size !== 1)
  throw new Error('终局各回合用于推进的选项文字需要核对')
const definitions = new Set(actions.map((action) => action.id))
if (definitions.size !== actions.length) throw new Error('地图操作标识重复')
for (const element of scene.elements) {
  if (element.isDeleted) continue
  for (const id of element.customData?.actions ?? []) {
    if (!definitions.has(id) || actionPoints[id] || positionIndex(element.id) === undefined)
      throw new Error(`图稿的场景操作绑定无效 ${id}`)
    actionPoints[id] = element.id
  }
}
for (const action of actions) {
  if (!actionPoints[action.id]) throw new Error(`缺少图稿操作位置 ${action.id}`)
  for (const ref of [...action.steps.flat(), ...Object.values(action.deliverySteps ?? {}).flat()]) {
    if (!choices.options[ref]) throw new Error(`操作缺少双语选项 ${action.id} / ${ref}`)
    actionLabels[ref] = choices.options[ref].label
  }
  const matches = new Set()
  for (const id of action.items) {
    const grants = evidence.sources[id].map(([script, line]) => script + ':' + line)
    if (!grants.some((ref) => action.grants.includes(ref)))
      throw new Error(`操作缺少授予位置 ${action.id} / ${id}`)
    for (const ref of grants) matches.add(ref)
  }
  if (action.grants.some((ref) => !matches.has(ref))) throw new Error(`操作授予行需要核对 ${action.id}`)
}
const goalPoints = new Map(
  rules.goals.flatMap((goal) => (goal.point ? goal.ids.map((id) => [id, goal.point]) : [])),
)
const exits = new Map()
for (const [from, to] of edges) {
  const list = exits.get(from) ?? []
  list.push(to)
  exits.set(from, list)
}

function points(key, anchor) {
  return vertices.flatMap((point, index) =>
    point.n === anchor && (!key || point.key === key) ? [index] : [],
  )
}

function locate(id, key, origin, anchor) {
  const action = actions.find(
    (a) => !a.secondary && a.items.includes(id) && (!a.origin || a.origin === origin),
  )
  if (action) return [origin, actionPoints[action.id], 'node']
  const endOfEntry = variant(key, origin).steps.at(-1)?.anchor
  const gate = points(key, endOfEntry)[0] ?? points(key, chapter(key).anchor)[0]
  const verifiedPoint = goalPoints.get(id)
  const reachable = new Set([gate])
  for (const from of reachable) {
    for (const to of exits.get(from) ?? []) if (vertices[to].key === key) reachable.add(to)
  }
  const connected = (point) =>
    reachable.has(point) ||
    edges.some(([from, , , ...labels]) => reachable.has(from) && labels.includes(point))
  const local = points(key, anchor)
  const point =
    (verifiedPoint ? positionIndex(verifiedPoint) : undefined) ??
    local.find(connected) ??
    local[0] ??
    points(origin, anchor)[0] ??
    points(undefined, anchor)[0]
  const stable = stablePosition(point)
  if (!stable) throw new Error(`${id} 缺少地图位置`)
  const legible = edges.filter(([, , , ...labels]) => labels.includes(point))
  const edge = legible.find(([from]) => reachable.has(from)) ?? (verifiedPoint ? legible[0] : undefined)
  if (edge)
    return [
      origin,
      stable,
      'choice',
      stablePosition(edge[0]),
      stablePosition(edge[1]),
      strokeElement(edge[2]) ?? null,
    ]
  return [origin, stable, reachable.has(point) || verifiedPoint ? 'node' : 'note']
}

const positions = Object.fromEntries(
  [...memories.values(), ...awards].map((item) => {
    const key = item.target ?? item.key
    const origins = item.origin ? [item.origin] : variants[key].map((variant) => variant.origin)
    return [item.id, origins.map((origin) => locate(item.id, key, origin, item.anchor))]
  }),
)

const groupsByItem = new Map()
for (const group of evidence.together) {
  const keys = new Set(group.map(([key]) => key))
  for (const key of keys) {
    const known = groupsByItem.get(key) ?? new Set()
    for (const item of keys) known.add(item)
    groupsByItem.set(key, known)
  }
}

const eventPairs = new Map()
function connect(items) {
  for (const key of items) {
    if (!memories.has(key)) continue
    const associated = eventPairs.get(key) ?? new Set()
    for (const id of items) if (id !== key) associated.add(id)
    eventPairs.set(key, associated)
  }
}
for (const site of eventData.sites) connect(site.items)
const branches = eventData.sites.filter((site) => site.exclusiveGroup)
for (const sites of Object.values(Object.groupBy(branches, (site) => site.exclusiveGroup)))
  connect(sites.flatMap((s) => s.items))
for (const [id, links] of Object.entries(eventData.relations))
  for (const other of Object.keys(links)) connect([id, other])

const candidates = Object.fromEntries(
  [...memories.values()].flatMap((memory) => {
    const related = awards.filter(
      (award) =>
        award.cell === memory.id ||
        memory.together.includes(award.cell) ||
        groupsByItem.get(memory.id)?.has(award.id) ||
        eventPairs.get(memory.id)?.has(award.id),
    )
    if (!related.length) return []
    return [
      [
        memory.id,
        related.map((item) => [
          item.id,
          item.cell === memory.id ? 'direct' : memory.together.includes(item.cell) ? 'related' : 'event',
          groupsByItem.get(memory.id)?.has(item.id) ? 'same-block' : 'different-block',
        ]),
      ],
    ]
  }),
)

const section = (entries) =>
  Object.entries(entries)
    .map(([key, value]) => '    ' + JSON.stringify(key) + ': ' + JSON.stringify(value))
    .join(',\n')
const result = `{
  "actionPoints": {
${section(actionPoints)}
  },
  "actionLabels": {
${section(actionLabels)}
  },
  "positions": {
${section(positions)}
  },
  "candidates": {
${section(candidates)}
  }
}
`
if (process.argv.includes('--write')) {
  writeFileSync(data, result)
} else if (readFileSync(data, 'utf8') !== result) throw new Error('事件目录的位置或候选需要核对')

const checked = Object.values(candidates).flat()
const confirmed = checked.filter(([, , relation]) => relation === 'same-block')
console.log(
  `已枚举 ${Object.keys(positions).length} 项位置、${checked.length} 对候选（其中 ${confirmed.length} 对共享代码块）。`,
)
