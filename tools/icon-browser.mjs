import assert from 'node:assert/strict'
import { existsSync, statSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { seedProgress } from './browser-actions.mjs'
import { serveGuide } from './browser-site.mjs'
import { dirname, join, resolve } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright-core'
import sharp from 'sharp'
import { achievementIndexFile } from './media.mjs'
import { encodeAchievementIndex } from './achievement-art.mjs'
import { achievements, blankProgress } from '../src/domain/catalog.ts'
import { blankRun } from '../src/domain/planner.ts'
import { exportNotes } from '../src/domain/import.ts'
import { workerFile } from './pwa-assets.mjs'

const target = resolve(process.argv[2] ?? 'web-dist')
const html = statSync(target).isDirectory() ? join(target, 'index.html') : target
const root = dirname(html)
const packaged = await readFile(join(root, achievementIndexFile), 'utf8')
const payload = packaged.match(/detail:"([A-Za-z0-9+/=]+)"/)?.[1]
assert.ok(payload, '成就索引缺少分段内容。')
const index = JSON.parse(gunzipSync(Buffer.from(payload, 'base64')))

const executablePath = [
  process.env.GUIDE_BROWSER,
  ...[process.env['ProgramFiles(x86)'], process.env.ProgramFiles, process.env.LOCALAPPDATA]
    .filter(Boolean)
    .flatMap((base) => [
      join(base, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      join(base, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    ]),
].find((path) => path && existsSync(path))
assert.ok(executablePath, '请使用 GUIDE_BROWSER 指定 Edge 或 Chrome 的可执行文件。')

const badgeId = 'ACH_HAPPY_GAMES'
const timeout = 8000
const [title, englishTitle] = achievements.get(badgeId).title
const lockedPath = './achievements/fixture-locked.webp'
const unlockedPath = './achievements/fixture-unlocked.webp'
const fixture = encodeAchievementIndex({ crown: lockedPath, icons: { [badgeId]: unlockedPath } })
const image = await sharp({ create: { width: 2, height: 2, channels: 3, background: '#722' } })
  .webp()
  .toBuffer()
function row(page) {
  return page.locator('.award-row').filter({ has: page.locator(`[data-award=${badgeId}]`) })
}

async function catalog(page, url, mode = 'full') {
  await page.goto(url)
  await page.locator(`[data-welcome] [data-reading-mode=${mode}]`).click()
  await page.locator('[data-page=achievements]').first().click()
  await page.locator('.paper-search input').fill(title)
}

const detail = (page) => page.locator('dialog .achievement-art--detail')
const artwork = (component) => component.locator('[data-achievement-image]')
const visibleImage = async (component, path) => {
  await component.locator(`[data-achievement-image][src="${path}"].loaded`).waitFor()
  assert.equal(await artwork(component).getAttribute('alt'), '')
}

async function catalogArtwork(browser, address) {
  const page = await browser.newPage({ locale: 'zh-CN' })
  page.setDefaultTimeout(timeout)
  try {
    await catalog(page, address)
    await page.locator('.paper-search input').clear()
    const awards = page.locator('.award-list [data-award]')
    const expected = Object.entries(index.icons).filter(([, image]) => image)
    assert.equal(await awards.count(), achievements.size)
    assert.equal(await awards.locator('.achievement-crown').count(), achievements.size)
    if (index.crown) {
      await visibleImage(awards.first(), index.crown)
      assert.equal(
        await awards.locator(`[data-achievement-image][src="${index.crown}"]`).count(),
        achievements.size,
      )
    } else assert.equal(await artwork(awards).count(), 0)

    await seedProgress(page, { badges: [...achievements.keys()] })
    await page.locator('[data-page=achievements]').first().click()
    await page.locator('.paper-search input').clear()
    await page.waitForFunction(
      ({ images, total }) =>
        document.querySelectorAll('.award-row.collected').length === total &&
        document.querySelectorAll('.award-list [data-achievement-image]').length === images,
      { images: expected.length, total: achievements.size },
    )
    assert.equal(await awards.locator('.achievement-crown').count(), 0)
    const rendered = await awards.evaluateAll((buttons) =>
      buttons.map((button) => [
        button.dataset.award,
        button.querySelector('[data-achievement-image]')?.getAttribute('src') ?? null,
      ]),
    )
    assert.deepEqual(Object.fromEntries(rendered), index.icons)
    for (const [id] of expected) {
      const image = artwork(page.locator(`[data-award="${id}"]`))
      await image.scrollIntoViewIfNeeded()
      await image.evaluate((node) => node.decode())
    }
    console.log(
      `✓ 逐项核对 ${rendered.length} 项成就，未收集统一皇冠，已收集专属图 ${expected.length} 张，星标 ${rendered.length - expected.length} 项`,
    )
  } finally {
    await page.close()
  }
}

async function collectionSurfaces(browser) {
  const page = await browser.newPage({ locale: 'zh-CN' })
  page.setDefaultTimeout(timeout)
  try {
    await page.goto(pathToFileURL(html).href)
    await page.locator('[data-welcome] [data-reading-mode=full]').click()
    await page.evaluate(() => {
      location.hash = 'memory=wild_2&via=witch&lang=zh'
    })
    const related = page.locator('dialog [data-related-item=ACH_WILD_FREE]')
    await related.locator('.achievement-art--small .achievement-crown').waitFor()
    assert.match(await related.innerText(), /成就/)
    await page.keyboard.press('Escape')
    await related.waitFor({ state: 'detached' })

    await page.locator('[data-page=plan]').first().click()
    await page.locator('[data-plan-tab=plans]').click()
    await page.locator('[data-collection-plan]').click()
    const planned = page.locator(`[data-plan-item=${badgeId}]`).first()
    await planned.evaluate((element) => (element.closest('details').open = true))
    await planned.locator('.achievement-art--small .achievement-crown').waitFor()
    assert.match(await planned.innerText(), /成就/)
  } finally {
    await page.close()
  }
}

async function verifyChanges(browser, address) {
  const page = await browser.newPage({ locale: 'zh-CN' })
  page.setDefaultTimeout(timeout)
  try {
    await catalog(page, address)
    const award = row(page)
    const mark = award.locator(`[data-mark="${badgeId}"]`)
    const check = async (unlocked) => {
      await award.locator(`[data-mark="${badgeId}"][aria-checked="${unlocked}"]`).waitFor()
      const path = unlocked ? index.icons[badgeId] : index.crown
      if (path) await visibleImage(award, path)
      else {
        await artwork(award).waitFor({ state: 'detached' })
        await award.locator('.achievement-art-frame .icon').waitFor()
      }
      assert.equal(await award.locator('.achievement-crown').count(), unlocked ? 0 : 1)
    }
    await check(false)
    await mark.click()
    await check(true)
    await mark.click()
    await check(false)
    const progress = { ...blankProgress(), badges: [badgeId] }
    await page.locator('.progress-launch').click()
    await page.locator('input[type=file]').setInputFiles({
      name: '成就记录.json',
      mimeType: 'application/json',
      buffer: Buffer.from(exportNotes(progress, blankRun(), {})),
    })
    await page.locator('[data-import-go]').click()
    await page.locator('[data-import-preview]').waitFor({ state: 'hidden' })
    await check(true)
    await page.locator('[data-progress-management] > summary').click()
    await page.locator('[data-reset-start]').click()
    await page.locator('[data-reset-kind=badges]').check()
    await page.locator('[data-reset-confirm]').click()
    await check(false)
    await page.locator('[data-reset-undo]').click()
    await check(true)
    await page.keyboard.press('Escape')
    await page.locator('.reading-status').click()
    await page.locator('[data-settings]').click()
    await page.locator('[data-option=illustrated]').uncheck()
    await page.keyboard.press('Escape')
    await artwork(award).waitFor({ state: 'detached' })
    assert.equal(await award.locator('.achievement-crown').count(), 0)
    assert.equal(await mark.getAttribute('aria-checked'), 'true')
    console.log('✓ 勾选、取消、导入、重置、撤销与关闭插图', address)
  } finally {
    await page.close()
  }
}

async function packageView(browser, lang) {
  const page = await browser.newPage({ locale: 'zh-CN' })
  page.setDefaultTimeout(timeout)
  try {
    const [current, other] = lang === 'zh' ? [title, englishTitle] : [englishTitle, title]
    const inspect = lang === 'zh' ? '在地图上查看' : 'Show on map'
    await catalog(page, pathToFileURL(html).href + '#lang=' + lang)
    await page.locator('.paper-search input').fill(other)
    await row(page).locator(`[data-award=${badgeId}]`).click()
    await detail(page).waitFor()
    assert.equal(await page.locator('dialog #dialog-title').innerText(), current)
    const previewTitle = await page.locator('dialog .preview-title').innerText()
    assert.equal(previewTitle.includes(other), false, `成就详情只展示当前语言的标题 ${current}`)
    await detail(page).locator('.achievement-crown').waitFor()
    assert.equal(await detail(page).getByRole('button').count(), 0)
    if (index.crown) await visibleImage(detail(page), index.crown)
    else assert.equal(await artwork(detail(page)).count(), 0)
    await page.locator('dialog').getByRole('button', { name: inspect, exact: true }).first().click()
    await page
      .locator(`[data-map-item=${badgeId}] .achievement-art--small .achievement-crown`)
      .first()
      .waitFor()
  } finally {
    await page.close()
  }
}

async function permissionView(browser, hostUrl) {
  const page = await browser.newPage({ locale: 'zh-CN', serviceWorkers: 'block' })
  page.setDefaultTimeout(timeout)
  const requests = []
  try {
    await page.route('**/' + achievementIndexFile, (route) =>
      route.fulfill({ contentType: 'text/javascript', body: fixture }),
    )
    await page.route('**/achievements/fixture-*.webp', async (route) => {
      const url = route.request().url()
      requests.push(url)
      await route.fulfill({ contentType: 'image/webp', body: image }).catch(() => {})
    })
    await catalog(page, hostUrl)
    await visibleImage(row(page), lockedPath)
    await row(page).locator(`[data-award=${badgeId}]`).click()
    await visibleImage(detail(page), lockedPath)
    assert.ok(requests.every((url) => url.endsWith(lockedPath.slice(1))))
    await page.keyboard.press('Escape')
    await detail(page).waitFor({ state: 'detached' })
    const mark = row(page).locator(`[data-mark=${badgeId}]`)
    assert.equal(await mark.getAttribute('aria-checked'), 'false')
    await mark.click()
    await visibleImage(row(page), unlockedPath)
    await row(page).locator(`[data-award=${badgeId}]`).click()
    await visibleImage(detail(page), unlockedPath)
    await page.keyboard.press('Escape')
    await mark.click()
    await visibleImage(row(page), lockedPath)
    await mark.click()
    await visibleImage(row(page), unlockedPath)
    await page.locator('.progress-launch').click()
    await page.locator('[data-progress-management] > summary').click()
    await page.locator('[data-reset-start]').click()
    await page.locator('[data-reset-kind=badges]').check()
    await page.locator('[data-reset-confirm]').click()
    await page.locator('[data-reset-undo]').waitFor()
    await page.keyboard.press('Escape')
    await visibleImage(row(page), lockedPath)

    await page.locator('.reading-status').click()
    await page.locator('[data-settings]').click()
    await page.locator('[data-option=illustrated]').uncheck()
    await page.keyboard.press('Escape')
    await artwork(row(page)).waitFor({ state: 'detached' })
    const before = requests.length
    await row(page).locator(`[data-award=${badgeId}]`).click()
    await detail(page).waitFor()
    assert.equal(await artwork(detail(page)).count(), 0)
    assert.equal(await detail(page).locator('.achievement-crown').count(), 0)
    assert.equal(requests.length, before)
  } finally {
    await page.close()
  }

  const restricted = await browser.newPage({ locale: 'zh-CN', serviceWorkers: 'block' })
  restricted.setDefaultTimeout(timeout)
  try {
    const requests = []
    restricted.on('request', (request) => {
      const url = request.url()
      if (url.includes('/achievements/')) requests.push(url)
    })
    await catalog(restricted, hostUrl, 'first')
    assert.equal(await row(restricted).count(), 0)
    assert.deepEqual(requests, [])
  } finally {
    await restricted.close()
  }
}

async function pendingIcon(browser, hostUrl) {
  const page = await browser.newPage({ locale: 'zh-CN', serviceWorkers: 'block' })
  page.setDefaultTimeout(timeout)
  let release
  const delayed = new Promise((done) => {
    release = done
  })
  try {
    await page.route('**/' + achievementIndexFile, (route) =>
      route.fulfill({ contentType: 'text/javascript', body: fixture }),
    )
    await page.route('**/achievements/fixture-*.webp', async (route) => {
      if (route.request().url().endsWith(unlockedPath.slice(1))) await delayed
      await route.fulfill({ contentType: 'image/webp', body: image }).catch(() => {})
    })
    await catalog(page, hostUrl)
    const mark = row(page).locator(`[data-mark=${badgeId}]`)
    await visibleImage(row(page), lockedPath)
    const requested = page.waitForRequest('**/achievements/fixture-unlocked.webp')
    await mark.click()
    await requested
    await mark.click()
    await visibleImage(row(page), lockedPath)
    release()
    await page.waitForLoadState('networkidle')
    await visibleImage(row(page), lockedPath)
    assert.equal(await mark.getAttribute('aria-checked'), 'false')
  } finally {
    release()
    await page.close()
  }
}

async function failedPictureView(browser, hostUrl) {
  const page = await browser.newPage({ locale: 'zh-CN', serviceWorkers: 'block' })
  page.setDefaultTimeout(timeout)
  try {
    await page.route('**/' + achievementIndexFile, (route) =>
      route.fulfill({ contentType: 'text/javascript', body: fixture }),
    )
    await page.route('**/achievements/fixture-unlocked.webp', (route) =>
      route.fulfill({ status: 503, body: '' }),
    )
    const failure = page.waitForResponse('**/achievements/fixture-unlocked.webp')
    await catalog(page, hostUrl)
    await row(page).locator(`[data-mark=${badgeId}]`).click()
    await row(page).locator(`[data-award=${badgeId}]`).click()
    assert.equal((await failure).status(), 503)
    await detail(page).locator('.achievement-art-frame .icon').waitFor()
    await artwork(detail(page)).waitFor({ state: 'detached' })
    assert.equal(await page.locator('dialog #dialog-title').innerText(), title)
  } finally {
    await page.close()
  }
}

let browser
let site
try {
  browser = await chromium.launch({ executablePath, headless: true })
  const file = pathToFileURL(html).href
  await catalogArtwork(browser, file)
  await verifyChanges(browser, file)
  for (const lang of ['zh', 'en']) await packageView(browser, lang)
  await collectionSurfaces(browser)
  site = await serveGuide(html)
  const hostUrl = site.url
  if (existsSync(join(root, workerFile))) {
    await catalogArtwork(browser, hostUrl)
    await verifyChanges(browser, hostUrl)
  }
  await permissionView(browser, hostUrl)
  await pendingIcon(browser, hostUrl)
  await failedPictureView(browser, hostUrl)
  console.log(
    '✓ 成就图标覆盖详情、地图、关联收集和规划，勾选、取消和重置同步切换皇冠与专属图，图片请求受阅读权限约束，缺图保留星标',
  )
} finally {
  site?.close()
  await browser?.close()
}
