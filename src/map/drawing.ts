import { readSection } from '../sections.ts'
import { INK_FILE } from '../domain/sections.ts'
import { artUrl } from '../media.ts'
import { area, vertices, visible } from '../domain/navigation.ts'
import type { Box, Vertex } from '../domain/navigation.ts'
import type { Camera } from '../state.ts'
import type { Language } from '../domain/catalog.ts'
import { strokeOwner } from '../domain/map-positions.ts'
import { onTypefaceChange } from '../typography.ts'
import illustrationMaskUrl from './illustration-mask.png'
import { intersects, padBox, viewport } from './geometry.ts'
import type { Segment, Shape } from './geometry.ts'
import { gates, layoutMap, START_MARK } from './layout.ts'
import type { LayoutItem, MapLayout, TransformedInk, ViewOptions } from './layout.ts'
import { clearText } from './text.ts'
import type { MapRow } from './text.ts'
import type { BranchHighlight } from './tracking.ts'

export { hitMap } from './layout.ts'
export type { MapHit, MapLayout, StarProgress } from './layout.ts'
export { viewport, clearText }

interface Artwork {
  src: string
  rect: Box
  crop: Box
  fade: boolean
}

export interface Paint extends ViewOptions {
  dpr: number
  dark: boolean
  hover: number
  branch?: BranchHighlight
}

let strokes: Shape[] = []
let drawing: Promise<void> | undefined
export function loadDrawing(): Promise<void> {
  drawing ??= readSection(INK_FILE)
    .then(async (response: Response): Promise<void> => {
      strokes = (await response.json()) as Shape[]
    })
    .catch((e: unknown): never => {
      drawing = undefined
      throw e
    })
  return drawing
}
const glyphs: WeakMap<Segment, Path2D> = new WeakMap()
const dashes: Map<string, number[]> = new Map()

const INK: string = '#282323'
const RUST: string = '#92292a'
const LIGHT: string = '#efe9dc'
const PAPER: string = '#f3efe7'
const NIGHT: string = '#242326'
const PITCH: string = '#171619'
const DARK_RUST: string = '#f08a78'
const WHITE: string = '#fffdf6'
const STROKE_MIN: number = 0.62
const HOVER_PAD: number = 5
const HOVER_WIDTH: number = 1.4
const FOCUS_WIDTH: number = 2
const CORNER_RADIUS: number = 6
const CHIP_STATUS_PAD: number = 2
const HATCH_ALPHA: number = 0.32
const DIM_INK_ALPHA: number = 0.21
const DIM_LABEL_ALPHA: number = 0.76
const PATH_WEIGHT: number = 1.68
const BRANCH_WIDTH: number = 3
const MASK_BLEED: number = 1.06
const VIGNETTE_Y: number = -0.16
const VIGNETTE_INNER: number = 0.64
const VIGNETTE_EDGE: number = 0.99
const SMALL_FONT: number = 11
const MAP_FONT_SAMPLE: Record<Language, string> = { zh: '再见公主', en: 'Slay the Princess' }
const ARTS: Artwork[] = [
  {
    src: 'cabin.png',
    rect: { x: 10505, y: 4838, w: 505, h: 302 },
    crop: { x: 0.08, y: 0, w: 0.84, h: 0.95 },
    fade: true,
  },
  {
    src: 'blade.png',
    rect: { x: 11369, y: 4936, w: 294, h: 221 },
    crop: { x: 0.41, y: 0.365, w: 0.435, h: 0.59 },
    fade: true,
  },
]
const mapImages: string[] = vertices.flatMap((vertex: Vertex): string[] =>
  vertex.image ? [vertex.image] : [],
)
const darkInk: Record<string, string> = {
  '#261f1e': '#e6ded2',
  '#3c3636': '#ded7c9',
  '#694254': '#e2b1c2',
  '#7f343e': '#ec9da8',
  '#8d1f25': DARK_RUST,
  '#9c2231': DARK_RUST,
  '#385344': '#98c2a8',
  '#45644c': '#98c2a8',
  '#384e60': '#a1c1db',
  '#70425e': '#dfabcf',
  '#88562b': '#dea270',
  '#6d181b': DARK_RUST,
  '#ffffff': PITCH,
  '#e4c4c4': '#f0b5b1',
}
const darkFill: Record<string, string> = {
  '#ffffff': NIGHT,
  '#d3ccbf': '#524e47',
  '#dec8c5': '#4e3234',
  '#e6d7b5': '#57482f',
  '#8d1f25': '#922729',
}
const ink = (color: string, dark: boolean): string => (dark ? (darkInk[color] ?? LIGHT) : color)
const fill = (color: string, dark: boolean): string =>
  dark ? (darkFill[color] ?? '#433e3f') : color === '#ffffff' ? PAPER : color
