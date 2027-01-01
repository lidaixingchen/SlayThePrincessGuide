import { chooseChapter, stored, seedProgress } from './browser-actions.mjs'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright-core'
import sharp from 'sharp'
import { mapPositionDestination, shareURL, readShare } from '../src/domain/sharing.ts'
import { stablePosition, positionStar, positionIndex } from '../src/domain/map-positions.ts'
import {
  vertices,
  caption,
  originAt,
  mapLinksFrom,
  mapOptionSources,
  mapRoute,
  routeExits,
} from '../src/domain/navigation.ts'
import { eventPoint, eventTarget, eventsFor, replayPoint } from '../src/domain/map-events.ts'
import {
  blankRun,
  CAPACITY,
  projectState,
  record,
  setCruelReplies,
  startRun,
} from '../src/domain/planner.ts'
import { replayChoices } from '../src/domain/map-replay.ts'
import { blankProgress, entryExample } from '../src/domain/catalog.ts'
import { exportNotes } from '../src/domain/import.ts'
import { actionLabels } from '../src/domain/map-actions.ts'
import strokes from '../src/data/strokes.json' with { type: 'json' }

const executablePath = [
  process.env.GUIDE_BROWSER,
  ...[process.env['ProgramFiles(x86)'], process.env.ProgramFiles]
    .filter(Boolean)
    .flatMap((dir) => [
      join(dir, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      join(dir, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    ]),
].find((path) => path && existsSync(path))
assert.ok(executablePath, '请用 GUIDE_BROWSER 指定浏览器')
const entry = process.argv[2] ?? 'web-dist/index.html'
const address = /^https?:\/\//.test(entry) ? new URL(entry).href : pathToFileURL(resolve(entry)).href
const output = join(
  process.env.GUIDE_TRACE_OUTPUT || join('artifacts', '路线图验收'),
  entry.includes('web-dist') ? '网页版' : '完整版',
)
const TIMEOUT_MS = 7000
const PHONE = { width: 390, height: 844 }
const LANDSCAPE = { width: 844, height: 390 }
const NARROW = { width: 320, height: 680 }
const DESKTOP = { width: 1440, height: 900 }
const TOLERANCE = 2
const FRAME_COUNT = 4
const errors = []
const reports = []
await mkdir(output, { recursive: true })
const browser = await chromium.launch({ executablePath })
let active
const button = (page, s) => page.locator(s).first().click()
const by = (page, name) => page.getByRole('button', { name, exact: true })
const tab = (page, name) => button(page, '[data-page=' + name + ']')
const escape = (page) => page.keyboard.press('Escape')
const settled = async (page) => {
  await page.evaluate(async (frames) => {
    await document.fonts.ready
    for (let i = 0; i < frames; i++) await new Promise(requestAnimationFrame)
  }, FRAME_COUNT)
}
async function shot(page, name) {
  await settled(page)
  await page.screenshot({ path: join(output, name + '.png'), animations: 'disabled' })
}

// 取实际绘制的字形中心执行鼠标和触控操作，记录点击前后的公开位置。
function recordDrawing() {
  const context = CanvasRenderingContext2D.prototype
  const clear = context.clearRect
  const write = context.fillText
  const draw = context.drawImage
  const imageSources = new WeakMap()
  context.drawImage = function (image, ...args) {
    if (image.src && !main(this) && this.globalCompositeOperation === 'source-over')
      imageSources.set(this.canvas, image)
    const source = imageSources.get(image) ?? image
    if (main(this) && source.src && args.length === 4) {
      const [x, y, w, h] = args
      const rect = this.canvas.getBoundingClientRect()
      const transform = this.getTransform()
      const start = transform.transformPoint({ x, y })
      const end = transform.transformPoint({ x: x + w, y: y + h })
      window.drawing.images.push({
        name: source.src.split('/').at(-1).split('.')[0],
        nativeSize: image.width === source.naturalWidth && image.height === source.naturalHeight,
        left: rect.x + start.x / devicePixelRatio,
        top: rect.y + start.y / devicePixelRatio,
        right: rect.x + end.x / devicePixelRatio,
        bottom: rect.y + end.y / devicePixelRatio,
      })
    }
    return draw.call(this, image, ...args)
  }
  const transform = context.setTransform
  const main = (ctx) => ctx.canvas.classList.contains('world')
  window.drawing = { rows: [], images: [] }
  context.clearRect = function (...args) {
    if (main(this)) window.drawing = { rows: [], images: [] }
    return clear.apply(this, args)
  }
  context.setTransform = function (...args) {
    const result = transform.apply(this, args)
    if (main(this) && args.length === 6 && (args[4] || args[5])) {
      const [scale, , , , x, y] = args
      window.drawing.cam = {
        scale: scale / devicePixelRatio,
        x: (this.canvas.width / 2 - x) / scale,
        y: (this.canvas.height / 2 - y) / scale,
      }
    }
    return result
  }
  context.fillText = function (text, x, y, ...args) {
    if (main(this)) {
      const rect = this.canvas.getBoundingClientRect()
      const size = this.measureText(text)
      const left = x - size.actualBoundingBoxLeft
      const top = y - size.actualBoundingBoxAscent
      const m = this.getTransform()
      const start = m.transformPoint({ x: left, y: top })
      const end = m.transformPoint({
        x: x + size.actualBoundingBoxRight,
        y: y + size.actualBoundingBoxDescent,
      })
      window.drawing.rows.push({
        text,
        color: this.fillStyle,
        x: rect.x + (start.x + end.x) / (2 * devicePixelRatio),
        y: rect.y + (start.y + end.y) / (2 * devicePixelRatio),
        width: (end.x - start.x) / devicePixelRatio,
        height: (end.y - start.y) / devicePixelRatio,
      })
    }
    return write.call(this, text, x, y, ...args)
  }
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: {
      writeText: async (url) => {
        window.copied = url
      },
    },
  })
}
async function open(viewport = DESKTOP, mode = 'full', hasTouch = true) {
  const page = await browser.newPage({
    viewport,
    isMobile: viewport.width <= PHONE.width,
    hasTouch,
    locale: 'zh-CN',
  })
  active = page
  page.setDefaultTimeout(TIMEOUT_MS)
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 260))
  })
  page.on('request', (r) => {
    if (/^https?:/.test(r.url()) && new URL(r.url()).origin !== new URL(address).origin)
      errors.push('外部请求 ' + r.url())
  })
  await page.addInitScript(recordDrawing)
  await page.goto(address)
  await button(page, '[data-welcome] [data-reading-mode=' + mode + ']')
  await settled(page)
  return page
}
const drawing = async (page) => {
  await settled(page)
  return page.evaluate(() => window.drawing)
}
const position = async (page, id) => {
  await page.waitForFunction((expected) => history.state?.frame?.position === expected, stablePosition(id))
  await settled(page)
}
async function selectMapLanguage(page, lang) {
  if (!(await page.locator('html').getAttribute('lang'))?.startsWith(lang)) {
    await page.goto(address + '#lang=' + lang)
    await page.locator('html[lang|="' + lang + '"]').waitFor()
  }
}
async function locate(page, id, lang = 'zh', origin = '') {
  await selectMapLanguage(page, lang)
  const url = new URL(shareURL(mapPositionDestination(id, origin, lang)))
  await page.goto(address + url.hash)
  await position(page, id)
}
async function markIs(page, id, value, scope = '') {
  const selector = scope + ' [data-mark="' + id + '"]'
  await page.waitForFunction(
    ({ selector, expected }) => document.querySelector(selector)?.getAttribute('aria-checked') === expected,
    { selector, expected: String(value) },
  )
  assert.equal(await page.locator(selector).first().getAttribute('aria-checked'), String(value), id)
}
async function traceItem(page, id, key = 'thorn') {
  const award = id.startsWith('ACH_')
  await tab(page, award ? 'achievements' : 'gallery')
  await chooseChapter(page, key)
  await button(page, '[data-filter=missing]')
  await button(page, '[data-' + (award ? 'award' : 'memory') + '=' + id + ']')
  await button(page, '[data-track-map]')
  await page.locator('.map-tracking-copy').waitFor()
  await settled(page)
}
async function returnToList(page) {
  const direct = by(page, '返回来源列表')
  if (!(await direct.count())) await button(page, '.map-more summary')
  await direct.first().click()
  await page.locator('.album-page,.collection-section').first().waitFor()
}
async function assertDisplay(page) {
  await settled(page)
  const conflicts = await page.evaluate((tolerance) => {
    const problems = []
    const controls = [...document.querySelectorAll('.map-top,.map-bottom,.inspector,.minimap,.mini-opener')]
    for (const el of controls) {
      const r = el.getBoundingClientRect()
      if (!r.width || !r.height) continue
      if (
        r.x < -tolerance ||
        r.y < -tolerance ||
        r.right > innerWidth + tolerance ||
        r.bottom > innerHeight + tolerance ||
        el.scrollWidth > el.clientWidth + tolerance
      )
        problems.push([el.className, '越界', r.x, r.y, r.right, r.bottom, el.scrollWidth, el.clientWidth])
      for (const other of controls) {
        if (el === other) continue
        const o = other.getBoundingClientRect()
        if (
          Math.min(r.right, o.right) - Math.max(r.left, o.left) > tolerance &&
          Math.min(r.bottom, o.bottom) - Math.max(r.top, o.top) > tolerance
        )
          problems.push([el.className, other.className, '重叠'])
      }
    }
    return problems
  }, TOLERANCE)
  assert.deepEqual(conflicts, [], JSON.stringify(page.viewportSize()))
}
async function goalVisible(page) {
  await assertDisplay(page)
  const { rows } = await drawing(page)
  const goal = rows.find(
    (r, i) =>
      r.text === '亲吻她' ||
      /^Kiss her/i.test(r.text) ||
      (r.text === 'Kiss' && rows[i + 1]?.text === 'Her'),
  )
  assert.ok(
    goal,
    '目标文字可读 ' + JSON.stringify(page.viewportSize()) + ' ' + rows.map((row) => row.text).join('/'),
  )
  assert.equal(
    await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.matches('canvas.world'), goal),
    true,
  )
}
async function branchCards() {
  const page = await open(DESKTOP, 'full', false)
  const fork = 135
  await locate(page, fork)
  const panel = page.locator('.inspector')
  assert.doesNotMatch(await panel.innerText(), /其他出口|预览此出口|同名标注|点选预览/)
  assert.match(await panel.innerText(), /悬浮预览，点击前进/)
  assert.equal(await panel.getByText('空手进入地下室', { exact: true }).count(), 1)
  const cards = panel.locator('.map-exit-content')
  assert.equal(await cards.count(), 3)
  const approach = panel.locator('[data-exit="142"]')
  const leave = panel.locator('[data-exit="143"]')
  assert.match(await approach.innerText(), /崩坏的声音/)
  assert.match(await leave.innerText(), /偏执的声音/)
  const initial = await drawing(page)
  const journal = await stored(page)
  const frame = await page.evaluate(() => history.state.frame)
  const historySize = await page.evaluate(() => history.length)
  const ink = (picture, text) => {
    const row = picture.rows.find((item) => item.text.includes(text))
    assert.ok(row, text + ' · ' + picture.rows.map((item) => item.text).join('/'))
    return row.color
  }
  await approach.locator('.map-exit-content').hover()
  const first = await drawing(page)
  assert.notEqual(ink(first, '空手靠近'), ink(initial, '空手靠近'))
  assert.equal(ink(first, '空手离开'), ink(initial, '空手离开'))
  assert.deepEqual(first.cam, initial.cam)
  await shot(page, '整卡预览-靠近公主')
  await leave.locator('.map-exit-content').hover()
  const second = await drawing(page)
  assert.equal(ink(second, '空手靠近'), ink(initial, '空手靠近'))
  assert.notEqual(ink(second, '空手离开'), ink(initial, '空手离开'))
  await panel.locator('header').hover()
  assert.deepEqual((await drawing(page)).rows, initial.rows)
  await leave.locator('.map-exit-content').hover()
  await page.keyboard.press('Tab')
  await approach.locator('.map-exit-content').focus()
  assert.equal(ink(await drawing(page), '空手靠近'), ink(first, '空手靠近'))
  assert.match(await panel.innerText(), /聚焦预览，回车前进/)
  await page.keyboard.press('Tab')
  assert.deepEqual((await drawing(page)).rows, initial.rows)
  await panel.locator('header').hover()
  assert.equal(await page.evaluate(() => history.length), historySize)
  assert.deepEqual(await page.evaluate(() => history.state.frame), frame)
  await approach.locator('.map-exit-count').click()
  assert.ok(await approach.locator('[data-map-item="razor_5"]').isVisible())
  await position(page, fork)
  await approach.locator('.map-exit-content').press('Enter')
  await position(page, 141)
  assert.ok(await panel.locator('.inspector-head h2').evaluate((el) => document.activeElement === el))
  assert.equal(await page.evaluate(() => history.length), historySize + 1)
  assert.equal(await page.evaluate(() => history.state.frame.mapReading.trail.at(-2)), stablePosition(142))
  assert.ok(await panel.locator('[data-map-item="razor_5"]').isVisible())
  assert.doesNotMatch(await panel.innerText(), /正在预览|点选预览/)
  await panel.locator('[data-back-fork]').click()
  await position(page, fork)
  assert.ok(await approach.locator('.map-exit-content').evaluate((el) => document.activeElement === el))
  await leave.locator('.map-exit-content').click()
  await position(page, 141)
  assert.equal(await page.evaluate(() => history.state.frame.mapReading.trail.at(-2)), stablePosition(143))
  await page.goBack()
  await position(page, fork)
  await page.goForward()
  await position(page, 141)
  assert.equal(await page.evaluate(() => history.state.frame.mapReading.trail.at(-2)), stablePosition(143))
  assert.deepEqual((await stored(page)).progress, journal.progress)
  assert.deepEqual((await stored(page)).run, journal.run)
  await page.close()
  console.log('✓ 剃刀悬浮和键盘预览、一次前进、同终点分线、历史往返与收集展开')
}

