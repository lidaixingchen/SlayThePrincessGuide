import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { availableParallelism, cpus, release } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright-core'

const [entry, output, chartPath = 'src/data/chart.json'] = process.argv.slice(2)
assert.ok(
  entry && output,
  '用法：pnpm exec node tools/map-performance.mjs <网页入口> <输出目录> [地图坐标数据]',
)
const address = pathToFileURL(resolve(entry)).href
const chart = JSON.parse(await readFile(chartPath, 'utf8'))
const executablePath = [
  process.env.GUIDE_BROWSER,
  ...[process.env['ProgramFiles(x86)'], process.env.ProgramFiles]
    .filter(Boolean)
    .flatMap((dir) => [
      join(dir, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      join(dir, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    ]),
].find((exe) => exe && existsSync(exe))
assert.ok(executablePath, '请将 GUIDE_BROWSER 设为 Edge 或 Chrome 可执行文件。')

const VIEWPORT = { width: 1440, height: 900 }
const DPR = 1
const TIMEOUT_MS = 8000
const WARMUP_TRIALS = 2
const RECORDED_TRIALS = 8
const GESTURE_STEPS = 24
const DRAG = { x: 144, y: 72 }
const WHEEL_STEP_PX = 14
const WHEEL_ZOOM_RATE = 0.0015
const QUIET_FRAMES = 4
const IDLE_FRAMES = 60
const INPUT_AREA = { x: 0.45, y: 0.55 }
const SCALE_TOLERANCE = 0.002
const CENTER_TOLERANCE_PX = 8
const DENSE_IDS = [188, 468]
const DENSE_SCALES = [0.33, 0.5]
const DENSE_TITLE = '公主与龙'
const ROUTE_TITLE = '全路线总览'
const ENTRY_TITLE = '灰公主入口'
const CANVAS = 'canvas.world'
const ORIGIN_BUTTONS = '.inspector .origin-row button[aria-pressed]'

function instrument({ canvasSelector, originButtons }) {
  const frame = window.requestAnimationFrame.bind(window)
  const { clearRect, setTransform } = CanvasRenderingContext2D.prototype
  let drawing
  let camera
  let trial

  window.requestAnimationFrame = (callback) =>
    frame((timestamp) => {
      drawing = undefined
      const started = performance.now()
      try {
        callback(timestamp)
      } finally {
        if (drawing && trial) {
          const end = performance.now()
          const eventCount = trial.pending.length
          trial.draws.push({
            提交耗时: end - started,
            首次输入至绘制提交: eventCount ? end - trial.pending[0] : null,
            末次输入至绘制提交: eventCount ? end - trial.pending.at(-1) : null,
            输入数: eventCount,
            帧时间: timestamp,
          })
          trial.pending.length = 0
        }
      }
    })
  CanvasRenderingContext2D.prototype.clearRect = function (...args) {
    if (this.canvas.matches(canvasSelector)) drawing = { needsTransform: true }
    return clearRect.apply(this, args)
  }
  CanvasRenderingContext2D.prototype.setTransform = function (...args) {
    if (drawing?.needsTransform && this.canvas.matches(canvasSelector)) {
      const [scale, , , , offsetX, offsetY] = args
      drawing.needsTransform = false
      camera = {
        x: (this.canvas.width / 2 - offsetX) / scale,
        y: (this.canvas.height / 2 - offsetY) / scale,
        scale: scale / window.devicePixelRatio,
      }
    }
    return setTransform.apply(this, args)
  }
  for (const eventType of ['pointermove', 'wheel', 'click']) {
    document.addEventListener(
      eventType,
      (event) => {
        if (!trial || trial.eventType !== eventType || !event.isTrusted) return
        const target = event.target.closest(eventType === 'click' ? originButtons : canvasSelector)
        if (!target || (eventType === 'pointermove' && !event.buttons)) return
        trial.pending.push(event.timeStamp)
        trial.inputs++
      },
      { capture: true, passive: true },
    )
  }
  window.mapPerformance = {
    camera: () => camera,
    settle: async (count) => {
      const timestamps = []
      for (let index = 0; index < count; index++) timestamps.push(await new Promise(frame))
      return timestamps
    },
    start: (eventType) => {
      trial = { eventType, inputs: 0, pending: [], draws: [] }
    },
    stop: () => {
      const result = { 输入数: trial.inputs, 残余输入数: trial.pending.length, 绘制: trial.draws }
      trial = undefined
      return result
    },
  }
}

function stats(raw) {
  const values = raw.toSorted((a, b) => a - b)
  if (!values.length) return null
  const percentile = (p) => Number(values[Math.ceil(p * values.length) - 1].toFixed(2))
  return { 样本: values.length, 中位数: percentile(0.5), P95: percentile(0.95), 最大: percentile(1) }
}

const summary = (trials) => {
  const draws = trials.flatMap((trial) => trial.绘制)
  const affected = draws.filter((draw) => draw.输入数)
  return {
    有效输入数: trials.reduce((total, trial) => total + trial.输入数, 0),
    绘制次数: draws.length,
    输入关联绘制次数: affected.length,
    绘制提交耗时: stats(draws.map((draw) => draw.提交耗时)),
    首次输入至绘制提交: stats(affected.map((draw) => draw.首次输入至绘制提交)),
    末次输入至绘制提交: stats(affected.map((draw) => draw.末次输入至绘制提交)),
    连续绘制帧间隔: stats(
      trials.flatMap(({ 绘制 }) => 绘制.slice(1).map((draw, index) => draw.帧时间 - 绘制[index].帧时间)),
    ),
  }
}

const browser = await chromium.launch({
  executablePath,
  headless: true,
  args: ['--disable-background-networking', '--no-first-run', '--disable-extensions'],
})
const views = []
const results = []
const errors = []
let idleFrameIntervals
try {
  await mkdir(output, { recursive: true })
  const page = await browser.newPage({ viewport: VIEWPORT, deviceScaleFactor: DPR, locale: 'zh-CN' })
  page.setDefaultTimeout(TIMEOUT_MS)
  page.on('pageerror', (error) => errors.push(error.message))
  await page.route(/^https?:\/\//, async (route) => {
    errors.push('网络请求 ' + route.request().url())
    await route.abort()
  })
  await page.addInitScript(instrument, { canvasSelector: CANVAS, originButtons: ORIGIN_BUTTONS })
  const canvas = page.locator(CANVAS)
  const box = async () => {
    const rect = await canvas.boundingBox()
    assert.ok(rect, '地图画布可见')
    return rect
  }
  const point = async ({ x = INPUT_AREA.x, y = INPUT_AREA.y } = {}) => {
    const rect = await box()
    return { x: rect.x + rect.width * x, y: rect.y + rect.height * y }
  }
  const settle = () => page.evaluate((count) => window.mapPerformance.settle(count), QUIET_FRAMES)
  const camera = () => page.evaluate(() => window.mapPerformance.camera())
  const button = (name) => page.getByRole('button', { name, exact: true })
  const chapter = (key) => page.locator(`[data-chapter="${key}"]`).first().click()
  const fitRoute = (lang) => button(lang === 'zh' ? '路线总览' : 'Route overview').click()
  const open = async (lang) => {
    await page.goto(address + '#lang=' + lang)
    if (lang === 'zh') await page.locator('[data-welcome] [data-reading-mode=full]').click()
    const full = page.locator('html[lang="' + (lang === 'zh' ? 'zh-CN' : 'en') + '"]')
    await full.waitFor({ state: 'attached' })
    await canvas.waitFor()
    await button(lang === 'zh' ? '剧透范围' : 'Spoilers').click()
    await button(lang === 'zh' ? '全部剧情' : 'All chapters').click()
    await page.evaluate(() => document.fonts.ready)
    await settle()
  }
  const saveView = async (title, lang) => {
    await settle()
    const name = title + '-' + (lang === 'zh' ? '简体中文' : '英文') + '.png'
    await page.screenshot({ path: join(output, name), animations: 'disabled' })
    views.push({ 文件: name, 画布: await box(), 视角: await camera() })
  }
  const centerOf = (id) => {
    const node = chart.vertices[id]
    assert.equal(node.key, 'dragon', '公主与龙样本坐标')
    const { x, y, w, h } = node.box ?? node
    return { x: x + w / 2, y: y + h / 2 }
  }
  const [denseStart, denseEnd] = DENSE_IDS.map(centerOf)
  const dense = { x: (denseStart.x + denseEnd.x) / 2, y: (denseStart.y + denseEnd.y) / 2 }

  const prepareOverview = async (lang) => {
    await chapter('dragon')
    await page.locator('.inspector header .tool').click()
    await fitRoute(lang)
    await settle()
  }
  const prepareDense = async (lang, scale) => {
    await prepareOverview(lang)
    const mini = await page.locator('.mini-surface canvas').boundingBox()
    assert.ok(mini, '小地图可见')
    await page.mouse.click(
      mini.x + (dense.x / chart.width) * mini.width,
      mini.y + (dense.y / chart.height) * mini.height,
    )
    await settle()
    const middle = await point({ x: 0.5, y: 0.5 })
    const initial = await camera()
    await page.mouse.move(middle.x, middle.y)
    await page.mouse.wheel(0, -Math.log(scale / initial.scale) / WHEEL_ZOOM_RATE)
    await settle()
    const near = await camera()
    const dx = (near.x - dense.x) * near.scale
    const dy = (near.y - dense.y) * near.scale
    if (Math.hypot(dx, dy) > CENTER_TOLERANCE_PX) {
      await page.mouse.down()
      await page.mouse.move(middle.x + dx, middle.y + dy)
      await page.mouse.up()
      await settle()
    }
    const placed = await camera()
    assert.ok(Math.abs(placed.scale - scale) < SCALE_TOLERANCE, '密集区达到目标缩放')
    const centerError = Math.hypot(placed.x - dense.x, placed.y - dense.y) * scale
    assert.ok(centerError <= CENTER_TOLERANCE_PX, '密集区位于画布中心')
  }
  const measure = async (title, operation, eventType, prepare, act, verify = async () => {}) => {
    const trials = []
    for (let index = 0; index < WARMUP_TRIALS + RECORDED_TRIALS; index++) {
      await prepare()
      await settle()
      const before = await camera()
      await page.evaluate((type) => window.mapPerformance.start(type), eventType)
      await act()
      await settle()
      const data = await page.evaluate(() => window.mapPerformance.stop())
      const after = await camera()
      await verify()
      assert.ok(data.输入数 > 0, title + '收到输入')
      assert.ok(
        data.绘制.some((draw) => draw.输入数),
        title + '完成输入触发的地图绘制',
      )
      assert.notDeepEqual(before, after, title + '的镜头发生变化')
      if (index >= WARMUP_TRIALS) trials.push({ 起始视角: before, 结束视角: after, ...data })
    }
    results.push({ 场景: title, 操作: operation, 统计: summary(trials), 样本: trials })
    console.log(title, operation, JSON.stringify(results.at(-1).统计))
  }
  const drag = async () => {
    const { x, y } = await point()
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + DRAG.x, y + DRAG.y, { steps: GESTURE_STEPS })
    await page.mouse.up()
  }
  const zoom = async () => {
    const { x, y } = await point()
    await page.mouse.move(x, y)
    for (let index = 0; index < GESTURE_STEPS; index++) await page.mouse.wheel(0, -WHEEL_STEP_PX)
  }
  const measureView = async (title, prepare) => {
    await measure(title, '连续平移', 'pointermove', prepare, drag)
    await measure(title, '连续缩放', 'wheel', prepare, zoom)
  }
  const originButton = (name) => page.locator(ORIGIN_BUTTONS).filter({ hasText: name })
  const prepareGrey = async (from) => {
    await chapter('grey')
    const origin = originButton(from)
    if ((await origin.getAttribute('aria-pressed')) !== 'true') await origin.click()
    await settle()
  }

  for (const lang of ['zh', 'en']) {
    await open(lang)
    if (lang === 'zh') {
      const idle = await page.evaluate((count) => window.mapPerformance.settle(count), IDLE_FRAMES)
      idleFrameIntervals = stats(idle.slice(1).map((timestamp, index) => timestamp - idle[index]))
    }
    for (const scale of DENSE_SCALES) {
      await prepareDense(lang, scale)
      await saveView(DENSE_TITLE + '-' + Math.round(scale * 100) + '%', lang)
    }
    await prepareOverview(lang)
    await saveView(ROUTE_TITLE, lang)
    for (const origin of lang === 'zh' ? ['少女', '囚徒'] : ['Damsel', 'Prisoner']) {
      await prepareGrey(origin)
      await saveView(ENTRY_TITLE + '-' + origin, lang)
    }
    if (lang !== 'zh') continue
    for (const scale of DENSE_SCALES) {
      await measureView(DENSE_TITLE + '-' + Math.round(scale * 100) + '%', () => prepareDense(lang, scale))
    }
    await measureView(ROUTE_TITLE, () => prepareOverview(lang))
    for (const [from, to] of [
      ['少女', '囚徒'],
      ['囚徒', '少女'],
    ]) {
      await measure(
        ENTRY_TITLE,
        from + ' → ' + to,
        'click',
        () => prepareGrey(from),
        () => originButton(to).click(),
        async () => assert.equal(await originButton(to).getAttribute('aria-pressed'), 'true'),
      )
    }
  }
  assert.deepEqual(errors, [])
  const report = {
    环境: {
      网页: address,
      地图坐标数据: resolve(chartPath),
      浏览器: browser.version(),
      可执行文件: executablePath,
      系统: process.platform + ' ' + release(),
      处理器: cpus()[0]?.model,
      可用并行度: availableParallelism(),
      视口: VIEWPORT,
      设备像素比: DPR,
      空闲动画帧间隔: idleFrameIntervals,
    },
    设置: {
      记录时间: new Date().toISOString(),
      语言: '简体中文',
      阅读模式: '完整攻略',
      剧透范围: '全部剧情',
      每项预热轮数: WARMUP_TRIALS,
      每项有效轮数: RECORDED_TRIALS,
      每轮连续输入步数: GESTURE_STEPS,
      拖动像素: DRAG,
      单步滚轮增量: -WHEEL_STEP_PX,
      操作后等待帧数: QUIET_FRAMES,
      总览路线: '从起点到公主与龙章入口',
      密集区节点: DENSE_IDS,
      密集区中心: dense,
    },
    指标: {
      单位: '毫秒',
      绘制提交耗时: '清空主画布的动画帧回调，从进入回调到返回，包含地图布局与 Canvas 2D 指令提交',
      输入至绘制提交: '浏览器输入事件时间戳到关联的主画布回调返回。多个输入可合并在同一帧',
      连续绘制帧间隔: '同轮相邻两次主画布绘制的动画帧时间戳差，受输入节奏和浏览器帧调度共同影响',
      计时边界: '绘制提交为主线程指标。GPU 光栅、合成和显示输出耗时未纳入统计',
      百分位: '最近秩法。入口切换每个方向单列，P95 在 8 轮样本下等于最大值',
    },
    截图: views,
    结果: results,
  }
  await writeFile(join(output, '测量结果.json'), JSON.stringify(report, null, 2) + '\n')
} finally {
  await browser.close()
}
