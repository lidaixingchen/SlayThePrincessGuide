import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import chart from '../src/data/chart.json' with { type: 'json' }
import captions from '../src/data/captions.json' with { type: 'json' }
import strokes from '../src/data/strokes.json' with { type: 'json' }
import {
  positionArrow,
  positionBinding,
  positionIndex,
  positionStar,
  stablePosition,
  strokeElement,
  strokeOwner,
} from '../src/domain/map-positions.ts'
import { localizeDrawing, validateDrawing } from '../tools/map-positions.mjs'

const read = async (file) => JSON.parse(await readFile(new URL(file, import.meta.url), 'utf8'))
const scene = await read('../public/guide.excalidraw')
const elements = new Map(scene.elements.map((element) => [element.id, element]))
const compact = (label) => label.replace(/\s/gu, '')

test('地图点位各有稳定标识，图稿文字与插画对应正确', () => {
  const ids = chart.vertices.map((_, index) => stablePosition(index))
  assert.equal(
    ids.length,
    scene.elements.filter((el) => el.type === 'text' && !el.isDeleted).length +
      chart.vertices.filter((v) => v.image).length,
  )
  assert.equal(new Set(ids).size, ids.length)
  assert.equal(stablePosition(-1), undefined)
  assert.equal(stablePosition(chart.vertices.length), undefined)
  assert.equal(positionIndex(''), undefined)
  const texts = new Set()
  for (const [index, point] of chart.vertices.entries()) {
    const id = ids[index]
    assert.equal(positionIndex(id), index)
    const binding = positionBinding(index)
    assert.equal(binding.key, point.key)
    const element = elements.get(binding.elementId)
    if (point.image) {
      assert.equal(element.type, 'image')
      assert.equal(point.image, element.customData.image)
    } else {
      assert.equal(element.type, 'text')
      assert.equal(element.customData.localization.sourceIndex, point.n)
      assert.equal(compact(element.text), compact(captions[point.n][0]))
      texts.add(element.id)
    }
  }
  assert.deepEqual(
    texts,
    new Set(scene.elements.filter((element) => element.type === 'text').map(({ id }) => id)),
  )
})

test('同起止点的两个选项各自拥有箭头，交付说明保留独立图稿连接', () => {
  for (const [index, id, stroke, from, to] of [
    [213, 'Vn6guaiIQ8gJrtGU_jMGG', 248, 765, 468],
    [469, '3mTYHjuBAhHJctADenSpk', 546, 765, 468],
    [471, 'WgTe1Iot8bqYg1_YjuQBV', 548, 470, 472],
    [281, 'z5oCttt2NNu2_QTXo5_Pt', 327, 271, 285],
    [positionIndex('den-turn-and-leave'), 'den-collapse-armed', 1441, 271, 285],
  ]) {
    const arrow = positionArrow(index)
    assert.equal(arrow.elementId, id)
    assert.equal(arrow.stroke, stroke)
    assert.deepEqual(arrow.edges, [{ from, to }])
    assert.equal(strokeOwner(stroke), index)
    const label = elements.get(stablePosition(index))
    assert.equal(label.containerId ?? label.customData.mapArrow, id)
  }
  assert.deepEqual(positionArrow(560), { elementId: 'riZEg48YWacPjzHzPjT-1', stroke: 667, edges: [] })
})

test('图表和双语图稿中每个文字图元都有独立的区域', async () => {
  const english = structuredClone(scene)
  await localizeDrawing(english)
  const textBoxes = (drawing) =>
    drawing.elements
      .filter((element) => element.type === 'text' && !element.isDeleted)
      .map(({ x, y, width, height, id }) => ({ x, y, w: width, h: height, id }))
  const sources = {
    chart: chart.vertices.filter((point) => !point.image),
    zh: textBoxes(scene),
    en: textBoxes(english),
  }
  const collisions = []
  for (const [edition, boxes] of Object.entries(sources)) {
    boxes.sort((a, b) => a.x - b.x)
    for (const [i, a] of boxes.entries()) {
      for (let j = i + 1; j < boxes.length && boxes[j].x < a.x + a.w; j++) {
        const b = boxes[j]
        if (a.y < b.y + b.h && b.y < a.y + a.h) collisions.push([edition, a.id, b.id])
      }
    }
  }
  assert.deepEqual(collisions, [])
})

