import assert from 'node:assert/strict'
import { access } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright-core'
import { exportNotes } from '../src/domain/import.ts'
import { blankProgress } from '../src/domain/catalog.ts'
import { blankRun } from '../src/domain/planner.ts'
import { walkContextKey } from '../src/domain/walk-progress.ts'

const WAIT_MS = 8000
const NARROW_VIEWPORT = { width: 320, height: 700 }
const windowsAppData = process.env.USERPROFILE && join(process.env.USERPROFILE, 'AppData', 'Local')
const browserOptions = [
  process.env.GUIDE_BROWSER,
  ...[
    ['Google', 'Chrome', 'chrome.exe'],
    ['Microsoft', 'Edge', 'msedge.exe'],
  ].flatMap(([company, product, exe]) =>
    [process.env.LOCALAPPDATA, windowsAppData, process.env.ProgramFiles, process.env['ProgramFiles(x86)']]
      .filter(Boolean)
      .map((dir) => join(dir, company, product, 'Application', exe)),
  ),
]
let executablePath
for (const file of browserOptions.filter(Boolean)) {
  try {
    await access(file)
    executablePath = file
    break
  } catch {}
}
if (!executablePath) throw Error('请将 GUIDE_BROWSER 设为 Chrome 或 Edge 可执行文件。')

const entry = process.argv[2] ?? 'dist/index.html'
const address = /^https?:/.test(entry) ? entry : pathToFileURL(resolve(entry)).href
const browser = await chromium.launch({ executablePath, headless: true })
const context = await browser.newContext({
  viewport: { width: 1260, height: 900 },
  reducedMotion: 'reduce',
})
context.setDefaultTimeout(WAIT_MS)
const errors = []
context.on('page', (page) => page.on('pageerror', (error) => errors.push(error.message)))

const button = (page, name) => page.getByRole('button', { name, exact: true })
const done = (page) => page.locator('.walk-controls [type=checkbox]')
const position = (page) => page.locator('.walk-current-heading span')
const route = (chapter, via = '') =>
  new URL(`#route=${chapter}&via=${via}&view=guide&lang=zh`, address).href
const memory = (id) => new URL(`#memory=${id}&view=guide&lang=zh`, address).href

async function loadGuide(page, destination) {
  await page.goto(destination)
  await page.locator('[data-welcome],.shell').first().waitFor()
  if (await page.locator('[data-welcome]').count())
    await page.locator('[data-welcome] [data-reading-mode=full]').click()
  await page.locator('.walk-current').waitFor()
}

async function noHorizontalOverflow(page, selector) {
  const overflow = await page
    .locator(selector)
    .evaluateAll((nodes) =>
      nodes.filter((node) => node.scrollWidth > node.clientWidth + 1).map((node) => node.className),
    )
  assert.deepEqual(overflow, [])
}

