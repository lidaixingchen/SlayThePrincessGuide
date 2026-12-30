import { ordered, chapter, asPair, START, BETWEEN, FINALE } from '../domain/catalog.ts'
import type { Chapter, Language, Tier } from '../domain/catalog.ts'
import { mapNote } from '../domain/map-notes.ts'
import type { MapNote, MapNoteSection } from '../domain/map-notes.ts'
import { vertices, center, caption, fromGroup, visible, edges } from '../domain/navigation.ts'
import type { Box, Edge, Route, Vertex } from '../domain/navigation.ts'
import {
  drawingMasks,
  positionArrow,
  positionBinding,
  positionRule,
  positionStar,
  strokeOwner,
} from '../domain/map-positions.ts'
import type { PositionArrow, PositionLayout } from '../domain/map-positions.ts'
import type { Camera } from '../state.ts'
import {
  viewport,
  intersects,
  encloses,
  contains,
  cover,
  padBox,
  clamp,
  nearestPoint,
  crossesShaft,
  shaft,
} from './geometry.ts'
import type { Point, Shape } from './geometry.ts'
import {
  fitLine,
  glyphHeight,
  measureRows,
  nodeText,
  proseText,
  repeatExcerpt,
  textRow,
  textRevision,
  widthOf,
  wrap,
} from './text.ts'
import type { MapRow, MeasureContext, TextLayout } from './text.ts'

export interface StarProgress {
  collected: number
  total: number
}

export interface ViewOptions {
  cam: Camera
  w: number
  h: number
  lang: Language
  tier: Tier
  route: Route
  active: number
  sceneLabel?: string
  following?: number
  target?: number
  next?: number
  readingScale?: number
  /** 工具栏与详情面板之间的可见区域，使用画布内的 CSS 像素坐标。 */
  available?: Box
  obstacles?: readonly Box[]
  canSee?: (id: number) => boolean
  stars?: ReadonlyMap<number, StarProgress>
  mini?: boolean
}

interface LayoutOptions extends ViewOptions {
  imageReady?: (file: string) => boolean
  family: string
  strokes: readonly Shape[]
}

export interface MapHit {
  kind: 'node' | 'star' | 'action'
  id: number
}

export interface TransformedInk {
  box: Box
  source: Box
}

interface Star extends TransformedInk {
  strokes: readonly number[]
  status?: MapRow
}

interface Rule extends TransformedInk {
  stroke: number
}

interface Leader {
  from: Point
  to: Point
}

export interface LayoutItem extends MapHit {
  box: Box
  hitBoxes: readonly Box[]
  rows: readonly MapRow[]
  chip?: boolean
  pin?: Box
  cover?: Box
  image?: string
  star?: Star
  rule?: Rule
  leader?: Leader
}

export interface MapLayout {
  items: readonly LayoutItem[]
  strokes: readonly number[]
  curves: readonly Shape[]
  clip: Box
  available: Box
  obstacles: readonly Box[]
  scale: number
  emphasized: ReadonlySet<number>
  endpoints: ReadonlySet<number>
}

interface Position {
  id: number
  vertex: Vertex
  bounds: Box
  layout?: PositionLayout
  arrow?: PositionArrow
  stars: readonly number[]
  separator?: number
}

interface Placement {
  options: LayoutOptions
  ctx: MeasureContext
  available: Box
  curves: readonly Shape[]
  occupied: Box[]
  cards: readonly { id: number; box: Box }[]
  readingScale: number
}

const MIN_GLYPH: number = 7.3
const REPEATED_GLYPH: number = 8.5
const STAR_TEXT_GLYPH: number = 5.15
const STAR_ENTRY_SIZE: number = 4.15
const STAR_LABEL_SIZE: number = 11.5
const STAR_MIN_SIZE: number = 10
const LEGEND_STAR_MIN_SIZE: number = 7
const STAR_STATUS_SIZE: number = 10
const STAR_TEXT_GAP: number = 4
const TEXT_HIT_PADDING: number = 1.5
const STAR_TOUCH_PAD: number = 11
const TOUCH_LINE_CLEARANCE: number = 4
const OPTION_CLEARANCE: number = 3
const OPTION_LABEL_SIZE: number = 11.5
const OPTION_LINE_HEIGHT: number = 1.18
const LABEL_CLEARANCE: number = 2
const LABEL_APPROACH: number = 8
const PIN_SIZE: number = 7.2
const MINI_PIN_SIZE: number = 3.1
const CHIP_FONT: number = 11
const CHIP_PAD: number = 4
const CHIP_MAX_SHARE: number = 0.58
const CHIP_MIN_WIDTH: number = 36
const CHIP_SHIFTS: readonly number[] = [1, -1, 2, -2, 3, -3]
const ACTION_FONT: number = 14
const ACTION_WIDTH: number = 240
const ACTION_PADDING: number = 7
const ACTION_GAP: number = 14
const ACTION_LINE_HEIGHT: number = 1.35
const ACTION_OFFSETS: readonly number[] = [0, -1, 1, -2, 2]
const OPTION_ANCHORS: readonly number[] = [0.5, 0.38, 0.62, 0.26, 0.74]
const OPTION_OFFSETS: readonly number[] = [1, 2, 4]
const STAR_OFFSETS: readonly number[] = [0, -1, 1, -2, 2]
const FOCUSED_STAR_OFFSETS: readonly number[] = [...STAR_OFFSETS, -3, 3]
const PROSE_WIDTH_SHARE: number = 0.86
const LEGEND_LABEL_SIZE: number = 12.5
const LEGEND_FIT_STEPS: number = 8
const READABILITY_STROKE_MARGIN: number = 10