async function wraithChoice() {
  const page = await open(DESKTOP, 'full', false)
  const panel = page.locator('.inspector')
  await locate(page, 210, 'zh', 'nightmare')
  const leave = panel.locator('[data-exit="488"] .map-exit-content')
  const frame = await page.evaluate(() => history.state.frame)
  await leave.hover()
  await shot(page, '亡灵-悬浮离开')
  assert.deepEqual(await page.evaluate(() => history.state.frame), frame)
  await leave.click()
  await position(page, 488)
  assert.equal(await page.evaluate(() => history.state.frame.origin), 'nightmare')
  assert.doesNotMatch(await panel.innerText(), /正在预览|点选预览/)
  assert.equal(await panel.locator('[data-exit="488"]').count(), 0)
  assert.equal(await panel.locator('[data-exit] .map-exit-content').count(), 2)
  await panel.locator('[data-exit="491"] .map-exit-content').hover()
  await shot(page, '亡灵-离开分岔')
  await panel.locator('[data-exit="491"] .map-exit-content').click()
  await position(page, 492)
  await panel.locator('[data-exit="493"] .map-exit-content').waitFor()
  await panel.locator('[data-back-fork]').click()
  await position(page, 488)
  await locate(page, 491, 'zh', 'nightmare')
  await panel.locator('[data-exit="491"] .map-exit-content').click()
  await position(page, 492)
  await page.close()
  console.log('✓ 亡灵从梦魇入口一步到离开分岔，选择后直接显示后续操作，箭头标注也可继续')
}

async function branchScenes() {
  const page = await open()
  const panel = page.locator('.inspector')
  const choice = (option) => panel.locator('[data-exit="' + option + '"] .map-exit-content')
  async function follow(option, destination) {
    await choice(option).click()
    await position(page, destination)
    assert.doesNotMatch(await panel.innerText(), /正在预览|点选预览/)
  }
  await locate(page, 73)
  await follow(74, 77)
  assert.match(await choice(316).innerText(), /女巫/)
  await choice(316).hover()
  await shot(page, '第一章-救她后反悔')
  await follow(316, 220)
  await choice(221).waitFor()
  await locate(page, 73)
  await follow(906, 317)
  await choice(318).waitFor()
  await choice(945).waitFor()
  const call = positionIndex('call-downstairs')
  const ambush = positionIndex('arm-after-calling')
  for (const called of [false, true]) {
    await locate(page, 71)
    await follow(214, 924)
    if (called) {
      await follow(call, 924)
      await choice(call).waitFor({ state: 'detached' })
      await page.reload({ waitUntil: 'commit' })
      await position(page, 924)
      assert.equal(await choice(call).count(), 0)
    }
    await follow(926, 215)
    await follow(216, 217)
    assert.equal(await choice(called ? 922 : ambush).count(), 0)
    await follow(called ? ambush : 922, called ? 228 : 921)
    if (!called) {
      assert.match(await choice(222).innerText(), /反击/)
      await choice(227).waitFor()
    }
  }
  await locate(page, 325)
  await follow(345, 345)
  await choice(888).hover()
  await shot(page, '囚徒-空手下楼')
  await follow(888, 326)
  await choice(329).waitFor()
  await locate(page, 94)
  await follow(94, 95)
  const beforeQuestions = await page.evaluate(() => history.state.frame.mapReading.trail)
  await follow(96, 97)
  assert.deepEqual(await page.evaluate(() => history.state.frame.mapReading.trail), [
    ...beforeQuestions,
    stablePosition(96),
    stablePosition(96),
    stablePosition(97),
  ])
  await panel.locator('[data-back-fork]').click()
  await position(page, 95)
  await choice(100).waitFor()
  for (const [entry, steps, available, blocked] of [
    [175, [[461, 462]], 464, 828],
    [
      176,
      [
        [175, 175],
        [827, 462],
      ],
      828,
      464,
    ],
    [261, [], 1012, 300],
    [
      236,
      [
        [238, 238],
        [240, 241],
        [261, 261],
      ],
      300,
      1012,
    ],
    [358, [[860, 861]], 864, 871],
    [
      355,
      [
        [358, 358],
        [860, 861],
      ],
      871,
      864,
    ],
  ]) {
    await locate(page, entry)
    for (const step of steps) await follow(...step)
    await choice(available).waitFor()
    assert.equal(await choice(blocked).count(), 0, entry + ' → ' + blocked)
  }
  for (const [id, name] of [
    [182, '幽灵-回到楼上'],
    [90, '少女-救出公主'],
    [861, '对手-再近一点'],
    [301, '野兽-找到心脏'],
    [576, '对手-交战'],
    [571, '对手-逃跑'],
    [626, '针眼-地下室'],
    [147, '剃刀-第三章'],
    [447, '牢笼-交谈'],
    [939, '棘刺-信任'],
    [317, '第一章-反击'],
    [781, '成神-拿刀'],
    [708, '成神-神性的血肉'],
  ]) {
    await locate(page, id)
    if (id === 576) {
      const escape = await panel.locator('[data-exit="379"]').innerText()
      assert.match(escape, /愤怒/)
      assert.match(escape, /本轮是否到过/)
      assert.match(await panel.locator('[data-exit="630"]').innerText(), /针眼/)
    }
    if (id === 182) {
      assert.match(await choice(183).innerText(), /打开门/)
      assert.match(await choice(186).innerText(), /空手时先拿刀/)
    }
    await shot(page, name)
  }
  await page.close()
  console.log('✓ 第一章救她与当场动手、囚徒强制拿刀、少女连续追问、幽灵和野兽与对手汇合后的持刀分支')
}

async function allForks() {
  const page = await open()
  const panel = page.locator('.inspector')
  const sources = vertices.flatMap((_, id) => (mapLinksFrom(id).length > 1 ? [id] : []))
  const issues = []
  for (const source of sources) {
    const origin = originAt(source)
    const path = mapRoute(vertices[source].key, origin, source)
    const options = routeExits(path, path.nodes.lastIndexOf(source), 4).map((choice) => choice.option)
    await locate(page, source, 'zh', origin)
    const result = await panel.evaluate((section) => {
      const cards = [...section.querySelectorAll('.map-exits .map-exit-card')]
      return {
        buttons: cards
          .filter((card) => card.querySelector('button.map-exit-content'))
          .map((card) => Number(card.dataset.exit)),
        titles: cards.map((card) => card.querySelector('.map-exit-title strong')?.textContent),
        overflow: section.scrollWidth > section.clientWidth,
        repeated: /其他出口|预览此出口|同名标注|尚未记录本轮|点选预览|正在预览/.test(section.innerText),
      }
    })
    if (
      !options.length ||
      String(result.buttons) !== String(options) ||
      new Set(result.titles).size !== options.length ||
      result.titles.includes('选择') ||
      result.overflow ||
      result.repeated
    )
      issues.push({ source, options, ...result })
  }
  await page.close()
  assert.deepEqual(issues, [])
  console.log('✓ 逐一打开全图 ' + sources.length + ' 个分岔，实际按钮、剧透范围、可读标题与地图一致')
}

async function branchDevices() {
  const page = await open(PHONE)
  const panel = page.locator('.inspector')
  await locate(page, 458)
  const first = panel.locator('[data-exit="326"] .map-exit-content')
  const later = panel.locator('[data-exit="330"] .map-exit-content')
  assert.match(await panel.innerText(), /轻触前进/)
  assert.doesNotMatch(await panel.innerText(), /悬浮预览|点选预览/)
  assert.match(await first.innerText(), /初遇公主时/)
  assert.equal(await later.count(), 0)
  await first.tap()
  await position(page, 326)
  assert.equal(await panel.locator('[data-exit="457"]').count(), 0)
  await locate(page, 330)
  await panel.locator('[data-exit="459"] .map-exit-content').tap()
  await position(page, 458)
  assert.equal(await first.count(), 0)
  assert.match(await later.innerText(), /与公主交谈时/)
  await shot(page, '囚徒-关门后的选择')
  await later.tap()
  await position(page, 330)
  await panel.locator('[data-back-fork]').tap()
  await position(page, 458)
  await later.tap()
  await position(page, 330)
  await panel.locator('[data-exit="331"] .map-exit-content').waitFor()
  assert.equal(await panel.locator('[data-exit="459"]').count(), 0)
  await locate(page, 135)
  const count = panel.locator('[data-exit="142"] .map-exit-count')
  await count.tap()
  await position(page, 135)
  assert.equal(await count.getAttribute('aria-expanded'), 'true')
  await panel.locator('[data-exit="142"] .map-exit-destination').tap()
  await position(page, 141)
  await panel.locator('[data-back-fork]').tap()
  await position(page, 135)
  await page.setViewportSize(DESKTOP)
  await by(page, '暗色模式').click()
  await locate(page, 135, 'en')
  const english = panel.locator('[data-exit="143"] .map-exit-content')
  assert.match(await english.innerText(), /Voice of the Paranoid/)
  assert.doesNotMatch(await panel.innerText(), /Other exits|Preview this exit|Same label/)
  await english.hover()
  await shot(page, '整卡预览-英文暗色')
  await page.setViewportSize(NARROW)
  await assertDisplay(page)
  await page.close()
  console.log('✓ 触屏轻触前进、独立展开收集、返回分岔和英文暗色小屏')
}

