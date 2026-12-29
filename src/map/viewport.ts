import type { Box } from '../domain/navigation.ts'
import type { Camera } from '../state.ts'
import { clamp, padBox } from './geometry.ts'
import type { Point } from './geometry.ts'

export function availableViewport(board: Box, overlays: readonly Box[], gap: number): Box {
  const left: number = board.x + gap
  const right: number = board.x + board.w - gap
  const top: number = board.y + gap
  const bottom: number = board.y + board.h - gap
  const obstacles: Box[] = overlays.map((box: Box): Box => padBox(box, gap))
  obstacles.sort((a: Box, b: Box): number => a.y - b.y)
  const bounds: number[] = [left, right]
  for (const box of obstacles) {
    bounds.push(clamp(box.x, left, right), clamp(box.x + box.w, left, right))
  }
  bounds.sort((a: number, b: number): number => a - b)
  let best: Box = { x: left, y: top, w: 0, h: 0 }
  function consider(x: number, y: number, w: number, h: number): void {
    if (w * h > best.w * best.h) best = { x, y, w, h }
  }
  for (let i: number = 0; i < bounds.length - 1; i++) {
    const x: number = bounds[i]!
    for (let j: number = i + 1; j < bounds.length; j++) {
      const end: number = bounds[j]!
      if (end === x) continue
      let y: number = top
      for (const box of obstacles) {
        if (box.x >= end || box.x + box.w <= x || box.y + box.h <= y) continue
        consider(x, y, end - x, Math.min(bottom, box.y) - y)
        y = Math.min(bottom, box.y + box.h)
      }
      consider(x, y, end - x, bottom - y)
    }
  }
  return best
}

export function boxCenter(box: Box): Point {
  return { x: box.x + box.w / 2, y: box.y + box.h / 2 }
}

export function mapPoint(camera: Camera, board: Box, point: Point): Point {
  const middle: Point = boxCenter(board)
  return {
    x: camera.x + (point.x - middle.x) / camera.scale,
    y: camera.y + (point.y - middle.y) / camera.scale,
  }
}

export function panCamera(before: Camera, board: Box, at: Point, to: Point, scale: number): Camera {
  const anchor: Point = mapPoint(before, board, at)
  const middle: Point = boxCenter(board)
  return {
    x: anchor.x - (to.x - middle.x) / scale,
    y: anchor.y - (to.y - middle.y) / scale,
    scale,
  }
}

export function fitCamera(target: Box, board: Box, available: Box, padding: number, limit: number): Camera {
  const scale: number = Math.min(
    limit,
    (available.w / target.w) * padding,
    (available.h / target.h) * padding,
  )
  const anchor: Point = boxCenter(target)
  return panCamera({ ...anchor, scale }, board, boxCenter(board), boxCenter(available), scale)
}

export function revealCamera(camera: Camera, target: Box, board: Box, available: Box): Camera {
  const start: Point = mapPoint(camera, board, { x: available.x, y: available.y })
  const end: Point = mapPoint(camera, board, { x: available.x + available.w, y: available.y + available.h })
  return {
    ...camera,
    x: camera.x + clamp(0, target.x + target.w - end.x, target.x - start.x),
    y: camera.y + clamp(0, target.y + target.h - end.y, target.y - start.y),
  }
}