export const START_MARK: number = fromGroup(START)
export const gates: ReadonlySet<number> = new Set([
  ...ordered.map((item: Chapter): number => fromGroup(item.key)),
  fromGroup('grey', 'prisoner'),
])
const gateNames: ReadonlyMap<string, readonly [string, string]> = new Map([
  [START, ['起点', 'Start']],
  [BETWEEN, ['中点', 'Interlude']],
  [FINALE, ['终局', 'Finale']],
])
const positions: readonly Position[] = vertices.map(
  (vertex: Vertex, id: number): Position => ({
    id,
    vertex,
    bounds: vertex.box ?? vertex,
    layout: positionBinding(id)?.layout,
    arrow: positionArrow(id),
    stars: positionStar(id),
    separator: positionRule(id),
  }),
)
const legendPositions: readonly Position[] = positions.filter(
  (position: Position): boolean => position.layout?.type === 'legend',
)
const imagePositions: readonly Position[] = positions.filter(
  ({ vertex }: Position): boolean => !!vertex.image,
)
const labelPositions: readonly Position[] = positions.filter(
  ({ vertex, layout }: Position): boolean => !vertex.image && layout?.type !== 'legend',
)
const legendTextCache: Map<number, { key: string; text: TextLayout | undefined }> = new Map()
export const legendReadingScale: number = Math.max(
  ...legendPositions.map(({ vertex }: Position): number => LEGEND_LABEL_SIZE / vertex.size),
)

export function mapLegendBounds(tier: Tier, allowed?: (id: number) => boolean): Box | undefined {
  let bounds: Box | undefined
  for (const position of legendPositions) {
    const { id, vertex }: Position = position
    if (!visible(id, tier) || allowed?.(id) === false) continue
    bounds = bounds ? cover(bounds, vertex) : { x: vertex.x, y: vertex.y, w: vertex.w, h: vertex.h }
  }
  return bounds
}
const attachedStrokes: ReadonlySet<number> = new Set(
  positions.flatMap(({ stars, separator }: Position): number[] => [
    ...stars,
    ...(separator === undefined ? [] : [separator]),
  ]),
)
const edgesByStroke: Map<number, Edge[]> = new Map()
for (const edge of edges) {
  const list: Edge[] = edgesByStroke.get(edge[2]) ?? []
  list.push(edge)
  edgesByStroke.set(edge[2], list)
}

function gateTitle({ vertex }: Position, lang: Language): string {
  if (vertex.key === 'grey') return caption(vertex.n, lang).replace(/\n/gu, ' ')
  return asPair(gateNames.get(vertex.key) ?? chapter(vertex.key).title, lang)
}

function availableArea(o: LayoutOptions, clip: Box, available?: Box): Box {
  if (!available) return clip
  const { cam, w, h }: LayoutOptions = o
  const left: number = clamp(available.x, 0, w)
  const top: number = clamp(available.y, 0, h)
  return {
    x: clip.x + left / cam.scale,
    y: clip.y + top / cam.scale,
    w: Math.max(0, clamp(available.x + available.w, 0, w) - left) / cam.scale,
    h: Math.max(0, clamp(available.y + available.h, 0, h) - top) / cam.scale,
  }
}

function combineStrokes(o: LayoutOptions, strokes: readonly number[]): Box | undefined {
  if (!strokes.length || !strokes.every((id: number): boolean => Boolean(o.strokes[id]))) return undefined
  return strokes
    .slice(1)
    .reduce((box: Box, id: number): Box => cover(box, o.strokes[id]!), o.strokes[strokes[0]!]!)
}

function visibleParts(position: Position, canSee: (id: number) => boolean): boolean {
  const related: PositionArrow | undefined = position.arrow
  return !related?.edges.length || related.edges.some(({ from, to }): boolean => canSee(from) && canSee(to))
}