async function returnToFollowing(page) {
  const control = page.locator(
    '[data-sidebar-return-following]:visible,[data-map-return-following]:visible',
  )
  await control.first().waitFor()
  assert.equal(await control.count(), 1)
  await control.click()
}
async function fullTrace(viewport) {
  const page = await open(viewport)
  await traceItem(page, 'thorn_15')
  await position(page, 934)
  const tracking = page.locator('.map-tracking-copy')
  assert.match(await tracking.innerText(), /棘刺 3-5\s*来自女巫/)
  const ids = await page
    .locator('.inspector [data-map-item]')
    .evaluateAll((items) => items.map((el) => el.dataset.mapItem))
  assert.deepEqual(ids.sort(), ['ACH_THORN_KISS', 'thorn_15', 'thorn_16'])
  await goalVisible(page)
  await shot(page, '棘刺目标-' + viewport.width)
  await by(page, '上一分岔').click()
  await position(page, 511)
  const recommended = page.locator('[data-exit="935"]')
  const other = page.locator('[data-exit="512"]')
  assert.equal(await recommended.getAttribute('data-recommended'), 'true')
  assert.match(await recommended.innerText(), /坠入情网之声/)
  assert.match(await other.innerText(), /跳过「亲吻她」/)
  assert.equal(await other.locator('[data-map-item=thorn_15]').count(), 0)
  await shot(page, '分岔-' + viewport.width)
  await other.locator('.map-exit-content').click()
  await position(page, 513)
  assert.match(await tracking.innerText(), /棘刺 3-5/)
  assert.doesNotMatch(await page.locator('.inspector').innerText(), /正在预览|点选预览/)
  await button(page, '.inspector .map-thorn-review summary')
  await button(page, '.inspector .map-thorn-review button')
  const answer = mapRoute('thorn', 'witch', undefined, 'thorn_15').steps.find(
    (step) => step.id === 'thorn-answer-witch',
  )
  const menus = mapOptionSources(answer.point)
  assert.equal(menus.length, 1)
  const [dialogue] = menus
  await position(page, answer.point)
  await page.locator('[data-map-step=thorn-answer-witch][aria-current=step]').waitFor()
  await button(page, '[data-map-open-guide]')
  await page.locator('[data-step=thorn-answer-witch][data-preview=true]').waitFor()
  await button(page, '[data-walk-here]')
  await page.locator('[data-step=thorn-answer-witch][data-preview=false]').waitFor()
  await tab(page, 'map')
  await returnToFollowing(page)
  await position(page, dialogue)
  await page.locator('.inspector [data-walk-action="witch_1_encounter:444"]').waitFor()
  const camera = (await drawing(page)).cam
  await button(page, '.map-home')
  assert.match(await tracking.innerText(), /棘刺 3-5/)
  await returnToFollowing(page)
  await position(page, dialogue)
  await page.locator('.inspector [data-walk-action="witch_1_encounter:444"]').waitFor()
  assert.deepEqual((await drawing(page)).cam, camera)
  if (!(await by(page, '定位目标').count())) await button(page, '.map-more summary')
  await by(page, '定位目标').first().click()
  await position(page, 934)
  await page.locator('.inspector [data-mark=thorn_15]').click()
  await markIs(page, 'thorn_15', true)
  await markIs(page, 'thorn_16', false)
  await markIs(page, 'ACH_THORN_KISS', false)
  await returnToList(page)
  assert.equal(await page.locator('[data-memory=thorn_15]').count(), 0)
  assert.equal(await page.evaluate(() => document.activeElement.dataset.memory), 'thorn_16')
  await button(page, '[data-album-undo]')
  await markIs(page, 'thorn_15', false)
  await tab(page, 'map')
  await position(page, 934)
  await page.reload()
  await page.locator('.map-tracking-copy').waitFor()
  await goalVisible(page)
  await returnToFollowing(page)
  await position(page, dialogue)
  await page.locator('.inspector [data-walk-action="witch_1_encounter:444"]').waitFor()
  assert.equal(await page.locator('[data-map-continue]').count(), 0)
  if (viewport === DESKTOP) {
    const adjusted = await arrange(page, centerOf(dialogue), 0.96, { keepPanel: true })
    await chooseChapter(page, 'prisoner')
    await page.locator('[data-sidebar-return-following]').waitFor()
    await page.reload()
    await returnToFollowing(page)
    await page.locator('.inspector [data-walk-action="witch_1_encounter:444"]').waitFor()
    await position(page, dialogue)
    assert.deepEqual((await drawing(page)).cam, adjusted.cam)
    assert.equal(await page.locator('[data-sidebar-return-following]').count(), 0)
  }
  await page.close()
  console.log('✓ 棘刺双向追踪、分岔、攻略、撤销与刷新', viewport.width)
}
async function reverseTrace() {
  const page = await open()
  await traceItem(page, 'thorn_16')
  await position(page, 934)
  await button(page, '.inspector [data-mark=ACH_THORN_KISS]')
  await returnToList(page)
  assert.equal(await page.evaluate(() => document.activeElement.dataset.memory), 'thorn_16')
  await markIs(page, 'thorn_15', false)
  await markIs(page, 'thorn_16', false)
  await tab(page, 'achievements')
  await markIs(page, 'ACH_THORN_KISS', true)
  await tab(page, 'plan')
  await button(page, '[data-plan-tab=plans]')
  await button(page, '[data-collection-plan]')
  assert.equal(await page.locator('[data-plan-item=ACH_THORN_KISS]').count(), 0)
  await button(page, '[data-stage=unknown] [data-goals=thorn] summary')
  await button(page, '[data-plan-track=thorn_15]')
  await position(page, 934)
  assert.match(await page.locator('.map-tracking-copy').innerText(), /来自女巫/)
  await by(page, '上一分岔').click()
  await returnToList(page)
  assert.equal(await page.evaluate(() => document.activeElement.dataset.goal), 'thorn_15')
  await button(page, '[data-plan-tab=currentRun]')
  await by(page, '从「新游戏」开始记录').click()
  await by(page, '确认开始记录').click()
  await page.locator('[data-run-status=started]').waitFor()
  assert.equal(await page.locator('.plan-slot.filled').count(), 0)
  await tab(page, 'achievements')
  await markIs(page, 'ACH_THORN_KISS', true)
  await page.close()
  console.log('✓ 单独确认成就，规划追踪后返回原入口，新周目保留收集')
}
async function screens() {
  const page = await open()
  await traceItem(page, 'thorn_15')
  for (const viewport of [PHONE, LANDSCAPE, NARROW, DESKTOP]) {
    await page.setViewportSize(viewport)
    await shot(page, '旋转-' + viewport.width)
    await goalVisible(page)
  }
  for (const selector of ['全图总览', '路线总览']) {
    const initial = (await drawing(page)).cam
    await by(page, selector).click()
    const fit = (await drawing(page)).cam
    assert.ok(fit.scale < initial.scale)
    await by(page, '恢复查看视角').click()
    assert.deepEqual((await drawing(page)).cam, initial)
  }
  await page.setViewportSize(PHONE)
  await settled(page)
  await page.mouse.move(145, 315)
  await page.mouse.down()
  await page.mouse.move(202, 346, { steps: 8 })
  await page.mouse.up()
  const moved = (await drawing(page)).cam
  await page.setViewportSize(LANDSCAPE)
  const rotated = (await drawing(page)).cam
  assert.equal(rotated.scale, moved.scale)
  assert.ok(Math.hypot(rotated.x - moved.x, rotated.y - moved.y) * moved.scale < TOLERANCE)
  await page.close()
  console.log('✓ 旋转、窄屏、手动平移、全图与路线总览恢复')
}
const WHEEL_RATE = 0.0015
const CAMERA_TOLERANCE = 6
const MAP_SCALES = [0.33, 0.5]
const LEGEND = { width: 470, height: 850 }
const mid = ({ x, y, w, h }) => ({ x: x + w / 2, y: y + h / 2 })
const centerOf = (id) => mid(vertices[id].box ?? vertices[id])
const dense = mid({
  x: centerOf(188).x,
  y: centerOf(188).y,
  w: centerOf(468).x - centerOf(188).x,
  h: centerOf(468).y - centerOf(188).y,
})
async function hidePanel(page) {
  if (await page.locator('.inspector').count()) await button(page, '.inspector header .tool')
  await settled(page)
}
async function arrange(page, point, scale, { keepPanel = false } = {}) {
  if (!keepPanel) await hidePanel(page)
  const canvas = await page.locator('.world').boundingBox()
  const x = canvas.x + canvas.width / 2,
    y = canvas.y + canvas.height / 2
  const before = await drawing(page)
  await page.mouse.move(x, y)
  await page.mouse.wheel(0, -Math.log(scale / before.cam.scale) / WHEEL_RATE)
  const { cam } = await drawing(page)
  const dx = (cam.x - point.x) * cam.scale,
    dy = (cam.y - point.y) * cam.scale
  // 视角已在容差内时，短距离拖动会被识别成点击。
  if (Math.hypot(dx, dy) >= CAMERA_TOLERANCE) {
    await page.mouse.down()
    await page.mouse.move(x + dx, y + dy, { steps: 4 })
    await page.mouse.up()
  }
  const after = await drawing(page)
  assert.ok(Math.abs(after.cam.scale - scale) < 0.002, '设置缩放 ' + scale)
  assert.ok(
    Math.hypot(after.cam.x - point.x, after.cam.y - point.y) * scale < CAMERA_TOLERANCE,
    '定位视角 ' + JSON.stringify(after.cam),
  )
  return after
}
async function selectAt(page, point, id, type) {
  reports.push({ 位置: stablePosition(id), 方式: type, 坐标: point })
  if (type === '触控') await page.touchscreen.tap(point.x, point.y)
  else await page.mouse.click(point.x, point.y)
  if (positionStar(id).length) {
    const award = id === 765 ? 'ACH_DRAGON_FUSE' : 'ACH_DRAGON_LOOP'
    await page.locator('dialog [data-mark=' + award + ']').waitFor()
    await markIs(page, award, false, 'dialog')
    await escape(page)
  } else {
    await position(page, id)
    await page.locator('.inspector').waitFor()
  }
}
async function joins() {
  for (const lang of ['zh', 'en']) {
    const page = await open(PHONE)
    for (const id of [
      positionIndex('opening-question-weapon'),
      positionIndex('opening-drop-after-fear'),
      positionIndex('beast-counter-again'),
      positionIndex('beast-counter-after-wild'),
      980,
    ]) {
      await locate(page, id, lang, originAt(id))
      await hidePanel(page)
      const { rows } = await drawing(page)
      const normalize = (text) => text.replace(/\s+/gu, '')
      const label = normalize(caption(vertices[id].n, lang))
      const row = rows.find(
        (r, i) =>
          r.text.trim() &&
          normalize(
            rows
              .slice(i)
              .map((line) => line.text)
              .join(''),
          ).startsWith(label),
      )
      assert.ok(row, label + ' / ' + rows.map((r) => r.text).join('、'))
      if (id === positionIndex('beast-counter-after-wild')) await shot(page, '受伤反击-' + lang)
      await selectAt(page, row, id, '触控')
    }
    await page.close()
  }
  console.log('✓ 手机中英文触控分辨第一章追问与放刀、野兽再次反击、牢笼空手交谈')
}

async function hatch() {
  const page = await open()
  const id = 524
  for (const theme of ['亮色', '暗色']) {
    await locate(page, id)
    if (theme === '暗色') await by(page, '暗色模式').click()
    await hidePanel(page)
    const { cam, rows } = await drawing(page)
    const label = caption(vertices[id].n, 'zh')
    assert.ok(
      rows.some((row) => row.text === label),
      label,
    )
    const canvas = await page.locator('canvas.world').boundingBox()
    const box = vertices[id].box
    // 取节点上方的内部纹理，避开文字、边框和焦点环。
    const clip = {
      x: canvas.x + canvas.width / 2 + (box.x + box.w / 4 - cam.x) * cam.scale,
      y: canvas.y + canvas.height / 2 + (box.y + box.h / 8 - cam.y) * cam.scale,
      width: (box.w * cam.scale) / 2,
      height: (box.h * cam.scale) / 8,
    }
    const { data, info } = await sharp(await page.screenshot({ clip }))
      .raw()
      .toBuffer({ resolveWithObject: true })
    const highlightDifference = 60
    let highlighted = 0
    for (let n = 0; n < data.length; n += info.channels)
      if (data[n] - data[n + 1] > highlightDifference) highlighted++
    const ratio = highlighted / (info.width * info.height)
    await shot(page, '节点底纹-' + theme)
    assert.ok(ratio < 0.1, theme + ' 实色底纹比例 ' + ratio)
  }
  await page.close()
  console.log('✓ 章节节点高亮时保留浅色网纹，文字与边框独立着色')
}

