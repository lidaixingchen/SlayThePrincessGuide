import sharp from 'sharp'
import chart from '../src/data/chart.json' with { type: 'json' }
import captions from '../src/data/captions.json' with { type: 'json' }
import strokes from '../src/data/strokes.json' with { type: 'json' }
import {
  drawingMasks,
  positionArrow,
  positionBinding,
  positionRule,
  positionStar,
  positionStrokes,
  strokeElement,
  strokeOwner,
} from '../src/domain/map-positions.ts'

const normalize = (text) => text.replace(/\s/gu, '')

function rotate(x, y, angle) {
  const cos = Math.cos(angle),
    sin = Math.sin(angle)
  return [x * cos - y * sin, x * sin + y * cos]
}

function arrowEnd(arrow, point) {
  const cx = arrow.width / 2,
    cy = arrow.height / 2
  const [x, y] = rotate(point[0] - cx, point[1] - cy, arrow.angle)
  return [arrow.x + cx + x, arrow.y + cy + y]
}

function boxGap([x, y], box) {
  const halfWidth = box.width / 2,
    halfHeight = box.height / 2
  const [dx, dy] = rotate(x - box.x - halfWidth, y - box.y - halfHeight, -box.angle)
  return Math.hypot(Math.max(0, Math.abs(dx) - halfWidth), Math.max(0, Math.abs(dy) - halfHeight))
}

function validateRouteArrows(elements) {
  // 图上有些说明夹在两个动作之间，端点仍吸附在相邻动作的外框。
  const nodes = chart.vertices.map((_, point) => elements.get(positionBinding(point).elementId))
  const anchors = nodes.map((_, i) => new Set([i]))
  let connectors = 0
  for (const [from, to, stroke] of chart.edges) {
    if (stroke >= 0) continue
    anchors[from].add(to)
    anchors[to].add(from)
    connectors++
  }
  function belongs(binding, point) {
    const id = binding.elementId
    const endpoint = elements.get(id)
    if (!endpoint) return false
    return [...anchors[point]].some((i) => {
      const element = nodes[i]
      return (
        element.id === id ||
        element.containerId === id ||
        endpoint.groupIds?.some((group) => element.groupIds?.includes(group)) ||
        positionStrokes(i).some((stroke) => strokeElement(stroke) === id)
      )
    })
  }
  let boundEnds = 0
  let alignedEnds = 0
  let openEnds = 0
  let nearestEnds = 0
  const figures = new Set(['rectangle', 'ellipse', 'diamond', 'image'])
  const boxes = nodes.flatMap((node, index) => {
    if (chart.vertices[index].cover) return []
    const borders = [
      elements.get(node.containerId),
      ...positionStrokes(index).map((s) => elements.get(strokeElement(s))),
    ]
    return [node, ...borders.filter((b) => figures.has(b?.type))].map((box) => ({ index, box }))
  })
  const routeArrows = new Set()
  for (const [from, to, stroke] of chart.edges) {
    if (stroke < 0) continue
    const arrow = elements.get(strokeElement(stroke))
    if (arrow?.type !== 'arrow' || arrow.startArrowhead || arrow.endArrowhead !== 'arrow')
      throw new Error(`箭头方向与路线不符 ${from} → ${to}`)
    routeArrows.add(arrow.id)
    for (const [binding, point, side, offset] of [
      [arrow.startBinding, from, '起点', arrow.points[0]],
      [arrow.endBinding, to, '终点', arrow.points.at(-1)],
    ]) {
      if (!binding) {
        openEnds++
        const tip = arrowEnd(arrow, offset)
        let expected = Infinity,
          other = Infinity
        for (const { index, box } of boxes) {
          const distance = boxGap(tip, box)
          if (anchors[point].has(index)) expected = Math.min(expected, distance)
          else other = Math.min(other, distance)
        }
        if (expected >= other) throw new Error(`自由端点需要核对 ${arrow.id} / ${point}`)
        nearestEnds++
        continue
      }
      if (!belongs(binding, point)) throw new Error(`箭头${side}与原图绑定不符 ${arrow.id} / ${point}`)
      boundEnds++
      // 吸附点可留出一行文字的空隙，按原图比例检查移动或旋转后的端点。
      const label = nodes[point]
      const lineHeight = label.fontSize * label.lineHeight || label.height
      if (boxGap(arrowEnd(arrow, offset), elements.get(binding.elementId)) > lineHeight)
        throw new Error(`绑定端点偏离图框 ${arrow.id} / ${point}`)
      alignedEnds++
    }
  }
  const classified = new Set(routeArrows)
  let noteArrows = 0
  for (const index of nodes.keys()) {
    const binding = positionArrow(index)
    if (!binding || binding.edges.length) continue
    const arrow = elements.get(binding.elementId)
    if (arrow?.type !== 'arrow' || anchors[index].size === 1 || strokeOwner(binding.stroke) !== index)
      throw new Error(`说明箭头缺少标注 ${binding.elementId}`)
    classified.add(arrow.id)
    noteArrows++
  }
  for (const mask of drawingMasks) {
    const arrow = elements.get(strokeElement(mask))
    const owner = strokeOwner(mask)
    const target = owner === undefined ? undefined : positionArrow(owner)
    if (
      !target ||
      arrow?.type !== 'arrow' ||
      arrow.strokeColor !== '#ffffff' ||
      !target.edges.some(({ from }) => arrow.startBinding && belongs(arrow.startBinding, from))
    )
      throw new Error(`图稿遮线缺少归属 ${mask}`)
    classified.add(arrow.id)
  }
  for (const element of elements.values())
    if (element.type === 'arrow' && !classified.has(element.id))
      throw new Error(`箭头缺少归属 ${element.id}`)
  return {
    routeArrows: routeArrows.size,
    noteArrows,
    masks: drawingMasks.size,
    connectors,
    boundEnds,
    alignedEnds,
    openEnds,
    nearestEnds,
  }
}