function emphasize(
  o: LayoutOptions,
  canSee: (id: number) => boolean,
): {
  emphasized: Set<number>
  endpoints: Set<number>
} {
  const emphasized: Set<number> = new Set(o.route.arrows)
  const endpoints: Set<number> = new Set()
  const arrow: PositionArrow | undefined = canSee(o.active) ? positions[o.active]?.arrow : undefined
  if (arrow?.stroke === undefined) return { emphasized, endpoints }
  const sources: Set<number> = new Set()
  for (const { from, to } of arrow.edges) {
    if (!canSee(from) || !canSee(to)) continue
    sources.add(from)
    endpoints.add(from)
    endpoints.add(to)
  }
  if (arrow.edges.length && !sources.size) return { emphasized, endpoints }
  for (const id of emphasized) {
    if (edgesByStroke.get(id)?.some(([from]: Edge): boolean => sources.has(from))) emphasized.delete(id)
  }
  emphasized.add(arrow.stroke)
  return { emphasized, endpoints }
}

function canPlace(placement: Placement, id: number, box: Box, avoidCurves: boolean): boolean {
  const { occupied, cards, curves, options }: Placement = placement
  const clear: number = LABEL_CLEARANCE / options.cam.scale
  if (
    !encloses(placement.available, box) ||
    occupied.some((other: Box): boolean => intersects(other, box, clear))
  )
    return false
  if (!avoidCurves) return true
  const margin: Box = padBox(box, clear)
  return (
    !cards.some(
      (card: { id: number; box: Box }): boolean => card.id !== id && intersects(card.box, box, clear),
    ) && !curves.some((curve: Shape): boolean => crossesShaft(curve, margin))
  )
}

function boxAt(x: number, y: number, w: number, h: number): Box {
  return { x: x - w / 2, y: y - h / 2, w, h }
}

function chip(
  p: Placement,
  position: Position,
  label: string,
  location: Point,
  important: boolean,
  pin: boolean,
): LayoutItem | undefined {
  const { ctx, options, available }: Placement = p
  const { scale }: Camera = options.cam
  const size: number = (CHIP_FONT * p.readingScale) / scale
  const pad: number = CHIP_PAD / scale
  const width: number = Math.min(
    available.w - 2 * pad,
    Math.max(CHIP_MIN_WIDTH / scale, available.w * CHIP_MAX_SHARE),
  )
  const text: string = fitLine(label, width - 2 * pad, (value: string): number =>
    widthOf(ctx, options.family, value, size, true),
  )
  const pinBox: Box | undefined = pin
    ? boxAt(location.x, location.y, PIN_SIZE / scale, PIN_SIZE / scale)
    : undefined
  if (text) {
    const w: number = widthOf(ctx, options.family, text, size, true) + 2 * pad
    const h: number = size + 2 * pad
    const anchorX: number = clamp(location.x, available.x + w / 2, available.x + available.w - w / 2)
    const anchorY: number = clamp(location.y, available.y + h / 2, available.y + available.h - h / 2)
    const shifts: readonly number[] = pin ? CHIP_SHIFTS : [0, ...CHIP_SHIFTS]
    for (const row of shifts) {
      for (const x of [anchorX, anchorX - w / 2, anchorX + w / 2]) {
        const y: number = anchorY + row * h
        const box: Box = boxAt(x, y, w, h)
        if (!canPlace(p, position.id, box, false)) continue
        const leader: Leader | undefined =
          row || x !== location.x || y !== location.y
            ? { from: location, to: nearestPoint(box, location) }
            : undefined
        return {
          kind: 'node',
          id: position.id,
          box,
          hitBoxes: pinBox ? [box, pinBox] : [box],
          rows: [textRow(ctx, options.family, text, x, y, size, 'center', true)],
          chip: true,
          pin: pinBox,
          leader,
        }
      }
    }
  }
  if (!pinBox && !important) return undefined
  const dot: Box = pinBox ?? boxAt(location.x, location.y, PIN_SIZE / scale, PIN_SIZE / scale)
  if (!canPlace(p, position.id, dot, false)) return undefined
  return { kind: 'node', id: position.id, box: dot, hitBoxes: [dot], rows: [], pin: dot }
}

function sceneLabel(p: Placement, owner: LayoutItem, label: string): LayoutItem | undefined {
  const { ctx, options, available }: Placement = p
  const { scale }: Camera = options.cam
  const anchor: Box = owner.star?.box ?? owner.box
  if (!intersects(anchor, available)) return
  const size: number = (ACTION_FONT * p.readingScale) / scale
  const pad: number = ACTION_PADDING / scale
  const gap: number = ACTION_GAP / scale
  const width: number = Math.min(ACTION_WIDTH / scale, available.w * CHIP_MAX_SHARE)
  const measure = (line: string): number => widthOf(ctx, options.family, line, size, true)
  const rows: MapRow[] = wrap(label, width, measure).map(
    (line: string, i: number): MapRow =>
      textRow(ctx, options.family, line, 0, i * size * ACTION_LINE_HEIGHT, size, 'center', true),
  )
  const block: Box = measureRows(rows)
  const w: number = block.w + 2 * pad
  const h: number = block.h + 2 * pad
  const [cx, cy]: [number, number] = center(anchor)
  const dx: number = (w + anchor.w) / 2 + gap
  const dy: number = (h + anchor.h) / 2 + gap
  for (const offset of ACTION_OFFSETS) {
    const shift: number = offset * (h + gap)
    const candidates: Point[] = [
      { x: cx + dx, y: cy + shift },
      { x: cx - dx, y: cy + shift },
      { x: cx + shift, y: cy - dy },
      { x: cx + shift, y: cy + dy },
    ]
    for (const { x, y } of candidates) {
      const box: Box = boxAt(x, y, w, h)
      if (!canPlace(p, owner.id, box, true)) continue
      const from: Point = nearestPoint(anchor, { x, y })
      const to: Point = nearestPoint(box, from)
      return {
        kind: 'action',
        id: owner.id,
        box,
        hitBoxes: [box],
        chip: true,
        leader: { from, to },
        rows: rows.map(
          (row: MapRow): MapRow =>
            textRow(
              ctx,
              options.family,
              row.text,
              x,
              y + row.y - (block.y + block.h / 2),
              size,
              'center',
              true,
            ),
        ),
      }
    }
  }
}

