import rawChart from '../data/chart.json' with { type: 'json' }
import rawNames from '../data/captions.json' with { type: 'json' }
import rawFacts from '../data/facts.json' with { type: 'json' }
import {
  atTier,
  START,
  BETWEEN,
  FINALE,
  asPair,
  chapter,
  chapterTier,
  ordered,
  variant,
  variants,
  awards,
  visibleMemory,
  awardTier,
  entrySteps,
} from './catalog.ts'
import type { Language, Pair, Tier, Chapter, Achievement, Memory, Step, Variant } from './catalog.ts'
export interface Box {
  x: number
  y: number
  w: number
  h: number
}
export interface Vertex extends Box {
  n: number
  key: string
  size: number
  ink: string
  box?: Box
  cover?: boolean
  image?: boolean
}
export interface Route {
  nodes: number[]
  arrows: number[]
}
export type Edge = readonly [number, number, number, ...number[]]
export interface Fact {
  key: string
  anchor: number
  title: Pair
  body: Pair
  section: number
  ref: string
}
export interface Voice {
  anchor: number
  key: string
  title: Pair
  alias: string
}
export interface Hit {
  kind: 'chapter' | 'node' | 'memory' | 'achievement' | 'voice' | 'fact'
  id: string
  label: Pair
  key: string
  anchor: number
  level: Tier
  keywords: string
  sub?: Pair
}
export const area: { width: number; height: number } = { width: rawChart.width, height: rawChart.height }
export const vertices: Vertex[] = rawChart.vertices
export const edges: Edge[] = rawChart.edges as unknown as Edge[]
export const captions: Pair[] = rawNames as unknown as Pair[]
export const facts: Fact[] = rawFacts as unknown as Fact[]
export const marks: Map<number, number[]> = new Map()
const DROWNED_GREY: number = 248
const LATER_TITLES: Set<number> = new Set([539, 540])
const FINAL_NOTES: Set<number> = new Set([31, 322, 448, 550, 551])
const VOICE_NAMES: number = 553
export const center = (box: Box): [number, number] => [box.x + box.w / 2, box.y + box.h / 2]
const links: Map<number, Edge[]> = new Map()
vertices.forEach((v: Vertex, i: number): void => {
  if (!marks.has(v.n)) marks.set(v.n, [])
  marks.get(v.n)!.push(i)
})
edges.forEach((e: Edge): void => {
  const [source, dest, stroke, ...tags]: Edge = e
  let previous: number = source
  for (const stop of [...tags, dest]) {
    if (!links.has(previous)) links.set(previous, [])
    links.get(previous)!.push([previous, stop, stroke])
    previous = stop
  }
})
export const caption = (n: number, l: Language): string => asPair(captions[n]!, l)
export const voices: Voice[] = [
  { anchor: 127, key: START, title: ['英雄的声音', 'Voice of the Hero'], alias: '英雄之声' },
  { anchor: 41, key: 'stranger', title: ['逆反的声音', 'Voice of the Contrarian'], alias: '逆反之声' },
  { anchor: 34, key: 'razor', title: ['受骗者的声音', 'Voice of the Cheated'], alias: '受骗之声' },
  { anchor: 35, key: 'prisoner', title: ['怀疑的声音', 'Voice of the Skeptic'], alias: '怀疑之声' },
  { anchor: 38, key: 'nightmare', title: ['偏执的声音', 'Voice of the Paranoid'], alias: '偏执之声' },
  { anchor: 49, key: 'damsel', title: ['坠入情网的声音', 'Voice of the Smitten'], alias: '痴情之声 痴情' },
  { anchor: 80, key: 'tower', title: ['崩坏的声音', 'Voice of the Broken'], alias: '崩坏之声' },
  { anchor: 115, key: 'spectre', title: ['冷淡的声音', 'Voice of the Cold'], alias: '冷淡之声' },
  { anchor: 254, key: 'witch', title: ['投机者的声音', 'Voice of the Opportunist'], alias: '投机之声' },
  { anchor: 230, key: 'adversary', title: ['固执的声音', 'Voice of the Stubborn'], alias: '固执之声' },
  {
    anchor: 135,
    key: 'beast',
    title: ['被害者的声音', 'Voice of the Hunted'],
    alias: '被害之声 被害者之声',
  },
]
export const pin = (n: number, key?: string): number => {
  const ids: number[] = marks.get(n) ?? []
  return ids.find((i: number): boolean => vertices[i]!.key === key) ?? ids[0] ?? 0
}
export const fromGroup = (key: string, origin: string = ''): number =>
  pin(key === 'grey' && origin === 'prisoner' ? DROWNED_GREY : chapter(key).anchor, key)
