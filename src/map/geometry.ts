import type { Box } from '../domain/navigation.ts'
import type { Camera } from '../state.ts'

export interface Point {
  x: number
  y: number
}

export type Segment = [number[], string, string, number, string, string]
export interface Shape extends Box {
  paths: Segment[]
  line: boolean
  hatch?: boolean
}

export const viewport = (cam: Camera, w: number, h: number): Box => ({
  x: cam.x - w / (2 * cam.scale),
  y: cam.y - h / (2 * cam.scale),
  w: w / cam.scale,
  h: h / cam.scale,
})

export const intersects = (a: Box, b: Box, pad: number = 0): boolean =>
  a.x <= b.x + b.w + pad && a.x + a.w >= b.x - pad && a.y <= b.y + b.h + pad && a.y + a.h >= b.y - pad

export const contains = ({ x, y, w, h }: Box, point: Point, pad: number = 0): boolean =>
  point.x >= x - pad && point.x <= x + w + pad && point.y >= y - pad && point.y <= y + h + pad

export const encloses = (a: Box, b: Box): boolean =>
  contains(a, b) && contains(a, { x: b.x + b.w, y: b.y + b.h })

export function cover(a: Box, b: Box): Box {
  const x: number = Math.min(a.x, b.x)
  const y: number = Math.min(a.y, b.y)
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y }
}

export const padBox = (b: Box, pad: number): Box => ({
  x: b.x - pad,
  y: b.y - pad,
  w: b.w + 2 * pad,
  h: b.h + 2 * pad,
})

export const clamp = (value: number, min: number, max: number): number =>
  Math.max(min, Math.min(max, value))

export const nearestPoint = (b: Box, p: Point): Point => ({
  x: clamp(p.x, b.x, b.x + b.w),
  y: clamp(p.y, b.y, b.y + b.h),
})

const STEPS_PER_CURVE: number = 12
const samples: WeakMap<Shape, readonly Point[]> = new WeakMap()

function at(t: number, a: number, b: number, c: number, d: number): number {
  const rest: number = 1 - t
  return a * rest ** 3 + 3 * b * rest ** 2 * t + 3 * c * rest * t ** 2 + d * t ** 3
}

// 箭杆首笔由图稿导出的 M、C 指令组成。用该笔取样，避开双描边及箭头尖端。
export function shaft(shape: Shape): readonly Point[] {
  const cached: readonly Point[] | undefined = samples.get(shape)
  if (cached) return cached
  const [matrix, path]: Segment = shape.paths[0]!
  const [start, ...curves]: string[] = path.split('M')[1]!.split('C')
  const [x, y]: number[] = start!.trim().split(/\s+/u).map(Number)
  let left: number = x!
  let top: number = y!
  const [ox, oy, degrees = 0, cx = 0, cy = 0]: number[] = matrix
  const angle: number = (degrees * Math.PI) / 180
  const sin: number = Math.sin(angle)
  const cos: number = Math.cos(angle)
  const point = (px: number, py: number): Point => ({
    x: ox! + cx + (px - cx) * cos - (py - cy) * sin,
    y: oy! + cy + (px - cx) * sin + (py - cy) * cos,
  })
  const points: Point[] = [point(left, top)]
  for (const curve of curves) {
    const [a, b, c, d, endX, endY]: number[] = curve
      .trim()
      .split(/[\s,]+/u)
      .map(Number)
    for (let step: number = 1; step <= STEPS_PER_CURVE; step++) {
      const t: number = step / STEPS_PER_CURVE
      points.push(point(at(t, left, a!, c!, endX!), at(t, top, b!, d!, endY!)))
    }
    left = endX!
    top = endY!
  }
  samples.set(shape, points)
  return points
}

function crosses(a: Point, b: Point, box: Box): boolean {
  const dx: number = b.x - a.x
  const dy: number = b.y - a.y
  const x: [number, number] = dx ? [(box.x - a.x) / dx, (box.x + box.w - a.x) / dx] : [-Infinity, Infinity]
  const y: [number, number] = dy ? [(box.y - a.y) / dy, (box.y + box.h - a.y) / dy] : [-Infinity, Infinity]
  if ((!dx && (a.x < box.x || a.x > box.x + box.w)) || (!dy && (a.y < box.y || a.y > box.y + box.h)))
    return false
  return Math.max(0, Math.min(...x), Math.min(...y)) <= Math.min(1, Math.max(...x), Math.max(...y))
}

export function crossesShaft(line: Shape, box: Box): boolean {
  if (!intersects(line, box)) return false
  const points: readonly Point[] = shaft(line)
  for (let i: number = 1; i < points.length; i++) {
    if (crosses(points[i - 1]!, points[i]!, box)) return true
  }
  return false
}