const artFiles: Map<string, HTMLImageElement> = new Map()
const illustrationMask: HTMLImageElement = new Image()
const featheredImages: WeakMap<HTMLImageElement, HTMLCanvasElement> = new WeakMap()
const imageReady = (file: string): boolean => {
  const image: HTMLImageElement | undefined = artFiles.get(file)
  return !!image?.complete && image.naturalWidth > 0
}

let mapRepaint: WeakRef<() => void> | undefined
let mapFontsReady: Promise<void> | undefined
const mapFamilies: Map<Language, string> = new Map()

function mapTypeface(lang: Language): string {
  const cached: string | undefined = mapFamilies.get(lang)
  if (cached) return cached
  const family: string = getComputedStyle(document.documentElement)
    .getPropertyValue('--map-' + lang)
    .trim()
  mapFamilies.set(lang, family)
  return family
}

export function redrawMapText(): void {
  mapFamilies.clear()
  clearText()
  mapRepaint?.deref()?.()
}

onTypefaceChange(redrawMapText)

export function preload(request: () => void): void {
  illustrationMask.onload = request
  if (!illustrationMask.src) illustrationMask.src = illustrationMaskUrl
  const list: string[] = [...ARTS.map((art: Artwork): string => art.src), ...mapImages]
  list.forEach((file: string): void => {
    const img: HTMLImageElement = new Image()
    img.onload = request
    img.src = artUrl(file)
    artFiles.set(file, img)
  })
  mapRepaint = new WeakRef(request)
  mapFontsReady ??= Promise.allSettled(
    (Object.keys(MAP_FONT_SAMPLE) as Language[]).flatMap((lang: Language): Promise<FontFace[]>[] =>
      ['normal', 'bold'].map(
        (weight: string): Promise<FontFace[]> =>
          document.fonts.load(`${weight} ${SMALL_FONT}px ${mapTypeface(lang)}`, MAP_FONT_SAMPLE[lang]),
      ),
    ),
  ).then(redrawMapText)
}

function art(ctx: CanvasRenderingContext2D, p: Paint, clip: Box): void {
  ARTS.forEach(({ src, rect, crop, fade }: Artwork): void => {
    const img: HTMLImageElement | undefined = artFiles.get(src)
    if (!img?.naturalWidth || !intersects(rect, clip)) return
    ctx.save()
    const { x, y, w, h }: Box = rect
    const sw: number = img.naturalWidth
    const sh: number = img.naturalHeight
    ctx.translate(x + w / 2, y + h / 2)
    ctx.scale(w / 2, h / 2)
    ctx.globalAlpha = p.route.nodes.length ? 0.35 : 0.99
    ctx.drawImage(img, sw * crop.x, sh * crop.y, sw * crop.w, sh * crop.h, -1, -1, 2, 2)
    if (fade) {
      const grad: CanvasGradient = ctx.createRadialGradient(
        0,
        VIGNETTE_Y,
        VIGNETTE_INNER,
        0,
        VIGNETTE_Y,
        VIGNETTE_EDGE,
      )
      grad.addColorStop(0, 'rgba(0,0,0,0)')
      grad.addColorStop(1, '#000')
      ctx.globalCompositeOperation = 'destination-out'
      ctx.globalAlpha = 1
      ctx.fillStyle = grad
      ctx.fillRect(-MASK_BLEED, -MASK_BLEED, 2 * MASK_BLEED, 2 * MASK_BLEED)
    }
    ctx.restore()
  })
}

