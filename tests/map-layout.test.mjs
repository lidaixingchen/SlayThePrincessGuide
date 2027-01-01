import test from 'node:test'
import assert from 'node:assert/strict'
import chart from '../src/data/chart.json' with { type: 'json' }
import strokes from '../src/data/strokes.json' with { type: 'json' }
import { positionArrow, positionIndex, positionRule, positionStar } from '../src/domain/map-positions.ts'
import { hitMap, layoutMap, mapLegendBounds } from '../src/map/layout.ts'
import { proseText } from '../src/map/text.ts'

function render(options = {}) {
  const ctx = {
    font: '',
    measureText(text) {
      const size = Number(this.font.match(/[\d.]+(?=px)/u)[0])
      return {
        width:
          Array.from(text, (character) => (/\p{Script=Han}/u.test(character) ? 1 : 0.53)).reduce(
            (sum, width) => sum + width,
            0,
          ) * size,
        actualBoundingBoxAscent: size * 0.42,
        actualBoundingBoxDescent: size * 0.42,
      }
    },
  }
  return layoutMap(ctx, {
    strokes,
    cam: { x: 15190, y: 9855, scale: 0.33 },
    w: 540,
    h: 650,
    tier: 4,
    lang: 'zh',
    family: 'Test font',
    route: { nodes: [], arrows: [] },
    active: -1,
    stars: new Map([
      [765, { collected: 1, total: 1 }],
      [558, { collected: 1, total: 3 }],
    ]),
    ...options,
  })
}

const item = (layout, id) => layout.items.find((entry) => entry.id === id)
const midpoint = (box) => [box.x + box.w / 2, box.y + box.h / 2]

test('逐条定位连线标注，中英文文字或收起后的星标都命中本项', () => {
  const labels = new Set(chart.edges.flatMap(([, , , ...tags]) => tags))
  const stars = new Map(
    chart.vertices.flatMap((_, i) => (positionStar(i) ? [[i, { collected: 0, total: 1 }]] : [])),
  )
  const scales = [0.33, 0.5, 1]
  for (const id of labels) {
    const [x, y] = midpoint(chart.vertices[id])
    for (const lang of ['zh', 'en']) {
      for (const scale of scales) {
        const layout = render({ cam: { x, y, scale }, lang, stars, active: id })
        const label = item(layout, id)
        const box = label?.rows[0]?.box ?? label?.star?.box
        const where = `${chart.vertices[id].id} · ${lang} · ${scale}`
        assert.ok(box, where)
        for (const pointer of ['mouse', 'touch'])
          assert.equal(hitMap(layout, ...midpoint(box), pointer)?.id, id, `${where} · ${pointer}`)
      }
    }
  }
})

test('选中同名箭头时只突出其归属的线、来源及去向', () => {
  for (const scale of [0.33, 0.5]) {
    for (const active of [213, 469, 471]) {
      const { stroke, edges } = positionArrow(active)
      const adjacent = positionArrow(active === 469 ? 213 : 469).stroke
      const layout = render({
        cam: { x: 15190, y: 10125, scale },
        active,
        route: { nodes: [], arrows: [adjacent] },
      })
      assert.equal(layout.emphasized.has(stroke), true)
      if (active !== 471) assert.equal(layout.emphasized.has(adjacent), false)
      for (const { from, to } of edges) {
        assert.equal(layout.endpoints.has(from), true)
        assert.equal(layout.endpoints.has(to), true)
      }
      const label = item(layout, active)
      assert.equal(hitMap(layout, ...midpoint(label.rows[0].box)).id, active)
    }
  }
})

test('星标、可见文字和计数统一命中，收起文字后原位置可用于平移', () => {
  const layout = render()
  for (const [id, status] of [
    [765, '✓'],
    [558, '1/3'],
  ]) {
    const label = item(layout, id)
    assert.deepEqual(label.star.strokes, positionStar(id))
    assert.equal(label.star.status.text, status)
    assert.deepEqual(hitMap(layout, ...midpoint(label.star.box)), { kind: 'star', id })
    assert.deepEqual(hitMap(layout, ...midpoint(label.rows[0].box)), { kind: 'star', id })
    assert.deepEqual(hitMap(layout, ...midpoint(label.star.status.box)), { kind: 'star', id })
    assert.deepEqual(hitMap(layout, ...midpoint(label.star.box), 'touch'), { kind: 'star', id })
  }

  const zoomed = render({ cam: { x: 15190, y: 9855, scale: 0.22 } })
  const compact = item(zoomed, 558)
  assert.equal(compact.rows.length, 0)
  assert.deepEqual(hitMap(zoomed, ...midpoint(compact.star.box)), { kind: 'star', id: 558 })
  const [oldX, oldY] = midpoint(item(layout, 558).rows[0].box)
  assert.notDeepEqual(hitMap(zoomed, oldX, oldY, 'touch'), { kind: 'star', id: 558 })
})