async function annotations() {
  const page = await open()
  for (const lang of ['zh', 'en']) {
    await locate(page, 188, lang)
    for (const scale of MAP_SCALES) {
      const snapshot = await arrange(page, dense, scale)
      await shot(page, '公主与龙-' + lang + '-' + Math.round(scale * 100))
      const label = (text, expected) => {
        const rows = snapshot.rows.filter((row) => row.text === text)
        assert.ok(rows.length, '可见标注 ' + text + ' ' + snapshot.rows.map((row) => row.text).join('/'))
        return rows.sort((a, b) => Math.abs(a.y - expected) - Math.abs(b.y - expected))[0]
      }
      const canvas = await page.locator('canvas.world').boundingBox()
      const y = canvas.y + canvas.height / 2
      const talk = label(lang === 'zh' ? '交谈／探索' : 'Talk/Explore', y)
      const wait = label(lang === 'zh' ? '等待' : 'Wait', y)
      assert.ok(talk.x > wait.x, '交谈与等待分别位于两弧外侧')
      for (const [point, id, type] of [
        [talk, 213, '鼠标'],
        [wait, 469, '触控'],
      ]) {
        await arrange(page, dense, scale)
        await selectAt(page, point, id, type)
        await hidePanel(page)
      }
      for (const id of [765, 558]) {
        await locate(page, 188, lang)
        const { rows, cam } = await arrange(page, dense, scale)
        const title =
          id === 765
            ? lang === 'zh'
              ? '公主与龙'
              : 'The Princess and the Dragon'
            : lang === 'zh'
              ? '选完所有'
              : 'Exhaust'
        const line = rows.find((row) => row.text.startsWith(title))
        assert.ok(line, '星标文字 ' + title + ' ' + rows.map((row) => row.text).join('/'))
        await selectAt(page, line, id, '鼠标')
        const parts = positionStar(id).map((index) => strokes[index])
        const left = Math.min(...parts.map((box) => box.x))
        const right = Math.max(...parts.map((box) => box.x + box.w))
        const icon = {
          x: line.x - line.width / 2 - 4 - Math.max(10, (right - left) * cam.scale) / 2,
          y: line.y,
        }
        await selectAt(page, icon, id, '触控')
      }
      await locate(page, 471, lang)
      const lower = await arrange(page, centerOf(471), scale)
      const option = lower.rows
        .filter((row) => row.text === (lang === 'zh' ? '交谈／探索' : 'Talk/Explore'))
        .sort((a, b) => Math.abs(a.y - y) - Math.abs(b.y - y))[0]
      assert.ok(option, '下方另一条交谈标注')
      await selectAt(page, option, 471, '鼠标')
    }
    await locate(page, 914, lang)
    assert.match(
      await page.locator('[data-current-note]').innerText(),
      /附身前的选择|Choices before possession/i,
    )
    await shot(page, '附身前的选择-' + lang)
  }
  await page.close()
  console.log('✓ 公主与龙中英双语两档缩放、三条曲线、星标及其文字、附身说明')
}
const LARGE = { width: 2059, height: 1247 }
const LEGEND_SCALE = 0.52
const CABIN_OVERVIEW_SCALE = 0.14
const CABIN_SCALE = 0.96
async function stableLegend() {
  const page = await open(LARGE)
  const bottom = vertices[920].y + vertices[920].h
  const first = vertices[915]
  const last = vertices[919]
  const x = (first.x + last.x + last.w) / 2
  const y = (first.y + bottom) / 2
  for (const lang of ['zh', 'en']) {
    await locate(page, 915, lang)
    await hidePanel(page)
    const headings =
      lang === 'zh'
        ? [/路线锁定机制/, /离开分支/, /你脑海中的声音/, /特殊成就的位置/, /图中省略/, /按行列查找/]
        : [
            /The Long Quiet and locked paths/,
            /Empty returns/,
            /Voices in your head/,
            /Stars mark/,
            /chart omits/,
            /Find memories/,
          ]
    const expectSections = ({ rows }) =>
      headings.forEach((pattern) =>
        assert.ok(
          rows.some(({ text }) => pattern.test(text)),
          pattern + ' ' + rows.map((r) => r.text).join('/'),
        ),
      )
    const before = await drawing(page)
    await button(page, '[data-map-fit-legend]')
    expectSections(await drawing(page))
    await shot(page, '图例全览-' + lang)
    await button(page, '[data-map-fit-legend]')
    assert.deepEqual((await drawing(page)).cam, before.cam)
    const reference = await arrange(page, { x, y }, LEGEND_SCALE)
    expectSections(reference)
    const canvas = await page.locator('.world').boundingBox()
    const texts = reference.rows.filter(
      (row) =>
        row.x > canvas.x + canvas.width / 2 - (x - first.x) * LEGEND_SCALE - TOLERANCE &&
        row.x < canvas.x + canvas.width / 2 + (last.x + last.w - x) * LEGEND_SCALE + TOLERANCE,
    )
    const edgeShift = canvas.height / 2 - (y - first.y) * LEGEND_SCALE
    const probe = async (dy) => {
      const scene = await arrange(page, { x, y: y + dy / LEGEND_SCALE }, LEGEND_SCALE)
      const change = (scene.cam.y - reference.cam.y) * LEGEND_SCALE
      const dx = (scene.cam.x - reference.cam.x) * LEGEND_SCALE
      for (const row of texts) {
        const ry = row.y - change
        if (
          ry - row.height / 2 < canvas.y + TOLERANCE ||
          ry + row.height / 2 > canvas.y + canvas.height - TOLERANCE
        )
          continue
        assert.ok(
          scene.rows.some((r) => r.text === row.text && Math.hypot(r.x - row.x + dx, r.y - ry) < TOLERANCE),
          row.text + ' 平移后应保留',
        )
      }
    }
    for (const delta of [-1, 1]) {
      await probe(delta * (edgeShift + 24))
      await shot(page, '图例平移-' + lang + (delta > 0 ? '-上' : '-下'))
    }
    await probe(0)
  }
  await page.setViewportSize(PHONE)
  await settled(page)
  await button(page, '[data-map-read-legend]')
  assert.equal(await page.locator('.map-note-reader[open] .map-note-topic').count(), 6)
  await shot(page, '手机图例')
  await escape(page)
  await assertDisplay(page)
  await page.close()
  console.log('✓ 52% 双语图例沿屏幕边缘平移，六块文字不重排，图例总览可原位返回')
}
async function finalCabin() {
  const page = await open(LARGE)
  const id = eventPoint(eventTarget('zfinale_5'))
  const captionPoint = 537
  const camera = centerOf(id)
  const key = vertices[id].image.split('/').at(-1).split('.')[0]
  for (const lang of ['zh', 'en']) {
    await locate(page, id, lang)
    const captionTitle = caption(vertices[captionPoint].n, lang).split('\n')[0]
    await arrange(page, camera, CABIN_OVERVIEW_SCALE)
    await button(page, '[data-map-clear-selection]')
    const overview = await drawing(page)
    const small = overview.images.find((i) => i.name === key)
    assert.ok(small, '总览中显示最终小屋')
    assert.ok(Math.abs(small.right - small.left - vertices[id].w * CABIN_OVERVIEW_SCALE) < TOLERANCE)
    assert.ok(Math.abs(small.bottom - small.top - vertices[id].h * CABIN_OVERVIEW_SCALE) < TOLERANCE)
    assert.ok(!overview.rows.some((row) => row.text === captionTitle))
    await shot(page, '最终小屋-' + lang + '-14')
    await selectAt(
      page,
      { x: (small.left + small.right) / 2, y: (small.top + small.bottom) / 2 },
      id,
      '触控',
    )
    await page.locator('.inspector [data-map-item=zfinale_5]').waitFor()
    const { rows, images } = await arrange(page, camera, CABIN_SCALE)
    const image = images.find((i) => i.name === key)
    assert.ok(image, '终局图片已绘制')
    assert.ok(image.nativeSize, '插图按原始分辨率合成')
    const title = rows.find((row) => row.text === captionTitle)
    assert.ok(title && title.y - title.height / 2 > image.bottom, captionTitle)
    for (const row of rows) {
      const overlaps =
        row.x + row.width / 2 > image.left &&
        row.x - row.width / 2 < image.right &&
        row.y + row.height / 2 > image.top &&
        row.y - row.height / 2 < image.bottom
      assert.ok(!overlaps, row.text + ' 和内景分离')
    }
    await shot(page, '最终小屋-' + lang + '-96')
    await selectAt(
      page,
      { x: (image.left + image.right) / 2, y: (image.top + image.bottom) / 2 },
      id,
      '鼠标',
    )
    await page.locator('.inspector [data-map-item=zfinale_5]').waitFor()
    await arrange(page, camera, CABIN_SCALE)
    await selectAt(page, title, captionPoint, '触控')
  }
  await page.close()
  console.log('✓ 14% 与 96% 双语终局内景、图注分别显示与命中')
}
async function cancellation() {
  for (const viewport of [DESKTOP, PHONE, NARROW]) {
    const page = await open(viewport)
    const clear = page.locator('[data-map-clear-selection]')
    assert.equal(await clear.count(), 0)
    await locate(page, 18)
    await hidePanel(page)
    assert.equal(await clear.innerText(), '取消路线选择')
    await assertDisplay(page)
    await shot(page, '取消选择-' + viewport.width)
    const before = await drawing(page)
    await clear.click()
    await clear.waitFor({ state: 'detached' })
    assert.deepEqual((await drawing(page)).cam, before.cam)
    assert.equal(await page.locator('.inspector,[data-map-fit-route],.map-branches,.map-resume').count(), 0)
    await page.goBack()
    await position(page, 18)
    await hidePanel(page)
    const world = await page.locator('canvas.world').boundingBox()
    const x = world.x + world.width / 2
    const y = world.y + world.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + 40, y + 24, { steps: 4 })
    await page.mouse.up()
    assert.equal(await clear.count(), 1)
    await escape(page)
    await clear.waitFor({ state: 'detached' })
    await locate(page, 915)
    await arrange(page, { x: vertices[915].x + vertices[915].w / 2, y: vertices[915].y - 240 }, 0.52)
    await page.mouse.click(x, y)
    await clear.waitFor({ state: 'detached' })
    await traceItem(page, 'thorn_2')
    assert.equal(await clear.innerText(), '结束追踪')
    const old = await stored(page)
    await hidePanel(page)
    await assertDisplay(page)
    if (viewport === NARROW) {
      await button(page, '.map-more summary')
      const popup = page.locator('.map-more[open] .map-more-actions')
      await popup.waitFor()
      assert.equal(await popup.locator('button').count(), 2)
      for (const option of await popup.locator('button').all()) {
        const box = await option.boundingBox()
        assert.ok(
          box.x >= 0 && box.x + box.width <= viewport.width && box.y + box.height <= viewport.height,
        )
        await option.click({ trial: true })
      }
      await shot(page, '更多操作-' + viewport.width)
      await escape(page)
      await popup.waitFor({ state: 'hidden' })
    }
    await clear.click()
    await page.locator('.map-tracking-copy').waitFor({ state: 'detached' })
    const journal = await stored(page)
    assert.deepEqual(journal.run, old.run)
    assert.deepEqual(journal.progress, old.progress)
    await page.close()
  }
  console.log('✓ 手动取消、空白点击、Esc、拖动和结束追踪均保留阅读记录')
}

async function legend() {
  const page = await open(LEGEND)
  for (const lang of ['zh', 'en']) {
    await locate(page, 915, lang)
    const center = centerOf(915)
    const scene = await arrange(page, { x: center.x, y: vertices[915].y }, 0.33)
    await shot(page, '图例-' + lang)
    const first = scene.rows.find((row) => /长终之寂|The Long Quiet and locked paths/.test(row.text))
    const next = scene.rows.find((row) => /离开分支|Empty returns/.test(row.text))
    assert.ok(first && next, scene.rows.map((row) => row.text).join('/'))
    assert.ok(first.y + first.height < next.y)
    await page.touchscreen.tap(first.x, first.y)
    const topic = page.locator('[data-current-note]')
    await topic.waitFor()
    await button(page, '.map-notes-controls button[aria-haspopup]')
    await page.locator('.map-note-reader[open]').waitFor()
    await shot(page, '规则阅读-' + lang)
    assert.equal(await page.locator('.map-note-reader .map-note-topic').count(), 6)
    await escape(page)
    await page.locator('.map-note-reader').waitFor({ state: 'detached' })
    await page.locator('.map-notes [data-current-note]').waitFor()
  }
  await page.setViewportSize(PHONE)
  await page.goto(address + '#lang=zh')
  await button(page, '.mobile-brand .tool')
  await page.locator('.search-field input').fill('路线锁定机制')
  await button(page, '[data-search-point="915"]')
  await page.locator('[data-current-note]').waitFor()
  assert.equal(await page.locator('.map-resume').count(), 0)
  await shot(page, '搜索图例-390')
  for (const row of (await drawing(page)).rows) assert.doesNotMatch(row.text, /^[，。！？）」]|[（「]$/u)
  await assertDisplay(page)
  await page.close()
  console.log('✓ 470 像素双语图例、阅读面板与 390 像素站内搜索')
}

const sharedAddress = (destination) =>
  address + new URL(shareURL({ lang: 'zh', origin: '', ...destination })).hash
const shareOption = async (page, key) => {
  const selector = '[data-share-option=' + key + ']'
  await page.evaluate(() => {
    window.copied = ''
  })
  await button(page, selector)
  const copied = new URL(await page.evaluate(() => window.copied))
  assert.equal(copied.protocol, 'https:')
  return readShare(copied.hash)
}
async function sharing() {
  const page = await open()
  await traceItem(page, 'thorn_15')
  const tracking = page.locator('.map-tracking-copy')
  const received = async () => assert.match(await tracking.innerText(), /棘刺 3-5/)
  const length = await page.evaluate(() => history.length)
  await locate(page, 423, 'zh', 'prisoner')
  assert.equal(await page.evaluate(() => history.length), length + 1)
  await received()
  await button(page, '.map-top [data-share]')
  const b = await shareOption(page, 'position')
  assert.equal(b.id, 'grey')
  assert.equal(b.point, 423)
  assert.equal(b.origin, 'prisoner')
  const a = await shareOption(page, 'route')
  assert.equal(a.id, 'thorn_15')
  assert.equal(a.origin, 'witch')
  assert.equal(await page.locator('[data-share-option=step]').count(), 0)
  await shot(page, '跨章分享')
  await escape(page)
  await page.goBack()
  await position(page, 934)
  await page.goForward()
  await position(page, 423)
  await received()
  await locate(page, 405)
  await button(page, '.map-top [data-share]')
  const step = await shareOption(page, 'step')
  assert.equal(step.id, 'thorn_15')
  assert.equal(step.stepId, 'thorn-answer-witch')
  await escape(page)
  const grey = {
    kind: 'route',
    id: 'grey',
    origin: 'prisoner',
    page: 'guide',
    stepId: 'grey-enter-drowned-grey',
  }
  await page.goto(sharedAddress(grey))
  await page.locator('[data-shared-preview]').waitFor()
  await received()
  assert.match(await page.locator('[data-shared-preview]').innerText(), /囚徒/)
  await page.goBack()
  await position(page, 405)
  await received()
  assert.equal(await page.locator('[data-shared-preview]').count(), 0)
  await page.goForward()
  await page.locator('[data-shared-preview]').waitFor()
  await button(page, '[data-shared-follow]')
  await page.locator('[data-step=grey-enter-drowned-grey]').first().waitFor()
  await page.goBack()
  await position(page, 405)
  await received()
  const preview = { kind: 'memory', id: 'thorn_16', page: 'preview' }
  await page.goto(sharedAddress(preview))
  await page.locator('.modal-preview').waitFor()
  await page.goBack()
  await page.locator('.modal-preview').waitFor({ state: 'hidden' })
  await received()
  await page.goForward()
  await page.locator('.modal-preview').waitFor()
  await markIs(page, 'thorn_16', false, 'dialog')
  await page.close()
  console.log('✓ 分享实际预览位置、当前步骤和原跟随，单条历史、跨路线确认与详情前进后退')
}
async function protectedPreview() {
  const page = await open(DESKTOP, 'first')
  const url = sharedAddress(mapPositionDestination(915, '', 'zh'))
  await page.goto(url)
  await button(page, '[data-shared-once]')
  await page.locator('[data-shared-note]').waitFor()
  assert.match(await page.locator('[data-shared-note]').innerText(), /路线锁定机制/)
  await page.goBack()
  await page.locator('[data-shared-note]').waitFor({ state: 'hidden' })
  await page.goForward()
  await page.locator('[data-shared-once]').waitFor()
  assert.equal(await page.locator('[data-shared-note]').count(), 0)
  await button(page, '[data-shared-once]')
  await page.reload()
  await page.locator('.walk-current').waitFor()
  assert.equal(await page.locator('[data-shared-note],[data-shared-once]').count(), 0)
  assert.equal(await page.locator('[data-chapter=thorn]').count(), 0)
  await page.goto(sharedAddress({ kind: 'memory', id: 'nightmare_11', page: 'preview' }))
  await button(page, '[data-shared-once]')
  const shared = page.locator('[data-shared-preview]')
  assert.match(await shared.innerText(), /梦魇 3-1/)
  assert.equal(await shared.locator('[data-shared-map]').count(), 0)
  assert.doesNotMatch(await shared.innerText(), /面具下的整段记忆|和她永远留下/)
  assert.match(await shared.innerText(), /后续内容已隐藏/)
  await page.close()
  console.log('✓ 单次查看仅开放获准的章节范围，历史前进重新保护，刷新保留原范围')
}

async function sharedDelivery() {
  const page = await open(DESKTOP, 'collect')
  const site = eventTarget('needle_20')
  const point = replayPoint(site, 4)
  const before = await stored(page)
  await page.goto(
    sharedAddress({
      kind: 'memory',
      id: 'needle_20',
      page: 'map',
      lang: 'zh',
      origin: site.origins[0],
      action: site.action.id,
      point,
    }),
  )
  await button(page, '[data-shared-once]')
  const shared = page.locator('[data-shared-preview]')
  await shared.waitFor()
  await shared.locator('[data-shared-map]').click()
  await position(page, point)
  assert.equal(await page.locator('dialog[open]').count(), 0)
  assert.deepEqual(await stored(page), before)
  await page.close()
  console.log('✓ 查漏时可从获准的单次预览定位终局，保留本机收集和周目记录')
}