// 网页图表把位置和尺寸分别保留两位小数。两个坐标系的中心差还包含半个尺寸误差。
const chartDecimalPlaces = 2
const sizeTolerance = 10 ** -chartDecimalPlaces
const centerTolerance = sizeTolerance + sizeTolerance / 2

function geometry(box, element) {
  // 折线、箭头和手绘线从第一笔起算，坐标可以向左、向上延伸。
  const points = element.points
  const left = points ? Math.min(...points.map(([x]) => x)) : 0
  const top = points ? Math.min(...points.map(([, y]) => y)) : 0
  return {
    id: element.id,
    dx: box.x + box.w / 2 - (element.x + left + element.width / 2),
    dy: box.y + box.h / 2 - (element.y + top + element.height / 2),
    width: element.width,
    // 网页上短标签至少有一行的高度，扩高时保留原图中心。
    height:
      element.type === 'text' ? Math.max(element.height, box.size * element.lineHeight) : element.height,
    box,
  }
}

function validateLayout(elements) {
  const positions = chart.vertices.map((box, index) =>
    geometry(box, elements.get(positionBinding(index).elementId)),
  )
  // 画布可整体平移。用所有点位的中位数确定平移量，避免单个移动的图元带偏整幅图。
  const median = (values) => values.sort((a, b) => a - b)[Math.floor(values.length / 2)]
  const x = median(positions.map(({ dx }) => dx))
  const y = median(positions.map(({ dy }) => dy))
  function check({ id, dx, dy, width, height, box }) {
    if (!(Math.abs(dx - x) <= centerTolerance && Math.abs(dy - y) <= centerTolerance))
      throw new Error(`图稿中心与网页位置不符 ${id}`)
    if (!(Math.abs(width - box.w) <= sizeTolerance && Math.abs(height - box.h) <= sizeTolerance))
      throw new Error(`图稿尺寸与网页位置不符 ${id}`)
  }
  for (const item of positions) check(item)
  const arrows = validateRouteArrows(elements)
  for (const [index, stroke] of strokes.entries())
    check(geometry(stroke, elements.get(strokeElement(index))))
  return { ...arrows, alignedPositions: positions.length, alignedStrokes: strokes.length }
}

export function validateDrawing(scene) {
  const elements = new Map()
  for (const element of scene.elements) {
    if (element.isDeleted) continue
    if (elements.has(element.id)) throw new Error(`图稿标识重复 ${element.id}`)
    elements.set(element.id, element)
  }
  const assigned = new Set()
  for (const [index, point] of chart.vertices.entries()) {
    const binding = positionBinding(index)
    const element = elements.get(binding.elementId)
    if (assigned.has(binding.elementId)) throw new Error(`图稿元素重复绑定 ${binding.elementId}`)
    assigned.add(binding.elementId)
    if (point.image) {
      if (
        element?.type !== 'image' ||
        element.customData?.image !== point.image ||
        element.customData?.localization?.alt !== captions[binding.caption][0] ||
        !scene.files[element.fileId]
      )
        throw new Error(`图稿插画绑定无效 ${binding.id}`)
    } else if (
      element?.type !== 'text' ||
      element.customData?.localization?.sourceIndex !== binding.caption ||
      normalize(element.text) !== normalize(captions[binding.caption][0])
    ) {
      throw new Error(`图稿文字或词条绑定无效 ${binding.id}`)
    }
    const arrow = positionArrow(index)
    if (point.cover && !arrow) throw new Error(`选项缺少箭头绑定 ${binding.id}`)
    if (
      arrow &&
      (elements.get(arrow.elementId)?.type !== 'arrow' ||
        (element.containerId ?? element.customData?.mapArrow) !== arrow.elementId ||
        (arrow.stroke !== undefined && !strokes[arrow.stroke]?.line))
    ) {
      throw new Error(`图稿箭头绑定无效 ${binding.id}`)
    }
    const star = positionStar(index)
    if (
      (star.length && star.length !== 4) ||
      star.some(
        (stroke) => elements.get(strokeElement(stroke))?.type !== 'line' || strokeOwner(stroke) !== index,
      )
    ) {
      throw new Error(`图稿星号笔画绑定无效 ${binding.id}`)
    }
    const rule = positionRule(index)
    if (binding.layout?.separator && (rule === undefined || strokeOwner(rule) !== index)) {
      throw new Error(`图例分隔线绑定无效 ${binding.id}`)
    }
  }
  for (const [index, stroke] of strokes.entries()) {
    const id = strokeElement(index)
    const element = elements.get(id)
    if (!element || assigned.has(id) || (element.type === 'arrow') !== stroke.line) {
      throw new Error(`图稿笔画绑定无效 ${index}`)
    }
    const hatched =
      ['rectangle', 'diamond', 'ellipse'].includes(element.type) &&
      ['hachure', 'cross-hatch'].includes(element.fillStyle) &&
      element.backgroundColor !== 'transparent'
    if (hatched !== Boolean(stroke.hatch)) throw new Error(`底纹与图稿不符 ${id}`)
    assigned.add(id)
  }
  const layout = validateLayout(elements)
  for (const { id, type } of elements.values()) {
    if (assigned.has(id)) continue
    throw new Error(`图稿元素缺少网页位置或笔画绑定 ${id} / ${type}`)
  }
  return layout
}

