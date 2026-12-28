import { readSection } from '../sections.ts'
import { INK_FILE } from '../domain/sections.ts'
import { artUrl } from '../media.ts'
import { vertices, area, center, caption, fromGroup, visible } from '../domain/navigation.ts'
import type { Route, Box, Vertex } from '../domain/navigation.ts'
import type { Camera } from '../state.ts'
import { ordered, chapter, asPair, START, BETWEEN, FINALE, chapterTier } from '../domain/catalog.ts'
import type { Language, Tier, Chapter } from '../domain/catalog.ts'
import { onTypefaceChange } from '../typography.ts'

type Segment = [number[], string, string, number, string, string]
interface Shape extends Box {
  paths: Segment[]
  node: number
  line: boolean
}
interface TextLines {
  rows: string[]
  font: string
  dy: number
  width: number
}
interface Artwork {
  src: string
  rect: Box
  crop: Box
  fade: boolean
}
export interface Paint {
  cam: Camera
  w: number
  h: number
  dpr: number
  lang: Language
  tier: Tier
  dark: boolean
  route: Route
  active: number
  hover: number
  mini?: boolean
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
const textLayouts: Map<string, TextLines> = new Map()
const gates: Set<number> = new Set(ordered.map((g: Chapter): number => fromGroup(g.key)))
gates.add(fromGroup('grey', 'prisoner'))
const INK: string = '#282323'
const RUST: string = '#92292a'
const LIGHT: string = '#efe9dc'
const PAPER: string = '#f3efe7'
const NIGHT: string = '#242326'
const PITCH: string = '#171619'
const DARK_RUST: string = '#f08a78'
const STROKE_MIN: number = 0.62
const CARD_PAD: number = 4
const HOVER_PAD: number = 6
const MIN_LABEL: number = 8
const MASK_BLEED: number = 1.06
const VIGNETTE_Y: number = -0.16
const VIGNETTE_INNER: number = 0.64
const VIGNETTE_EDGE: number = 0.99
const DETAIL_SCALE: number = 0.29
const SMALL_FONT: number = 11
const MAP_FONT_SAMPLE: Record<Language, string> = { zh: '再见公主', en: 'Slay the Princess' }
const PIN_RADIUS: number = 3.6
const MINI_RADIUS: number = 1.55
const CHIP_GAP: number = 3
const CHIP_HEIGHT: number = SMALL_FONT + CHIP_GAP
const LABEL_TIERS: number[] = [1, -1, 2, -2, 3, -3]
const START_MARK: number = fromGroup(START)
const RESTART_CAPTION: number = 128
const gateNames: Map<string, readonly [string, string]> = new Map([
  [START, ['起点', 'Start']],
  [BETWEEN, ['中点', 'Interlude']],
  [FINALE, ['终局', 'Finale']],
])
const labelBounds: Map<number, Box> = new Map()
const LABEL_GAP: number = 1.19
const WHITE: string = '#fffdf6'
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
const CAPTION_IMAGE: string = 'cabin-caption.webp'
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
export const clearText = (): void => textLayouts.clear()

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
  const list: string[] = [...ARTS.map((art: Artwork): string => art.src), CAPTION_IMAGE]
  list.forEach((file: string): void => {
    const img: HTMLImageElement = new Image()
    img.onload = request
    img.src = file === CAPTION_IMAGE ? './' + file : artUrl(file)
    artFiles.set(file, img)
  })
  mapRepaint = new WeakRef(request)
  mapFontsReady ??= Promise.allSettled(
    (Object.keys(MAP_FONT_SAMPLE) as Language[]).map(
      (lang: Language): Promise<FontFace[]> =>
        document.fonts.load(`bold ${SMALL_FONT}px ${mapTypeface(lang)}`, MAP_FONT_SAMPLE[lang]),
    ),
  ).then(redrawMapText)
}
export function hitNode(x: number, y: number, scale: number, tier: Tier): number {
  if (scale < DETAIL_SCALE) {
    for (const [id, b] of labelBounds) {
      if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h && visible(id, tier)) return id
    }
  }
  let result: number = -1
  let nearest: number = Infinity
  vertices.forEach((v: Vertex, i: number): void => {
    const rect: Box = v.box ?? v
    const pad: number = CARD_PAD / scale
    if (
      x < rect.x - pad ||
      x > rect.x + rect.w + pad ||
      y < rect.y - pad ||
      y > rect.y + rect.h + pad ||
      !visible(i, tier)
    )
      return
    if (scale < DETAIL_SCALE && !gates.has(i)) return
    const [cx, cy]: [number, number] = center(rect)
    const distance: number = Math.hypot(x - cx, y - cy)
    if (distance < nearest) {
      nearest = distance
      result = i
    }
  })
  return result
}
export const viewport = (cam: Camera, w: number, h: number): Box => ({
  x: cam.x - w / (2 * cam.scale),
  y: cam.y - h / (2 * cam.scale),
  w: w / cam.scale,
  h: h / cam.scale,
})
const intersects = (a: Box, b: Box, pad: number = 0): boolean =>
  a.x <= b.x + b.w + pad && a.x + a.w >= b.x - pad && a.y <= b.y + b.h + pad && a.y + a.h >= b.y - pad