function optionLabel(
  p: Placement,
  position: Position,
  text: string,
  important: boolean,
): LayoutItem | undefined {
  const { ctx, options }: Placement = p
  const { family, cam }: LayoutOptions = options
  const { id, vertex, arrow, layout }: Position = position
  const shape: Shape | undefined = arrow?.stroke === undefined ? undefined : options.strokes[arrow.stroke]
  if (!shape) return undefined
  const centerPoint: [number, number] = center(vertex)
  const size: number = Math.max(vertex.size * p.readingScale, OPTION_LABEL_SIZE / cam.scale)
  const detail: boolean =
    glyphHeight(ctx, family, options.lang, vertex.size * p.readingScale) * cam.scale >= MIN_GLYPH
  const [sx, sy]: [number, number] = center(shape)
  if (!detail) return important ? chip(p, position, text, { x: sx, y: sy }, true, false) : undefined

  const space: number = p.available.w * CHIP_MAX_SHARE
  const maxWidth: number = important ? space : Math.min(space, Math.max(vertex.w, size * LABEL_APPROACH))
  const measure = (value: string): number => widthOf(ctx, family, value, size)
  const lines: string[] = text
    .split('\n')
    .flatMap((line: string): string[] =>
      important ? wrap(line, maxWidth, measure) : [fitLine(line, maxWidth, measure)],
    )
    .filter(Boolean)
  if (!lines.length) return undefined
  const rows: MapRow[] = lines.map(
    (line: string, i: number): MapRow =>
      textRow(ctx, family, line, 0, i * size * OPTION_LINE_HEIGHT, size, 'center'),
  )
  const block: Box = measureRows(rows)
  const points: readonly Point[] = shaft(shape)
  const pad: number = OPTION_CLEARANCE / cam.scale
  for (const fraction of OPTION_ANCHORS) {
    const i: number = Math.round(fraction * (points.length - 1))
    const anchor: Point = points[i]!
    const a: Point = points[i - 1]!
    const b: Point = points[i + 1]!
    const dx: number = a.y - b.y
    const dy: number = b.x - a.x
    const length: number = Math.hypot(dx, dy) || 1
    const side: number = (centerPoint[0] - anchor.x) * dx + (centerPoint[1] - anchor.y) * dy < 0 ? -1 : 1
    const normals: readonly number[] = layout?.align === 'right' ? [side] : [side, -side]
    for (const sign of normals) {
      const nx: number = (dx / length) * sign
      const ny: number = (dy / length) * sign
      const radius: number = (Math.abs(nx) * block.w + Math.abs(ny) * block.h) / 2
      for (const distance of OPTION_OFFSETS) {
        const x: number = anchor.x + nx * (radius + pad * distance)
        const y: number = anchor.y + ny * (radius + pad * distance)
        const box: Box = padBox(boxAt(x, y, block.w, block.h), TEXT_HIT_PADDING / cam.scale)
        if (!canPlace(p, id, box, true)) continue
        const labels: MapRow[] = rows.map(
          (row: MapRow): MapRow =>
            textRow(ctx, family, row.text, x, y + row.y - (block.y + block.h / 2), size, 'center'),
        )
        const leader: Leader | undefined =
          distance > OPTION_OFFSETS[0]! ? { from: anchor, to: nearestPoint(box, anchor) } : undefined
        return { kind: 'node', id, box, hitBoxes: [box], rows: labels, cover: box, leader }
      }
    }
  }
  return important ? chip(p, position, text, { x: sx, y: sy }, true, false) : undefined
}