test('地图选项文字框贴近各自的路线箭头', () => {
  const maxGapInFontSizes = 8
  const distant = chart.vertices.flatMap((point, index) => {
    const arrow = positionArrow(index)
    if (!arrow?.edges.length) return []
    const { x, y, w, h } = strokes[arrow.stroke]
    const gap = Math.hypot(
      Math.max(0, x - point.x - point.w, point.x - x - w),
      Math.max(0, y - point.y - point.h, point.y - y - h),
    )
    return gap > point.size * maxGapInFontSizes ? [point.id] : []
  })
  assert.deepEqual(distant, [])
})

test('打乱图稿元素顺序后，英文仍按稳定标识生成，并保留图例首行的分隔间距', async () => {
  const shuffled = structuredClone(scene)
  shuffled.elements.reverse()
  validateDrawing(shuffled)
  await localizeDrawing(shuffled)
  const english = new Map(shuffled.elements.map((element) => [element.id, element]))
  for (const [index, separatorId] of [
    [915, 'lJRRpsJzs-erfhgTKmn5G'],
    [916, 'nVRwL7cWIf8QBWm0eAMH3'],
  ]) {
    const binding = positionBinding(index)
    const label = english.get(binding.elementId)
    const separator = english.get(separatorId)
    assert.equal(label.x, elements.get(binding.elementId).x)
    assert.equal(compact(label.text), compact(captions[binding.caption][1]))
    assert.equal(label.text.split('\n')[1], '')
    assert.ok(separator.y > label.y + label.fontSize * label.lineHeight)
    assert.ok(separator.y < label.y + 2 * label.fontSize * label.lineHeight)
  }
  assert.equal(english.get(stablePosition(213)).text, 'Talk/Explore')
  assert.equal(english.get(stablePosition(469)).text, 'Wait')
  const achievement = english.get(stablePosition(558))
  assert.equal(achievement.fontSize, elements.get(achievement.id).fontSize)
  assert.equal(achievement.text.split('\n').length, 3)
})

test('图例和公主与龙的每颗星均由同一所有者的四笔组成', () => {
  for (const [owner, first] of [
    [558, 661],
    [683, 835],
    [765, 1026],
    [917, 1234],
  ]) {
    const parts = positionStar(owner)
    assert.deepEqual(parts, [first, first + 1, first + 2, first + 3])
    for (const part of parts) {
      assert.equal(strokeOwner(part), owner)
      assert.equal(strokes[part].line, false)
    }
  }
  assert.equal(chart.vertices.filter((_, index) => positionStar(index).length === 4).length, 86)
})

test('图稿整体平移保留网页中所有点位、绘图笔画和相对距离', () => {
  const shifted = {
    ...scene,
    elements: scene.elements.map((e) => ({ ...e, x: e.x + chart.width, y: e.y - chart.height })),
  }
  const summary = validateDrawing(shifted)
  assert.equal(summary.alignedPositions, chart.vertices.length)
  assert.equal(summary.alignedStrokes, strokes.length)
  assert.deepEqual(summary, validateDrawing(scene))
})

test('同一标识的文字、选项、插画和笔画独立移动或等中心缩放时指出图元', () => {
  const simple = chart.vertices.find((p) => !p.image && elements.get(p.id).text === '否')
  const option = chart.vertices.find((_, i) => positionArrow(i)?.edges.length)
  const image = chart.vertices.find((p) => p.image)
  const star = chart.vertices.flatMap((_, index) => positionStar(index))[0]
  for (const id of [simple.id, option.id, image.id, strokeElement(star)]) {
    const entry = elements.get(id)
    for (const change of [
      { x: entry.x + entry.width },
      { y: entry.y - entry.height },
      { x: entry.x - entry.width / 2, width: entry.width * 2 },
    ]) {
      const moved = {
        ...scene,
        elements: scene.elements.map((e) => (e === entry ? { ...e, ...change } : e)),
      }
      assert.throws(
        () => validateDrawing(moved),
        (error) => error.message.includes(id),
        id,
      )
    }
  }
})