export function originAt(id: number, preferred: string = ''): string {
  const key: string = vertices[id]!.key
  const choices: Variant[] = variants[key]!
  if (choices.length === 1) return choices[0]!.origin
  const reachable: Variant[] = choices.filter(
    (v: Variant): boolean => arcPath(fromGroup(key, v.origin), id).nodes.length > 0,
  )
  if (reachable.length === 1) return reachable[0]!.origin
  const evidence: Achievement | undefined = awards.find(
    (a: Achievement): boolean => a.key === key && a.anchor === vertices[id]!.n && !!a.origin,
  )
  return evidence?.origin || variant(key, preferred).origin
}
const voiceAnchors: Set<number> = new Set(voices.slice(1).map((v: Voice): number => v.anchor))
// 剃刀的第二章与后两章共用一个章节键。沿箭头走到两道第三章标题前，保留第二章的小屋和地下室。
const RAZOR_THIRD_TITLES: Set<number> = new Set([86, 87])
function razorCabinNodes(): Set<number> {
  const nodes: Set<number> = new Set([fromGroup('razor')])
  for (const id of nodes) {
    for (const [, next] of links.get(id) ?? []) {
      const node: Vertex = vertices[next]!
      if (node.key === 'razor' && !RAZOR_THIRD_TITLES.has(node.n)) nodes.add(next)
    }
  }
  return nodes
}
const razorCabin: Set<number> = razorCabinNodes()
function minLevel(v: Vertex, id: number): Tier {
  if (FINAL_NOTES.has(v.n)) return 4
  if (LATER_TITLES.has(v.n) || (v.key === 'razor' && !razorCabin.has(id))) return 3
  if ((voiceAnchors.has(v.n) || v.n === VOICE_NAMES) && v.key === START) return 2
  return chapterTier(v.key)
}
const levels: Tier[] = vertices.map(minLevel)
export const visible = (id: number, level: Tier): boolean => levels[id]! <= level
export const occurrences = (n: number, level: Tier): number[] =>
  (marks.get(n) ?? []).filter((id: number): boolean => visible(id, level))
export const factTier = (f: Fact): Tier =>
  f.section < 2 ? 4 : f.anchor === VOICE_NAMES ? 2 : f.key === 'razor' ? 3 : chapterTier(f.key)