async function sceneSwitching() {
  const page = await open(PHONE)
  const id = 'razor_10'
  const sites = eventsFor(id)
  const point = eventPoint(sites[0])
  const picker = page.locator('.inspector [data-scene-picker=' + id + ']')
  const primary = sites[0].action
  const armed = sites.find((site) => site.action.id === 'razor-flirt-armed').action
  await locate(page, point)
  await picker.waitFor()
  assert.equal(await picker.locator('option:not([disabled])').count(), sites.length)
  await picker.selectOption(primary.id)
  await button(page, '.inspector [data-track-action]')
  await page.locator('.map-tracking-copy').waitFor()
  const before = await stored(page)
  await picker.selectOption(armed.id)
  await page.locator('.inspector [data-scene-action=' + armed.id + ']').waitFor()
  await assertDisplay(page)
  await shot(page, '切换操作-' + PHONE.width)
  const entrance = page.locator('.inspector [data-action-entry]')
  await entrance.locator('summary').click()
  const example = entryExample('razor', '', armed)
  assert.deepEqual(
    await entrance.locator('li').allInnerTexts(),
    example.map((ref) => actionLabels[ref][0]),
  )
  await entrance.locator('summary').click()
  await button(page, '.map-top [data-share]')
  assert.equal(await page.locator('[data-share-option=step]').count(), 0)
  assert.equal((await shareOption(page, 'route')).action, primary.id)
  const location = await shareOption(page, 'position')
  assert.equal(location.action, armed.id)
  await escape(page)
  await button(page, '.inspector [data-track-action]')
  await page.locator('.inspector [data-track-action]').waitFor({ state: 'hidden' })
  assert.deepEqual((await stored(page)).progress, before.progress)
  await button(page, '[data-map-clear-selection]')
  await locate(page, 445, 'zh', 'tower')
  const fury = page.locator('.inspector [data-scene-picker=fury_14]')
  assert.equal(
    await fury.locator('option:not([disabled])').count(),
    eventsFor('fury_14', { origin: 'tower' }).length,
  )
  await page.close()

  const once = await open(DESKTOP, 'first')
  const replay = eventTarget('prisoner_17')
  for (const [lang, action, at] of [
    ['zh', primary, point],
    ['en', armed, point],
    ['zh', replay.action, eventPoint(replay)],
    ['en', replay.action, replayPoint(replay, 4)],
  ]) {
    await once.goto(sharedAddress({ ...location, id: action.items[0], lang, action: action.id, point: at }))
    await button(once, '[data-shared-once]')
    const shared = once.locator('[data-shared-preview]')
    const detail = shared.locator('[data-scene-action=' + action.id + ']')
    await detail.waitFor()
    const isFinale = action.mode === 'replay' && at === replayPoint(replay, 4)
    assert.equal(await shared.getAttribute('lang'), 'zh-CN')
    assert.ok((await detail.innerText()).includes((isFinale ? action.scene : action.title)[0]))
    assert.equal(await shared.locator('[data-scene-picker],[data-track-action],[data-mark]').count(), 0)
    if (action.mode === 'replay') {
      const expected = at === eventPoint(replay) ? '前置交付' : '终局解锁'
      assert.ok((await shared.innerText()).includes(expected))
    }
    await escape(once)
  }
  await once.close()
  console.log('✓ 同一图元的不同操作可切换，位置与路线分别分享，单次预览保留语言及回放阶段')
}

async function gameProgressEntry() {
  const page = await open()
  await tab(page, 'plan')
  const welcome = page.locator('[data-run-status=unrecorded]')
  assert.match(await welcome.innerText(), /游戏进度/)
  assert.equal(await page.locator('[data-deliver], [data-pick], .next-pick').count(), 0)
  assert.doesNotMatch(await page.locator('body').textContent(), /入口待核对|尚未记录本轮/)
  await shot(page, '周目规划-游戏进度')
  await by(page, '返回攻略').click()
  await page.locator('canvas.world').waitFor()
  await tab(page, 'plan')
  await by(page, '导入游戏存档').click()
  await page.locator('dialog[open] input[type=file]').waitFor({ state: 'attached' })
  await escape(page)
  await by(page, '从「新游戏」开始记录').click()
  await by(page, '取消').click()
  await welcome.waitFor()
  assert.equal((await stored(page)).run.source, 'unrecorded')
  await by(page, '从「新游戏」开始记录').click()
  await by(page, '确认开始记录').click()
  await page.locator('[data-run-status=started]').waitFor()
  await page.locator('[data-pick=origin]').selectOption('tower')
  await page.locator('[data-pick=outcome]').selectOption('tower-submit')
  await button(page, '[data-deliver]')
  await button(page, '[data-plan-tab=plans]')
  await button(page, '[data-collection-plan]')
  const grace = page.locator('[data-plan-item=ACH_APOTH_GRACE]')
  await grace.locator('xpath=ancestor::details/summary').click()
  await grace.locator('[data-goal]').click()
  const blocked = page.locator('dialog[open] [data-entry-state=blocked]')
  assert.match(await blocked.innerText(), /已.*进入过「塔楼」/)
  await shot(page, '成就-塔楼已走过')
  await by(page, '查看游戏进度').click()
  await page.locator('[data-run-status=started]').waitFor()
  assert.equal(await page.locator('.plan-slot.filled').count(), 1)
  await page.close()
  console.log('✓ 游戏进度可跳过、导入或确认开始记录，已走过塔楼时从恩典直接返回记录区')
}

async function partialGameProgress() {
  const page = await open()
  await tab(page, 'achievements')
  const dialog = page.locator('dialog[open]')
  await chooseChapter(page, 'tower')
  await button(page, '[data-award=ACH_TOWER_SLAY]')
  assert.match(await dialog.innerText(), /只有.*「愤怒」.*才能/)
  assert.doesNotMatch(await dialog.innerText(), /本轮尚未进入|选项仍可选择/)
  await escape(page)
  await withRun(page, { ...blankRun(), source: 'imported' })
  await tab(page, 'achievements')
  await chooseChapter(page, 'apotheosis')
  await button(page, '[data-award=ACH_APOTH_GRACE]')
  assert.match(await dialog.locator('[data-entry-state=unknown]').innerText(), /是否进入过「塔楼」/)
  await escape(page)
  await chooseChapter(page, 'ztlq')
  await button(page, '[data-award=ACH_VOID3]')
  assert.match(await dialog.locator('[data-empty-returns]').innerText(), /存档没有记录空手返回的次数/)
  await page.close()
  const started = await open()
  await withRun(started, startRun())
  await tab(started, 'achievements')
  await chooseChapter(started, 'ztlq')
  await button(started, '[data-award=ACH_VOID3]')
  const counter = await started.locator('[data-empty-returns]').innerText()
  assert.match(counter, /这次游戏已空手返回 0 次/)
  assert.match(counter, /这一项需要 3 次空手返回/)
  await started.close()
  console.log('✓ 弑神保留前提，存档缺少的章节与次数有明确说明，手动记录的零次单独显示')
}

async function deliveryEvidence() {
  const page = await open()
  const imported = projectState({ first_mound: 'stranger', third_mound: 'needle' })
  await withRun(page, imported)
  await tab(page, 'plan')
  await page.locator('[data-run-status=imported]').waitFor()
  const slots = page.locator('.plan-slot')
  const first = slots.first()
  const gap = slots.nth(1)
  const third = slots.nth(2)
  const count = page.locator('#current-run + .fine')
  const undo = page.locator('.run-commit').getByRole('button', { name: '撤销' })
  assert.equal(await slots.count(), CAPACITY)
  assert.match(await first.innerText(), /陌生人/)
  assert.match(await gap.innerText(), /存档未注明容器形态/)
  assert.match(await third.innerText(), /针眼/)
  assert.equal(await third.locator('.slot-index').innerText(), '3')
  assert.match(await count.innerText(), /至少 3/)
  assert.match(await slots.last().innerText(), /交付情况未知/)
  await page.locator('[data-run-forecast] > summary').click()
  assert.match(await page.locator('.forecast').innerText(), /陌生人小屋/)
  assert.deepEqual(await page.locator('.rounds span').allInnerTexts(), ['针眼', '未知'])
  await shot(page, '周目规划-已知首位与第三位')
  await page.locator('.progress-launch').click()
  await page.locator('dialog[open] input[type=file]').setInputFiles({
    name: '交付记录.json',
    mimeType: 'application/json',
    buffer: Buffer.from(exportNotes(blankProgress(), imported, {})),
  })
  const preview = page.locator('[data-import-preview]')
  assert.match(await preview.locator('[data-save-deliveries]').innerText(), /至少 3/)
  assert.match(await preview.innerText(), /陌生人 → 未知 → 针眼/)
  await escape(page)

  await third.getByRole('button', { name: '提前' }).click()
  await first.getByText('针眼', { exact: true }).waitFor()
  assert.match(await gap.innerText(), /存档未注明容器形态/)
  assert.match(await third.innerText(), /陌生人/)
  assert.match(await page.locator('.forecast').innerText(), /通常小屋/)
  await first.getByRole('button', { name: '移除' }).click()
  await gap.getByText('陌生人', { exact: true }).first().waitFor()
  assert.match(await first.innerText(), /存档未注明容器形态/)
  assert.doesNotMatch(await page.locator('.forecast').innerText(), /陌生人小屋|通常小屋/)
  await undo.click()
  await first.getByText('针眼', { exact: true }).waitFor()
  await first.getByRole('button', { name: '推后' }).click()
  await third.getByText('针眼', { exact: true }).waitFor()
  await third.getByRole('button', { name: '移除' }).click()
  await third.getByText('交付情况未知').waitFor()
  assert.match(await gap.innerText(), /存档未注明容器形态/)
  assert.match(await first.innerText(), /陌生人/)
  await undo.click()
  await third.getByText('针眼', { exact: true }).waitFor()
  assert.deepEqual((await stored(page)).run, imported)

  await tab(page, 'achievements')
  await chooseChapter(page, 'needle')
  await button(page, '[data-award=ACH_NEEDLE]')
  const dialog = page.locator('dialog[open]')
  await dialog.locator('[data-event-relation=later] [data-related-item=needle_20]').click()
  const detail = dialog.locator('[data-action-mode=replay]')
  assert.match(await detail.locator('[data-replay-phase=delivery]').innerText(), /第 3 个交付/)
  assert.match(await detail.locator('[data-replay-phase=finale]').innerText(), /终局第 3 回合/)
  assert.match(await detail.innerText(), /至少 3 个容器/)
  assert.doesNotMatch(await detail.innerText(), /还需交付/)
  await escape(page)
  await withRun(page, projectState({ loops_destroyed: 0 }))
  await tab(page, 'plan')
  assert.match(await count.innerText(), /未知$/)
  await withRun(page, projectState({ loops_finished: 0 }))
  await tab(page, 'plan')
  assert.ok((await count.innerText()).endsWith('0 / ' + CAPACITY))
  assert.match(await first.innerText(), /等待交付/)
  await withRun(page, imported)
  await page.goto(address + '#lang=en')
  await tab(page, 'plan')
  assert.match(await count.innerText(), /At least 3$/)
  assert.match(await gap.innerText(), /Vessel form missing/)
  assert.match(await third.innerText(), /Eye of the Needle/)
  assert.match(await slots.last().innerText(), /Delivery status unknown/)
  await page.setViewportSize(PHONE)
  await settled(page)
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await shot(page, '周目规划-英文窄屏交付位置')
  await page.close()
  console.log('✓ 存档交付位置、调整顺序、移除和撤销与终局记忆一致，已知下限和明确零次分开显示')
}

async function collectionGuidance() {
  const page = await open()
  await tab(page, 'plan')
  await button(page, '[data-plan-tab=plans]')
  await button(page, '[data-collection-plan]')
  const sections = page.locator('.collection-section')
  const catalog = (await sections.allTextContents()).join('\n')
  assert.equal(catalog.match(/入口待核对|本轮|尚未记录|次数未知|在周目规划中查看/)?.[0], undefined)
  assert.match(catalog, /按章节查找/)
  const grace = page.locator('[data-plan-item=ACH_APOTH_GRACE]')
  assert.equal(await grace.locator(':scope > small').count(), 0)
  assert.match(await grace.locator('[data-goal] small').textContent(), /成就/)
  const wild = page.locator('[data-plan-item=wild_1] select option')
  assert.deepEqual((await wild.allTextContents()).sort(), ['女巫', '野兽'])
  const returns = page.locator('[data-plan-item=ACH_VOID3]')
  assert.match(await returns.textContent(), /累计空手返回 3 次/)
  await button(page, '[data-goals=ztlq] summary')
  await returns.locator('[data-goal]').click()
  const dialog = page.locator('dialog[open]')
  const tally = await dialog.locator('[data-empty-returns]').innerText()
  assert.match(tally, /这一项需要 3 次空手返回/)
  assert.match(tally, /次数尚未确定/)
  assert.doesNotMatch(tally, /存档没有记录|已空手返回 0 次/)
  assert.equal(await dialog.locator('[data-follow-guide]').innerText(), '查看空手返回')
  await escape(page)
  await page.close()
  console.log('✓ 只查攻略时按章节整理缺项，可选来路和累计条件保留，个人次数按需显示')
}

