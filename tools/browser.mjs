import { chooseChapter } from './browser-actions.mjs'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { access, mkdir, readdir, readFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright-core'
import { memories, chapters } from '../src/domain/catalog.ts'
import { facts } from '../src/domain/navigation.ts'
import returnMenus from '../src/data/conditional-menus.json' with { type: 'json' }
import { displayFile } from './media.mjs'
import { workerFile } from './pwa-assets.mjs'

const options = [
  process.env.GUIDE_BROWSER,
  ...[process.env['ProgramFiles(x86)'], process.env.ProgramFiles]
    .filter(Boolean)
    .flatMap((dir) => [
      join(dir, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      join(dir, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    ]),
]
let executablePath
for (const exe of options.filter(Boolean)) {
  try {
    await access(exe)
    executablePath = exe
    break
  } catch {}
}
if (!executablePath) throw Error('请将 GUIDE_BROWSER 设为 Edge 或 Chrome 可执行文件。')
const entry = process.argv[2] || 'dist/index.html'
const address = pathToFileURL(resolve(entry)).href
const web = existsSync(join(dirname(resolve(entry)), workerFile))
const browser = await chromium.launch({
  executablePath,
  headless: true,
  args: ['--disable-background-networking', '--no-first-run', '--disable-extensions'],
})
const errors = []
const requests = []
const timeout = 8000
const shotDir = web ? 'artifacts/web' : 'artifacts/browser'
await mkdir(shotDir, { recursive: true })
let current
async function open(width = 1440, height = 900, mobile = false) {
  const p = await browser.newPage({
    viewport: { width, height },
    isMobile: mobile,
    hasTouch: mobile,
    locale: 'zh-CN',
  })
  current = p
  p.setDefaultTimeout(timeout)
  p.on('pageerror', (e) => {
    errors.push(e.message)
    console.error('页面错误', e.message)
  })
  p.on('request', (r) => {
    if (r.url().startsWith('http')) requests.push(r.url())
  })
  p.on('requestfailed', (r) => {
    if (r.failure()?.errorText !== 'net::ERR_ABORTED')
      errors.push('资源读取失败 ' + r.url().split('/').at(-1))
  })
  p.on('dialog', async (d) => {
    errors.push('意外对话框')
    await d.dismiss()
  })
  await p.goto(address)
  await p.locator('[data-welcome] [data-reading-mode=full]').click()
  await p.locator('canvas.world').waitFor()
  await p.evaluate(() => document.fonts.ready)
  return p
}
const shot = async (p, name) =>
  p.screenshot({ path: shotDir + '/' + name + '.png', animations: 'disabled' })
const by = (p, name) => p.getByRole('button', { name, exact: true })
const button = (p, sel) => p.locator(sel).first().click()
const tab = (p, name) => button(p, '[data-page="' + name + '"]')
const check = async (p, sel, checked = true) =>
  p
    .locator(sel + `[aria-checked=${checked}]`)
    .first()
    .waitFor()
const title = async (p) => p.locator('.dialog-heading h2').textContent()
const close = async (p) => {
  await p.keyboard.press('Escape')
  await p.locator('dialog').waitFor({ state: 'detached' })
}
const afterDraw = async (p) =>
  p.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
  )
async function checkSize(p) {
  const overflow = await p
    .locator(
      '.topbar,.workspace,.main-tabs,.catalog,.sidebar,.paper-scroll,.gallery-grid,.mobile-brand,dialog[open],.detail-scroll,.reader-body,.book-page,.inspector',
    )
    .evaluateAll((nodes) =>
      nodes
        .filter((el) => el.scrollWidth > el.clientWidth + 2)
        .map((e) => [e.className, e.scrollWidth, e.clientWidth]),
    )
  assert.deepEqual(overflow, [])
}
async function gallery() {
  const p = await open()
  await shot(p, 'map')
  await tab(p, 'gallery')
  assert.equal(await p.locator('.memory-tile').count(), 18)
  await chooseChapter(p, 'thorn')
  await button(p, '[data-mark=thorn_15]')
  await check(p, '[data-mark=thorn_15]')
  await button(p, '[data-filter=available]')
  assert.equal(await p.locator('.memory-tile').count(), 1)
  await button(p, '[data-memory=thorn_15]')
  assert.match(await title(p), /棘刺 3-5/)
  await p.locator('.art-display img').evaluate((i) => i.decode())
  assert.equal((await p.locator('.detail-copy .also button').count()) > 0, true)
  await shot(p, 'memory')
  await button(p, '.art-display')
  await by(p, '放大').click()
  assert.equal(await p.locator('.art-controls .percent').innerText(), '150%')
  await p.keyboard.press('Escape')
  await p.locator('.art-display').waitFor()
  await p.keyboard.press('ArrowRight')
  assert.match(await title(p), /3-5/)
  await p.keyboard.press('ArrowLeft')
  await button(p, '[data-track-map]')
  await p.locator('.inspector').waitFor()
  assert.match(await p.locator('.inspector-head').textContent(), /3-5/)
  await button(p, '.languages button:last-child')
  assert.match(await p.locator('.inspector-head').textContent(), /Thorn 3-5/)
  await by(p, 'Back').click()
  await p.locator('.gallery-grid').first().waitFor()
  assert.equal(await p.locator('.memory-tile').count(), 1)
  await p.reload()
  await p.locator('.memory-tile').first().waitFor()
  assert.equal(await p.locator('html').getAttribute('lang'), 'en')
  await check(p, '[data-mark=thorn_15]')
  await button(p, '[data-filter=missing]')
  assert.equal(await p.locator('.memory-tile').count(), 18)
  await button(p, '[data-filter=displayAll]')
  await chooseChapter(p, '*')
  assert.equal(await p.locator('.memory-tile').count(), 439)
  await p.locator('.paper-search input').fill('梦魇 2-3')
  assert.equal(await p.locator('.memory-tile').count(), 1)
  await button(p, '[data-memory=nightmare_8]')
  assert.match(await title(p), /Nightmare/)
  await close(p)
  await tab(p, 'achievements')
  assert.equal(await p.locator('.award-row').count(), 131)
  await p.locator('.paper-search input').fill('ACH_THORN_KISS')
  assert.equal(await p.locator('.award-row').count(), 1)
  await button(p, '[data-mark=ACH_THORN_KISS]')
  await button(p, '[data-award=ACH_THORN_KISS]')
  await check(p, 'dialog [data-mark=ACH_THORN_KISS]')
  assert.ok((await p.locator('.goal-text').innerText()).includes('Witch'))
  await button(p, 'dialog [data-event-relation=together] [data-linked-memory=thorn_15]')
  assert.match(await title(p), /Thorn/)
  await p.keyboard.press('Escape')
  assert.match(await title(p), /True Love/)
  await close(p)
  await p.close()
  console.log('✓ 画廊、成就、原图缩放、跨语言追踪、筛选与刷新')
}
async function route() {
  const p = await open()
  const pos = await p.locator('.world').boundingBox()
  const x = pos.x + pos.width / 2
  const y = pos.y + pos.height / 2
  await p.mouse.click(x, y)
  await p.locator('.inspector').waitFor()
  await shot(p, 'label')
  await button(p, '.inspector .tool')
  await button(p, '.pinned-goal button')
  await p.locator('.inspector').waitFor()
  await by(p, '起点').click()
  await p.mouse.move(x, y)
  await p.mouse.wheel(0, -260)
  await afterDraw(p)
  await p.mouse.down()
  await p.mouse.move(x + 95, y + 75, { steps: 8 })
  await p.mouse.up()
  const before = await p.locator('.mini-surface span').getAttribute('style')
  await chooseChapter(p, 'cage')
  await p.locator('.inspector').waitFor()
  await by(p, '后退').click()
  await p.locator('.inspector').waitFor({ state: 'detached' })
  await afterDraw(p)
  assert.equal(await p.locator('.mini-surface span').getAttribute('style'), before)
  await by(p, '前进').click()
  await by(p, '上一分岔').click()
  await p.locator('.inspector').waitFor()
  await p.keyboard.press('Control+k')
  await p.locator('.search-field input').fill('The Tower')
  await p.keyboard.press('Escape')
  assert.equal(await p.locator('.search-field input').inputValue(), '')
  await p.keyboard.press('/')
  await p.locator('.search-field input').fill('The Thorn')
  await p.keyboard.press('Enter')
  assert.match(await p.locator('.inspector-head').innerText(), /棘刺/)
  await tab(p, 'guide')
  await p.locator('[data-guide-start]').waitFor()
  await chooseChapter(p, 'grey')
  await button(p, '.origin-row button:last-child')
  await by(p, '怎么进入').click()
  assert.ok((await p.locator('.walk-route li').count()) > 3)
  assert.match(await p.locator('.walk-route').innerText(), /囚徒/)
  await p.locator('.walk-route .walk-stage').last().click()
  await button(p, '.walk-locate')
  await p.locator('.inspector').waitFor()
  await by(p, '暗色模式').click()
  assert.equal(await p.locator('html').getAttribute('data-theme'), 'dark')
  await shot(p, 'alternate')
  await p.locator('.reading-status').click()
  await by(p, '仅第一章').click()
  assert.equal(await p.locator('[data-chapter=grey]').count(), 0)
  assert.equal(await p.locator('.inspector').count(), 0)
  await button(p, '.hidden-groups')
  await p.locator('.reveal-menu').waitFor()
  await p.keyboard.press('Escape')
  await tab(p, 'plan')
  assert.equal(await p.locator('[data-run-status], .slots').count(), 0)
  await by(p, '显示全部剧情').click()
  await p.locator('[data-run-status=unrecorded]').waitFor()
  assert.equal(await p.locator('.slots').count(), 0)
  await p.close()
  console.log('✓ 画布点击、拖动、缩放、返回、双入口、剧透保护、暗色')
}
async function historyNavigation() {
  const p = await open()
  await tab(p, 'guide')
  await tab(p, 'gallery')
  await by(p, '后退').click()
  await p.locator('[data-guide-start]').waitFor()
  await p.goBack()
  await p.locator('canvas.world').waitFor()
  await by(p, '前进').click()
  await p.locator('[data-guide-start]').waitFor()
  await p.goForward()
  await p.locator('.gallery-grid').waitFor()
  await chooseChapter(p, '*')
  const area = p.locator('.paper-scroll')
  await area.evaluate((el) => {
    el.scrollTop = 2000
  })
  const scroll = await area.evaluate((el) => el.scrollTop)
  await tab(p, 'map')
  await by(p, '后退').click()
  await p.locator('.gallery-grid').first().waitFor()
  await afterDraw(p)
  assert.equal(await area.evaluate((el) => el.scrollTop), scroll)
  await tab(p, 'map')
  await chooseChapter(p, 'thorn')
  await p.locator('.inspector').waitFor()
  const pos = await p.locator('.world').boundingBox()
  await p.mouse.move(pos.x + 130, pos.y + 200)
  await p.mouse.down()
  await p.mouse.move(pos.x + 230, pos.y + 250, { steps: 5 })
  await p.mouse.up()
  await afterDraw(p)
  const before = await p.locator('.mini-surface span').getAttribute('style')
  await p.reload()
  await p.locator('.inspector').waitFor()
  await afterDraw(p)
  assert.equal(await p.locator('.mini-surface span').getAttribute('style'), before)
  await p.close()
  console.log('✓ 浏览器和站内导航、画册滚动、地图刷新位置')
}
async function resources() {
  const p = await open()
  const drawing = JSON.parse(await readFile('public/guide.excalidraw', 'utf8'))
  const captions = (scene) => scene.elements.filter((el) => el.type === 'text' && !el.isDeleted)
  const expected = captions(drawing).map((el) => el.id)
  const departure = captions(drawing).find((el) => el.text === '离开').id
  const graphics = JSON.parse(await readFile('tools/art.json', 'utf8'))
  const artPath = (name) => (web ? 'images/' + displayFile(name) : 'game/' + name)
  const assets = [...Object.keys(graphics).map(artPath), 'seal.svg', 'paper.svg']
  for (const id of memories.keys())
    assets.push(artPath('full/' + id + '.jpg'), artPath('thumb/' + id + '.png'))
  const failures = await p.evaluate(async (items) => {
    const bad = []
    const pageSize = 3
    for (let i = 0; i < items.length; i += pageSize) {
      await Promise.all(
        items.slice(i, i + pageSize).map(async (src) => {
          const img = new Image()
          img.src = src
          try {
            await img.decode()
            if (!img.naturalHeight || !img.naturalWidth) bad.push(src)
          } catch {
            bad.push(src)
          }
        }),
      )
    }
    return bad
  }, assets)
  assert.deepEqual(failures, [])
  for (const language of ['zh', 'en']) {
    if (language === 'en') await button(p, '.languages button:last-child')
    for (const section of ['map', 'guide']) {
      await tab(p, section)
      for (const [key] of chapters) {
        await chooseChapter(p, key)
        if (section === 'guide') {
          await p.locator('.hero-drawing').evaluate((i) => i.decode())
          if (await p.locator('[data-choose-origin]').count())
            await p.locator('.origin-row button').first().click()
          const current = p.locator('.walk-current')
          const directions = p.locator('[data-chapter-directions]')
          await current.or(directions).first().waitFor()
          if (await directions.isVisible()) {
            const first = directions.locator('[data-direction]').first()
            assert.ok(await first.getAttribute('data-direction'), key)
            await first.click()
            await p.locator('[data-change-direction]').waitFor()
          }
          await current.waitFor()
          const toggle = p.locator('.walk-toggle')
          const rows = p.locator('.walk-route li')
          assert.ok(await p.locator('.walk-current-heading h3').isVisible(), key)
          if (await toggle.count()) {
            const collapsed = (await toggle.getAttribute('aria-expanded')) === 'false'
            if (collapsed) await toggle.click()
            await rows.first().waitFor()
            const count = await rows.count()
            assert.ok(count > 1, key)
            const active = p.locator('.walk-route [aria-current="step"] .walk-stage-number')
            const index = Number(await active.innerText())
            assert.ok(index >= 1 && index <= count, key)
            assert.equal(await rows.nth(index - 1).getAttribute('aria-current'), 'step', key)
            assert.equal(
              await p.locator('.walk-nav .walk-counter [aria-hidden]').innerText(),
              `${index} / ${count}`,
              key,
            )
            if (collapsed) {
              await toggle.click()
              await rows.first().waitFor({ state: 'detached' })
            }
          } else {
            assert.equal(await rows.count(), 0, key)
            assert.equal(await p.locator('.walk-toggle, .walk-nav, .walk-counter').count(), 0)
          }
        } else if (key !== 'zch1') {
          await p.locator('.inspector-head').waitFor()
          await checkSize(p)
        }
      }
    }
    await button(p, '.side-links button:last-child')
    const download = p.waitForEvent('download')
    await button(p, 'dialog [data-download]')
    const scene = JSON.parse(await readFile(await (await download).path(), 'utf8'))
    const text = captions(scene)
    assert.deepEqual(text.map((el) => el.id).sort(), [...expected].sort())
    assert.equal(text.find((el) => el.id === departure).text, language === 'zh' ? '离开' : 'Leave')
    assert.ok(text.every((t) => t.text.trim() && t.fontSize > 0))
    await close(p)
  }
  await p.close()
  console.log('✓ ' + assets.length + ' 幅本地图片完整解码、双语章节遍历与可编辑地图下载')
}
async function story() {
  const p = await open()
  const lookup = async (query) => {
    await p.keyboard.press('Control+k')
    await p.locator('.search-field input').fill(query)
    if (query.startsWith('ACH_')) {
      await p.locator('[data-search-kind=achievement]').first().click()
      return
    }
    const matches = p.locator('.sidebar .match').filter({
      has: p
        .locator('.match-name')
        .filter({ hasText: new RegExp([...query].map(RegExp.escape).join('\\s*')) }),
    })
    const first = matches.first()
    if ((await first.getAttribute('aria-expanded')) === 'false') await first.click()
    await p
      .locator('.sidebar [data-search-kind=node]')
      .filter({
        has: p
          .locator('.match-name')
          .filter({ hasText: new RegExp([...query].map(RegExp.escape).join('\\s*')) }),
      })
      .first()
      .click()
  }
  for (const query of ['选择', '拿刀？', '送她上路']) {
    await lookup(query)
    await p.locator('.inspector-head').waitFor()
    assert.doesNotMatch(await p.locator('.inspector').innerText(), /同名标注|对照走法/)
  }
  await lookup('冲向门')
  const comparison = p.locator('.map-comparison')
  await comparison.locator('summary').click()
  assert.match(await comparison.innerText(), /少女.*一同焚烧/s)
  assert.match(await comparison.innerText(), /囚徒.*拖入水下/s)
  const previous = await p.locator('.inspector-head p').innerText()
  await comparison.locator('button').click()
  assert.notEqual(await p.locator('.inspector-head p').innerText(), previous)
  await comparison.locator('summary').click()
  await comparison.locator('button').click()
  assert.equal(await p.locator('.inspector-head p').innerText(), previous)
  await chooseChapter(p, 'thorn')
  await button(p, '[data-linked-memory]')
  await p.locator('.art-display').waitFor()
  await close(p)
  await lookup('ACH_FURY_FREE')
  await button(p, '[data-follow-guide]')
  assert.match(await p.locator('.walk-route').innerText(), /拒绝与对手交战/)
  await p.locator('.reading-status').click()
  await by(p, '仅第一章').click()
  await tab(p, 'gallery')
  assert.equal(await p.locator('[data-memory=zch1_14]').count(), 0)
  await button(p, '[data-memory=zch1_18]')
  assert.equal(await p.locator('dialog').getByText('无路可退', { exact: true }).count(), 0)
  await close(p)
  await tab(p, 'achievements')
  assert.equal(await p.locator('.award-row').count(), 1)
  await p.close()
  console.log('✓ 同章走法对照、地图反查、分歧前置与剧透范围')
}
async function plan() {
  const p = await open()
  await tab(p, 'plan')
  await button(p, '[data-plan-tab=plans]')
  assert.equal(await p.locator('.schedule').count(), 7)
  assert.equal(await p.locator('.schedule button').count(), 31)
  await button(p, '[data-collection-plan]')
  assert.equal(await p.locator('[data-goal]').count(), 570)
  await button(p, '[data-stage=unknown] [data-goals=thorn] summary')
  await button(p, '[data-goal=ACH_THORN_KISS]')
  await button(p, 'dialog [data-mark=ACH_THORN_KISS]')
  await check(p, 'dialog [data-mark=ACH_THORN_KISS]')
  await close(p)
  assert.equal(await p.locator('[data-goal]').count(), 569)
  await button(p, '[data-plan-tab=collection]')
  assert.equal(await p.locator('.vessel-line').count(), 31)
  await button(p, '[data-mark=razor]')
  await check(p, '[data-mark=razor]')
  await button(p, '[data-plan-tab=currentRun]')
  await p.locator('[data-run-status=unrecorded]').waitFor()
  assert.equal(await p.locator('[data-deliver]').count(), 0)
  await by(p, '从「新游戏」开始记录').click()
  await by(p, '确认开始记录').click()
  await p.locator('[data-run-status=started]').waitFor()
  await p.locator('[data-pick=origin]').selectOption('damsel')
  await p.locator('[data-pick=chapter]').selectOption('happy')
  assert.equal(await p.locator('[data-follow-return=happy], [data-return]').count(), 0)
  const deliver = async (origin, key, id) => {
    const slots = p.locator('.plan-slot.filled')
    const next = slots.nth(await slots.count())
    await p.locator('[data-pick=origin]').selectOption(origin)
    await p.locator('[data-pick=chapter]').selectOption(key)
    await p.locator('[data-pick=outcome]').selectOption(id)
    await button(p, '[data-deliver]')
    await next.waitFor()
  }
  await deliver('stranger', 'stranger', 'stranger-merge')
  await deliver('tower', 'fury', 'fury-slay_tower')
  await p.locator('[data-pick=origin]').selectOption('adversary')
  await p.locator('[data-pick=chapter]').selectOption('fury')
  assert.equal(await p.locator('[data-deliver]').isDisabled(), true)
  assert.match(await p.locator('[data-deliver]').textContent(), /共享/)
  await deliver('damsel', 'grey', 'grey-burn')
  await deliver('prisoner', 'cage', 'cage-drop')
  await deliver('razor', 'razor', 'razor-peace')
  await p.locator('[data-ending=annihilation]').waitFor()
  assert.equal(await p.locator('.rounds span').count(), 4)
  await p.locator('[data-pick=cruel]').selectOption('2')
  await p.locator('[data-ending=slay_whoops]').waitFor()
  await p.reload()
  await p.locator('[data-ending=annihilation]').waitFor()
  await shot(p, 'run')
  await p.locator('[data-run-management] > summary').click()
  await by(p, '新周目').click()
  await by(p, '确认另起周目').click()
  const routes = ['prisoner', 'adversary', 'beast', 'tower', 'damsel', 'witch']
  for (const [index, chapter] of routes.entries()) {
    await p.locator('[data-pick=origin]').selectOption(chapter)
    await button(p, `[data-follow-return="${chapter}"]`)
    const site = returnMenus.emptyReturn.sites.find((site) => site.chapter === chapter)
    const actions = [...site.leave, ...returnMenus.emptyReturn.secondChapter]
    if (index === 0) actions.push(returnMenus.menus[returnMenus.emptyReturn.first][0])
    for (const action of actions) await button(p, `[data-return-option="${action}"]`)
    await p.locator('[data-return]').evaluate((control) => {
      control.click()
      control.click()
    })
    const expected = `${index + 1} / ${routes.length}`
    await p.waitForFunction(
      (value) => document.querySelector('[data-empty-count]')?.textContent === value,
      expected,
    )
  }
  await p.locator('[data-ending=oblivion]').waitFor()
  await p.locator('[data-return-guide]').getByRole('button', { name: '撤销', exact: true }).click()
  await p.locator('[data-ending=oblivion]').waitFor({ state: 'detached' })
  assert.equal(await p.locator('[data-ending=oblivion]').count(), 0)
  await p.close()
  console.log('✓ 七周目覆盖、共享章节互锁、红字、空手与残酷回应')
}
async function imports() {
  const p = await open()
  await tab(p, 'guide')
  await button(p, '[data-guide-forest]')
  await p.locator('[data-walk-option="script:1625"]').click()
  await p.locator('[data-step=zch1-cabin-blade]').waitFor()
  await tab(p, 'gallery')
  await button(p, '[data-mark=zch1_1]')
  await check(p, '[data-mark=zch1_1]')
  await button(p, '.progress-launch')
  assert.equal(await p.locator('.modal-progress .dialog-heading button').count(), 1)
  const promise = p.waitForEvent('download')
  await by(p, '导出攻略备份').click()
  const download = await promise
  const bytes = await readFile(await download.path())
  assert.deepEqual(JSON.parse(bytes).progress.images, ['zch1_1'])
  const notes = Object.values(JSON.parse(bytes).steps)
  assert.equal(notes.length, 1)
  assert.equal(notes[0].cursor, 'zch1-cabin-blade')
  assert.deepEqual(
    notes[0].history.map(({ stepId, option }) => [stepId, option]),
    [['zch1-forest-path', 'script:1625']],
  )
  await close(p)
  await tab(p, 'guide')
  await p.locator('[data-walk-undo]').click()
  await tab(p, 'gallery')
  await button(p, '[data-mark=zch1_1]')
  await check(p, '[data-mark=zch1_1]', false)
  await button(p, '.progress-launch')
  const input = p.locator('input[type=file]')
  await input.setInputFiles({ name: 'wrong.json', mimeType: 'application/json', buffer: Buffer.from('{}') })
  await p.locator('[data-progress-message]').waitFor()
  assert.equal(await p.locator('[data-import-preview]').count(), 0)
  await input.setInputFiles({ name: 'test.json', mimeType: 'application/json', buffer: bytes })
  await p.locator('[data-import-preview]').waitFor()
  assert.match(await p.locator('[data-import-steps]').innerText(), /已记录的路线 · 1/)
  await p.locator('[data-import-walk]').check()
  await button(p, '[data-import-go]')
  await p.locator('[data-import-preview]').waitFor({ state: 'hidden' })
  assert.match(await p.locator('.score-sheet strong').first().innerText(), /^1 /)
  await button(p, '[data-undo]')
  await p.locator('[data-undo]').waitFor({ state: 'hidden' })
  assert.match(await p.locator('.score-sheet strong').first().innerText(), /^0 /)
  await close(p)
  await tab(p, 'guide')
  assert.equal(await p.locator('.walk-stage-done').count(), 0)
  await button(p, '.progress-launch')
  const synthetic = JSON.parse(bytes)
  synthetic.run.source = 'imported'
  synthetic.run.active = { key: 'dragon', origin: 'spectre', state: 'dragonhand' }
  await input.setInputFiles({
    name: 'route.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(synthetic)),
  })
  await p.locator('[data-import-select-run]').check()
  await p.locator('[data-import-walk]').check()
  await button(p, '[data-import-go]')
  await p.locator('[data-import-preview]').waitFor({ state: 'hidden' })
  await close(p)
  await tab(p, 'guide')
  assert.equal(await p.locator('.walk-stage-done').count(), 1)
  await tab(p, 'plan')
  await p.locator('[data-active-route]').waitFor()
  assert.equal(await p.locator('[data-pick=origin]').inputValue(), 'spectre')
  assert.equal(await p.locator('[data-pick=outcome] option').count(), 1)
  await button(p, '[data-deliver]')
  await by(p, '撤销').click()
  await p.locator('[data-active-route]').waitFor()
  await button(p, '.progress-launch')
  const folder = process.env.STP_TEST_SAVES
  if (folder) {
    await input.setInputFiles(join(folder, 'persistent'))
    await p.locator('[data-import-preview]').waitFor()
    await button(p, '[data-import-go]')
    await button(p, '[data-undo]')
    const slot = (await readdir(folder)).find((f) => f.endsWith('.save'))
    await input.setInputFiles(join(folder, slot))
    await p.locator('[data-import-run]').waitFor()
    await button(p, '[data-import-run]')
    await button(p, '[data-undo]')
  }
  await close(p)
  await button(p, '.side-links button:last-child')
  assert.equal(await p.locator('dialog [data-download]').count(), 1)
  await close(p)
  await p.close()
  console.log('✓ 导入预览、合并、撤销、JSON 备份和说明')
}
async function sharing() {
  const p = await open()
  const mockCopy = async (page, denied = false) =>
    page.evaluate((blocked) => {
      const root = document.documentElement
      root.dataset.copyAttempts = '0'
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText: async (href) => {
            root.dataset.copyAttempts = String(Number(root.dataset.copyAttempts) + 1)
            if (blocked) {
              await new Promise((resolve) =>
                document.addEventListener('reject-copy', resolve, { once: true }),
              )
              throw Error('permission')
            }
            root.dataset.copied = href
          },
        },
      })
    }, denied)
  const getCopy = async (page, from = '') => {
    await button(page, from + ' [data-share]')
    await page.locator('.share-message').waitFor()
    return new URL(await page.locator('html').getAttribute('data-copied'))
  }
  await p.goto(address + '#lang=en')
  await p.locator('html[lang="en"]').waitFor()
  await afterDraw(p)
  await shot(p, 'map-en')
  await p.goto(address + '#lang=zh')
  await p.locator('html[lang="zh-CN"]').waitFor()
  await mockCopy(p)
  await tab(p, 'guide')
  await chooseChapter(p, 'grey')
  await button(p, '.origin-row button:last-child')
  const route = await getCopy(p)
  assert.match(route.hash, /via=prisoner/)
  assert.equal(route.protocol, 'https:')
  const second = await open()
  await second.goto(address + route.hash)
  await button(second, '[data-shared-follow]')
  await second.locator('.walk-route').waitFor()
  assert.match(await second.locator('.walk-route').innerText(), /囚徒/)
  await tab(p, 'gallery')
  await chooseChapter(p, 'thorn')
  await button(p, '.languages button:last-child')
  await button(p, '[data-memory=thorn_15]')
  const memory = await getCopy(p, 'dialog')
  assert.match(memory.hash, /memory=thorn_15/)
  assert.match(memory.hash, /lang=en/)
  await second.locator('.reading-status').click()
  await by(second, '仅第一章').click()
  await second.goto(address + memory.hash)
  await second.locator('[data-shared]').waitFor()
  assert.equal(await second.locator('dialog .art-display').count(), 0)
  await button(second, '[data-shared]')
  assert.match(await title(second), /棘刺 3-5/)
  await close(second)
  await close(p)
  await tab(p, 'achievements')
  await p.locator('.paper-search input').fill('ACH_THORN_KISS')
  await button(p, '[data-award=ACH_THORN_KISS]')
  const award = await getCopy(p, 'dialog')
  assert.match(award.hash, /achievement=ACH_THORN_KISS/)
  const newcomer = await open()
  await newcomer.goto(address + award.hash)
  await newcomer.locator('.modal-preview').waitFor()
  assert.equal(await title(p), "True Love's Kiss")
  assert.equal(await title(newcomer), '真爱之吻')
  await mockCopy(newcomer, true)
  const preview = newcomer.locator('dialog.modal-preview')
  const share = preview.locator('[data-share]')
  await share.focus()
  await newcomer.keyboard.press('Enter')
  await newcomer.keyboard.press('Enter')
  assert.equal(await share.getAttribute('aria-disabled'), 'true')
  assert.equal(await newcomer.locator('html').getAttribute('data-copy-attempts'), '1')
  await newcomer.evaluate(() => document.dispatchEvent(new Event('reject-copy')))
  const manual = preview.locator('.manual-link-inline')
  const field = manual.locator('input')
  await field.waitFor()
  assert.equal(await newcomer.locator('dialog[open]').count(), 1)
  assert.equal(await manual.getByRole('alert').count(), 1)
  const expectedShare = new URL(award.href)
  const shareParams = new URLSearchParams(expectedShare.hash.slice(1))
  shareParams.set('lang', 'zh')
  expectedShare.hash = shareParams.toString()
  assert.equal(await field.inputValue(), expectedShare.href)
  assert.ok(await field.evaluate((input) => input === document.activeElement))
  assert.equal(await field.evaluate((input) => input.selectionStart), 0)
  assert.equal(await field.evaluate((input) => input.selectionEnd), expectedShare.href.length)
  await newcomer.keyboard.press('Shift+Tab')
  assert.ok(await manual.getByRole('button').evaluate((control) => control === document.activeElement))
  await newcomer.keyboard.press('Escape')
  await field.waitFor({ state: 'detached' })
  assert.ok(await preview.isVisible())
  assert.ok(await share.evaluate((control) => control === document.activeElement))
  await mockCopy(newcomer)
  assert.equal((await getCopy(newcomer, 'dialog')).href, expectedShare.href)
  await close(newcomer)
  await newcomer.close()
  await second.close()
  await p.close()
  console.log('✓ 跨浏览器分享、双入口、剧透选择与剪贴板手动复制')
}
async function artwork() {
  const p = await open()
  await tab(p, 'gallery')
  await button(p, '[data-art-source]')
  const quality = p.locator('[data-quality]')
  assert.equal(await quality.innerText(), web ? '网页预览' : '离线高清')
  await shot(p, 'illustrations')
  const archive = p.locator('[data-rpa]')
  await archive.setInputFiles({
    name: 'empty.rpa',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from('bad'),
  })
  await p.locator('[role=alert]').waitFor()
  if (process.env.STP_GAME) {
    await archive.setInputFiles(resolve(process.env.STP_GAME, 'game', 'archive.rpa'))
    await p.locator('[data-unload]').waitFor()
    assert.equal(await quality.innerText(), '本地高清')
    assert.match(await p.locator('[data-count]').innerText(), /907 \/ 907/)
    await close(p)
    await button(p, '[data-memory=zch1_1]')
    const photo = p.locator('.art-display img')
    const width = await photo.evaluate(async (img) => {
      await img.decode()
      return img.naturalWidth
    })
    assert.equal(width, 1920)
    assert.match(await photo.getAttribute('src'), /^blob:/)
    await close(p)
    await button(p, '[data-artwork]')
    await button(p, '[data-unload]')
    assert.equal(await quality.innerText(), web ? '网页预览' : '离线高清')
    await close(p)
    await button(p, '[data-memory=zch1_1]')
    assert.equal(
      await photo.evaluate(async (img) => {
        await img.decode()
        return img.naturalWidth
      }),
      web ? 960 : 1920,
    )
    await close(p)
    await button(p, '[data-artwork]')
    await p.locator('[data-art-folder]').setInputFiles(resolve(process.env.STP_ART_ROOT ?? 'public/game'))
    await p.locator('[data-unload]').waitFor()
    assert.match(await p.locator('[data-count]').innerText(), /907 \/ 907/)
    await close(p)
    await button(p, '.languages button:last-child')
    await button(p, '[data-artwork]')
    assert.equal(await quality.innerText(), 'Local HD')
    await close(p)
    await p.reload()
    await button(p, '[data-artwork]')
    assert.equal(await quality.innerText(), web ? 'Web previews' : 'Offline HD')
    assert.doesNotMatch(await p.evaluate(() => JSON.stringify(localStorage)), /blob:|archive\.rpa/)
  }
  await close(p)
  await p.close()
  console.log('✓ 图片来源、游戏资源包与图片目录、清晰度和页面刷新')
}
async function references() {
  const p = await open()
  const names = [
    ['终局条件', '红字条件', '跨章分支'],
    ['Finale conditions', 'Red choices', 'Cross-chapter routes'],
  ]
  const section = async (trigger, index) => {
    await trigger.click()
    const tabs = p.locator('dialog .under-tabs button')
    assert.deepEqual(await tabs.allTextContents(), names[0])
    assert.equal(await tabs.nth(index).getAttribute('aria-pressed'), 'true')
    await p.locator('dialog .note-row').first().waitFor()
    await close(p)
  }
  await tab(p, 'guide')
  await button(p, '[data-guide-forest]')
  await section(p.locator('.book-line .text-button').first(), 0)
  await button(p, '.walk-chapter-notes summary')
  await section(p.locator('.walk-note-links button:last-child'), 2)
  await tab(p, 'plan')
  await section(p.locator('.progress-setup .line-heading .small-link'), 0)
  await by(p, '从「新游戏」开始记录').click()
  await by(p, '确认开始记录').click()
  const forecast = p.locator('[data-run-forecast]')
  await forecast.locator('summary').click()
  await section(forecast.getByRole('button', { name: names[0][1], exact: true }), 1)
  await section(forecast.getByRole('button', { name: names[0][0], exact: true }), 0)
  await by(p, '关于攻略').click()
  assert.equal(await p.locator('dialog .row-opts button').count(), 1)
  assert.equal(await p.locator('dialog [data-download]').count(), 1)
  await close(p)
  for (const [languageIndex, labels] of names.entries()) {
    if (languageIndex === 1) await button(p, '.languages button:last-child')
    await forecast.getByRole('button', { name: labels[1], exact: true }).click()
    const tabs = p.locator('dialog .under-tabs button')
    assert.deepEqual(await tabs.allTextContents(), labels)
    for (const index of labels.keys()) {
      await tabs.nth(index).click()
      const notes = p.locator('dialog .note-row')
      const expected = facts.filter((note) => note.section === index)
      assert.deepEqual(
        (await notes.locator('strong').allTextContents()).map((text) => text.trim()),
        expected.map((note) => note.title[languageIndex]),
      )
      assert.equal(await notes.locator('code').count(), 0)
      assert.doesNotMatch((await notes.allTextContents()).join(' '), /\bACH_[A-Z\d_]+\b|\btend\b/)
    }
    await close(p)
  }
  await p.goto(address + '#fact=34&lang=en')
  await p.getByText('This link could not be opened. Check the address.', { exact: true }).waitFor()
  assert.equal(await p.locator('dialog[open]').count(), 0)
  await p.close()
  console.log('✓ 路线要点三组入口、中英文条目、关于攻略与分享失效提示')
}
async function devices() {
  for (const [w, h] of [
    [320, 745],
    [390, 844],
    [768, 1024],
    [860, 760],
    [1090, 800],
    [1366, 768],
  ]) {
    const p = await open(w, h, w < 800)
    for (const lang of ['zh', 'en']) {
      if (lang === 'en') await button(p, w < 800 ? '.mobile-language' : '.languages button:last-child')
      assert.equal(await p.locator('html').getAttribute('lang'), lang === 'zh' ? 'zh-CN' : 'en')
      assert.equal(await p.locator('.top-actions .languages, .mobile-brand .mobile-language').count(), 1)
      for (const section of ['map', 'guide', 'gallery', 'achievements', 'plan']) {
        await tab(p, section)
        await checkSize(p)
        if (w === 390 && lang === 'zh') await shot(p, 'phone-' + section)
        if (section === 'gallery') {
          await button(p, '[data-memory=zch1_2]')
          assert.equal(
            await p.locator('dialog .languages, dialog .opening-language, dialog .mobile-language').count(),
            0,
          )
          await checkSize(p)
          if (w === 390 && lang === 'en') await shot(p, 'phone-dialog')
          await close(p)
        }
      }
    }
    if (w < 800) {
      await tab(p, 'map')
      await button(p, '.mobile-brand .tool')
      await chooseChapter(p, 'witch')
      await p.locator('.inspector').waitFor()
      await checkSize(p)
    }
    await p.close()
  }
  console.log('✓ 6 种视宽、两种语言、五个视图与图片详情')
}
try {
  const tests = {
    gallery,
    artwork,
    sharing,
    route,
    references,
    historyNavigation,
    plan,
    imports,
    devices,
    story,
    resources,
  }
  for (const [key, fn] of Object.entries(tests)) {
    if (!process.env.ONLY || process.env.ONLY.split(',').includes(key)) await fn()
  }
  assert.deepEqual(errors, [])
  assert.deepEqual(requests, [])
  console.log('✓ 离线访问、资源与页面异常检查')
} catch (error) {
  if (current && !current.isClosed()) await shot(current, 'failure')
  throw error
} finally {
  await browser.close()
}
