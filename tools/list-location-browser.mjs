import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright-core'
import { listHash } from '../src/domain/list-location.ts'
import { trackBrowserPageErrors } from './browser-actions.mjs'

const executablePath = [
  process.env.GUIDE_BROWSER,
  ...[process.env['ProgramFiles(x86)'], process.env.ProgramFiles]
    .filter(Boolean)
    .flatMap((folder) => [
      join(folder, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      join(folder, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    ]),
].find((path) => path && existsSync(path))
assert.ok(executablePath, '请使用 GUIDE_BROWSER 指定 Edge 或 Chrome 的可执行文件')

const entry = process.argv[2] ?? 'web-dist/index.html'
const address = /^https?:\/\//.test(entry) ? entry : pathToFileURL(resolve(entry)).href
const browser = await chromium.launch({ executablePath })
const tracked = trackBrowserPageErrors(browser)
const chapter = (page) => page.locator('[data-album-chapter]')
const query = (page) => page.locator('.paper-search input')
const filter = (page, value) => page.locator(`[data-filter="${value}"]`)
const tab = (page, value) => page.locator(`[data-page="${value}"]`).first()
const planTab = (page, value) => page.locator(`[data-plan-tab="${value}"]`)
const expectList = (page, selection) => page.waitForURL(new URL(listHash(selection), address).href)
const chooseReading = async (page, mode) => {
  await page.locator(`[data-welcome] [data-reading-mode="${mode}"]`).click()
  await page.locator('[data-welcome]').waitFor({ state: 'hidden' })
}
const expectAlbum = async (page, selection) => {
  await expectList(page, selection)
  assert.equal(await tab(page, selection.page).getAttribute('aria-current'), 'page')
  assert.equal(await chapter(page).inputValue(), selection.chapter)
  assert.equal(await query(page).inputValue(), selection.query)
  assert.equal(await filter(page, selection.filter).getAttribute('aria-pressed'), 'true')
}

try {
  const page = await tracked.newPage({ locale: 'zh-CN', viewport: { width: 1440, height: 900 } })
  await page.goto(address, { waitUntil: 'domcontentloaded' })
  await chooseReading(page, 'full')
  const gallery = { page: 'gallery', chapter: 'thorn', filter: 'missing', query: '棘刺 3-5' }
  await tab(page, gallery.page).click()
  await chapter(page).selectOption(gallery.chapter)
  await filter(page, gallery.filter).click()
  await query(page).fill(gallery.query)
  await expectAlbum(page, gallery)
  const galleryAddress = page.url()
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expectAlbum(page, gallery)
  await page.locator('[data-memory=thorn_15]').waitFor()

  const achievements = {
    page: 'achievements',
    chapter: 'thorn',
    filter: 'displayAll',
    query: 'ACH_THORN_KISS',
  }
  await tab(page, achievements.page).click()
  await chapter(page).selectOption(achievements.chapter)
  await filter(page, achievements.filter).click()
  await query(page).fill(achievements.query)
  await expectAlbum(page, achievements)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expectAlbum(page, achievements)
  const award = page.locator('[data-award=ACH_THORN_KISS]')
  await award.waitFor()
  await page.evaluate(() => document.fonts.ready)
  const task = award.locator('.award-task')
  const { x, y, width, height } = await task.boundingBox()
  const line =
    y + Math.min(height, await task.evaluate((node) => parseFloat(getComputedStyle(node).lineHeight))) / 2
  await page.mouse.move(x + 1, line)
  await page.mouse.down()
  await page.mouse.move(x + width / 2, line, { steps: 5 })
  await page.mouse.up()
  assert.ok(await page.evaluate(() => window.getSelection().toString().trim()))
  assert.equal(await page.locator('dialog[open]').count(), 0)
  await award.press('Enter')
  await page.locator('dialog.modal-preview').waitFor()
  await page.keyboard.press('Escape')
  await page.locator('dialog.modal-preview').waitFor({ state: 'hidden' })
  console.log('✓ 拖选成就条件时保留文字，键盘可继续打开和关闭详情')

  const plan = { page: 'plan', tab: 'collection' }
  await tab(page, plan.page).click()
  await planTab(page, plan.tab).click()
  await expectList(page, plan)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expectList(page, plan)
  assert.equal(await planTab(page, plan.tab).getAttribute('aria-pressed'), 'true')
  await page.goBack()
  await expectAlbum(page, achievements)
  await page.goBack()
  await expectAlbum(page, gallery)
  await page.goForward()
  await expectAlbum(page, achievements)
  await page.goForward()
  await expectList(page, plan)
  assert.equal(await planTab(page, plan.tab).getAttribute('aria-pressed'), 'true')

  const fresh = await tracked.newPage({ locale: 'zh-CN', viewport: { width: 1440, height: 900 } })
  await fresh.goto(galleryAddress, { waitUntil: 'domcontentloaded' })
  await fresh.locator('[data-welcome]').waitFor()
  assert.equal(fresh.url(), galleryAddress)
  await chooseReading(fresh, 'first')
  await expectAlbum(fresh, { ...gallery, chapter: 'zch1' })
  assert.equal(await fresh.locator('[data-memory=thorn_15]').count(), 0)
  await fresh.goto(new URL(listHash(plan), address).href, { waitUntil: 'domcontentloaded' })
  await fresh.locator('[data-reveal-planner]').waitFor()
  assert.equal(await planTab(fresh, plan.tab).count(), 0)
  await fresh.goBack()
  await expectAlbum(fresh, { ...gallery, chapter: 'zch1' })

  await fresh.goto(new URL('#memory=zch1_1&lang=zh', address).href, { waitUntil: 'domcontentloaded' })
  await fresh.locator('dialog.modal-preview').waitFor()
  assert.deepEqual(tracked.errors, [])
  console.log('✓ 画廊、成就和周目规划地址可刷新及前进后退，首次阅读与既有分享保护正常')
} finally {
  await browser.close()
}