async function gameNight() {
  const page = await open()
  await by(page, '收起侧栏').click()
  const joint = positionIndex('WLXm6aMbUIgxoM2MZJaIM')
  const upstairs = positionIndex('pgoH0SAzVvD7gT4cm6b5D')
  const basement = positionIndex('TVjlNu5duPfcxWBNhik9l')
  const game = positionIndex('TWMOHEmbOZrfZJe0rbls4')
  const arrow = (point) => mapLinksFrom(point).find((link) => link.destination === joint).segments[0].arrow
  const view = {
    x: (centerOf(game).x + centerOf(upstairs).x) / 2,
    y: (centerOf(game).y + centerOf(basement).y) / 2,
  }
  for (const id of ['ACH_HAPPY_GAMES', 'happy_5']) {
    await traceItem(page, id, 'happy')
    await position(page, game)
    const details = await page.locator('.inspector').innerText()
    assert.match(details, /玩游戏/)
    assert.doesNotMatch(details, /仅能定位到说明|条件待核对/)
    const { cam } = await arrange(page, view, MAP_SCALES[0], { keepPanel: true })
    // 从实绘画布读取两条箭头起笔处的红色分量，避免只检查路线数据。
    const [lower, upper] = await page.locator('.world').evaluate(
      (canvas, { starts, cam, radius }) => {
        const ctx = canvas.getContext('2d')
        const scale = cam.scale * devicePixelRatio
        return starts.map(([x, y]) => {
          const left = Math.round(canvas.width / 2 + (x - cam.x) * scale) - radius
          const top = Math.round(canvas.height / 2 + (y - cam.y) * scale) - radius
          const size = radius * 2 + 1
          const { data } = ctx.getImageData(left, top, size, size)
          let red = 0
          for (let i = 0; i < data.length; i += 4) red = Math.max(red, data[i] - data[i + 1])
          return red
        })
      },
      {
        starts: [upstairs, basement].map((from) => strokes[arrow(from)].paths[0][0]),
        cam,
        radius: TOLERANCE,
      },
    )
    assert.ok(lower > upper, `${id} 楼上曲线 ${lower}，地下室横线 ${upper}`)
    await shot(page, id === 'happy_5' ? '幸福生活-游戏记忆' : '游戏之夜-楼上留下')
    await button(page, '[data-map-clear-selection]')
  }
  await page.close()
  console.log('✓ 游戏之夜及对应记忆只点亮楼上留下的曲线，定位到一起玩游戏')
}

async function achievementEntrance() {
  const page = await open()
  await tab(page, 'achievements')
  await chooseChapter(page, 'apotheosis')
  await button(page, '[data-award=ACH_APOTH_GRACE]')
  const dialog = page.locator('dialog[open]')
  assert.doesNotMatch(await dialog.innerText(), /本轮尚未记录|入口待核对|在周目规划中查看/)
  assert.equal(await dialog.locator('[data-entry-state]').count(), 0)
  assert.match(await dialog.innerText(), /从「塔楼」进入「成神」/)
  assert.match(await dialog.innerText(), /带逆反进入触须缠绕的分支/)
  assert.doesNotMatch(await dialog.innerText(), /条件待核对|核对当前周目/)
  assert.ok(await dialog.locator('[data-related-item=apotheosis_14]').isVisible())
  await shot(page, '成就-恩典')
  await button(page, 'dialog [data-related-item=apotheosis_14]')
  await dialog.locator('[data-mark=apotheosis_14]').waitFor()
  assert.equal(await dialog.locator('[data-entry-state]').count(), 0)
  await escape(page)
  await dialog.locator('[data-mark=ACH_APOTH_GRACE]').waitFor()
  await escape(page)
  await tab(page, 'gallery')
  await chooseChapter(page, 'wild')
  await button(page, '[data-memory=wild_2]')
  const picker = dialog.locator('[data-preview-entry]')
  assert.deepEqual((await picker.locator('option').allTextContents()).sort(), ['女巫', '野兽'])
  await picker.selectOption('witch')
  assert.equal(await picker.inputValue(), 'witch')
  assert.equal(await dialog.locator('[data-entry-state]').count(), 0)
  await page.close()
  console.log('✓ 恩典保留塔楼来路和触发位置，关联记忆与荒野的双入口均可直接查阅')
}

async function entries() {
  const page = await open()
  await tab(page, 'gallery')
  await chooseChapter(page, 'wild')
  await button(page, '[data-memory=wild_2]')
  const entry = page.locator('dialog [data-preview-entry]')
  await entry.selectOption('witch')
  await button(page, 'dialog [data-related-item=ACH_WILD_FREE]')
  await page.locator('dialog [data-mark=ACH_WILD_FREE]').waitFor()
  await escape(page)
  assert.equal(await entry.inputValue(), 'witch')
  await escape(page)
  await traceItem(page, 'wild_1', 'wild')
  const origins = page.locator('.inspector .origin-row')
  const change = async (name) => origins.getByRole('button', { name, exact: true }).click()
  await change('女巫')
  await position(page, 299)
  assert.match(await page.locator('.map-tracking-copy').innerText(), /荒野 1-1\s*来自女巫/)
  const frame = await page.evaluate(() => history.state.guide)
  await change('女巫')
  assert.equal(await page.evaluate(() => history.state.guide), frame)
  await change('野兽')
  assert.match(await page.locator('.map-tracking-copy').innerText(), /荒野 1-1\s*来自野兽/)
  await traceItem(page, 'fury_3', 'fury')
  await position(page, 588)
  const prior = (await drawing(page)).cam
  await change('塔楼')
  assert.match(await page.locator('.walk-conflict').innerText(), /需要从对手进入/)
  await button(page, '.walk-conflict button')
  assert.deepEqual((await drawing(page)).cam, prior)
  assert.match(await page.locator('.map-tracking-copy').innerText(), /愤怒 1-3\s*来自对手/)
  await traceItem(page, 'zch1_5', 'zch1')
  await position(page, 127)
  assert.equal(await page.locator('[data-map-step=tower-face-tower]').count(), 0)
  await traceItem(page, 'thorn_1', 'thorn')
  await position(page, 403)
  for (const id of ['thorn-enter-thorn', 'goal-thorn_1']) {
    await button(page, '[data-map-step=' + id + ']')
    await settled(page)
    const current = page.locator('[data-map-step][aria-current=step]')
    assert.equal(await current.count(), 1)
    assert.equal(await current.getAttribute('data-map-step'), id)
  }
  await tab(page, 'plan')
  await button(page, '[data-plan-tab=plans]')
  await button(page, '[data-collection-plan]')
  const row = page.locator('[data-plan-item=wild_1]')
  await row.evaluate((el) => (el.closest('details').open = true))
  await row.locator('select').selectOption('witch')
  await row.locator('[data-plan-track]').click()
  await position(page, 299)
  assert.match(await page.locator('.map-tracking-copy').innerText(), /来自女巫/)
  await change('野兽')
  await settled(page)
  await page.reload()
  await position(page, 299)
  await returnToList(page)
  assert.equal(await page.evaluate(() => document.activeElement.dataset.goal), 'wild_1')
  assert.equal(await row.locator('select').inputValue(), 'witch')
  await page.close()
  console.log('✓ 双入口切换、固定入口取消、共用位置选步与跨刷新返回原规划来源')
}
async function listEnd() {
  const page = await open()
  await tab(page, 'gallery')
  await chooseChapter(page, 'thorn')
  await button(page, '[data-filter=missing]')
  const query = page.locator('.catalog-filters input').first()
  for (const [search, target, expected] of [
    ['4-', 'thorn_19', 'thorn_18'],
    ['3-5', 'thorn_15', null],
  ]) {
    await query.fill(search)
    if (!expected) assert.equal(await page.locator('[data-memory]').count(), 1)
    await button(page, '[data-memory=' + target + ']')
    await button(page, '[data-track-map]')
    await page.locator('.map-tracking-copy').waitFor()
    await button(page, '.map-tracking-copy')
    await button(page, 'dialog [data-mark=' + target + ']')
    await button(page, '[data-return-source]')
    await settled(page)
    assert.equal(await query.inputValue(), search)
    assert.equal(await page.locator('[data-filter=missing]').getAttribute('aria-pressed'), 'true')
    if (expected) assert.equal(await page.evaluate(() => document.activeElement.dataset.memory), expected)
    else assert.ok(await page.evaluate(() => document.activeElement.matches('[data-list-empty]')))
    await button(page, '[data-album-undo]')
    await markIs(page, target, false)
  }
  await page.close()
  console.log('✓ 末项返回前驱，唯一项返回结果提示，撤销后保留原查询')
}
async function scope() {
  const page = await open()
  await traceItem(page, 'nightmare_11', 'nightmare')
  await position(page, 206)
  await page.locator('.reading-status').click()
  await by(page, '至第二章').click()
  await settled(page)
  assert.equal(await page.locator('[data-map-step=goal-nightmare_11]').count(), 0)
  await tab(page, 'guide')
  await page.locator('[data-guide-start]').waitFor()
  await button(page, '[data-guide-trace]')
  await page.locator('[data-solution-range]').waitFor()
  assert.equal(await page.locator('[data-step=goal-nightmare_11]').count(), 0)
  await button(page, '.walk-guide-tracking .target-label')
  await page.locator('dialog [data-solution-range]').waitFor()
  assert.equal(
    await page
      .locator('dialog .goal-text,dialog [data-reveal-art],dialog [data-reveal-answer],dialog .art-display')
      .count(),
    0,
  )
  await escape(page)
  await tab(page, 'gallery')
  const tile = page.locator('[data-memory=nightmare_11]')
  await tile.waitFor()
  assert.equal(await tile.locator('img').count(), 0)
  for (const text of ['驱魔人', '弑神者', '巨大的恐惧']) {
    await page.locator('.search-field input').first().fill(text)
    await settled(page)
    assert.equal(await page.locator('[data-search-point]').count(), 0, text)
    await escape(page)
  }
  await page.close()
  console.log('✓ 降至第二章时隐藏梦魇末步、解法、插图和越界搜索词')
}
async function overview() {
  for (const viewport of [DESKTOP, PHONE, LANDSCAPE]) {
    const page = await open(viewport)
    await traceItem(page, 'thorn_15')
    await position(page, 934)
    const routeButton = page.locator('[data-map-fit-route]')
    await routeButton.click()
    assert.equal(await routeButton.getAttribute('aria-pressed'), 'true')
    assert.deepEqual(
      await routeButton.evaluate((el) => el.getAnimations().map((effect) => effect.transitionProperty)),
      [],
      '总览按钮随地图即时切换状态',
    )
    const summary = page.locator('[data-map-route-overview]>summary')
    await summary.focus()
    await page.keyboard.press('Enter')
    await page.locator('[data-map-route-list]').waitFor()
    assert.ok((await page.locator('[data-map-route-save]').count()) >= 1)
    await shot(page, '路线总览-' + viewport.width)
    await assertDisplay(page)
    const stop = page.locator('[data-map-route-step=thorn-answer-witch]')
    await stop.focus()
    await page.keyboard.press('Enter')
    await position(page, 405)
    assert.equal(await page.locator('[data-map-route-overview]').count(), 0)
    await button(page, '[data-map-fit-route]')
    await summary.click()
    await page.locator('[data-map-route-fork]').last().click()
    await position(page, 511)
    await page.close()
  }
  console.log('✓ 路线总览按顺序显示步骤、分岔与存档点，键盘和触控均可定位')
}

async function gestures() {
  const page = await open(PHONE)
  await traceItem(page, 'thorn_15')
  await position(page, 934)
  const cdp = await page.context().newCDPSession(page)
  const before = await drawing(page)
  const anchor = before.rows.find((r) => r.text === '亲吻她')
  const centerX = Math.round(anchor.x),
    centerY = Math.round(anchor.y)
  const distance = 42
  const zoom = 1.5
  const touches = (span) => [-1, 1].map((sign, id) => ({ id, x: centerX + span * sign, y: centerY }))
  const send = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints })
  await send('touchStart', touches(distance))
  for (const ratio of [1.1, 1.25, zoom]) await send('touchMove', touches(distance * ratio))
  await send('touchEnd', [])
  const after = await drawing(page)
  const target = after.rows.find((r) => r.text === '亲吻她')
  assert.ok(Math.abs(after.cam.scale / before.cam.scale - zoom) < 0.02)
  assert.ok(target && Math.hypot(target.x - anchor.x, target.y - anchor.y) < TOLERANCE)
  assert.equal(await page.locator('.inspector').count(), 1)
  const frame = await page.evaluate(() => history.state.guide)
  await send('touchStart', [{ id: 0, x: centerX, y: centerY }])
  await send('touchMove', [{ id: 0, x: centerX + 35, y: centerY - 30 }])
  await send('touchEnd', [])
  const moved = await drawing(page)
  assert.equal(await page.evaluate(() => history.state.guide), frame)
  assert.equal(await page.locator('dialog[open]').count(), 0)
  assert.ok(Math.hypot(moved.cam.x - after.cam.x, moved.cam.y - after.cam.y) * after.cam.scale > 30)
  await shot(page, '双指缩放')
  await page.close()
  console.log('✓ 双指缩放保留手势中心，单指拖动与离屏未触发选择')
}
async function appearance() {
  const page = await open()
  await traceItem(page, 'thorn_15')
  await position(page, 934)
  await by(page, '暗色模式').click()
  await button(page, '.reveal > button')
  await button(page, '[data-settings]')
  await button(page, '[data-size=largest]')
  await button(page, '[data-option=clearType]')
  await escape(page)
  await page.goto(address + '#lang=en')
  await page.locator('html[lang=en][data-type=plain][data-text-size=largest]').waitFor()
  for (const viewport of [DESKTOP, PHONE, NARROW, LANDSCAPE]) {
    await page.setViewportSize(viewport)
    await shot(page, '英文大字暗色-' + viewport.width)
    await goalVisible(page)
  }
  await page.close()
  console.log('✓ 英文暗色清晰大字，桌面与手机横竖屏保留目标')
}