test('过滤星标或章节时同时移除星标笔画、计数、文字和点按区域', () => {
  const layout = render({ stars: new Map([[765, { collected: 0, total: 0 }]]), canSee: (id) => id !== 469 })
  const chapter = item(layout, 765)
  assert.equal(chapter.kind, 'node')
  assert.equal(chapter.star, undefined)
  assert.deepEqual(hitMap(layout, ...midpoint(chapter.rows[0].box)), { kind: 'node', id: 765 })
  for (const id of [558, 469]) {
    assert.equal(item(layout, id), undefined)
    assert.notEqual(hitMap(layout, ...midpoint(chart.vertices[id]))?.id, id)
  }
  assert.equal(layout.strokes.includes(positionArrow(469).stroke), false)
  for (const id of [765, 558]) {
    for (const stroke of positionStar(id)) assert.equal(layout.strokes.includes(stroke), false)
  }
})

test('图例标题按实际字形布置横线，规则悬挂缩进且段距大于行距', () => {
  for (const lang of ['zh', 'en']) {
    const layout = render({ cam: { x: 10000, y: 3200, scale: 0.33 }, w: 470, h: 850, lang })
    for (const id of [915, 916]) {
      const legend = item(layout, id)
      const [heading, rule, continuation] = legend.rows
      assert.ok(heading.box.h * layout.scale >= 10, '缩放后的标题保留可读字高')
      assert.ok(rule.box.h * layout.scale >= 10, '正文采用屏幕可读字号')
      assert.equal(legend.rule.stroke, positionRule(id))
      assert.ok(legend.rule.box.y > heading.box.y + heading.box.h)
      assert.ok(legend.rule.box.y + legend.rule.box.h < rule.box.y)
      assert.ok(continuation.x > rule.x)
    }
    const legend = item(layout, 917)
    assert.deepEqual(legend.star.strokes, positionStar(917))
    assert.ok(Math.abs(midpoint(legend.star.box)[1] - midpoint(legend.rows[0].box)[1]) < 2)
    const hidden = render({ cam: { x: 10000, y: 3200, scale: 0.33 }, tier: 2 })
    assert.equal(item(hidden, 917), undefined)
    for (const stroke of positionStar(917)) assert.equal(hidden.strokes.includes(stroke), false)
  }
})

test('52% 平移经过浮动工具时图例保留地图坐标，遮挡区域不可点', () => {
  const scale = 0.52
  for (const lang of ['zh', 'en']) {
    const options = { w: 900, h: 850, cam: { x: 10000, y: 3470, scale }, lang }
    const baseline = render(options)
    const reference = item(baseline, 915)
    const [x, y] = midpoint(reference.rows[0].box)
    const [bodyX, bodyY] = midpoint(reference.rows[2].box)
    for (const offset of [-36, 0, 36]) {
      const cam = { ...options.cam, x: options.cam.x + offset, y: options.cam.y + offset }
      const projectedX = (x - cam.x) * scale + options.w / 2
      const projectedY = (y - cam.y) * scale + options.h / 2
      const layout = render({
        ...options,
        cam,
        obstacles: [{ x: projectedX - 20, y: projectedY - 8, w: 40, h: 16 }],
      })
      assert.deepEqual(item(layout, 915).rows, reference.rows)
      assert.deepEqual(item(layout, 915).rule, reference.rule)
      assert.equal(hitMap(layout, x, y), undefined)
      assert.equal(hitMap(layout, x, y, 'touch'), undefined)
      assert.equal(hitMap(layout, bodyX, bodyY)?.id, 915)
    }
  }
})