try {
  const page = await context.newPage()
  await loadGuide(page, route('zch1'))
  assert.equal(await button(page, '完整流程').getAttribute('aria-pressed'), 'true')
  assert.equal(await page.locator('.walk-route li').count(), 3)
  await button(page, '逐步跟随').click()
  assert.equal(await page.locator('.walk-route').count(), 0)
  assert.match(await page.locator('.walk-choice-list').innerText(), /默默走向小屋/)
  await button(page, '显示英文游戏选项').click()
  assert.match(await page.locator('.walk-choice-list').innerText(), /Silently continue to the cabin/)
  await page.locator('.walk-alternatives summary').click()
  assert.match(await page.locator('.walk-alternatives').innerText(), /陌生人章/)
  await done(page).check()
  await button(page, '下一步').press('ArrowRight')
  assert.equal(await position(page).textContent(), '2 / 3')
  assert.equal(await done(page).isChecked(), false)
  await button(page, '在地图定位').click()
  await page.locator('canvas.world').waitFor()
  await page.locator('[data-page=guide]').click()
  assert.equal(await position(page).textContent(), '2 / 3')
  await page.reload()
  await page.locator('.walk-current').waitFor()
  assert.equal(await position(page).textContent(), '2 / 3')
  await button(page, '上一步').click()
  assert.equal(await done(page).isChecked(), true)

  await loadGuide(page, route('grey', 'damsel'))
  await button(page, '下一步').click()
  await done(page).check()
  await loadGuide(page, route('grey', 'prisoner'))
  assert.ok((await position(page).textContent()).startsWith('1 / '))
  assert.equal(await done(page).isChecked(), false)
  await loadGuide(page, route('grey', 'damsel'))
  assert.ok((await position(page).textContent()).startsWith('2 / '))
  assert.equal(await done(page).isChecked(), true)
  await loadGuide(page, memory('grey_1'))
  assert.ok((await position(page).textContent()).startsWith('1 / '))
  assert.equal(await done(page).isChecked(), false)
  await loadGuide(page, route('zch1'))

  const gameDir = process.env.STP_GAME
  const localFonts = gameDir && !/^https?:/.test(address)
  if (localFonts) {
    await page.locator('[data-artwork]').click()
    const file = page.locator('[data-typeface-input]')
    const fonts = join(gameDir, 'game/gui/fonts')
    await file.setInputFiles(join(fonts, 'KelmscottRomanNF.ttf'))
    await page.locator('.typeface-status').first().waitFor()
    await file.setInputFiles(join(fonts, 'tl/chinese/KaiTi.ttf'))
    await page.locator('.typeface-status').nth(1).waitFor()
    await page.keyboard.press('Escape')
    assert.match(
      await page
        .locator('.walk-choice-list li')
        .first()
        .evaluate((n) => getComputedStyle(n).fontFamily),
      /Local KaiTi/,
    )
    await button(page, '显示英文游戏选项').click()
    assert.match(
      await page
        .locator('.walk-choice-list li')
        .first()
        .evaluate((n) => getComputedStyle(n).fontFamily),
      /Local Kelmscott/,
    )
  }
  await page.setViewportSize(NARROW_VIEWPORT)
  await button(page, '游戏伴随模式').click()
  const companion = page.locator('.walk-companion[open]')
  await companion.waitFor()
  await noHorizontalOverflow(page, '.walk-companion,.walk-current,.walk-controls')
  assert.match(await companion.locator('h2').innerText(), /英雄和公主/)
  const popupEvent = page.waitForEvent('popup')
  await companion.getByRole('button', { name: '在小窗口打开' }).click()
  const popup = await popupEvent
  await popup.setViewportSize(NARROW_VIEWPORT)
  await popup.locator('.walk-companion-popup[open]').waitFor()
  assert.equal(await popup.locator('#app').count(), 0)
  if (localFonts) {
    const faces = await popup.evaluate(() =>
      [...document.fonts].filter((f) => f.family.includes('Local ')).map((f) => f.family),
    )
    assert.deepEqual(faces.sort(), ['Local KaiTi', 'Local Kelmscott'])
  }
  assert.equal(await done(popup).isChecked(), true)
  await page.locator('.book-line .text-button').last().click()
  const towerKey = walkContextKey({ key: 'tower', origin: '', track: null })
  const imported = exportNotes(blankProgress(), blankRun(), { [towerKey]: { index: 1, complete: [0] } })
  await page
    .locator('.modal-progress input[type=file]')
    .setInputFiles({ name: 'notes.json', mimeType: 'application/json', buffer: Buffer.from(imported) })
  await page.locator('[data-import-go]').click()
  await button(popup, '下一步').click()
  await done(popup).check()
  await page.locator('[data-undo]').click()
  await page.keyboard.press('Escape')
  assert.equal(await done(popup).isChecked(), true)
  console.log('✓ 撤销导入时保留伴随窗口刚刚勾选的步骤和阅读位置')
  await noHorizontalOverflow(popup, '.walk-companion,.walk-current,.walk-controls')
  assert.equal(await position(page).textContent(), '2 / 3')
  assert.equal(await done(page).isChecked(), true)

  const reopened = await context.newPage()
  await loadGuide(reopened, route('zch1'))
  assert.equal(await position(reopened).textContent(), '2 / 3')
  await done(reopened).uncheck()
  await popup.waitForFunction(() => !document.querySelector('.walk-controls input').checked)
  await reopened.close()
  const closed = popup.waitForEvent('close')
  await button(popup, '返回攻略').click()
  await closed
  assert.equal(await position(page).textContent(), '2 / 3')
  assert.equal(await done(page).isChecked(), false)
  if (localFonts) {
    await page.setViewportSize({ width: 1260, height: 900 })
    await page.locator('[data-artwork]').click()
    await page.locator('.typeface-status button').first().click()
    await page.locator('.typeface-status button').click()
    assert.equal(await page.locator('.typeface-status').count(), 0)
    assert.deepEqual(
      await page.evaluate(() =>
        [...document.fonts].filter((f) => f.family.includes('Local ')).map((f) => f.family),
      ),
      [],
    )
    console.log('✓ 读取本机两种原版字体、伴随窗同步、恢复内置字体')
  }
  assert.deepEqual(errors, [])
  console.log('✓ 逐步与完整流程、游戏选项、地图返回、入口和目标隔离、窄屏、伴随窗口与进度同步')
} finally {
  await browser.close()
}
