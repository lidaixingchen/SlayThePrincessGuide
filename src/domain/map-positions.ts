import chart from '../data/chart.json' with { type: 'json' }
import bindings from '../data/map-positions.json' with { type: 'json' }

export type PositionId = string
type PositionVertex = (typeof chart.vertices)[number]

export interface PositionLayout {
  type: 'note' | 'legend' | 'option' | 'star'
  align?: 'left' | 'center' | 'right'
  height?: number
  separator?: string
}
export interface PositionBinding {
  id: PositionId
  elementId: string
  key: string
  caption: number
  layout?: PositionLayout
}
export interface PositionBranch {
  from: number
  to: number
}
export interface PositionArrow {
  elementId: string
  stroke: number | undefined
  edges: readonly PositionBranch[]
}
type StrokeBinding = readonly [elementId: string, owner: PositionId | null]
interface PositionBindings {
  masks: readonly string[]
  strokes: readonly (readonly (string | null)[])[]
  arrows: Readonly<Record<PositionId, string>>
  stars: Readonly<Record<PositionId, readonly string[]>>
  layout: Readonly<Record<PositionId, PositionLayout>>
}

const data: PositionBindings = bindings as PositionBindings
const strokes: readonly StrokeBinding[] = data.strokes as readonly StrokeBinding[]
const indices: Map<PositionId, number> = new Map(
  chart.vertices.map(({ id }: PositionVertex, index: number): [PositionId, number] => [id, index]),
)
const strokeIndices: Map<string, number> = new Map()
const ownerStrokes: Map<PositionId, number[]> = new Map()
const branches: Map<number, PositionBranch[]> = new Map()
strokes.forEach(([elementId, owner]: StrokeBinding, index: number): void => {
  strokeIndices.set(elementId, index)
  if (owner === null) return
  const list: number[] = ownerStrokes.get(owner) ?? []
  list.push(index)
  ownerStrokes.set(owner, list)
})
chart.edges.forEach(([from, to, stroke, owner]: number[]): void => {
  if (from === undefined || to === undefined || owner === undefined || stroke === undefined) return
  const list: PositionBranch[] = branches.get(owner) ?? []
  list.push({ from, to })
  branches.set(owner, list)
})

export const stablePosition = (index: number): PositionId | undefined => chart.vertices[index]?.id
export const positionIndex = (id: PositionId): number | undefined => indices.get(id)

export function positionBinding(index: number): PositionBinding | undefined {
  const point: PositionVertex | undefined = chart.vertices[index]
  if (!point) return undefined
  const { id, key, n }: PositionVertex = point
  return {
    id,
    elementId: id,
    key,
    caption: n,
    layout: data.layout[id],
  }
}

export const drawingMasks: ReadonlySet<number> = new Set(
  data.masks.map((id: string): number => strokeIndices.get(id)!),
)

export function strokeElement(index: number): string | undefined {
  return strokes[index]?.[0]
}

export function strokeOwner(index: number): number | undefined {
  const owner: PositionId | null | undefined = strokes[index]?.[1]
  return typeof owner === 'string' ? positionIndex(owner) : undefined
}

export function positionStrokes(index: number): readonly number[] {
  const id: PositionId | undefined = stablePosition(index)
  return id === undefined ? [] : (ownerStrokes.get(id) ?? [])
}

export function positionArrow(index: number): PositionArrow | undefined {
  const id: PositionId | undefined = stablePosition(index)
  const elementId: string | undefined = id === undefined ? undefined : data.arrows[id]
  if (elementId === undefined) return undefined
  return { elementId, stroke: strokeIndices.get(elementId), edges: branches.get(index) ?? [] }
}

export function positionStar(index: number): readonly number[] {
  const id: PositionId | undefined = stablePosition(index)
  const elements: readonly string[] = id === undefined ? [] : (data.stars[id] ?? [])
  return elements.flatMap((elementId: string): number[] => {
    const stroke: number | undefined = strokeIndices.get(elementId)
    return stroke === undefined ? [] : [stroke]
  })
}

export function positionRule(index: number): number | undefined {
  const separator: string | undefined = positionBinding(index)?.layout?.separator
  return separator === undefined ? undefined : strokeIndices.get(separator)
}