function drawPart(
  ctx: CanvasRenderingContext2D,
  part: Segment,
  p: Paint,
  onPath: boolean,
  highlighted: boolean = false,
): void {
  const [matrix, d, stroke, weight, color, dash]: Segment = part
  let path: Path2D | undefined = glyphs.get(part)
  if (!path) {
    const transform: DOMMatrix = new DOMMatrix().translateSelf(matrix[0]!, matrix[1]!)
    if (matrix.length > 2) {
      const cx: number = matrix[3]!
      const cy: number = matrix[4]!
      transform.translateSelf(cx, cy).rotateSelf(matrix[2]!).translateSelf(-cx, -cy)
    }
    path = new Path2D()
    path.addPath(new Path2D(d), transform)
    glyphs.set(part, path)
  }
  if (color !== 'none') {
    ctx.fillStyle = fill(color, p.dark)
    ctx.fill(path)
  }
  if (stroke !== 'none') {
    ctx.strokeStyle = onPath ? (p.dark ? DARK_RUST : RUST) : ink(stroke, p.dark)
    ctx.lineWidth = Math.max(weight, STROKE_MIN / p.cam.scale) * (onPath ? PATH_WEIGHT : 1)
    if (highlighted && !p.mini) ctx.lineWidth = Math.max(ctx.lineWidth, BRANCH_WIDTH / p.cam.scale)
    if (dash) {
      if (!dashes.has(dash)) dashes.set(dash, dash.split(' ').map(Number))
      ctx.setLineDash(dashes.get(dash)!)
    }
    ctx.stroke(path)
    if (dash) ctx.setLineDash([])
  }
}

export const inside = (cam: Camera): Camera => ({
  x: Math.max(0, Math.min(area.width, cam.x)),
  y: Math.max(0, Math.min(area.height, cam.y)),
  scale: cam.scale,
})

function movedInk(
  ctx: CanvasRenderingContext2D,
  p: Paint,
  transform: TransformedInk,
  ids: readonly number[],
  onPath: boolean,
): void {
  const { box, source }: TransformedInk = transform
  ctx.save()
  ctx.translate(box.x, box.y)
  ctx.scale(box.w / source.w, box.h / source.h)
  ctx.translate(-source.x, -source.y)
  for (const id of ids) {
    const shape: Shape = strokes[id]!
    shape.paths.forEach((part: Segment): void => drawPart(ctx, part, p, onPath))
  }
  ctx.restore()
}

function rowText(ctx: CanvasRenderingContext2D, row: MapRow, color: string): void {
  ctx.textAlign = row.align
  ctx.font = row.font
  ctx.fillStyle = color
  ctx.fillText(row.text, row.x, row.y)
}

function featheredImage(image: HTMLImageElement): HTMLCanvasElement | HTMLImageElement {
  const cached: HTMLCanvasElement | undefined = featheredImages.get(image)
  if (cached) return cached
  if (!illustrationMask.complete || !illustrationMask.naturalWidth) return image

  // 按原图分辨率合成一次笔触蒙版，缩放时复用，避免擦除地图连线。
  const canvas: HTMLCanvasElement = document.createElement('canvas')
  canvas.width = image.naturalWidth
  canvas.height = image.naturalHeight
  const ctx: CanvasRenderingContext2D = canvas.getContext('2d')!
  ctx.drawImage(image, 0, 0)
  ctx.globalCompositeOperation = 'destination-in'
  ctx.drawImage(illustrationMask, 0, 0, canvas.width, canvas.height)
  featheredImages.set(image, canvas)
  return canvas
}