function starLabel(
  p: Placement,
  position: Position,
  text: string,
  important: boolean,
): LayoutItem | undefined {
  const { ctx, options }: Placement = p
  const { family, cam, lang }: LayoutOptions = options
  const { id, vertex, stars, layout }: Position = position
  const progress: StarProgress | undefined = options.stars?.get(id)
  if (!progress || progress.total <= 0) return undefined
  if (!important && vertex.size * cam.scale < STAR_ENTRY_SIZE) return undefined
  const source: Box | undefined = combineStrokes(options, stars)
  if (!source) return undefined
  const [sx, sy]: [number, number] = center(source)
  const size: number = Math.max(vertex.size * p.readingScale, STAR_LABEL_SIZE / cam.scale)
  const radius: number = Math.max(source.w, STAR_MIN_SIZE / cam.scale) / 2
  const gap: number = STAR_TEXT_GAP / cam.scale
  const maxWidth: number = p.available.w * CHIP_MAX_SHARE
  const textLines: string[] =
    glyphHeight(ctx, family, lang, vertex.size * p.readingScale) * cam.scale >= STAR_TEXT_GLYPH
      ? text
          .split('\n')
          .map((line: string): string =>
            fitLine(line, maxWidth, (value: string): number => widthOf(ctx, family, value, size)),
          )
          .filter(Boolean)
      : []
  if (layout?.height) {
    const limit: number = Math.max(1, Math.floor((layout.height * p.readingScale) / vertex.size))
    textLines.splice(limit)
  }
  const statusText: string =
    progress.total > 1
      ? `${progress.collected}/${progress.total}${progress.collected === progress.total ? ' ✓' : ''}`
      : progress.collected === progress.total
        ? '✓'
        : ''
  const statusAt = (x: number, y: number): MapRow | undefined =>
    statusText
      ? textRow(ctx, family, statusText, x, y, STAR_STATUS_SIZE / cam.scale, 'left', true)
      : undefined

  const from: Point = { x: sx, y: sy }
  const place = (cx: number, y: number, avoidCurves: boolean): LayoutItem | undefined => {
    const icon: Box = boxAt(cx, y, radius * 2, (radius * 2 * source.h) / source.w)
    if (!canPlace(p, id, icon, avoidCurves)) return undefined
    for (const labels of avoidCurves && textLines.length ? [textLines, []] : [[]]) {
      const x: number = icon.x + icon.w + gap
      const rows: MapRow[] = labels.map(
        (line: string, i: number): MapRow => textRow(ctx, family, line, x, y + i * size, size, 'left'),
      )
      const textBox: Box | undefined = rows.length ? measureRows(rows) : undefined
      const status: MapRow | undefined = statusAt(
        (textBox ? textBox.x + textBox.w : icon.x + icon.w) + gap,
        y,
      )
      const hitBoxes: Box[] = [
        icon,
        ...rows.map((row: MapRow): Box => row.box),
        ...(status ? [status.box] : []),
      ]
      if (!hitBoxes.every((box: Box): boolean => canPlace(p, id, box, avoidCurves))) continue
      return {
        kind: 'star',
        id,
        box: hitBoxes.reduce(cover),
        hitBoxes,
        rows,
        star: { box: icon, source, strokes: stars, status },
        cover: avoidCurves ? undefined : icon,
        leader: contains(icon, from) ? undefined : { from, to: nearestPoint(icon, from) },
      }
    }
    return undefined
  }
  for (const avoidCurves of important ? [true, false] : [true]) {
    for (const offset of important ? FOCUSED_STAR_OFFSETS : STAR_OFFSETS) {
      const y: number = sy + offset * radius * (important ? 2 : 1)
      for (const shift of important ? STAR_OFFSETS : [0]) {
        const item: LayoutItem | undefined = place(sx + shift * radius * 2, y, avoidCurves)
        if (item) return item
      }
    }
  }
  return undefined
}

function legendLines(note: MapNote, sections: readonly MapNoteSection[], lang: Language): string[] {
  const lines: string[] = [asPair(note.title, lang)]
  for (const section of sections) {
    if (section.lead) lines.push(asPair(section.lead, lang))
    for (const rule of section.rules ?? []) lines.push('• ' + asPair(rule.text, lang))
  }
  return lines
}

function legendFits(frame: Box, text: TextLayout): boolean {
  return encloses(frame, text.box) && (!text.ruleBox || encloses(frame, text.ruleBox))
}

function fitLegend(
  frame: Box,
  compose: (size: number) => TextLayout,
  preferred: number,
  minimum: number,
): TextLayout | undefined {
  if (minimum > preferred) return undefined
  const natural: TextLayout = compose(preferred)
  if (legendFits(frame, natural)) return natural
  let fitted: TextLayout = compose(minimum)
  if (!legendFits(frame, fitted)) return undefined
  let low: number = minimum
  let high: number = preferred
  for (let attempt: number = 0; attempt < LEGEND_FIT_STEPS; attempt++) {
    const size: number = (low + high) / 2
    const text: TextLayout = compose(size)
    if (legendFits(frame, text)) {
      low = size
      fitted = text
    } else high = size
  }
  return fitted
}

