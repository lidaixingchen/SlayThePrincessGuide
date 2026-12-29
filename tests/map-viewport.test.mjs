import assert from 'node:assert/strict'
import test from 'node:test'
import { availableViewport, fitCamera, mapPoint, panCamera, revealCamera } from '../src/map/viewport.ts'
import { routeOverviewStops } from '../src/map/overview.ts'
import { locateMapGoal, mapRoute } from '../src/domain/navigation.ts'
import { detailSteps } from '../src/domain/catalog.ts'

test('地图测量工具与桌面详情的实际边界', () => {
  const board = { x: 0, y: 0, w: 1200, h: 720 }
  const viewport = availableViewport(
    board,
    [
      { x: 16, y: 12, w: 510, h: 75 },
      { x: 833, y: 16, w: 351, h: 690 },
      { x: 580, y: 662, w: 235, h: 40 },
    ],
    10,
  )
  assert.deepEqual(viewport, { x: 10, y: 97, w: 813, h: 555 })
})

test('移动详情与两排工具之间有可定位的区域', () => {
  const board = { x: 0, y: 0, w: 390, h: 720 }
  const viewport = availableViewport(
    board,
    [
      { x: 8, y: 8, w: 374, h: 110 },
      { x: 0, y: 409, w: 390, h: 311 },
      { x: 130, y: 361, w: 252, h: 40 },
    ],
    8,
  )
  assert.deepEqual(viewport, { x: 8, y: 126, w: 374, h: 227 })
})

test('定位与总览在可用区域而非画布中居中', () => {
  const board = { x: 0, y: 0, w: 390, h: 720 }
  const viewport = { x: 8, y: 126, w: 374, h: 227 }
  const target = { x: 1000, y: 2000, w: 410, h: 100 }
  const camera = fitCamera(target, board, viewport, 0.8, 0.7)
  assert.equal(camera.scale, 0.7)
  assert.deepEqual(mapPoint(camera, board, { x: 195, y: 239.5 }), { x: 1205, y: 2050 })
  assert.deepEqual(revealCamera(camera, target, board, viewport), camera)
  const covered = { ...camera, y: 1990 }
  assert.deepEqual(revealCamera(covered, target, board, viewport), { ...camera, y: 2110 })
})

test('缩放和平移后手势对应同一个地图位置', () => {
  const board = { x: 0, y: 0, w: 390, h: 720 }
  const before = { x: 1000, y: 1700, scale: 0.5 }
  const start = { x: 140, y: 500 }
  const end = { x: 190, y: 460 }
  const after = panCamera(before, board, start, end, 1.25)
  assert.deepEqual(mapPoint(after, board, end), mapPoint(before, board, start))
})

test('从路线总览捏合时，收起站点列表不改变手势中心对应的地图坐标', () => {
  const board = { x: 0, y: 0, w: 390, h: 720 }
  const list = { x: 8, y: 72, w: 300, h: 176 }
  const toolbar = { x: 130, y: 655, w: 252, h: 40 }
  const open = availableViewport(board, [list, toolbar], 8)
  const closed = availableViewport(board, [toolbar], 8)
  const route = { x: 1000, y: 2000, w: 1200, h: 1000 }
  const before = fitCamera(route, board, open, 0.8, 0.7)
  const start = { x: 155, y: 325 }
  const end = { x: 202, y: 365 }
  const after = panCamera(before, board, start, end, before.scale * 1.6)
  assert.ok(closed.h > open.h)
  assert.deepEqual(mapPoint(after, board, end), mapPoint(before, board, start))
})

test('路线总览按经过顺序列出分岔、存档与攻略步骤', () => {
  const key = 'thorn'
  const origin = 'witch'
  const goal = 'thorn_15'
  const route = mapRoute(key, origin, locateMapGoal(key, origin, goal), goal)
  const steps = detailSteps(key, origin, goal)
  const result = routeOverviewStops(route, {
    level: 4,
    mode: 'full',
    steps,
    following: 1,
    complete: [0],
  })
  const at = result.find((stop) => stop.point === 256)
  assert.ok(at.branch)
  assert.ok(at.saveBefore)
  assert.equal(at.branch.index, at.index)
  assert.ok(result.some((stop) => stop.steps.some((item) => item.step.id === 'thorn-answer-witch')))
  assert.ok(result.every((stop, index) => !index || result[index - 1].index < stop.index))
})

test('受限阅读总览只列正在跟随及已完成步骤并遵循点位可见范围', () => {
  const key = 'thorn'
  const origin = 'witch'
  const goal = 'thorn_15'
  const route = mapRoute(key, origin, locateMapGoal(key, origin, goal), goal)
  const steps = detailSteps(key, origin, goal)
  const result = routeOverviewStops(route, {
    level: 4,
    mode: 'first',
    steps,
    following: 1,
    complete: [0],
  })
  assert.ok(result.length > 0)
  assert.ok(result.every((stop) => stop.steps.length > 0 && !stop.saveBefore))
  assert.ok(result.flatMap((stop) => stop.steps).every((item) => item.index <= 1))
  const hidden = routeOverviewStops(route, {
    level: 4,
    mode: 'collect',
    steps,
    following: 1,
    complete: [0],
    allowed: () => false,
  })
  assert.deepEqual(hidden, [])
})