function drawItem(
  ctx: CanvasRenderingContext2D,
  p: Paint,
  item: LayoutItem,
  selected: boolean,
  routed: boolean,
): void {
  const { box, chip, cover, id, image, leader, pin, rows, rule, star }: LayoutItem = item
  const active: boolean = id === p.active
  const hover: boolean = id === p.hover || id === p.branch?.exit.option || id === p.branch?.exit.destination
  const focused: boolean =
    active || hover || (!p.branch && (id === p.target || id === p.next || id === p.following))
  const marked: boolean = focused || selected
  const v: Vertex = vertices[id]!
  const color: string = p.dark ? DARK_RUST : RUST
  const text: string =
    id === START_MARK && !chip && !pin ? WHITE : marked ? color : ink(v.ink || INK, p.dark)
  const paper: string = p.dark ? NIGHT : PAPER
  const width: number = STROKE_MIN / p.cam.scale
  const round: number = CORNER_RADIUS / p.cam.scale
  const opacity: number = routed && !marked ? DIM_LABEL_ALPHA : 1
  ctx.globalAlpha = opacity
  if (leader) {
    ctx.strokeStyle = text
    ctx.lineWidth = width
    ctx.beginPath()
    ctx.moveTo(leader.from.x, leader.from.y)
    ctx.lineTo(leader.to.x, leader.to.y)
    ctx.stroke()
  }
  if (chip) {
    ctx.globalAlpha = 1
    ctx.fillStyle = item.kind === 'action' ? color : paper
    ctx.beginPath()
    ctx.roundRect(box.x, box.y, box.w, box.h, round)
    ctx.fill()
    ctx.globalAlpha = opacity
  }
  if (cover) {
    ctx.globalAlpha = 1
    ctx.fillStyle = paper
    ctx.fillRect(cover.x, cover.y, cover.w, cover.h)
    ctx.globalAlpha = opacity
  }
  if (pin) {
    ctx.fillStyle = marked || id === START_MARK ? color : p.dark ? LIGHT : INK
    ctx.beginPath()
    ctx.arc(pin.x + pin.w / 2, pin.y + pin.h / 2, pin.w / 2, 0, 2 * Math.PI)
    ctx.fill()
  }
  if (image) ctx.drawImage(featheredImage(artFiles.get(image)!), box.x, box.y, box.w, box.h)
  if (rule) movedInk(ctx, p, rule, [rule.stroke], marked)
  if (star) {
    movedInk(ctx, p, star, star.strokes, marked)
    if (star.status) {
      const status: Box = padBox(star.status.box, CHIP_STATUS_PAD / p.cam.scale)
      ctx.fillStyle = paper
      ctx.beginPath()
      ctx.roundRect(status.x, status.y, status.w, status.h, round)
      ctx.fill()
      rowText(ctx, star.status, text)
    }
  }
  for (const row of rows) rowText(ctx, row, item.kind === 'action' ? (p.dark ? NIGHT : WHITE) : text)
  if (focused && !p.mini && item.kind !== 'action') {
    const ring: Box = padBox(box, HOVER_PAD / p.cam.scale)
    ctx.lineWidth = (active ? FOCUS_WIDTH : HOVER_WIDTH) / p.cam.scale
    ctx.strokeStyle = color
    ctx.beginPath()
    ctx.roundRect(ring.x, ring.y, ring.w, ring.h, round)
    ctx.stroke()
  }
}

export function paint(ctx: CanvasRenderingContext2D, p: Paint): MapLayout {
  const { cam, dpr }: Paint = p
  const family: string = p.mini ? '' : mapTypeface(p.lang)
  const layout: MapLayout = layoutMap(ctx, { ...p, family, strokes, imageReady })
  const { clip, endpoints }: MapLayout = layout
  // 预览沿用原路线的排版，切换选项时只更新线条和标注的着色。
  const emphasized: ReadonlySet<number> = p.branch ? new Set(p.branch.route.arrows) : layout.emphasized
  const selected: Set<number> = new Set(p.branch?.route.nodes ?? [...p.route.nodes, ...endpoints])
  const routed: boolean = (p.branch?.route ?? p.route).nodes.some(
    (id: number): boolean => visible(id, p.tier) && (p.canSee?.(id) ?? true),
  )
  const scale: number = cam.scale * dpr
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height)
  ctx.setTransform(scale, 0, 0, scale, -clip.x * scale, -clip.y * scale)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.textBaseline = 'middle'
  if (!p.mini) art(ctx, p, clip)
  const path: number[] = []
  for (const id of layout.strokes) {
    const shape: Shape = strokes[id]!
    const owner: number | undefined = strokeOwner(id)
    if (shape.line && emphasized.has(id)) {
      path.push(id)
      continue
    }
    const marked: boolean =
      !shape.line && owner !== undefined && (selected.has(owner) || owner === p.active)
    const opacity: number = !marked && routed ? DIM_INK_ALPHA : 1
    for (let layer: number = 0; layer < shape.paths.length; layer++) {
      const hatch: boolean = shape.hatch === true && layer === 0
      ctx.globalAlpha = hatch ? opacity * HATCH_ALPHA : opacity
      drawPart(ctx, shape.paths[layer]!, p, marked && !hatch)
    }
  }
  ctx.globalAlpha = 1
  for (const id of path) {
    const highlighted: boolean = p.branch?.exit.arrows.includes(id) ?? false
    strokes[id]!.paths.forEach((part: Segment): void => drawPart(ctx, part, p, true, highlighted))
  }
  for (let i: number = layout.items.length - 1; i >= 0; i--) {
    const item: LayoutItem = layout.items[i]!
    drawItem(
      ctx,
      p,
      item,
      selected.has(item.id) || (p.mini === true && gates.has(item.id) && item.id === p.active),
      routed,
    )
  }
  ctx.globalAlpha = 1
  return layout
}