export const visibleFact = (f: Fact, level: Tier): boolean => factTier(f) <= level
export const OPENING: number = fromGroup(START)
const ORIGIN: number = fromGroup(BETWEEN)
export const focusAt = (key: string, origin: string, anchor: number): number => {
  if (anchor === chapter(key).anchor) return fromGroup(key, origin)
  const ids: number[] = marks.get(anchor) ?? []
  if (ids.length > 1) {
    const local: boolean = ids.some((id: number): boolean => vertices[id]!.key === key)
    const onRoute: number | undefined = mapRoute(key, origin).nodes.find(
      (id: number): boolean => ids.includes(id) && (!local || vertices[id]!.key === key),
    )
    if (onRoute !== undefined) return onRoute
    const gate: number = fromGroup(key, origin)
    const reachable: number | undefined = ids.find(
      (id: number): boolean => vertices[id]!.key === key && arcPath(gate, id).nodes.length > 0,
    )
    if (reachable !== undefined) return reachable
  }
  return (
    ids.find((v: number): boolean => vertices[v]!.key === key) ??
    ids.find((v: number): boolean => vertices[v]!.key === origin) ??
    pin(anchor)
  )
}
const join = (a: Route, b: Route): Route => ({
  nodes: [...new Set([...a.nodes, ...b.nodes])],
  arrows: [...new Set([...a.arrows, ...b.arrows])],
})
const one = (id: number): Route => ({ nodes: [id], arrows: [] })
const paths: Map<string, Route> = new Map()
const PATH_CACHE: number = 1000
export function arcPath(start: number, end: number): Route {
  if (start === end) return one(start)
  const address: string = start + '-' + end
  const cached: Route | undefined = paths.get(address)
  if (cached) return cached
  const queue: number[] = [start]
  const seen: Set<number> = new Set(queue)
  const prev: Map<number, Edge> = new Map()
  let at: number = 0
  while (at < queue.length && !seen.has(end)) {
    const head: number = queue[at++]!
    links.get(head)?.forEach((edge: Edge): void => {
      const dest: number = edge[1]
      if (!seen.has(dest)) {
        prev.set(dest, edge)
        seen.add(dest)
        queue.push(dest)
      }
    })
  }
  if (!seen.has(end)) return { nodes: [], arrows: [] }
  const route: Route = one(end)
  let cursor: number = end
  while (cursor !== start) {
    const [from, , graphic]: Edge = prev.get(cursor)!
    if (graphic >= 0 && route.arrows[0] !== graphic) route.arrows.unshift(graphic)
    route.nodes.unshift(from)
    cursor = from
  }
  if (paths.size >= PATH_CACHE) paths.clear()
  paths.set(address, route)
  return route
}

export function pathTo(end: number): Route {
  const key: string = vertices[end]!.key
  const start: number = key === BETWEEN || key === FINALE ? ORIGIN : OPENING
  const route: Route = arcPath(start, end)
  if (route.nodes.length) return route
  const gate: number = fromGroup(key)
  return join(arcPath(start, gate), one(end))
}
// “解救她”等文字分布在多个分支。只有位于本入口和本章之间的选项才能作为途经点。
function guided(start: number, end: number, hints: number[]): Route {
  let route: Route = one(start)
  let cursor: number = start
  for (const n of hints) {
    if (cursor === end) break
    const candidates: number[] = marks.get(n) ?? []
    let best: Route | undefined
    let length: number = Infinity
    for (const id of candidates) {
      const head: Route = arcPath(cursor, id)
      if (!head.nodes.length) continue
      const tail: Route = arcPath(id, end)
      if (tail.nodes.length && head.nodes.length + tail.nodes.length < length) {
        best = head
        length = head.nodes.length + tail.nodes.length
      }
    }
    if (best) {
      route = join(route, best)
      cursor = best.nodes.at(-1)!
    }
  }
  const tail: Route = arcPath(cursor, end)
  return join(route, tail.nodes.length ? tail : one(end))
}
const chapterPaths: Map<string, Route> = new Map()
function entrance(key: string, origin: string, goal: string = ''): Route {
  const steps: Step[] = entrySteps(key, origin, goal)
  const hints: number[] = steps.map((s: Step): number => s.anchor)
  const address: string = [key, origin, ...hints].join('/')
  const known: Route | undefined = chapterPaths.get(address)
  if (known) return known
  const entry: Variant = variant(key, origin)
  const gate: number = fromGroup(key, entry.origin)
  const start: number = entry.origin
    ? fromGroup(entry.origin)
    : key === BETWEEN || key === FINALE
      ? ORIGIN
      : OPENING
  const path: Route = guided(start, gate, hints)
  const result: Route = entry.origin ? join(entrance(entry.origin, ''), path) : path
  chapterPaths.set(address, result)
  return result
}
export function mapRoute(key: string, origin: string = '', target?: number, goal: string = ''): Route {
  const gate: number = fromGroup(key, variant(key, origin).origin)
  const route: Route = entrance(key, origin, goal)
  if (target === undefined || target === gate) return route
  if (route.nodes.includes(target)) return route
  const tail: Route = arcPath(gate, target)
  if (tail.nodes.length) return join(route, tail)
  return join(route, one(target))
}