test('手机视口裁到图例中段时保留可见行，不将标题搬回屏幕', () => {
  const scale = 0.52
  for (const lang of ['zh', 'en']) {
    const baseline = render({ cam: { x: 10000, y: 3470, scale }, w: 900, h: 850, lang })
    for (const id of [915, 920]) {
      const reference = item(baseline, id)
      const anchor = reference.rows[3].box
      const w = 320
      const h = 140
      const x = anchor.x + w / (2 * scale)
      const y = anchor.y + anchor.h / 2 + h / (2 * scale)
      const clipped = render({ cam: { x, y, scale }, w, h, lang })
      const legend = item(clipped, id)
      assert.equal(legend.chip, undefined)
      assert.ok(legend.rows.length > 1 && legend.rows.length < reference.rows.length)
      assert.ok(
        legend.rows.every((row) =>
          reference.rows.some(
            (original) => original.text === row.text && original.x === row.x && original.y === row.y,
          ),
        ),
      )
    }
  }
})

test('双语大字图例各自在原有区块内显示正文，终局句子受剧透范围保护', () => {
  const cam = { x: 10000, y: 3470, scale: 0.52 }
  for (const lang of ['zh', 'en']) {
    const options = { cam, w: 900, h: 850, lang, readingScale: 1.3125 }
    const layout = render(options)
    for (const id of [915, 916, 917, 918, 919, 920]) {
      const legend = item(layout, id)
      const { x, y, w, h } = chart.vertices[id]
      assert.ok(legend.rows.length > 1, `${lang} ${id} 保留正文`)
      assert.ok(
        legend.rows.every(
          ({ box }) => box.x >= x && box.y >= y && box.x + box.w <= x + w && box.y + box.h <= y + h,
        ),
      )
    }
    const hidden = item(render({ ...options, tier: 1 }), 919)
    const text = hidden.rows.map((row) => row.text).join(' ')
    assert.doesNotMatch(text, /最终小屋|final cabin/iu)
  }
})

test('只露出图例星标时仍可点，图例范围遵循剧透和阅读筛选', () => {
  const scale = 0.52
  const baseline = render({ cam: { x: 10000, y: 3470, scale }, w: 900, h: 850 })
  const [x, y] = midpoint(item(baseline, 917).star.box)
  const narrow = render({ cam: { x, y, scale }, w: 26, h: 40 })
  const star = item(narrow, 917)
  assert.equal(star.rows.length, 0)
  assert.equal(hitMap(narrow, x, y)?.id, 917)
  const all = mapLegendBounds(4)
  assert.ok(all.x <= chart.vertices[915].x && all.y <= chart.vertices[915].y)
  assert.equal(all.y + all.h, chart.vertices[920].y + chart.vertices[920].h)
  const { x: sx, y: sy, w, h } = chart.vertices[919]
  assert.deepEqual(mapLegendBounds(1), { x: sx, y: sy, w, h })
  assert.equal(
    mapLegendBounds(4, () => false),
    undefined,
  )
})

test('工具栏只占用实际遮挡区域，选项优先保留区分出口的条件', () => {
  const clear = render()
  const label = item(clear, 213)
  const [x, y] = midpoint(label.rows[0].box)
  const blocked = render({ obstacles: [{ x: 0, y: 0, w: 540, h: 650 }] })
  assert.equal(hitMap(blocked, x, y), undefined)
  const available = render({ obstacles: [{ x: 0, y: 0, w: 120, h: 650 }] })
  assert.equal(hitMap(available, x, y)?.id, 213)
  const thorn = render({ cam: { x: 6120, y: 9400, scale: 0.7 }, w: 900, h: 680, active: 935 })
  const text = item(thorn, 935)
    .rows.map((row) => row.text)
    .join('')
  assert.match(text, /有痴情陪同/)
  assert.doesNotMatch(text, /…/)
})

test('小比例保留重复剧情节选与选中入口，局部恢复完整文本', () => {
  const small = render({ cam: { x: 15110, y: 9470, scale: 0.33 }, active: 188 })
  const short = item(small, 188)
  assert.equal(short.rows.length, 1)
  assert.match(short.rows[0].text, /^这是你应得的…$/u)
  const big = render({ cam: { x: 15110, y: 9470, scale: 0.9 }, active: 188 })
  assert.equal(item(big, 188).rows.length, 4)
  const goal = render({ cam: { x: 15110, y: 9470, scale: 0.06 }, active: 188 })
  assert.deepEqual(hitMap(goal, ...midpoint(item(goal, 188).rows[0].box)), { kind: 'node', id: 188 })
})

