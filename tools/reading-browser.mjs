import { chromium } from 'playwright-core'
import { existsSync } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
import { INK_FILE, choiceFile } from '../src/domain/sections.ts'
import { chapters, variants } from '../src/domain/catalog.ts'

const entry = process.argv[2] || 'web-dist/index.html'
const url = /^https?:/.test(entry) ? entry : pathToFileURL(resolve(entry)).href
const requests = new WeakMap()
const sections = (p) =>
  requests.get(p).filter((name) => name === INK_FILE || name.startsWith('guide-choices-'))
const path = 'artifacts/reading'
const executablePath = [
  process.env.GUIDE_BROWSER,
  ...[process.env['ProgramFiles(x86)'], process.env.ProgramFiles]
    .filter(Boolean)
    .flatMap((dir) => [
      join(dir, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      join(dir, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    ]),
].find((name) => name && existsSync(name))
const browser = await chromium.launch({ executablePath, headless: true })
const issues = []
const screens = [
  [1440, 900, 'zh'],
  [1366, 768, 'en'],
  [390, 844, 'zh'],
  [320, 650, 'en'],
  [834, 768, 'en'],
  [768, 1024, 'zh'],
]
await mkdir(path, { recursive: true })
async function capture(p, file) {
  await p.evaluate(async () => {
    await document.fonts.ready
    await Promise.all(
      Array.from(document.images)
        .filter((i) => i.getBoundingClientRect().top < innerHeight && i.getBoundingClientRect().bottom > 0)
        .map((i) => i.decode().catch(() => null)),
    )
  })
  await p.screenshot({ path: join(path, file + '.png'), animations: 'disabled' })
}
async function visit(width, height, link) {
  const p = await browser.newPage({
    viewport: { width, height },
    hasTouch: width < 820,
    isMobile: width < 820,
    reducedMotion: 'reduce',
    locale: 'zh-CN',
  })
  p.setDefaultTimeout(7000)
  requests.set(p, [])
  p.on('request', (r) => requests.get(p).push(new URL(r.url()).pathname.split('/').at(-1)))
  p.on('pageerror', (e) => issues.push(e.message))
  p.on('requestfailed', (r) => {
    if (!r.failure()?.errorText.includes('ABORTED')) issues.push(r.url().split('/').at(-1))
  })
  await p.goto(url + link)
  await p.locator('[data-welcome]').waitFor()
  return p
}
const btn = (p, sel) => p.locator(sel).first().click()
const mode = (p, name) => btn(p, '[data-reading-mode="' + name + '"]')
async function choose(p, name) {
  if (!(await p.locator('[data-welcome]').isVisible())) await btn(p, '.reveal > button')
  await mode(p, name)
}
async function checkFit(p, sel) {
  const overflow = await p
    .locator(sel)
    .evaluateAll((nodes) =>
      nodes
        .filter((n) => n.clientWidth > 0 && n.scrollWidth > n.clientWidth + 3)
        .map((n) => [n.className, n.clientWidth, n.scrollWidth]),
    )
  if (overflow.length) issues.push({ width: p.viewportSize().width, view: sel, overflow })
}
try {
  for (const [width, height, lang] of screens) {
    const p = await visit(width, height, '#lang=' + lang)
    assert.deepEqual(sections(p), [])
    await capture(p, 'welcome-' + width)
    await checkFit(p, '.opening-title,.opening-copy,.opening-choices,.prologue-page,.opening-kicker')
    assert.equal(await p.locator('[data-welcome] [data-reading-mode]').count(), 3)
    const selected = p.locator('.opening-language [aria-pressed=true]')
    assert.equal(await selected.getAttribute('lang'), lang === 'zh' ? 'zh-CN' : 'en')
    await choose(p, 'full')
    await p.locator('.world').waitFor()
    await p.evaluate(() => document.fonts.ready)
    assert.deepEqual(sections(p), [INK_FILE])
    await capture(p, 'map-' + width)
    await btn(p, '[data-page=gallery]')
    await p.locator('.memory-tile').first().waitFor()
    const pos = await p.locator('.memory-tile').first().boundingBox()
    if (width === 390) console.log('390px 手机画廊首图位置', pos.y)
    if (width <= 820) {
      await capture(p, 'gallery-' + width)
      if (await p.locator('.paper-scroll').evaluate((e) => e.scrollHeight === e.clientHeight)) {
        await btn(p, '.album-filter-toggle')
        await p.locator('.catalog-filters select').selectOption('*')
        await btn(p, '.album-filter-toggle')
      }
      await p.locator('.paper-scroll').evaluate((e) => {
        e.scrollTop = e.clientHeight
      })
      await btn(p, '.quick-find')
      await p.waitForFunction(
        () => document.activeElement === document.querySelector('.search-field input'),
      )
      await p.keyboard.press('Escape')
      if (await p.locator('.shade').isVisible()) await p.keyboard.press('Escape')
    }
    await p.goto(url + '#route=thorn&via=witch&view=guide&lang=' + lang)
    await btn(p, '[data-shared-follow]')
    await p.locator('.walk-route').waitFor()
    await p.locator('.walk-choice-list').waitFor()
    assert.deepEqual(sections(p), [INK_FILE, choiceFile('witch')])
    await p.mouse.move(0, 0)
    await p.locator('.hero-drawing').evaluate((i) => i.decode())
    await capture(p, 'guide-' + width)
    await checkFit(
      p,
      '.walk-current,.walk-controls,.hero-copy,.walk-toolbar,.chapter-hero,.walk-route-row,.reading-columns,.topbar,.mobile-brand,.wordmark',
    )
    await btn(p, '.reveal > button')
    await capture(p, 'modes-' + width)
    await btn(p, '[data-settings]')
    await btn(p, '[data-size=largest]')
    await btn(p, '[data-option=still]')
    await btn(p, '[data-option=clearType]')
    await p.keyboard.press('Escape')
    await p.reload()
    await p.locator('.walk-current').waitFor()
    assert.equal(await p.locator('html').getAttribute('data-text-size'), 'largest')
    assert.equal(await p.locator('html').getAttribute('data-type'), 'plain')
    await checkFit(
      p,
      '.walk-current,.walk-controls,.hero-copy,.walk-toolbar,.chapter-hero,.walk-route-row,.reading-columns,.topbar,.mobile-brand,.wordmark',
    )
    await p.locator('.walk-choice-list').waitFor()
    assert.match(
      await p
        .locator('.walk-choice-list li')
        .first()
        .evaluate((n) => getComputedStyle(n).fontFamily),
      /Guide Narrator/,
    )
    await p.close()
    console.log('✓ 阅读模式及偏好', width, lang)
  }
  const freshGuide = await visit(390, 844, '')
  await btn(freshGuide, '.opening-language [lang="en"]')
  await choose(freshGuide, 'first')
  await freshGuide.locator('.walk-choice-list').waitFor()
  assert.equal(await freshGuide.locator('html').getAttribute('lang'), 'en')
  assert.equal(await freshGuide.locator('.mobile-language').innerText(), '中')
  await btn(freshGuide, '.mobile-language')
  assert.equal(await freshGuide.locator('html').getAttribute('lang'), 'zh-CN')
  assert.equal(await freshGuide.locator('.walk-route,.hero-drawing').count(), 0)
  assert.deepEqual(sections(freshGuide), [choiceFile('zch1')])
  await capture(freshGuide, 'first-guide-390')
  await freshGuide.close()
  const fresh = await visit(1366, 800, '#memory=thorn_15&lang=en')
  assert.equal(await fresh.locator('html').getAttribute('lang'), 'en')
  await btn(fresh, '.opening-language [lang="zh-CN"]')
  await choose(fresh, 'first')
  await fresh.locator('[data-shared]').waitFor()
  assert.equal(await fresh.locator('html').getAttribute('lang'), 'zh-CN')
  assert.equal(await fresh.locator('[data-chapter=thorn]').count(), 0)
  assert.equal(await fresh.locator('dialog img').count(), 0)
  await btn(fresh, '[data-shared]')
  await fresh.locator('.modal-preview').waitFor()
  assert.equal(await fresh.locator('.languages [aria-pressed=true]').innerText(), '中')
  assert.equal(await fresh.locator('html').getAttribute('lang'), 'zh-CN')
  assert.equal(await fresh.locator('dialog .art-display').count(), 0)
  await fresh.close()
  const razor = await visit(1250, 800, '#route=razor&view=guide&lang=zh')
  await choose(razor, 'first')
  await btn(razor, '[data-shared]')
  await razor.locator('.chapter-hero h1').getByText('剃刀').waitFor()
  const nextStep = () => razor.locator('.walk-nav button').last().click()
  await nextStep()
  await nextStep()
  await razor.locator('.walk-menu-group').first().waitFor()
  assert.match(await razor.locator('.walk-current').innerText(), /持刀下楼/)
  assert.match(await razor.locator('.walk-current').innerText(), /空手下楼/)
  assert.equal(await razor.locator('.walk-reveal-results').count(), 0)
  assert.doesNotMatch(await razor.locator('.walk-current').innerText(), /军备竞赛|无路可逃/)
  await razor.goto(url + '#memory=razor_3&view=guide&lang=zh')
  await btn(razor, '[data-shared-follow]')
  await razor.locator('.tracking-banner').waitFor()
  await nextStep()
  await nextStep()
  await nextStep()
  await btn(razor, '.walk-controls .walk-locate')
  await razor.locator('.inspector .focus-name').waitFor()
  assert.match(await razor.locator('.inspector .focus-name').innerText(), /送她上路/)
  await razor.close()
  const collect = await visit(1100, 800, '')
  await choose(collect, 'collect')
  await collect.locator('.album-page').waitFor()
  assert.equal(await collect.locator('[data-filter=missing]').getAttribute('aria-pressed'), 'true')
  assert.equal(await collect.locator('.memory-tile img').count(), 0)
  assert.deepEqual(sections(collect), [])
  await btn(collect, '[data-page=plan]')
  await collect.locator('[data-reveal-planner]').waitFor()
  assert.equal(await collect.locator('.under-tabs').count(), 0)
  await btn(collect, '[data-reveal-planner]')
  await collect.locator('.under-tabs').waitFor()
  await collect.close()
  const all = await visit(375, 760, '#lang=en')
  await choose(all, 'full')
  await all.locator('.world').waitFor()
  for (const [key] of chapters) {
    const via = variants[key][0].origin
    await all.goto(url + '#route=' + key + '&via=' + via + '&view=guide&lang=en')
    await btn(all, '[data-shared-follow]')
    await all.locator('.chapter-hero h1').waitFor()
    await all.waitForFunction(
      (expected) => document.querySelector('.chapter-hero h1')?.textContent === expected,
      chapters.get(key).title[1],
    )
    await all.evaluate(() => document.fonts.ready)
    await checkFit(all, '.chapter-hero,.hero-copy,.walk-current,.walk-toolbar,.topbar,.walk-route-row')
  }
  await all.close()
  console.log('✓ 全部章节窄屏标题、剧透开关、地图与选项按需加载')
  assert.deepEqual(issues, [])
  console.log('✓ 首次访问的分享剧透保护、补全收集入口与双语布局')
} finally {
  await browser.close()
}