export const inside = (cam: Camera): Camera => ({
  x: Math.max(0, Math.min(area.width, cam.x)),
  y: Math.max(0, Math.min(area.height, cam.y)),
  scale: cam.scale,
})
function layout(ctx: CanvasRenderingContext2D, id: number, lang: Language, family: string): TextLines {
  const key: string = lang + id
  const cached: TextLines | undefined = textLayouts.get(key)
  if (cached) return cached
  const v: Vertex = vertices[id]!
  const isEn: boolean = lang === 'en'
  const text: string = caption(v.n, lang)
  const prominent: boolean = gates.has(id) || v.n === RESTART_CAPTION
  const maxWidth: number = v.box ? Math.max(v.w, v.box.w * 0.83) : v.w * 1.08
  const maxHeight: number = v.box ? Math.max(v.h, v.box.h * 0.78) : v.h * 1.07
  const base: number = prominent ? Math.min(v.size * 1.06, maxHeight) : v.size
  const fontAt = (size: number): string => (prominent ? 'bold ' : '') + size + 'px ' + family
  ctx.font = fontAt(base)
  let rows: string[] = text.split('\n')
  if (isEn && v.box && text.length < 110) {
    const words: string[] = text.trim().split(/\s+/)
    rows = []
    let row: string = ''
    words.forEach((word: string): void => {
      const value: string = row ? row + ' ' + word : word
      if (row && ctx.measureText(value).width > maxWidth) {
        rows.push(row)
        row = word
      } else row = value
    })
    rows.push(row)
  }
  const longest: number = Math.max(1, ...rows.map((row: string): number => ctx.measureText(row).width))
  const size: number = Math.min(base, (base * maxWidth) / longest, maxHeight / (LABEL_GAP * rows.length))
  const info: TextLines = { rows, font: fontAt(size), dy: size * LABEL_GAP, width: (longest * size) / base }
  textLayouts.set(key, info)
  return info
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

function drawPart(ctx: CanvasRenderingContext2D, part: Segment, p: Paint, onPath: boolean): void {
  const [matrix, d, stroke, weight, color, dash]: Segment = part
  let path: Path2D | undefined = glyphs.get(part)
  if (!path) {
    path = new Path2D(d)
    glyphs.set(part, path)
  }
  ctx.save()
  ctx.translate(matrix[0]!, matrix[1]!)
  if (matrix.length > 2) {
    const cx: number = matrix[3]!
    const cy: number = matrix[4]!
    ctx.translate(cx, cy)
    ctx.rotate((matrix[2]! * Math.PI) / 180)
    ctx.translate(-cx, -cy)
  }
  if (color !== 'none') {
    ctx.fillStyle = fill(color, p.dark)
    ctx.fill(path)
  }
  if (stroke !== 'none') {
    ctx.strokeStyle = onPath ? (p.dark ? DARK_RUST : RUST) : ink(stroke, p.dark)
    ctx.lineWidth = Math.max(weight, STROKE_MIN / p.cam.scale) * (onPath ? 1.68 : 1)
    if (dash) {
      if (!dashes.has(dash)) dashes.set(dash, dash.split(' ').map(Number))
      ctx.setLineDash(dashes.get(dash)!)
    }
    ctx.stroke(path)
  }
  ctx.restore()
}
function gateTitle(id: number, lang: Language): string {
  const v: Vertex = vertices[id]!
  if (v.key === 'grey') return caption(v.n, lang).replace(/\n/g, ' ')
  return asPair(gateNames.get(v.key) ?? chapter(v.key).title, lang)
}
// 缩小时将章名移到空位，保持标注与点击区域一致。
function overviewLabels(
  ctx: CanvasRenderingContext2D,
  p: Paint,
  clip: Box,
  selected: Set<number>,
  family: string,
): void {
  const scale: number = p.cam.scale
  const pad: number = CHIP_GAP / scale
  const line: number = CHIP_HEIGHT / scale
  const radius: number = PIN_RADIUS / scale
  const activeInk: string = p.dark ? DARK_RUST : RUST
  const normalInk: string = p.dark ? LIGHT : INK
  const bg: string = p.dark ? NIGHT : PAPER
  const list: number[] = [...gates].filter(
    (id: number): boolean => visible(id, p.tier) && intersects(clip, vertices[id]!),
  )
  const priority = (id: number): number =>
    id === p.active ? -2 : selected.has(id) ? -1 : chapterTier(vertices[id]!.key)
  list.sort((a: number, b: number): number => priority(a) - priority(b))
  const occupied: Box[] = list.map((id: number): Box => {
    const [x, y]: [number, number] = center(vertices[id]!.box ?? vertices[id]!)
    return { x: x - radius, y: y - radius, w: radius * 2, h: radius * 2 }
  })
  labelBounds.clear()
  ctx.font = `bold ${SMALL_FONT / scale}px ${family}`
  ctx.lineJoin = 'round'
  for (const id of list) {
    const [x, y]: [number, number] = center(vertices[id]!.box ?? vertices[id]!)
    const label: string = gateTitle(id, p.lang)
    const w: number = ctx.measureText(label).width
    const width: number = w + pad * 2
    let slot: Box | undefined
    for (const row of LABEL_TIERS) {
      const top: number = y + line * row - line / 2
      if (top < clip.y || top + line > clip.y + clip.h) continue
      for (const shift of [0, -w / 2, w / 2]) {
        const left: number = Math.min(clip.x + clip.w - width, Math.max(clip.x, x - width / 2 + shift))
        const box: Box = { x: left, y: top, w: width, h: line }
        if (occupied.every((b: Box): boolean => !intersects(b, box))) {
          slot = box
          break
        }
      }
      if (slot) break
    }
    if (!slot) continue
    occupied.push(slot)
    labelBounds.set(id, slot)
    const [cx, cy]: [number, number] = center(slot)
    const active: boolean = selected.has(id) || id === START_MARK || id === p.hover
    const color: string = active ? activeInk : normalInk
    ctx.globalAlpha = selected.size > 0 && !active ? 0.55 : 1
    if (Math.abs(cy - y) > line + pad || Math.abs(cx - x) > pad) {
      ctx.strokeStyle = color
      ctx.lineWidth = STROKE_MIN / scale
      ctx.beginPath()
      ctx.moveTo(x, y)
      ctx.lineTo(cx, cy)
      ctx.stroke()
    }
    ctx.lineWidth = CARD_PAD / scale
    ctx.strokeStyle = bg
    ctx.fillStyle = color
    ctx.strokeText(label, cx, cy)
    ctx.fillText(label, cx, cy)
  }
}
export function paint(ctx: CanvasRenderingContext2D, p: Paint): void {
  const { cam, w, h, dpr, dark }: Paint = p
  if (!cam.scale) return
  const clip: Box = viewport(cam, w, h)
  const inkOn: string = dark ? DARK_RUST : RUST
  const bg: string = dark ? NIGHT : PAPER
  const selected: Set<number> = new Set(p.route.nodes)
  const arrows: Set<number> = new Set(p.route.arrows)
  const filter: boolean = selected.size > 0
  const scale: number = cam.scale * dpr
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height)
  ctx.setTransform(scale, 0, 0, scale, -clip.x * scale, -clip.y * scale)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  if (!p.mini) art(ctx, p, clip)
  const small: boolean = cam.scale < DETAIL_SCALE
  const family: string = p.mini ? '' : mapTypeface(p.lang)
  strokes.forEach((shape: Shape, i: number): void => {
    if (!intersects(clip, shape, 30) || (shape.node >= 0 && !visible(shape.node, p.tier))) return
    const active: boolean = shape.line ? arrows.has(i) : selected.has(shape.node) && shape.node >= 0
    ctx.globalAlpha = active ? 1 : filter ? 0.21 : small ? 0.46 : 1
    shape.paths.forEach((part: Segment): void => drawPart(ctx, part, p, active))
  })
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  vertices.forEach((v: Vertex, id: number): void => {
    const b: Box = v.box ?? v
    if (!intersects(clip, b, 24) || !visible(id, p.tier)) return
    const [cx, cy]: [number, number] = center(b)
    const selectedHere: boolean = selected.has(id)
    const hover: boolean = id === p.hover
    const active: boolean = p.active === id
    const isGate: boolean = gates.has(id)
    ctx.globalAlpha = filter && !selectedHere && !hover ? (isGate ? 0.55 : 0.29) : 1
    if (p.mini || (small && isGate)) {
      if (isGate) {
        const r: number = (p.mini ? MINI_RADIUS : PIN_RADIUS) / cam.scale
        ctx.fillStyle = selectedHere || id === START_MARK ? inkOn : dark ? LIGHT : INK
        ctx.beginPath()
        ctx.arc(cx, cy, r, 0, 2 * Math.PI)
        ctx.fill()
      }
      if (p.mini) return
    }
    if (small) return
    if (v.image) {
      const img: HTMLImageElement | undefined = artFiles.get(CAPTION_IMAGE)
      if (img?.naturalWidth) ctx.drawImage(img, b.x, b.y, b.w, b.h)
    }
    if (v.size * cam.scale < MIN_LABEL && !active && !hover && !selectedHere && (!v.box || small)) return
    if (!v.image) {
      const box: TextLines = layout(ctx, id, p.lang, family)
      ctx.font = box.font
      if (v.cover) {
        ctx.fillStyle = bg
        ctx.fillRect(cx - box.width / 2 - CARD_PAD, cy - v.h / 2, box.width + CARD_PAD * 2, v.h)
      }
      ctx.fillStyle = id === START_MARK ? WHITE : selectedHere || hover ? inkOn : ink(v.ink, dark)
      box.rows.forEach((row: string, line: number): void => {
        ctx.fillText(row, cx, cy + box.dy * (line - (box.rows.length - 1) / 2) + box.dy * 0.04)
      })
    }
    if (active || hover) {
      const pad: number = HOVER_PAD / cam.scale
      ctx.lineWidth = (active ? 2 : 1.4) / cam.scale
      ctx.strokeStyle = inkOn
      ctx.beginPath()
      ctx.roundRect(b.x - pad, b.y - pad, b.w + 2 * pad, b.h + 2 * pad, pad * 1.4)
      ctx.stroke()
    }
  })
  if (small && !p.mini) overviewLabels(ctx, p, clip, selected, family)
  ctx.globalAlpha = 1
}