function legendText(
  ctx: MeasureContext,
  options: LayoutOptions,
  position: Position,
): TextLayout | undefined {
  const { cam, family, lang, tier, readingScale = 1 }: LayoutOptions = options
  const { id, vertex, separator }: Position = position
  const note: MapNote | undefined = mapNote(id)
  if (!note) return undefined
  const compact: boolean = vertex.size * cam.scale < LEGEND_LABEL_SIZE
  const preferred: number = (compact ? LEGEND_LABEL_SIZE / cam.scale : vertex.size) * readingScale
  const minimum: number = MIN_GLYPH / (glyphHeight(ctx, family, lang, 1) * cam.scale)
  const key: string = JSON.stringify([textRevision(), family, lang, tier, preferred, minimum, compact])
  const cached: { key: string; text: TextLayout | undefined } | undefined = legendTextCache.get(id)
  if (cached?.key === key) return cached.text

  const sections: MapNoteSection[] = note.groups.filter(
    (group: MapNoteSection): boolean => group.minLevel === undefined || group.minLevel <= tier,
  )
  const rule: boolean = separator !== undefined
  const source: string = caption(vertex.n, lang)
  const title: boolean = !/^[-•·]\s/u.test(source)
  const fullScope: boolean = sections.length === note.groups.length
  const compose = (text: string, size: number, heading: boolean): TextLayout =>
    proseText(ctx, family, vertex, text, size, heading, rule)
  const native = (size: number): TextLayout => compose(source, size, title)
  let text: TextLayout | undefined
  if (!compact && fullScope) text = fitLegend(vertex, native, preferred, minimum)
  if (!text) {
    const lines: string[] = legendLines(note, sections, lang)
    const short: string = lines.slice(0, 2).join('\n\n')
    while (lines.length > 1) {
      const block: TextLayout = compose(lines.join('\n\n'), preferred, true)
      if (legendFits(vertex, block)) {
        text = block
        break
      }
      lines.pop()
    }
    if (!text && compact && fullScope) text = fitLegend(vertex, native, preferred, minimum)
    text ??= fitLegend(vertex, (size: number): TextLayout => compose(short, size, true), preferred, minimum)
    text ??= fitLegend(
      vertex,
      (size: number): TextLayout => compose(lines[0]!, size, true),
      preferred,
      minimum,
    )
  }
  legendTextCache.set(id, { key, text })
  return text
}

function legendItem(
  ctx: MeasureContext,
  options: LayoutOptions,
  position: Position,
  clip: Box,
): LayoutItem | undefined {
  const { id, separator, stars, vertex }: Position = position
  const source: Box | undefined = combineStrokes(options, stars)
  const minSize: number = LEGEND_STAR_MIN_SIZE / options.cam.scale
  if (!intersects(clip, source ? cover(vertex, source) : vertex, source ? minSize : 0)) return undefined
  const authored: TextLayout | undefined = legendText(ctx, options, position)
  if (!authored) return undefined
  const rows: MapRow[] = authored.rows.filter((row: MapRow): boolean => intersects(clip, row.box))
  const first: MapRow = authored.rows[0]!
  let starBox: Box | undefined
  if (source) {
    const sx: number = source.x + source.w / 2
    const gap: number = STAR_TEXT_GAP / options.cam.scale
    const size: number = clamp(minSize, source.w, 2 * (first.box.x - sx - gap))
    starBox = boxAt(sx, first.box.y + first.box.h / 2, size, (size * source.h) / source.w)
  }
  const star: Star | undefined =
    source && starBox && intersects(clip, starBox) ? { box: starBox, source, strokes: stars } : undefined
  const ruleSource: Shape | undefined = separator === undefined ? undefined : options.strokes[separator]
  const rule: Rule | undefined =
    separator !== undefined && ruleSource && authored.ruleBox && intersects(clip, authored.ruleBox)
      ? { stroke: separator, box: authored.ruleBox, source: ruleSource }
      : undefined
  if (!rows.length && !star && !rule) return undefined
  return {
    kind: 'node',
    id,
    box: starBox ? cover(starBox, authored.box) : authored.box,
    hitBoxes: [...rows.map((row: MapRow): Box => row.box), ...(star ? [star.box] : [])],
    rows,
    star,
    rule,
  }
}