async function withRun(page, run) {
  await seedProgress(page, { run })
  await settled(page)
}
async function collectionRules() {
  const page = await open()
  for (const [id, other] of [
    ['dragon_14', 'dragon_15'],
    ['dragon_15', 'dragon_14'],
  ]) {
    await traceItem(page, id, 'dragon')
    await position(page, 477)
    const rows = page.locator('.inspector [data-map-item-condition=satisfied]')
    assert.deepEqual(await rows.evaluateAll((nodes) => nodes.map((v) => v.dataset.mapItem).sort()), [
      'ACH_DRAGON_FREE',
      id,
      'dragon_16',
    ])
    const conflict = page.locator('[data-map-item="' + other + '"]')
    assert.equal(await conflict.getAttribute('data-map-item-condition'), 'conflict')
    assert.equal(await conflict.locator('[data-mark]').count(), 0)
    await shot(page, '共同离开-' + id)
    await returnToList(page)
  }
  await traceItem(page, 'thorn_17')
  await position(page, 514)
  await button(page, '.inspector [data-mark=thorn_17]')
  await markIs(page, 'thorn_17', true)
  await markIs(page, 'thorn_18', false)
  await markIs(page, 'ACH_THORN', false)
  const { run, progress } = await stored(page)
  assert.deepEqual(run, blankRun())
  assert.deepEqual(progress, { images: ['thorn_17'], badges: [], vessels: [] })
  await by(page, '撤销').first().click()
  await markIs(page, 'thorn_17', false)
  await returnToList(page)
  await traceItem(page, 'thorn_2')
  await position(page, 504)
  const scene = page.locator('.inspector [data-scene-action=thorn-reach-cabin-exterior]')
  assert.match(await scene.innerText(), /抵达棘刺的小屋外/)
  await markIs(page, 'thorn_2', false, '.inspector')
  await button(page, '.inspector [data-mark=thorn_2]')
  await markIs(page, 'thorn_2', true, '.inspector')
  await markIs(page, 'thorn_3', false, '.inspector')
  await button(page, '.inspector [data-inspect-action=thorn-enter-cabin]')
  await page.locator('.inspector [data-scene-action=thorn-enter-cabin]').waitFor()
  assert.match(await page.locator('.map-tracking-copy').innerText(), /棘刺 1-2/)
  await page.close()
  console.log('✓ 共同离开按态度核对三项，同一位置的进屋前后两个操作分别记录')
}
async function alternateActions() {
  const wounded = 'beast-counter-after-wild'
  for (const [run, condition, id] of [
    [null, 'unknown', 'beast_13'],
    [startRun(), 'conflict', 'ACH_BEAST_FIGHT'],
    [record(startRun(), 'wild-joined', 'witch'), 'satisfied', 'beast_13'],
  ]) {
    const page = await open()
    if (run) await withRun(page, run)
    const achievement = id.startsWith('ACH_')
    await tab(page, achievement ? 'achievements' : 'gallery')
    await chooseChapter(page, 'beast')
    const tile = '[data-' + (achievement ? 'award' : 'memory') + '=' + id + ']'
    await button(page, tile)
    const container = page.locator('dialog [data-preview-action=' + wounded + ']')
    const alternatives = page.locator('dialog .preview-alternatives')
    assert.equal(await alternatives.evaluate((node) => node.open), false)
    await alternatives.locator('summary').click()
    if (run) await container.locator('[data-action-condition=' + condition + ']').waitFor()
    else {
      assert.match(await container.innerText(), /荒野/)
      assert.doesNotMatch(await container.innerText(), /待核对/)
    }
    assert.equal(await page.locator('dialog [data-preview-action]').count(), 2)
    const before = await stored(page)
    if (run) {
      if (condition === 'satisfied') {
        await container.scrollIntoViewIfNeeded()
        await shot(page, '反击与荒野')
      }
      await container.locator('button').click()
      await position(page, positionIndex(wounded))
      const after = await stored(page)
      assert.deepEqual(after.progress, before.progress)
      assert.deepEqual(after.run, before.run)
      await returnToList(page)
      await page.locator(tile).waitFor()
    } else {
      await escape(page)
      await page.locator('.reading-status').click()
      await by(page, '至第二章').click()
      await button(page, tile)
      await alternatives.locator('summary').click()
      await page.locator('dialog [data-preview-action=beast-counter-again]').waitFor()
      assert.equal(await container.count(), 0)
      assert.doesNotMatch(await page.locator('dialog[open]').innerText(), /已去过荒野/)
    }
    await page.close()
  }
  console.log('✓ 画廊和成就详情定位备选动作，受伤反击按周目与剧透范围显示')
}
async function mirrorRules() {
  const recorded = record(record(startRun(), 'tower-submit'), 'adversary-fight')
  const examples = [
    [null, 'unknown', 'unknown'],
    [1, 'satisfied', 'conflict'],
    [2, 'conflict', 'satisfied'],
  ]
  for (const [count, first, second] of examples) {
    const page = await open()
    if (count !== null) await withRun(page, setCruelReplies(recorded, count))
    await tab(page, 'gallery')
    if (count === null) {
      await chooseChapter(page, 'ztlq')
      await button(page, '[data-memory=ztlq_8]')
      const choice = page.locator('dialog [data-event-relation=route][data-related-fork=mirror-questions]')
      for (const id of ['ACH_MIRROR_BREAK', 'ACH_MIRRORQUEST'])
        await choice.locator('[data-related-item=' + id + ']').waitFor()
      assert.match(await page.locator('dialog .save-box').innerText(), /第五面镜子/)
      assert.doesNotMatch(await page.locator('dialog .save-box').innerText(), /空手返回/)
      await choice.locator('[data-related-item=ACH_MIRROR_BREAK]').click()
      await button(page, 'dialog [data-mark=ACH_MIRROR_BREAK]')
      await escape(page)
      await choice.locator('[data-related-item=ACH_MIRRORQUEST]').click()
      await markIs(page, 'ACH_MIRRORQUEST', false, 'dialog')
      await escape(page)
      await escape(page)
    }
    await chooseChapter(page, 'zfinale')
    await button(page, '[data-memory=zfinale_15]')
    const block = page.locator('dialog [data-event-relation=route][data-related-fork=finale-slay-replies]')
    assert.match(await page.locator('dialog .save-box').innerText(), /回应声音前/)
    for (const [id, state] of [
      ['ACH_END_SLAY', first],
      ['ACH_END_SLAY_ALT', second],
    ]) {
      const row = block.locator('.relation-event:has([data-related-item=' + id + '])')
      if (count === null) {
        assert.equal(await row.locator('[data-event-status]').count(), 0, id)
        assert.match(await row.innerText(), /残酷回应/)
      } else {
        assert.equal(await row.locator('[data-event-status]').getAttribute('data-event-status'), state, id)
      }
    }
    await block.scrollIntoViewIfNeeded()
    await shot(page, '终局条件-' + (count ?? '未知'))
    await page.close()
  }
  console.log('✓ 镜前提问与打碎镜子分别确认，终局按未知、一次和两次残酷回应分流')
}
async function deliveryReturn() {
  for (const viewport of [DESKTOP, PHONE]) {
    const page = await open(viewport)
    const id = 'prisoner_17'
    const action = eventsFor(id).find((site) => site.action.delivery === 'prisonerhead').action
    await withRun(page, record(startRun(), 'prisoner-free'))
    await tab(page, 'gallery')
    await chooseChapter(page, 'prisoner')
    await button(page, '[data-memory=' + id + ']')
    const dialog = page.locator('dialog[open]')
    const path = dialog.locator('[data-preview-path]')
    await path.selectOption(action.id)
    const progress = dialog.getByRole('button', { name: '在周目规划中核对交付' })
    await progress.focus()
    await page.keyboard.press('Enter')
    await page.locator('[data-run-status]').waitFor()
    await page.goBack()
    await dialog.waitFor()
    assert.equal(await path.inputValue(), action.id)
    await page.waitForFunction(() => document.activeElement?.matches('[data-preview-progress=delivery]'))
    await page.goForward()
    await page.locator('[data-run-status]').waitFor()
    await page.goBack()
    await dialog.waitFor()
    assert.equal(await path.inputValue(), action.id)
    await escape(page)
    await page.locator('[data-memory=' + id + ']').waitFor()
    await page.close()
  }
  console.log('✓ 桌面与触屏从周目规划后退，回到同一格记忆、所选走法及交付按钮')
}