test('附身旁注保留短标题，放大后分别显示两个条件段落', () => {
  for (const lang of ['zh', 'en']) {
    const cam = { x: 15835, y: 8899, scale: 0.33 }
    const compact = item(render({ cam, lang, active: 914 }), 914)
    assert.equal(compact.rows.length, 1)
    assert.equal(compact.rows[0].text, lang === 'zh' ? '附身前的选择' : 'Choices before possession')
    const detail = item(render({ cam: { ...cam, scale: 0.7 }, lang, active: 914 }), 914)
    assert.ok(detail.rows.length > 3)
    assert.equal(detail.rows[0].text, compact.rows[0].text)
    const differences = detail.rows.slice(2).map((row, index) => row.y - detail.rows[index + 1].y)
    assert.ok(Math.max(...differences) > Math.min(...differences))
  }
})

test('全局比例保留当前、跟随、下一处与目标入口', () => {
  const layout = render({
    cam: { x: 15190, y: 9855, scale: 0.06 },
    active: 188,
    following: 468,
    next: 213,
    target: 558,
  })
  for (const id of [188, 468, 213]) assert.ok(item(layout, id))
  assert.equal(item(layout, 558).kind, 'star')
  assert.equal(item(layout, 558).rows.length, 0)
})

test('布局命中仅依据当前可用区域，小地图绘制不会改动主图命中', () => {
  const layout = render()
  const coords = midpoint(item(layout, 765).star.box)
  assert.deepEqual(hitMap(layout, ...coords), { kind: 'star', id: 765 })
  const reserved = render({ available: { x: 0, y: 520, w: 540, h: 130 } })
  assert.equal(hitMap(reserved, ...coords), undefined)
  const mini = render({ mini: true })
  assert.equal(hitMap(mini, ...coords), undefined)
  assert.deepEqual(hitMap(layout, ...coords), { kind: 'star', id: 765 })
})

test('检查手臂按喊话经历各画一根连线，隐藏分岔时一同隐藏', () => {
  const cam = { x: 7220, y: 5635, scale: 0.5 }
  const arms = [922, positionIndex('arm-after-calling')]
  const arrows = arms.map((id) => positionArrow(id).stroke)
  assert.equal(new Set(arrows).size, arms.length)
  for (const lang of ['zh', 'en']) {
    const layout = render({ cam, lang })
    for (const stroke of arrows) assert.ok(layout.strokes.includes(stroke))
    for (const id of arms) assert.equal(hitMap(layout, ...midpoint(item(layout, id).box))?.id, id)
    for (const i of [1241, 1242]) assert.ok(!layout.strokes.includes(i))
  }
  const hidden = render({ cam, canSee: (i) => i !== 217 })
  for (const stroke of arrows) assert.ok(!hidden.strokes.includes(stroke))
})

test('图例窄行将句末标点和闭引号留在上一字旁，开引号随下一个字排版', () => {
  const ctx = {
    font: '',
    measureText(text) {
      const size = Number(this.font.match(/[\d.]+(?=px)/u)[0])
      return {
        width: Array.from(text).length * size,
        actualBoundingBoxAscent: size / 2,
        actualBoundingBoxDescent: size / 2,
      }
    },
  }
  const size = 12
  for (const line of [
    '即使空手返回，本轮也不能重新进入这一章。',
    '问她「为什么？」再尝试。',
    'LQ 指长终之寂。',
    '回到（起点）后，向左走。',
  ]) {
    for (let count = 5; count <= 14; count++) {
      const box = { x: 0, y: 0, w: count * size, h: size * count }
      const { rows } = proseText(ctx, '等宽测试', box, line, size, false, false)
      assert.equal(
        rows
          .map((r) => r.text)
          .join('')
          .replaceAll(' ', ''),
        line.replaceAll(' ', ''),
      )
      for (const row of rows) {
        assert.doesNotMatch(row.text, /^[，。？）」]|[（「]$/u)
        assert.ok(row.box.w <= box.w, row.text)
      }
    }
  }
})