function detailOrEntry(p: Placement, position: Position, important: boolean): LayoutItem | undefined {
  const { ctx, options }: Placement = p
  const { cam, family, lang }: LayoutOptions = options
  const { id, vertex, bounds, layout, separator, stars }: Position = position
  const text: string = caption(vertex.n, lang)
  const isGate: boolean = gates.has(id)
  if (stars.length) {
    const badge: LayoutItem | undefined =
      isGate && vertex.size * cam.scale < STAR_TEXT_GLYPH
        ? undefined
        : starLabel(p, position, text, important)
    if (badge || !isGate) return badge
  }
  if (position.arrow) return optionLabel(p, position, text, important)
  const [x, y]: [number, number] = center(bounds)
  const size: number = vertex.size * p.readingScale
  const glyph: number = glyphHeight(ctx, family, lang, size) * cam.scale
  const visibleText: boolean = glyph >= MIN_GLYPH
  const prose: boolean = layout?.type === 'note'
  const firstLine: string = text.split('\n')[0]!
  const excerpt: string | undefined = repeatExcerpt(text)
  if (visibleText && !(excerpt && glyph < REPEATED_GLYPH)) {
    const proseBounds: Box = vertex.box
      ? {
          x: bounds.x + (bounds.w * (1 - PROSE_WIDTH_SHARE)) / 2,
          y: vertex.y,
          w: bounds.w * PROSE_WIDTH_SHARE,
          h: vertex.h,
        }
      : vertex
    const title: boolean = prose && !/^[-•·]\s/u.test(firstLine)
    const authored: TextLayout = prose
      ? proseText(ctx, family, proseBounds, text, size, title, separator !== undefined, layout?.align)
      : nodeText(ctx, family, vertex, text, p.readingScale, isGate)
    const firstRow: MapRow = authored.rows[0]!
    const nativeGlyph: number = firstRow.box.h * cam.scale
    // 多行说明可完整阅读时才保留正文，避免放大字号后挤进下一块说明。
    if (nativeGlyph >= MIN_GLYPH && (!prose || authored.box.y + authored.box.h <= bounds.y + bounds.h)) {
      const ruleSource: Shape | undefined = separator === undefined ? undefined : options.strokes[separator]
      const rule: Rule | undefined =
        separator !== undefined && ruleSource && authored.ruleBox
          ? { stroke: separator, box: authored.ruleBox, source: ruleSource }
          : undefined
      const padded: Box = padBox(authored.box, TEXT_HIT_PADDING / cam.scale)
      if (!prose || encloses(p.available, padded)) {
        if (
          intersects(p.available, padded) &&
          !p.occupied.some((b: Box): boolean => intersects(b, padded))
        ) {
          const frame: Box = vertex.box && !prose ? bounds : padded
          return {
            kind: 'node',
            id,
            box: frame,
            hitBoxes: prose ? authored.rows.map((row: MapRow): Box => row.box) : [frame],
            rows: authored.rows,
            cover: vertex.cover ? padded : undefined,
            rule,
          }
        }
      }
    }
  }
  if (important || isGate || (excerpt && glyph >= STAR_TEXT_GLYPH) || (prose && glyph >= STAR_TEXT_GLYPH)) {
    return chip(
      p,
      position,
      excerpt ?? (isGate ? gateTitle(position, lang) : firstLine),
      { x, y },
      important,
      isGate,
    )
  }
  return undefined
}