async function actionPaths() {
  for (const viewport of [DESKTOP, PHONE]) {
    const page = await open(viewport)
    const id = 'prisoner_17'
    const choices = eventsFor(id)
    const alternate = choices.find((site) => site.action.delivery === 'prisonerhead')
    const { action } = alternate
    await withRun(page, record(startRun(), 'prisoner-free'))
    await tab(page, 'gallery')
    await chooseChapter(page, 'prisoner')
    await button(page, '[data-memory=' + id + ']')
    const dialog = page.locator('dialog[open]')
    const selectPath = dialog.locator('[data-preview-path]')
    assert.equal(await selectPath.locator('option').count(), choices.length)
    await selectPath.selectOption(action.id)
    const detail = '[data-scene-action=' + action.id + ']'
    await dialog.locator(detail).waitFor()
    const turn = '终局第 ' + CAPACITY + ' 回合出场。'
    assert.equal(await dialog.locator('[data-replay-order=round]').innerText(), turn)
    assert.match(await dialog.locator('[data-replay-phase=delivery]').innerText(), /本轮第 1 个交付/)
    await selectPath.selectOption(choices.find((site) => site.action.id !== action.id).action.id)
    assert.match(await dialog.locator('[data-preview-event]').innerText(), /也能解锁这格记忆/)
    await selectPath.selectOption(action.id)
    await dialog.locator('[data-action-steps] summary').click()
    assert.equal(
      await dialog.locator('[data-action-steps] li').count(),
      action.deliverySteps.prisoner.length,
    )
    await shot(page, '囚徒两种交付-' + viewport.width)
    await dialog.locator('[data-action-steps] summary').click()
    await button(page, '[data-track-map]')
    const owner = eventPoint(alternate)
    await position(page, owner)
    await page.locator('.inspector ' + detail).waitFor()
    await assertDisplay(page)
    await button(page, '.map-top [data-share]')
    const link = await shareOption(page, 'position')
    assert.equal(link.action, action.id)
    assert.equal(link.point, owner)
    const route = await shareOption(page, 'route')
    assert.equal(route.action, action.id)
    await escape(page)
    await button(page, '.inspector [data-replay-stage=delivery]')
    const finale = replayPoint(alternate, 4)
    await position(page, finale)
    const menu = page.locator('.inspector [data-replay-menu]')
    await menu.locator('summary').click()
    assert.equal(await page.locator('.inspector [data-replay-order]').innerText(), turn)
    const moves = await menu.locator('li > span').allInnerTexts()
    assert.deepEqual(
      moves.slice(0, -1),
      replayChoices.opening.map(([zh]) => zh),
    )
    assert.ok(moves.at(-1).includes(replayChoices.advance[0]))
    await shot(page, '终局顺位-' + viewport.width)
    await button(page, '.map-top [data-share]')
    const replay = await shareOption(page, 'position')
    assert.equal(replay.action, action.id)
    assert.equal(replay.point, finale)
    await escape(page)
    await button(page, '[data-map-clear-selection]')
    await page.goto(sharedAddress(replay))
    await position(page, finale)
    assert.equal(await page.locator('.map-tracking-copy').count(), 0)
    await button(page, '.inspector [data-replay-stage=finale]')
    await position(page, owner)
    await button(page, '[data-track-action]')
    await page.locator('.map-tracking-copy').waitFor()
    await button(page, '.inspector [data-map-open-guide]')
    await page.locator('[data-step=goal-prisoner_17] ' + detail).waitFor()
    await page.locator('[data-step=goal-prisoner_17] [data-replay-menu]').waitFor()
    await shot(page, '回放走法-' + viewport.width)
    await tab(page, 'map')
    await button(page, '[data-map-clear-selection]')
    await traceItem(page, 'thorn_2')
    const label = eventTarget('thorn_2').action.title[0]
    await position(page, eventPoint(eventTarget('thorn_2')))
    await shot(page, '门外操作-' + viewport.width)
    await hidePanel(page)
    const row = (await drawing(page)).rows.find((r) => r.text === label)
    assert.ok(row, '地图显示此处的操作名')
    await page.touchscreen.tap(row.x, row.y)
    await page.locator('.inspector [data-scene-action=thorn-reach-cabin-exterior]').waitFor()
    await assertDisplay(page)
    await page.close()
  }
  const page = await open()
  await traceItem(page, 'dragon_3', 'dragon')
  await position(page, 213)
  const detail = page.locator(
    '.inspector [data-scene-action=dragon-ask-if-still-ghost] [data-action-steps]',
  )
  await detail.locator('summary').click()
  assert.match(await detail.locator('li').last().innerText(), /幽灵/)
  await shot(page, '探索提问-zh')
  await page.goto(address + '#lang=en')
  assert.match(await detail.locator('li').last().innerText(), /ghost/i)
  await shot(page, '探索提问-en')
  await page.close()
  console.log('✓ 备选操作贯通画廊、两段定位、追踪和分享，按游戏语言显示菜单')
}
async function replay() {
  const single = await open()
  await withRun(single, record(startRun(), 'stranger-merge'))
  await tab(single, 'gallery')
  await chooseChapter(single, 'stranger')
  await button(single, '[data-memory=stranger_12]')
  await button(single, 'dialog [data-replay-location]')
  await position(single, 532)
  assert.match(await single.locator('.inspector [data-replay-order=skipped]').innerText(), /跳过/)
  assert.equal(await single.locator('.inspector [data-replay-stage=finale]').count(), 1)
  await button(single, '.inspector [data-replay-stage=finale]')
  await position(single, 17)
  await single.close()
  for (const viewport of [DESKTOP, PHONE]) {
    const page = await open(viewport)
    await traceItem(page, 'dragon_20', 'dragon')
    await position(page, 478)
    const tracking = page.locator('.map-tracking-copy')
    assert.match(await tracking.innerText(), /公主与龙 4-5/)
    const before = await stored(page)
    const jump = page.locator('.inspector [data-replay-stage=delivery]')
    assert.equal(await jump.count(), 1, '地图交付点应能定位到终局回放')
    assert.equal(await page.locator('.inspector [data-mark=dragon_20]').count(), 0)
    await jump.click()
    await position(page, 532)
    assert.match(await tracking.innerText(), /公主与龙 4-5/)
    assert.equal(await page.locator('.inspector [data-mark=dragon_20]').count(), 0)
    await assertDisplay(page)
    await shot(page, '终局回放-' + viewport.width)
    await button(page, '.inspector [data-replay-stage=finale]')
    await position(page, 478)
    await returnToList(page)
    assert.equal(await page.evaluate(() => document.activeElement.dataset.memory), 'dragon_20')
    await chooseChapter(page, 'stranger')
    await button(page, '[data-memory=stranger_12]')
    await button(page, 'dialog [data-replay-location]')
    await position(page, 532)
    assert.match(await tracking.innerText(), /公主与龙 4-5/)
    assert.match(await page.locator('.inspector [data-replay-item=stranger_12]').innerText(), /陌生人/)
    await button(page, '.inspector [data-replay-stage=finale]')
    await position(page, 17)
    assert.match(await tracking.innerText(), /公主与龙 4-5/)
    await button(page, '.inspector [data-replay-stage=delivery]')
    await position(page, 532)
    const after = await stored(page)
    assert.deepEqual(after.progress, before.progress)
    assert.deepEqual(after.run, before.run)
    await page.close()
  }
  console.log('✓ 回放记忆先定位到交付，再预览终局，保留来源、追踪与各项记录')
}
async function finaleMemory() {
  const id = 'needle_20'
  const site = eventTarget(id)
  const owner = eventPoint(site)
  const finale = replayPoint(site, 4)
  for (const viewport of [DESKTOP, NARROW, PHONE]) {
    const page = await open(viewport)
    await locate(page, owner, 'zh', 'adversary')
    const before = await stored(page)
    const panel = page.locator('.inspector')
    assert.deepEqual(
      await panel
        .locator('[data-replay-group=delivery] [data-mark]')
        .evaluateAll((marks) => marks.map((mark) => mark.dataset.mark).sort()),
      ['ACH_NEEDLE', 'needle_18', 'needle_19'],
    )
    assert.equal(await panel.locator('[data-replay-group=finale] [data-mark]').count(), 0)
    const trigger = panel.locator(`[data-replay-requirements=${id}]`)
    const detail = panel.locator(`[data-replay-item=${id}]`)
    await trigger.focus()
    await page.keyboard.press('Enter')
    await detail.locator('h3:focus').waitFor()
    assert.equal(await trigger.count(), 0)
    assert.match(await detail.locator('[data-replay-order=guide]').innerText(), /交付顺位未知/)
    assert.match(await detail.locator('[data-replay-phase=finale]').innerText(), /出场回合未知/)
    await detail.getByRole('button', { name: '收起解锁条件' }).click()
    await panel.locator(`[data-replay-requirements=${id}]:focus`).waitFor()
    await trigger.click()
    await button(page, '[data-replay-stage=delivery]')
    await position(page, finale)
    await detail.locator('h3:focus').waitFor()
    await button(page, '[data-replay-stage=finale]')
    await position(page, owner)
    assert.deepEqual(await stored(page), before)
    await assertDisplay(page)
    await shot(page, '针眼终局条件-' + viewport.width)
    await page.close()
  }
  const page = await open()
  const partial = record(record(startRun(), 'stranger-merge'), 'needle-free')
  await withRun(page, partial)
  await tab(page, 'achievements')
  await chooseChapter(page, 'needle')
  await button(page, '[data-award=ACH_NEEDLE]')
  const dialog = page.locator('dialog[open]')
  await dialog.locator('[data-event-relation=later] [data-related-item=needle_20]').click()
  await dialog.locator('[data-replay-order=round]').waitFor()
  assert.match(await dialog.locator('[data-replay-phase=delivery]').innerText(), /本轮第 2 个交付/)
  assert.match(await dialog.locator('[data-replay-order=round]').innerText(), /终局第 4 回合/)
  assert.match(await dialog.locator('[data-action-mode=replay]').innerText(), /还需交付 3 个/)
  await page.close()
  console.log('✓ 针眼交付和终局分组，键盘可展开和返回，关联成就显示之后可收集的记忆')
}
async function replayLanguage() {
  const id = 'prisoner_17'
  const site = eventTarget(id)
  const at = eventPoint(site)
  const finale = replayPoint(site, 4)
  for (const [lang, language] of [
    ['zh', 0],
    ['en', 1],
  ]) {
    const page = await open(PHONE)
    await selectMapLanguage(page, lang)
    const location = { page: 'map', kind: 'memory', id, lang, action: site.action.id, point: at }
    await page.goto(sharedAddress(location))
    const detail = page.locator('.inspector [data-scene-action]')
    await detail.waitFor()
    for (const [selector, expected] of [
      ['[data-action-steps]', site.action.deliverySteps.prisoner.map((ref) => actionLabels[ref][language])],
      [
        '[data-action-entry]',
        entryExample('prisoner', '', site.action).map((ref) => actionLabels[ref][language]),
      ],
    ]) {
      const menu = detail.locator(selector)
      if ((await menu.getAttribute('open')) === null) await menu.locator('summary').click()
      assert.deepEqual(await menu.locator('li').allInnerTexts(), expected)
    }
    await button(page, '.inspector [data-replay-stage=delivery]')
    await position(page, finale)
    const menu = detail.locator('[data-replay-menu]')
    if ((await menu.getAttribute('open')) === null) await menu.locator('summary').click()
    const moves = await menu.locator('li').allInnerTexts()
    assert.deepEqual(
      moves.slice(0, -1),
      replayChoices.opening.map((pair) => pair[language]),
    )
    assert.ok(moves.at(-1).includes(replayChoices.advance[language]))
    assert.ok(!moves.at(-1).includes(replayChoices.advance[1 - language]))
    await page.close()

    const once = await open(PHONE, 'first')
    await selectMapLanguage(once, lang)
    await once.goto(sharedAddress({ ...location, lang: lang === 'zh' ? 'en' : 'zh', point: finale }))
    await button(once, '[data-shared-once]')
    const shared = once.locator('[data-shared-preview]')
    assert.equal(await shared.getAttribute('lang'), lang === 'zh' ? 'zh-CN' : 'en')
    const sharedMenu = shared.locator('[data-replay-menu]')
    await sharedMenu.locator('summary').click()
    assert.deepEqual(
      (await sharedMenu.locator('li').allInnerTexts()).slice(0, -1),
      replayChoices.opening.map((pair) => pair[language]),
    )
    assert.equal(await shared.locator('[data-preview-progress],[data-mark]').count(), 0)
    await once.close()
  }
  console.log('✓ 中英文回放只显示当前语言的来路、交付和终局游戏选项')
}

async function mapTrackingControls() {
  const page = await open(PHONE)
  await traceItem(page, 'ACH_GOOD', 'zch1')
  const tracking = page.locator('.map-tracking')
  const panel = page.locator('.inspector')
  const clear = page.locator('[data-map-clear-selection]')
  const close = panel.getByRole('button', { name: '关闭地点详情', exact: true })
  const reopen = page.getByRole('button', { name: '展开地点详情', exact: true })
  const focused = page.locator(':focus')
  assert.ok(!(await panel.locator('.focus-name').isVisible()), '地点详情无需再显示追踪条的同名标题')
  const collapse = tracking.getByRole('button', { name: '收起追踪信息' })
  assert.equal(await collapse.locator('path').getAttribute('d'), 'M5 15l7-7 7 7')
  const before = await stored(page)
  await collapse.click()
  await tracking.waitFor({ state: 'hidden' })
  await panel.locator('.focus-name').waitFor()
  await close.press('Enter')
  await panel.waitFor({ state: 'hidden' })
  await reopen.and(focused).waitFor()
  await reopen.press('Enter')
  await panel.and(focused).waitFor()
  await close.press('Enter')
  const expand = page.getByRole('button', { name: '展开追踪信息', exact: true })
  assert.equal(await expand.locator('path').getAttribute('d'), 'M5 9l7 7 7-7')
  assert.equal(await clear.locator('svg').count(), 0)
  await expand.click()
  await tracking.waitFor()
  await reopen.press('Enter')
  await panel.and(focused).waitFor()
  await clear.click()
  await tracking.waitFor({ state: 'hidden' })
  assert.deepEqual((await stored(page)).progress, before.progress)
  assert.deepEqual((await stored(page)).run, before.run)
  await page.close()
  console.log('✓ 手机地图可独立收起追踪、关闭地点详情和结束追踪')
}

async function replayApproaches() {
  const id = 'wraith_11'
  const site = eventTarget(id)
  const point = eventPoint(site)
  const [from, alternate] = site.origins
  const page = await open(PHONE)
  await locate(page, point, 'zh', from)
  const panel = page.locator('.inspector')
  await panel.locator(`[data-replay-requirements=${id}]`).click()
  const select = panel.locator('[data-replay-origin]')
  assert.equal(await select.inputValue(), from)
  await select.selectOption(alternate)
  const detail = panel.locator('[data-replay-phase=delivery] [data-action-steps]')
  await detail.locator('summary').click()
  assert.deepEqual(
    await detail.locator('li').allInnerTexts(),
    site.action.deliverySteps[alternate].map((ref) => actionLabels[ref][0]),
  )
  await panel.locator('[data-replay-stage=delivery]').click()
  await position(page, replayPoint(site, 4))
  assert.equal(await select.inputValue(), alternate)
  await panel.locator('[data-replay-stage=finale]').click()
  await position(page, point)
  assert.equal(await select.inputValue(), alternate)
  await page.close()
  console.log('✓ 切换回放来路更新交付选项，两阶段定位保留所选来路')
}

async function collectReplayApproach() {
  const id = 'wraith_11'
  const site = eventTarget(id)
  const point = eventPoint(site)
  const page = await open(PHONE, 'collect')
  await page.goto(
    sharedAddress({ page: 'map', kind: 'memory', id, origin: 'nightmare', action: site.action.id, point }),
  )
  await button(page, '[data-shared-once]')
  await button(page, '[data-shared-map]')
  await position(page, point)
  const panel = page.locator('.inspector')
  await panel.getByRole('button', { name: '显示路线详情' }).click()
  const select = panel.getByRole('combobox', { name: '切换来路' })
  await select.focus()
  await select.selectOption({ label: '幽灵' })
  await panel.getByRole('combobox', { name: '切换来路' }).and(page.locator(':focus')).waitFor()
  assert.equal(await select.inputValue(), 'spectre')
  await panel.locator('[data-replay-stage=delivery]').click()
  await position(page, replayPoint(site, 4))
  assert.equal(await select.inputValue(), 'spectre')
  await panel.locator('[data-replay-stage=finale]').click()
  await position(page, point)
  assert.equal(await select.inputValue(), 'spectre')
  assert.equal(await page.locator('.map-tracking-copy').count(), 0)
  await page.close()
  console.log('✓ 补全收集时切换回放来路，保留显露、键盘焦点和两阶段定位')
}

try {
  const cases = {
    gameNight,
    branchCards,
    wraithChoice,
    branchDevices,
    branchScenes,
    allForks,
    desktop: () => fullTrace(DESKTOP),
    phone: () => fullTrace(PHONE),
    reverse: reverseTrace,
    screens,
    annotations,
    joins,
    hatch,
    legend,
    stableLegend,
    finalCabin,
    cancellation,
    sharing,
    protectedPreview,
    sharedDelivery,
    deliveryReturn,
    sceneSwitching,
    achievementEntrance,
    gameProgressEntry,
    partialGameProgress,
    deliveryEvidence,
    collectionGuidance,
    entries,
    listEnd,
    scope,
    overview,
    gestures,
    appearance,
    collectionRules,
    alternateActions,
    mirrorRules,
    actionPaths,
    replay,
    finaleMemory,
    replayLanguage,
    mapTrackingControls,
    replayApproaches,
    collectReplayApproach,
  }
  for (const [key, run] of Object.entries(cases)) {
    if (process.env.ONLY && !process.env.ONLY.split(',').includes(key)) continue
    await run()
    assert.deepEqual(errors, [])
  }
  await writeFile(join(output, '交互记录.json'), JSON.stringify(reports, null, 2) + '\n')
} catch (e) {
  if (active && !active.isClosed()) await shot(active, '验收现场').catch(console.error)
  if (errors.length) console.error(errors.slice(0, 3))
  throw e
} finally {
  await browser.close()
}