const padding = 0.92
const maxHeight = 1.02
const lineCap = 5
const measurementDpi = 144
const pointsDpi = 72
const exportTypeface = 'Arial, Liberation Sans, sans-serif'
const markup = (text) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
const glyphWidth = (ch) => {
  if (/[ilI.,'’!;:| ]/.test(ch)) return 0.28
  if (/[ftjr()[\]]/.test(ch)) return 0.36
  if (/[MWmw@%]/.test(ch)) return 0.87
  if (/[A-Z]/.test(ch)) return 0.71
  return 0.56
}
const units = (str) => Array.from(str).reduce((sum, c) => sum + glyphWidth(c), 0)

function wrap(words, limit) {
  const lines = []
  let row = ''
  for (const word of words) {
    const next = row ? row + ' ' + word : word
    if (row && units(next) > limit) {
      lines.push(row)
      row = word
    } else row = next
  }
  if (row) lines.push(row)
  return lines
}

function fit(text, el, point) {
  const raw = text.split('\n')
  const cols = Math.max(point.w, (point.box?.w ?? 0) * padding)
  const rows = Math.max(point.h, (point.box?.h ?? 0) * padding)
  const measure = (lines) => {
    const weight = Math.max(...lines.map(units))
    const size = Math.min(el.fontSize, cols / weight, (rows * maxHeight) / (lines.length * el.lineHeight))
    return {
      size,
      width: size * weight,
      height: size * el.lineHeight * lines.length,
      text: lines.join('\n'),
    }
  }
  let best = measure(raw)
  if (!point.box || raw.length > lineCap) return best
  const words = text.trim().split(/\s+/)
  const width = units(words.join(' '))
  for (let count = 1; count <= lineCap; count++) {
    const target = width / count
    const candidate = measure(wrap(words, target))
    if (candidate.size > best.size) best = candidate
  }
  return best
}

async function fitMeasured(text, element, point, layout) {
  const rows = text.split('\n')
  const font = `${exportTypeface} ${element.fontSize}`
  const widthOf = async (label) =>
    (await sharp({ text: { text: markup(label), font, dpi: measurementDpi } }).metadata()).width
  const baseline = await widthOf('||')
  const widths = await Promise.all(rows.map((row) => (row.trim() ? widthOf(`|${row}|`) : baseline)))
  const width = (Math.max(...widths) - baseline) * (pointsDpi / measurementDpi)
  const height = element.fontSize * element.lineHeight * rows.length
  const bounds = point.box ?? point
  const scale = Math.min(
    1,
    Math.max(point.w, bounds.w * padding) / width,
    Math.max(point.h, bounds.h * padding, layout.height ?? 0) / height,
  )
  return { size: element.fontSize * scale, width: width * scale, height: height * scale, text }
}

export async function localizeDrawing(scene) {
  const elements = new Map(scene.elements.map((element) => [element.id, element]))
  for (const [index, point] of chart.vertices.entries()) {
    const { elementId, caption, layout } = positionBinding(index)
    const element = elements.get(elementId)
    const source = captions[caption][1]
    if (point.image) {
      Object.assign(element.customData.localization, { language: 'en', alt: source })
      continue
    }
    const { size, width, height, text } = layout
      ? await fitMeasured(source, element, point, layout)
      : fit(source, element, point)
    const previousLine = element.fontSize * element.lineHeight
    const line = size * element.lineHeight
    if (!layout || layout.align === 'center') {
      element.x += (element.width - width) / 2
      element.y += (element.height - height) / 2
    } else if (layout.align === 'right') {
      element.x += element.width - width
    }
    if (layout?.separator) {
      const divider = elements.get(layout.separator)
      divider.y = element.y + line + line / 2 - (divider.points[0][1] + divider.points.at(-1)[1]) / 2
    }
    if (layout?.type === 'star' || layout?.type === 'legend') {
      const shift = (line - previousLine) / 2
      for (const stroke of positionStar(index)) {
        elements.get(strokeElement(stroke)).y += shift
      }
    }
    Object.assign(element, { width, height, fontSize: size, text, originalText: text })
    element.customData.localization.language = 'en'
  }
}