export function layoutMap(ctx: MeasureContext, options: LayoutOptions): MapLayout {
  const { cam, w, h, tier, mini, route }: LayoutOptions = options
  const clip: Box = viewport(cam, w, h)
  const available: Box = availableArea(options, clip, options.available)
  const obstacles: Box[] =
    options.obstacles?.map((box: Box): Box => availableArea(options, clip, box)) ?? []
  const selected: ReadonlySet<number> = new Set(route.nodes)
  const focus: readonly (number | undefined)[] = [
    options.active,
    options.next,
    options.target,
    options.following,
  ]
  const rank: ReadonlyMap<number, number> = new Map(
    focus
      .flatMap((id: number | undefined, priority: number): [number, number][] =>
        id === undefined ? [] : [[id, priority]],
      )
      .reverse(),
  )
  const scopes: Uint8Array = new Uint8Array(positions.length)
  const canSee = (id: number): boolean => {
    if (id < 0 || id >= positions.length) return false
    if (!scopes[id]) scopes[id] = visible(id, tier) && (options.canSee?.(id) ?? true) ? 1 : 2
    return scopes[id] === 1
  }
  const { emphasized, endpoints } = emphasize(options, canSee)
  const strokes: number[] = []
  const curves: Shape[] = []
  options.strokes.forEach((shape: Shape, id: number): void => {
    if (
      !intersects(clip, shape, READABILITY_STROKE_MARGIN / cam.scale) ||
      attachedStrokes.has(id) ||
      drawingMasks.has(id)
    )
      return
    const owner: number | undefined = strokeOwner(id)
    if (owner !== undefined && !canSee(owner)) return
    const routes: Edge[] | undefined = edgesByStroke.get(id)
    if (routes && !routes.some(([from, to]: Edge): boolean => canSee(from) && canSee(to))) return
    strokes.push(id)
    if (!mini && shape.line && intersects(available, shape)) curves.push(shape)
  })
  const items: LayoutItem[] = []
  const occupied: Box[] = [...obstacles]
  const readingScale: number = options.readingScale ?? 1
  const glyphScale: number = mini
    ? 0
    : glyphHeight(ctx, options.family, options.lang, readingScale) * cam.scale
  const candidates: Position[] = labelPositions.filter((p: Position): boolean => {
    if (mini && !gates.has(p.id)) return false
    if (!mini && !rank.has(p.id) && !gates.has(p.id)) {
      if (p.stars.length) {
        if (p.vertex.size * cam.scale < STAR_ENTRY_SIZE) return false
      } else if (p.vertex.size * glyphScale < (p.arrow ? MIN_GLYPH : STAR_TEXT_GLYPH)) return false
    }
    const stroke: number | undefined = p.arrow?.stroke
    const curve: Shape | undefined = stroke === undefined ? undefined : options.strokes[stroke]
    return (
      (intersects(available, p.bounds, LABEL_APPROACH / cam.scale) ||
        (curve !== undefined && intersects(available, curve))) &&
      canSee(p.id) &&
      visibleParts(p, canSee)
    )
  })
  if (mini) {
    for (const { id, bounds } of candidates) {
      const [x, y]: [number, number] = center(bounds)
      const dot: Box = boxAt(x, y, MINI_PIN_SIZE / cam.scale, MINI_PIN_SIZE / cam.scale)
      items.push({ kind: 'node', id, box: dot, hitBoxes: [], rows: [], pin: dot })
    }
  } else {
    // 剧情插图连接两侧箭头，按图稿边界为它留位，图注单独排版。
    for (const position of imagePositions) {
      const { id, vertex, bounds }: Position = position
      if (!intersects(clip, bounds) || !canSee(id) || !visibleParts(position, canSee)) continue
      occupied.push(bounds)
      const image: string = vertex.image!
      if (options.imageReady?.(image) === false) continue
      items.push({ kind: 'node', id, box: bounds, hitBoxes: [bounds], rows: [], image })
    }
    // 图例按图稿坐标排版，工具遮挡仅影响命中，画布边缘只裁去离屏的行。
    for (const position of legendPositions) {
      if (!canSee(position.id)) continue
      const item: LayoutItem | undefined = legendItem(ctx, options, position, clip)
      if (!item) continue
      items.push(item)
      occupied.push(...item.hitBoxes)
    }
    const cards: { id: number; box: Box }[] = candidates.flatMap(({ id, vertex }: Position) =>
      vertex.box ? [{ id, box: vertex.box }] : [],
    )
    const priority = (position: Position): number => {
      const value: number | undefined = rank.get(position.id)
      if (value !== undefined) return value
      if (gates.has(position.id)) return focus.length
      if (selected.has(position.id) || endpoints.has(position.id)) return focus.length + 1
      if (position.layout?.type === 'note') return focus.length + 2
      if (position.vertex.box) return focus.length + 3
      if (position.stars.length) return focus.length + 4
      return focus.length + 5
    }
    candidates.sort((a: Position, b: Position): number => priority(a) - priority(b))
    const p: Placement = {
      ctx,
      options,
      available,
      curves,
      cards,
      occupied,
      readingScale,
    }
    for (const point of candidates) {
      const item: LayoutItem | undefined = detailOrEntry(p, point, rank.has(point.id))
      if (!item) continue
      items.push(item)
      occupied.push(...item.hitBoxes)
    }
    if (options.sceneLabel) {
      const owner: LayoutItem | undefined = items.find(
        (item: LayoutItem): boolean => item.id === options.active,
      )
      const label: LayoutItem | undefined = owner && sceneLabel(p, owner, options.sceneLabel)
      if (label) items.unshift(label)
    }
  }
  return { items, strokes, curves, clip, available, obstacles, scale: cam.scale, emphasized, endpoints }
}

export function hitMap(
  layout: MapLayout,
  x: number,
  y: number,
  pointer: 'mouse' | 'touch' = 'mouse',
): MapHit | undefined {
  const point: Point = { x, y }
  if (
    !contains(layout.available, point) ||
    layout.obstacles.some((box: Box): boolean => contains(box, point))
  )
    return undefined
  const padding: number = TEXT_HIT_PADDING / layout.scale
  for (const { id, kind, hitBoxes } of layout.items) {
    if (hitBoxes.some((box: Box): boolean => contains(box, point))) return { kind, id }
  }
  for (const { id, kind, hitBoxes } of layout.items) {
    if (hitBoxes.some((box: Box): boolean => contains(box, point, padding))) return { kind, id }
  }
  if (pointer !== 'touch') return undefined
  const clearance: number = TOUCH_LINE_CLEARANCE / layout.scale
  const touchPoint: Box = padBox({ x, y, w: 0, h: 0 }, clearance)
  if (layout.curves.some((curve: Shape): boolean => crossesShaft(curve, touchPoint))) return undefined
  let hit: MapHit | undefined
  let distance: number = STAR_TOUCH_PAD / layout.scale
  for (const { id, kind, star } of layout.items) {
    if (kind !== 'star' || !star) continue
    const nearest: Point = nearestPoint(star.box, point)
    const gap: number = Math.hypot(x - nearest.x, y - nearest.y)
    if (gap > distance) continue
    hit = { kind, id }
    distance = gap
  }
  return hit
}
