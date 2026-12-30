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
const position = (page) => page.locator('.walk-counter span')
const route = (chapter, via = '') =>
  new URL(`#route=${chapter}&via=${via}&view=guide&lang=zh`, address).href
const memory = (id) => new URL(`#memory=${id}&view=guide&lang=zh`, address).href

async function loadGuide(page, destination) {
  await page.goto(destination)
  await page.locator('[data-welcome],.shell').first().waitFor()
  if (await page.locator('[data-welcome]').count())
    await page.locator('[data-welcome] [data-reading-mode=full]').click()
  const params = new URLSearchParams(new URL(destination).hash.slice(1))
  if (params.get('view') === 'guide' && !params.has('step')) {
    await page.locator('[data-shared-follow]').click()
  }
  await page.locator('.walk-current').waitFor()
  await page.locator('.walk-loading').waitFor({ state: 'hidden' })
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
  await loadGuide(page, memory('grey_1'))
  const entryChoice = (name) => page.locator('.origin-row').getByRole('button', { name, exact: true })
  await entryChoice('囚徒').click()
  assert.equal(await page.locator('.tracking-banner').count(), 1, '重按当前入口应保持追踪')
  await entryChoice('少女').click()
  await button(page, '保留追踪').click()
  assert.match(await page.locator('.tracking-banner').innerText(), /灰公主 1-1/)
  await entryChoice('少女').click()
  await button(page, '结束追踪并查看少女入口').click()
  assert.equal(await page.locator('.tracking-banner').count(), 0)
  assert.equal(await entryChoice('少女').getAttribute('aria-pressed'), 'true')
  console.log('✓ 固定入口重选、取消切换和明确结束追踪')
  await loadGuide(page, route('zch1'))
  const primary = (p) => p.locator('[data-walk-finish]')
  const tally = (p) => p.locator('.walk-tally small')
  const reviewNext = (p) => p.locator('.walk-nav button').last().click()
  const stepPage = async (p, n) => {
    while (n-- > 1) await reviewNext(p)
    await p.locator('.walk-loading').waitFor({ state: 'hidden' })
  }
  const expectHere = async (p, pos, count) => {
    assert.equal(await position(p).textContent(), pos)
    assert.equal(await tally(p).innerText(), '已完成 ' + count)
  }
  assert.equal(await page.locator('.walk-route li').count(), 3)
  assert.equal(await page.locator('.walk-route input').count(), 0)
  assert.match(await page.locator('.walk-choice-list').innerText(), /默默走向小屋/)
  await page.locator('.walk-choice-list li').first().click()
  await expectHere(page, '1 / 3', '0 / 3')
  await button(page, '收起步骤目录').click()
  await page.reload()
  await page.locator('.walk-current').waitFor()
  assert.equal(await page.locator('.walk-route').count(), 0)
  await button(page, '显示步骤目录').click()
  assert.equal(await page.locator('.walk-choice-heading button').count(), 0)
  await button(page, 'EN').click()
  assert.match(await page.locator('.walk-choice-list').innerText(), /Silently continue to the cabin/)
  await button(page, '中').click()
  await button(page, '游戏伴随模式').click()
  const dialog = page.locator('.walk-companion[open]')
  await dialog.locator('[data-walk-leave]').click()
  await dialog.locator('[data-walk-away]').click()
  await dialog.waitFor({ state: 'detached' })
  await page.locator('[data-step=stranger-choose-staircase][data-preview=true]').waitFor()
  await expectHere(page, '2 / 2', '0 / 2')
  await loadGuide(page, route('zch1'))
  await expectHere(page, '1 / 3', '0 / 3')
  await page.locator('[data-walk-leave]').click()
  await page.locator('.walk-choice-list li').first().waitFor()
  assert.equal(await page.locator('.walk-choice-list li').count(), 4)
  await expectHere(page, '1 / 3', '0 / 3')
  await button(page, '我改了主意，已到小屋').click()
  await expectHere(page, '2 / 3', '1 / 3')
  await page.locator('[data-walk-undo]').click()
  await expectHere(page, '1 / 3', '0 / 3')
  await button(page, '预览下一步').press('ArrowRight')
  await expectHere(page, '2 / 3', '0 / 3')
  await page.locator('[data-walk-resume]').click()
  await primary(page).click()
  await expectHere(page, '2 / 3', '1 / 3')
  assert.match(await page.locator('.walk-save-now').innerText(), /拿刀或下楼前/)
  const mapPin = page.locator('.walk-route .walk-locate').last()
  await mapPin.scrollIntoViewIfNeeded()
  const scrollBefore = await page.locator('.paper-scroll').evaluate((el) => el.scrollTop)
  assert.ok(scrollBefore > 0)
  await mapPin.click()
  await page.locator('canvas.world').waitFor()
  await page.locator('[data-page=guide]').click()
  await expectHere(page, '2 / 3', '1 / 3')
  await page.waitForFunction(
    (top) => Math.abs(document.querySelector('.paper-scroll').scrollTop - top) <= 1,
    scrollBefore,
  )
  await page.reload()
  await page.locator('.walk-current').waitFor()
  await expectHere(page, '2 / 3', '1 / 3')
  await page.locator('.walk-stage').first().click()
  await expectHere(page, '1 / 3', '1 / 3')
  await page.locator('[data-walk-resume]').click()
  await expectHere(page, '2 / 3', '1 / 3')
  await button(page, '预览下一步').press('Enter')
  await page.locator('.walk-current-heading h3:focus').waitFor()
  await expectHere(page, '3 / 3', '1 / 3')
  await button(page, '空手').click()
  assert.match(await page.locator('.walk-menu-group').last().innerText(), /我想想办法/)
  assert.equal(await page.locator('.walk-menu-group').count(), 2)
  await button(page, '持刀').click()
  assert.match(await page.locator('.walk-menu-group').last().innerText(), /握紧/)
  assert.equal(await page.locator('.walk-menu-group').count(), 3)
  await expectHere(page, '3 / 3', '1 / 3')
  await page.locator('[data-walk-here]').click()
  await primary(page).click()
  await expectHere(page, '3 / 3', '2 / 3')
  await button(page, '查看第一个未完成步骤').click()
  await page.locator('[data-walk-here]').click()
  await primary(page).click()
  await expectHere(page, '3 / 3', '3 / 3')
  await page.locator('.walk-finished').waitFor()
  await page.locator('[data-walk-undo]').click()
  await expectHere(page, '2 / 3', '2 / 3')
  console.log('✓ 第一章转身与折返、预览、定位、目录偏好、恢复、完成、撤销及末步空缺')
  await loadGuide(page, route('grey', 'damsel'))
  await primary(page).click()
  await loadGuide(page, route('grey', 'prisoner'))
  await expectHere(page, '1 / 7', '0 / 7')
  await loadGuide(page, route('grey', 'damsel'))
  await expectHere(page, '2 / 7', '1 / 7')
  await loadGuide(page, memory('grey_1'))
  await expectHere(page, '1 / 7', '0 / 7')
  await stepPage(page, await page.locator('.walk-route li').count())
  await expectHere(page, '7 / 7', '0 / 7')
  await page.locator('.walk-current [data-scene-action="drowned-grey-reach-cabin-exterior"]').waitFor()
  await loadGuide(page, route('thorn', 'witch'))
  await primary(page).click()
  await loadGuide(page, memory('thorn_15'))
  await expectHere(page, '1 / 8', '0 / 8')
  await button(page, '结束追踪').click()
  await expectHere(page, '2 / 7', '1 / 7')
  console.log('✓ 切换入口和记忆目标时保持各自的跟随位置')
  for (const [id, required, other] of [
    ['ACH_RAZOR_FINAL', '持刀下楼', '空手下楼'],
    ['ACH_RAZOR_PACIFISM', '空手下楼', '持刀下楼'],
  ]) {
    await loadGuide(page, new URL('#achievement=' + id + '&view=guide&lang=zh', address).href)
    await stepPage(page, 3)
    const recipe = await page.locator('.walk-menu-group').innerText()
    assert.ok(recipe.includes(required) && !recipe.includes(other), recipe)
  }
  await loadGuide(page, route('razor'))
  await button(page, 'EN').click()
  await stepPage(page, 3)
  assert.match(await page.locator('.walk-menu-group').first().innerText(), /Take the blade/)
  await button(page, '中').click()
  assert.match(await page.locator('.walk-menu-group').first().innerText(), /拿起利刃/)
  await loadGuide(page, route('stranger'))
  assert.equal(await page.locator('.walk-choice-list li').count(), 5)
  await stepPage(page, 2)
  const stairs = page.locator('[data-relation=choose] .walk-option-text')
  assert.equal(await stairs.count(), 3)
  assert.match(await page.locator('.walk-save-now').innerText(), /三道楼梯/)
  assert.equal(
    await page
      .locator('.walk-current')
      .evaluate(
        (el) =>
          el.querySelector('.walk-save-now').getBoundingClientRect().bottom <
          el.querySelector('.walk-choice-list').getBoundingClientRect().top,
      ),
    true,
  )
  await loadGuide(page, route('dragon', 'spectre'))
  await stepPage(page, 6)
  assert.equal(await page.locator('.walk-menu-group').count(), 2)
  assert.deepEqual(await page.locator('.walk-menu-group h4 b').allTextContents(), [
    '楼下已经持刀',
    '楼下仍然空手',
  ])
  await button(page, '持刀').click()
  assert.equal(await page.locator('.walk-choice-list li').count(), 1)
  await button(page, '空手').click()
  assert.equal(await page.locator('.walk-choice-list li').count(), 3)
  assert.match(await page.locator('.walk-option-text').first().innerText(), /离开地下室/)
  await loadGuide(page, route('fury', 'tower'))
  await stepPage(page, 6)
  assert.equal(await page.locator('.walk-condition').count(), 3)
  assert.match(await page.locator('.walk-current').innerText(), /若仍可攻击/)
  await page.locator('.walk-help summary').click()
  assert.match(await page.locator('.walk-help').innerText(), /握紧利刃/)
  console.log('✓ 必选楼梯、持刀条件、剃刀相反成就、三次攻击条件与原文语言')
  await loadGuide(page, route('zch1'))
  await page.locator('.walk-stage').first().click()
  await page.locator('[data-walk-here]').click()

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
    await button(page, 'EN').click()
    assert.match(
      await page
        .locator('.walk-choice-list li')
        .first()
        .evaluate((n) => getComputedStyle(n).fontFamily),
      /Local Kelmscott/,
    )
    await button(page, '中').click()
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
  await page.locator('.mobile-language').click()
  assert.match(await popup.locator('.walk-choice-list').innerText(), /Silently continue to the cabin/)
  await page.locator('.mobile-language').click()
  assert.match(await popup.locator('.walk-choice-list').innerText(), /默默走向小屋/)
  if (localFonts) {
    const faces = await popup.evaluate(() =>
      [...document.fonts].filter((f) => f.family.includes('Local ')).map((f) => f.family),
    )
    assert.deepEqual(faces.sort(), ['Local KaiTi', 'Local Kelmscott'])
  }
  await expectHere(popup, '1 / 3', '2 / 3')
  await page.locator('.book-line .text-button').last().click()
  const towerKey = walkContextKey({ key: 'tower', origin: '', track: null })
  const imported = exportNotes(blankProgress(), blankRun(), {
    [towerKey]: { stepId: 'tower-yield-fight', complete: ['tower-hold-blade'] },
  })
  await page
    .locator('.modal-progress input[type=file]')
    .setInputFiles({ name: 'notes.json', mimeType: 'application/json', buffer: Buffer.from(imported) })
  await page.locator('[data-import-go]').click()
  await button(popup, '继续下一步').click()
  await primary(popup).click()
  await page.locator('[data-undo]').click()
  await page.keyboard.press('Escape')
  await expectHere(popup, '3 / 3', '3 / 3')
  await expectHere(page, '3 / 3', '3 / 3')
  await noHorizontalOverflow(popup, '.walk-companion,.walk-current,.walk-controls')
  const reopened = await context.newPage()
  await loadGuide(reopened, route('zch1'))
  await reopened.locator('[data-walk-reopen]').click()
  await popup.waitForFunction(() => document.querySelector('.walk-tally').innerText.includes('2 / 3'))
  await reopened.close()
  await loadGuide(page, route('tower'))
  await popup.locator('.walk-main-target').waitFor()
  await expectHere(popup, '3 / 3', '2 / 3')
  await popup.locator('.walk-controls .walk-locate').click()
  await popup.locator('[data-map-in-main]').waitFor()
  assert.equal(await page.locator('.chapter-hero h1').innerText(), '塔楼')
  await button(popup, '保留主窗口当前页面').click()
  assert.equal(await page.locator('.chapter-hero h1').innerText(), '塔楼')
  const closed = popup.waitForEvent('close')
  await button(popup, '只关闭小窗').click()
  await closed
  assert.equal(await page.locator('.chapter-hero h1').innerText(), '塔楼')
  await loadGuide(page, route('thorn', 'witch'))
  await button(page, '游戏伴随模式').click()
  const again = page.waitForEvent('popup')
  await page.locator('.walk-companion[open]').getByRole('button', { name: '在小窗口打开' }).click()
  const pinned = await again
  await pinned.locator('.walk-companion-popup').waitFor()
  await loadGuide(page, route('tower'))
  await pinned.locator('.walk-controls .walk-locate').click()
  await pinned.locator('[data-map-in-main]').click()
  await page.locator('canvas.world').waitFor()
  const returned = pinned.waitForEvent('close')
  await pinned.locator('.walk-main-target button').click()
  await returned
  assert.equal(await page.locator('.chapter-hero h1').innerText(), '棘刺')
  await expectHere(page, '2 / 7', '1 / 7')
  console.log('✓ 同步勾选、撤销导入、固定小窗、关闭和在主窗口打开')
  const collected = await browser.newPage({ viewport: { width: 1260, height: 900 } })
  collected.setDefaultTimeout(WAIT_MS)
  collected.on('pageerror', (error) => errors.push(error.message))
  const trackedMemory = memory('zch1_1')
  await loadGuide(collected, trackedMemory)
  await expectHere(collected, '1 / 1', '0 / 1')
  assert.match(await collected.locator('.walk-scene').innerText(), /当前目标.*1-1/)
  await primary(collected).click()
  const record = '我已获得，记入收集'
  await button(collected, record).waitFor()
  await button(collected, '游戏伴随模式').click()
  const goalWindow = collected.waitForEvent('popup')
  await collected.locator('.walk-companion[open]').getByRole('button', { name: '在小窗口打开' }).click()
  const note = await goalWindow
  note.on('pageerror', (error) => errors.push(error.message))
  await note.locator('.walk-companion-popup').waitFor()
  await collected.locator('.book-line .text-button').last().click()
  const additions = exportNotes({ ...blankProgress(), images: ['zch1_2'] }, blankRun(), {})
  await collected
    .locator('.modal-progress input[type=file]')
    .setInputFiles({ name: 'memory.json', mimeType: 'application/json', buffer: Buffer.from(additions) })
  await collected.locator('[data-import-go]').click()
  await button(note, record).click()
  await collected.locator('[data-undo]').click()
  await collected.keyboard.press('Escape')
  await note.close()
  await collected.reload()
  await collected.locator('.walk-finished').getByText('已记入收集', { exact: true }).waitFor()
  await loadGuide(collected, memory('zch1_2'))
  await primary(collected).click()
  await button(collected, record).waitFor()
  await collected.close()
  console.log('✓ 完成步骤与确认收集分开，撤销导入保留小窗手记')
  await loadGuide(page, memory('thorn_3'))
  await primary(page).click()
  await loadGuide(
    page,
    new URL('#memory=thorn_3&via=witch&step=witch-gain-trust&view=guide&lang=zh', address).href,
  )
  await page.locator('[data-walk-resume]').waitFor()
  await page.locator('.walk-controls .walk-locate').click()
  await page.locator('canvas.world').waitFor()
  await page.goBack()
  await page.locator('[data-walk-resume]').waitFor()
  await expectHere(page, '1 / 7', '1 / 7')
  await page.locator('[data-walk-resume]').click()
  await expectHere(page, '2 / 7', '1 / 7')
  await loadGuide(page, route('cage', 'prisoner'))
  await stepPage(page, 7)
  await page.locator('[data-walk-here]').click()
  const previewNext = page.locator('.walk-nav button').last()
  await previewNext.scrollIntoViewIfNeeded()
  const topBeforePreview = await page.locator('.paper-scroll').evaluate((el) => el.scrollTop)
  await previewNext.click()
  await page.locator('[data-walk-resume]').click()
  await page.waitForFunction(
    (top) => Math.abs(document.querySelector('.paper-scroll').scrollTop - top) <= 1,
    topBeforePreview,
  )
  await expectHere(page, '7 / 8', '0 / 8')
  console.log('✓ 追踪目标跨章预览、查图后返回以及长步骤滚动位置')
  for (const [width, height, lang] of [
    [390, 844, 'zh'],
    [320, 700, 'en'],
  ]) {
    await page.setViewportSize({ width, height })
    await loadGuide(page, route('thorn', 'witch').replace('lang=zh', 'lang=' + lang))
    await page.locator('.walk-stage').first().click()
    await stepPage(page, 5)
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    )
    const bounds = await page.evaluate(() => {
      const top = document.querySelector('.paper-scroll').getBoundingClientRect().top
      const heading = document.querySelector('.walk-current-heading').getBoundingClientRect()
      const first = document.querySelector('.walk-option-text').getBoundingClientRect()
      return { top, heading: heading.top, first: first.top, screen: window.innerHeight }
    })
    assert.ok(
      bounds.heading >= bounds.top - 1 && bounds.first > bounds.heading && bounds.first < bounds.screen,
      JSON.stringify(bounds),
    )
    await noHorizontalOverflow(page, '.walk-current,.walk-controls,.walk-route-row,.walk-menu-group')
    await page.locator('[data-walk-resume]').click()
    assert.equal(await position(page).textContent(), '2 / 7')
  }
  console.log('✓ 中英文窄屏第 5 步从标题和首条选项开始')
  await page.setViewportSize({ width: 1260, height: 900 })
  await loadGuide(page, route('zch1'))
  const firstStep = await page.locator('.walk-stage').first().innerText()
  assert.match(firstStep, /林间小路/)
  await page.goto(memory('thorn_3'))
  await page.locator('[data-shared-follow]').waitFor()
  assert.equal(await page.locator('.tracking-banner').count(), 0)
  await page.keyboard.press('Escape')
  await expectHere(page, '3 / 3', '2 / 3')
  await loadGuide(page, new URL('#route=zch1&step=zch1-turn-away&view=guide&lang=zh', address).href)
  await page.locator('[data-walk-resume]').waitFor()
  assert.match(await page.locator('.walk-current h3').innerText(), /离开小屋后/)
  assert.equal(await page.locator('.walk-choice-list li').count(), 4)
  await page.locator('[data-walk-resume]').click()
  await expectHere(page, '3 / 3', '2 / 3')
  await loadGuide(page, new URL('#route=zch1&step=zch1-forest-path&view=guide&lang=zh', address).href)
  await page.locator('[data-walk-resume]').waitFor()
  await expectHere(page, '1 / 3', '2 / 3')
  await page.locator('.walk-controls .walk-locate').click()
  await page.locator('canvas.world').waitFor()
  await page.locator('[data-page=guide]').click()
  await page.locator('[data-walk-resume]').waitFor()
  await expectHere(page, '1 / 3', '2 / 3')
  await page.locator('[data-walk-resume]').click()
  await expectHere(page, '3 / 3', '2 / 3')
  const spoiler = await browser.newPage({ viewport: NARROW_VIEWPORT })
  spoiler.setDefaultTimeout(WAIT_MS)
  await spoiler.goto(route('zch1'))
  await spoiler.locator('[data-welcome] [data-reading-mode=first]').click()
  await spoiler.locator('[data-shared-follow]').click()
  await spoiler.locator('.walk-current').waitFor()
  await spoiler.goto(
    new URL('#route=thorn&via=witch&step=witch-gain-trust&view=guide&lang=zh', address).href,
  )
  await spoiler.locator('[data-shared-once]').click()
  await spoiler.locator('[data-shared-menu]').waitFor()
  assert.match(await spoiler.locator('[data-shared-menu]').innerText(), /继续走下楼梯/)
  assert.equal(
    await spoiler.locator('[data-shared-preview] img,[data-shared-preview] .walk-outcome').count(),
    0,
  )
  await spoiler.keyboard.press('Escape')
  await spoiler.goto(route('zfinale'))
  await spoiler.locator('[data-shared-once]').click()
  await spoiler.locator('[data-shared-preview]').waitFor()
  await spoiler.keyboard.press('Escape')
  await spoiler.reload()
  await spoiler.locator('.walk-current').waitFor()
  assert.equal(await spoiler.locator('[data-chapter=zfinale]').count(), 0)
  assert.equal(await spoiler.locator('.chapter-hero h1').innerText(), '英雄和公主')
  await spoiler.close()
  console.log('✓ 精确链接预览保留本地位置，临时查看后刷新仍遵守原剧透范围')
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
  console.log('✓ 分步攻略与伴随阅读回归通过')
} finally {
  await browser.close()
}