test('图稿中同一稳定标识只绑定一个有效元素', () => {
  const element = elements.get(stablePosition(0))
  assert.throws(() => validateDrawing({ ...scene, elements: [element, ...scene.elements] }), /标识重复/)
  validateDrawing({ ...scene, elements: [{ ...element, isDeleted: true }, ...scene.elements] })
})

test('新增的插画、文字和各类笔画都要绑定网页图元', () => {
  const active = scene.elements.filter((element) => !element.isDeleted)
  const byType = Map.groupBy(active, (element) => element.type)
  for (const [type, [element]] of byType) {
    const copy = { ...element, id: 'new-' + type }
    assert.throws(
      () => validateDrawing({ ...scene, elements: [...active, copy] }),
      (error) => error.message.includes(copy.id),
      type,
    )
  }
})

test('图稿实线方向和绑定端点逐一对应可走的箭头', () => {
  const summary = validateDrawing(scene)
  assert.equal(summary.routeArrows, chart.edges.filter(([, , ink]) => ink >= 0).length)
  assert.equal(summary.routeArrows + summary.connectors, chart.edges.length)
  assert.equal(summary.boundEnds, summary.routeArrows * 2 - summary.openEnds)
  const arrowId = positionArrow(259).elementId
  const arrow = elements.get(arrowId)
  const fixture = (change) => ({
    ...scene,
    elements: scene.elements.map((e) => (e.id === arrowId ? { ...arrow, ...change } : e)),
  })
  assert.throws(() => validateDrawing(fixture({ startArrowhead: 'arrow', endArrowhead: null })), /箭头方向/)
  assert.throws(() => validateDrawing(fixture({ startBinding: arrow.endBinding })), /箭头起点/)
  assert.throws(() => validateDrawing(fixture({ endBinding: arrow.startBinding })), /箭头终点/)
  assert.throws(() => validateDrawing(fixture({ isDeleted: true })), /绑定无效|箭头方向/)
  assert.throws(() => validateDrawing(fixture({ x: arrow.x + chart.width })), /端点偏离/)
  assert.equal(summary.alignedEnds, summary.boundEnds)
})

test('未吸附的箭头按旋转后的端点检查最近的图框', () => {
  const summary = validateDrawing(scene)
  assert.equal(summary.nearestEnds, summary.openEnds)
  const arrow = elements.get(positionArrow(96).elementId)
  assert.equal(arrow.endBinding, null)
  const point = elements.get(positionBinding(256).elementId)
  const moved = { ...arrow, angle: 0, x: point.x, y: point.y }
  assert.throws(
    () => validateDrawing({ ...scene, elements: scene.elements.map((e) => (e === arrow ? moved : e)) }),
    /自由端点/,
  )
})

test('原图箭头均有路线、交付说明或遮线归属，新增箭头需要登记', () => {
  const summary = validateDrawing(scene)
  const arrows = scene.elements.filter((el) => el.type === 'arrow' && !el.isDeleted)
  assert.equal(summary.routeArrows + summary.noteArrows + summary.masks, arrows.length)
  const loose = { ...arrows[0], id: 'new-connector' }
  assert.throws(() => validateDrawing({ ...scene, elements: [...scene.elements, loose] }), /箭头缺少归属/)
})

test('最终小屋采用画廊室内图，图注和插画各占独立区域', async () => {
  const image = chart.vertices.find((v) => v.image === 'full/zfinale_5.jpg')
  assert.ok(image)
  const art = elements.get(image.id)
  const preview = await readFile(new URL('../web-art/full/zfinale_5.webp', import.meta.url))
  assert.equal(scene.files[art.fileId].dataURL, 'data:image/webp;base64,' + preview.toString('base64'))
  const label = chart.vertices.find(
    (v) => v.id !== image.id && elements.get(v.id).groupIds.includes(art.groupIds[0]),
  )
  assert.match(captions[label.n][0], /进入最终小屋/)
  assert.match(captions[label.n][1], /final cabin/i)
  assert.ok(image.y + image.h < label.box.y)
  assert.ok(art.y + art.height < elements.get(label.id).y)
  const current = chart.vertices.indexOf(image)
  const caption = chart.vertices.indexOf(label)
  assert.ok(chart.edges.some(([from, to]) => from === caption && to === current))
  assert.deepEqual(
    chart.edges.filter(([from]) => from === caption).map(([, to]) => to),
    [current],
  )
})