test('选中英文反击选项时在窄屏显示受伤与荒野条件', () => {
  const active = chart.vertices.findIndex((vertex) => vertex.id === 'beast-counter-after-wild')
  const v = chart.vertices[active]
  for (const w of [320, 390]) {
    const view = render({
      cam: { x: v.x + v.w / 2, y: v.y + v.h / 2, scale: 0.7 },
      w,
      h: 740,
      lang: 'en',
      active,
    })
    const label = item(view, active)
    assert.equal(label?.rows.map((row) => row.text).join(' '), 'Counter while wounded (after the Wild)')
    assert.ok(label.box.w * view.scale <= w)
  }
})

test('场景操作名指向当前图标，不遮住原文与工具，点击可返回操作详情', () => {
  for (const [active, sceneLabel] of [
    [504, '抵达棘刺的小屋外'],
    [340, 'Bring the Prisoner’s head to the Mound'],
    [213, '问「我们现在还是幽灵吗？」'],
  ]) {
    const [x, y] = midpoint(chart.vertices[active].box ?? chart.vertices[active])
    const options = {
      active,
      sceneLabel,
      w: 800,
      h: 600,
      cam: { x, y, scale: 0.52 },
      obstacles: [{ x: 0, y: 0, w: 800, h: 75 }],
    }
    const map = render(options)
    const chip = map.items.find((i) => i.kind === 'action')
    assert.ok(chip?.leader, sceneLabel)
    assert.equal(
      chip.rows
        .map((r) => r.text)
        .join('')
        .replaceAll(' ', ''),
      sceneLabel.replaceAll(' ', ''),
    )
    const [cx, cy] = midpoint(chip.box)
    assert.deepEqual(hitMap(map, cx, cy), { id: active, kind: 'action' })
    for (const { hitBoxes } of map.items.filter((i) => i !== chip)) {
      for (const b of hitBoxes) {
        assert.ok(
          chip.box.x >= b.x + b.w ||
            chip.box.y >= b.y + b.h ||
            chip.box.x + chip.box.w <= b.x ||
            chip.box.y + chip.box.h <= b.y,
        )
      }
    }
    assert.equal(
      render({ ...options, mini: true }).items.some((i) => i.kind === 'action'),
      false,
    )
    assert.equal(
      render({ ...options, canSee: (i) => i !== active }).items.some((i) => i.kind === 'action'),
      false,
    )
    assert.equal(
      render({ ...options, sceneLabel: undefined }).items.some((i) => i.kind === 'action'),
      false,
    )
  }
})

test('总览中的剧情插图按原图位置等比显示，图注独立收起', () => {
  const id = chart.vertices.findIndex((v) => v.image)
  const vertex = chart.vertices[id]
  const [x, y] = midpoint(vertex)
  const cam = { x, y, scale: 0.14 }
  for (const lang of ['zh', 'en']) {
    for (const active of [-1, id]) {
      const layout = render({ cam, lang, active })
      const image = item(layout, id)
      assert.equal(image?.image, vertex.image)
      assert.deepEqual(image.box, vertex)
      assert.equal(item(layout, 537), undefined)
      assert.equal(hitMap(layout, x, y)?.id, id)
      assert.equal(hitMap(layout, x, y, 'touch')?.id, id)
    }
  }
  const pending = render({ cam, imageReady: () => false })
  assert.equal(item(pending, id), undefined)
  assert.equal(hitMap(pending, x, y), undefined)
  for (const options of [{ tier: 3 }, { canSee: (point) => point !== id }, { mini: true }]) {
    const layout = render({ cam, active: id, ...options })
    assert.equal(item(layout, id), undefined)
    assert.equal(hitMap(layout, x, y), undefined)
  }
})

test('最终小屋插图可见后接受命中，加载期间图注独立可点', () => {
  const id = chart.vertices.findIndex((v) => v.image)
  const { x, y, w, h } = chart.vertices[id]
  const cam = { x: x + w / 2, y: y + h / 2, scale: 0.96 }
  const point = [cam.x, cam.y]
  const pending = render({ cam, imageReady: () => false })
  assert.equal(hitMap(pending, ...point), undefined)
  assert.equal(hitMap(pending, ...midpoint(item(pending, 537).hitBoxes[0])).id, 537)
  const ready = render({ cam, imageReady: (file) => file === chart.vertices[id].image })
  assert.equal(hitMap(ready, ...point).id, id)
})