const fold = (s: string): string =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s·.、，。“”"'‘’_（）()\-/—]+/gu, '')
export const textMatches = (value: string, query: string): boolean => fold(value).includes(fold(query))
function indexCatalog(): Hit[] {
  const result: Hit[] = []
  ordered.forEach((g: Chapter): void => {
    const tier: Tier = chapterTier(g.key)
    result.push({
      kind: 'chapter',
      id: g.key,
      key: g.key,
      label: g.title,
      anchor: g.anchor,
      level: tier,
      keywords: g.key,
    })
    g.cells.forEach((m: Memory): void => {
      const level: Tier = m.replay ? 4 : chapterTier(m.target)
      const label: Pair = [g.title[0] + ' ' + m.pos, g.title[1] + ' ' + m.pos]
      result.push({
        kind: 'memory',
        id: m.id,
        key: g.key,
        label,
        sub: m.hint,
        anchor: m.anchor,
        level,
        keywords: [g.key + m.pos, m.id, ...m.hint, ...m.goal].join(' '),
      })
    })
  })
  awards.forEach((a: Achievement): void => {
    result.push({
      kind: 'achievement',
      id: a.id,
      key: a.key,
      label: a.title,
      sub: a.hint,
      anchor: a.anchor,
      level: awardTier(a),
      keywords: [a.id, ...a.hint, ...a.goal].join(' '),
    })
  })
  voices.forEach((v: Voice): void => {
    result.push({
      kind: 'voice',
      id: v.key,
      key: v.key,
      label: v.title,
      anchor: v.anchor,
      level: chapterTier(v.key),
      keywords: v.alias,
    })
  })
  facts.forEach((f: Fact, i: number): void => {
    result.push({
      kind: 'fact',
      id: String(i),
      key: f.key,
      label: f.title,
      anchor: f.anchor,
      level: factTier(f),
      keywords: f.body.join(' '),
    })
  })
  captions.forEach((c: Pair, n: number): void => {
    const first: number = marks
      .get(n)!
      .reduce((best: number, i: number): number => (levels[i]! < levels[best]! ? i : best))
    const key: string = vertices[first]!.key
    result.push({
      kind: 'node',
      id: String(n),
      key,
      label: c,
      anchor: n,
      level: levels[first]!,
      keywords: '',
    })
  })
  return result
}
interface Indexed {
  item: Hit
  tokens: string[]
  deep: string
}
const searchData: Indexed[] = indexCatalog().map(
  (item: Hit): Indexed => ({ item, tokens: [...item.label, item.id].map(fold), deep: fold(item.keywords) }),
)
const WEIGHT: Record<Hit['kind'], number> = {
  chapter: 0,
  voice: 1,
  achievement: 2,
  memory: 3,
  node: 4,
  fact: 5,
}
const SCORE_STEP: number = 10
const LIMIT: number = 90
export function search(query: string, level: Tier): Hit[] {
  const q: string = fold(query)
  if (!q) return []
  const matches: { item: Hit; rank: number }[] = []
  searchData.forEach(({ item, tokens, deep }: Indexed): void => {
    if (item.level > level || !atTier(item.key, level)) return
    if (
      item.kind === 'memory' &&
      !visibleMemory(chapter(item.key).cells.find((m: Memory): boolean => m.id === item.id)!, level)
    )
      return
    const rank: number = tokens.includes(q)
      ? 0
      : tokens.some((s: string): boolean => s.startsWith(q))
        ? 1
        : tokens.some((s: string): boolean => s.includes(q))
          ? 2
          : deep.includes(q)
            ? 3
            : -1
    if (rank >= 0) matches.push({ item, rank: rank * SCORE_STEP + WEIGHT[item.kind] })
  })
  return matches
    .sort((a: { rank: number }, b: { rank: number }): number => a.rank - b.rank)
    .slice(0, LIMIT)
    .map(({ item }: { item: Hit }): Hit => item)
}
