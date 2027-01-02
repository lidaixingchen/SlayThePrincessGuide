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
const STARTUP_MS = 30000
const navigation = { waitUntil: 'commit', timeout: STARTUP_MS }
const bladeChoices = '.walk-current[data-step=zch1-cabin-blade] .walk-action-cards[aria-busy=false]'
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
  await p.goto(url + link, navigation)
  await p.locator('[data-welcome]').waitFor({ timeout: STARTUP_MS })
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
async function stepColumn(p) {
  const { x, width } = await p.locator('.walk-current').boundingBox()
  return { x, width }
}
async function checkChapterColumns() {
  const page = await visit(1440, 900, '#memory=dragon_8&view=guide&lang=zh')
  await choose(page, 'full')
  await btn(page, '[data-shared-follow]')
  const groups = page.locator('.walk-route > section')
  await groups.first().waitFor()
  const rows = () =>
    groups
      .locator('ol')
      .evaluateAll((lists) => new Set(lists.map((list) => list.getBoundingClientRect().top)).size)
  assert.equal(await groups.count(), 3, '公主与龙的步骤跨越三章')
  assert.equal(await rows(), 1, '宽屏三章目录同排')
  await page.setViewportSize({ width: 768, height: 1024 })
  assert.equal(await rows(), 1, '平板中文目录三章同排')
  await page.setViewportSize({ width: 390, height: 844 })
  assert.equal(await rows(), await groups.count(), '手机目录逐章排列')
  await checkFit(page, '.walk-route, .walk-stage')
  await page.close()
}
async function checkSideAdvice(p) {
  const save = p.locator('.walk-sequence .walk-save-now')
  await save.waitFor()
  assert.equal(await save.count(), 1, '本步存档建议只出现一次')
  const advice = await save.boundingBox()
  const card = await p.locator('.walk-current').boundingBox()
  assert.ok(advice.x >= card.x + card.width, '桌面存档建议位于选择卡右侧')
  const context = p.locator('.walk-route-context')
  if (await context.count()) {
    const rail = await context.boundingBox()
    assert.equal(advice.x, rail.x, '存档建议与收集栏左侧对齐')
    assert.equal(advice.width, rail.width, '存档建议与收集栏同宽')
    assert.ok(advice.y >= rail.y + rail.height, '存档建议位于收集内容下方')
  } else {
    assert.equal(advice.y, card.y, '只有存档建议时从右栏顶部开始')
  }
}
async function checkPrisonerAdvice() {
  const p = await visit(
    1440,
    900,
    '#achievement=ACH_PRISONER_STUCK&view=guide&lang=zh&step=prisoner-choose-seat',
  )
  await choose(p, 'full')
  await btn(p, '[data-walk-here]')
  const choices = p.locator('.walk-current[data-step=prisoner-choose-seat] .walk-action-cards')
  await choices.getByRole('button', { name: /拿起利刃/ }).click()
  await choices.getByRole('button', { name: /走进地下室/ }).waitFor()
  await p.mouse.move(0, 0)
  await p.locator('.walk-route-collect').waitFor()
  await p.locator('.walk-event-preview').waitFor({ state: 'hidden' })
  await checkSideAdvice(p)
  await p.locator('.walk-step-layout').evaluate((el) => el.scrollIntoView({ block: 'start' }))
  await capture(p, 'prisoner-save')
  await p.close()
}
async function checkStackedAdvice(sequence) {
  const heading = await sequence.locator('.walk-current-heading').boundingBox()
  const choices = await sequence.locator('.walk-action-cards').boundingBox()
  const save = sequence.locator('.walk-save-now')
  const advice = await save.boundingBox()
  const collection = await sequence.locator('.walk-route-collect').boundingBox()
  assert.ok(heading.y + heading.height <= advice.y, '单栏先显示本步问题')
  assert.ok(advice.y + advice.height <= choices.y, '单栏在选择前显示存档建议')
  assert.ok(collection.y >= choices.y + choices.height, '单栏在选择后显示收集')
  assert.equal(await save.count(), 1, '本步存档建议只出现一次')
  assert.equal(await sequence.locator('.walk-locate').count(), 1)
}
async function checkStepColumns(p) {
  const choices = p.locator('.walk-action-cards')
  const collection = p.locator('.walk-route-collect')
  const save = p.locator('.walk-save-now')
  await collection.waitFor()
  await p.mouse.move(0, 0)
  const forest = await stepColumn(p)
  await choices.getByRole('button').first().hover()
  await p.locator('.walk-event-preview').waitFor()
  assert.deepEqual(await stepColumn(p), forest, '预览时当前步骤保持栏宽')
  await p.mouse.move(0, 0)
  await p.locator('.walk-event-preview').waitFor({ state: 'hidden' })
  assert.deepEqual(await stepColumn(p), forest, '退出预览时当前步骤保持栏宽')
  await choices.getByRole('button').first().click()
  await p.locator(bladeChoices).waitFor()
  await checkSideAdvice(p)
  assert.deepEqual(await stepColumn(p), forest, '切换步骤时当前步骤保持栏宽')
  const collected = collection.locator('button[aria-expanded]')
  const mark = collection.locator('[data-mark=zch1_2]')
  await mark.click()
  await collected.click()
  await mark.waitFor()
  await checkSideAdvice(p)
  assert.deepEqual(await stepColumn(p), forest, '展开已收集项时当前步骤保持栏宽')
  await collected.click()
  await mark.waitFor({ state: 'hidden' })
  await checkSideAdvice(p)
  assert.deepEqual(await stepColumn(p), forest, '收起已收集项时当前步骤保持栏宽')
  const collectionBox = await collection.boundingBox()
  assert.ok(collectionBox.x >= forest.x + forest.width, '桌面保留右侧收集栏')
  const map = p.locator('.walk-sequence .walk-locate')
  assert.equal(await map.count(), 1, '当前步骤保留一个地图入口')
  const menu = await choices
    .locator('[data-walk-option]')
    .evaluateAll((items) => items.map((item) => item.dataset.walkOption))
  await map.click()
  await p.locator('.inspector [data-walk-action]').first().waitFor()
  await p.goBack(navigation)
  await p.locator(bladeChoices).waitFor()
  assert.equal(
    await map.evaluate((control) => control === document.activeElement),
    true,
    '地图返回时恢复键盘焦点',
  )
  assert.deepEqual(
    await choices
      .locator('[data-walk-option]')
      .evaluateAll((items) => items.map((item) => item.dataset.walkOption)),
    menu,
    '从地图返回同一菜单',
  )

  await btn(p, '.walk-companion-entry')
  const opened = p.waitForEvent('popup')
  await p.getByRole('button', { name: '在小窗口打开' }).click()
  const companion = await opened
  await companion.setViewportSize({ width: 320, height: 700 })
  const companionSequence = companion.locator('.walk-companion-popup[open] .walk-sequence')
  await companionSequence.locator('.walk-action-cards').waitFor()
  await checkStackedAdvice(companionSequence)
  await companion.close()

  await choices.getByRole('button').last().click()
  await p.locator('.walk-current[data-step=zch1-basement-encounter]').waitFor()
  await collection.waitFor()
  assert.equal(await save.count(), 0, '只有收集时省去存档建议')
  assert.deepEqual(await stepColumn(p), forest, '只有收集时当前步骤保持栏宽')
  await btn(p, '[data-walk-undo]')
  await p.locator(bladeChoices).waitFor()
  await p.setViewportSize({ width: 390, height: 844 })
  await checkStackedAdvice(p.locator('.walk-sequence'))
}
async function checkWraithColumns(p, link) {
  const stages = [
    ['nightmare-lock-basement', false],
    ['nightmare-cabin-arrival', true],
    ['wraith-strike-nightmare', false],
    ['wraith-approach-mirror-nightmare', true],
  ]
  let column
  for (const [id, advice] of stages) {
    await p.goto(url + link + '&step=' + id, navigation)
    await p.locator('.walk-current[data-step="' + id + '"]').waitFor()
    column ??= await stepColumn(p)
    assert.deepEqual(await stepColumn(p), column, id)
    await p.locator('.walk-loading').waitFor({ state: 'hidden' })
    assert.deepEqual(await stepColumn(p), column, id)
    if (advice) await checkSideAdvice(p)
    else assert.equal(await p.locator('.walk-save-now').count(), 0)
    assert.equal(await p.locator('.walk-sequence .walk-locate').count(), 1)
  }
}
async function openCompanion(p, detached) {
  await btn(p, '.walk-companion-entry')
  if (!detached) return p
  const opened = p.waitForEvent('popup')
  await p.getByRole('button', { name: '在小窗口打开' }).click()
  return opened
}

async function checkCompanionDelivery(detached) {
  const p = await visit(1440, 900, '#memory=thorn_19&step=goal-thorn_19&view=guide&lang=zh')
  await choose(p, 'full')
  await btn(p, '[data-walk-here]')
  const companion = await openCompanion(p, detached)
  const waitForDelivery = companion.locator('.walk-companion[open] [data-await-delivery]')
  await waitForDelivery.click()
  const currentRun = p.locator('[data-plan-tab=currentRun]')
  await currentRun.waitFor()
  assert.equal(await currentRun.getAttribute('aria-pressed'), 'true')
  await p.locator('[data-plan-tab=plans]').click()
  if (detached) await waitForDelivery.waitFor()
  else assert.equal(await p.locator('.walk-companion[open]').count(), 0)
  await p.goBack(navigation)
  await p.locator('.walk-guide-reading [data-step=goal-thorn_19] [data-await-delivery]').waitFor()
  if (detached) await companion.close()
  await p.close()
}

async function checkCompanionPreviews() {
  const p = await visit(1440, 900, '#route=zch1&view=guide&lang=zh')
  await choose(p, 'full')
  await btn(p, '[data-shared-follow]')
  const mainPreview = p.locator('.walk-guide-reading .walk-event-preview')
  const companion = await openCompanion(p, true)
  const popup = companion.locator('.walk-companion-popup[open]')
  const options = popup.locator('.walk-action-cards button')
  const preview = popup.locator('.walk-event-preview')
  await options.first().hover()
  await preview.locator('[data-walk-event=zch1_3]').waitFor()
  assert.equal(await mainPreview.count(), 0, '伴随窗口悬浮不改变主窗口的收集预览')
  await options.last().hover()
  await preview.locator('[data-walk-event=zch1_14]').waitFor()
  assert.equal(await preview.locator('[data-walk-event=zch1_3]').count(), 0)
  await companion.keyboard.press('Escape')
  await preview.waitFor({ state: 'hidden' })
  await p.locator('.walk-guide-reading .walk-action-cards button').first().hover()
  await mainPreview.locator('[data-walk-event=zch1_3]').waitFor()
  assert.equal(await preview.count(), 0, '主窗口悬浮不改变伴随窗口的收集预览')
  await companion.close()
  await p.close()
}

async function holdWalkTransaction(p) {
  await p.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open('stp-guide-progress')
        open.onerror = () => reject(open.error)
        open.onsuccess = () => {
          const db = open.result
          const transaction = db.transaction('walk', 'readwrite')
          const walks = transaction.objectStore('walk')
          let hold = true
          window.releaseWalkTransaction = () =>
            new Promise((done, failed) => {
              hold = false
              const drain = db.transaction('walk')
              drain.oncomplete = () => {
                db.close()
                done()
              }
              drain.onabort = () => failed(drain.error)
            })
          const keepAlive = () => {
            if (hold) walks.count().onsuccess = keepAlive
          }
          walks.count().onsuccess = () => {
            keepAlive()
            resolve()
          }
        }
      }),
  )
}

async function checkWalkNavigation(operation) {
  const goal = operation === 'divert' ? 'achievement=ACH_HAPPY_GAMES' : 'route=zch1'
  const p = await visit(1440, 900, '#' + goal + '&view=guide&lang=zh')
  await choose(p, 'full')
  await btn(p, '[data-shared-follow]')
  const current = p.locator('.walk-guide-reading .walk-current')
  const first = current.locator('.walk-action-cards button').first()
  let pendingAction = first
  if (operation === 'undo') {
    await first.click()
    await current.and(p.locator('[data-step=zch1-cabin-blade]')).waitFor()
    pendingAction = p.locator('[data-walk-undo]')
  } else if (operation === 'divert') {
    await btn(p, '.walk-alternatives summary')
    await btn(p, '[data-other-choice="script:2125"]')
    pendingAction = p.getByRole('button', { name: '改走这条路' })
  }
  await holdWalkTransaction(p)
  const destination = 'wraith-approach-mirror-nightmare'
  try {
    await pendingAction.click()
    await p.goto(url + '#route=wraith&via=nightmare&view=guide&lang=zh&step=' + destination, navigation)
    if (operation === 'divert') await btn(p, '[data-shared-follow]')
    await current.and(p.locator('[data-step="' + destination + '"][data-preview=true]')).waitFor()
  } finally {
    await p.evaluate(() => window.releaseWalkTransaction())
  }
  await p.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  )
  assert.equal(await current.getAttribute('data-step'), destination, '等待中的操作保留新章节的位置')
  assert.equal(await current.getAttribute('data-preview'), 'true', '等待中的操作保留新章节的查阅范围')
  await p.close()
}

async function checkIncomingShareLanguage() {
  const receiver = await visit(390, 844, '#lang=zh')
  await choose(receiver, 'full')
  const chinese = receiver.locator('html[lang="zh-CN"]')
  const english = receiver.locator('html[lang="en"]')
  const dialog = receiver.locator('dialog[open]')
  await receiver.goto(url + '#memory=zch1_1&lang=en', navigation)
  await receiver.locator('.modal-preview').waitFor()
  assert.equal(await chinese.count(), 1, '范围内详情保留接收者的中文偏好')
  await dialog.getByRole('heading', { name: /英雄和公主/ }).waitFor()
  await receiver.keyboard.press('Escape')

  await receiver.goto(url + '#lang=en', navigation)
  await english.waitFor()
  await receiver.goto(url + '#memory=zch1_1&lang=zh', navigation)
  await receiver.locator('.modal-preview').waitFor()
  assert.equal(await english.count(), 1, '中文详情链接保留接收者的英文偏好')
  await dialog.getByRole('heading', { name: /The Hero and the Princess/ }).waitFor()
  await receiver.keyboard.press('Escape')

  await receiver.goto(url + '#lang=zh', navigation)
  await chinese.waitFor()
  await btn(receiver, '.reading-status')
  await btn(receiver, '[data-level="1"]')
  await receiver.goto(url + '#memory=thorn_15&lang=en', navigation)
  await btn(receiver, '[data-shared-once]')
  const once = dialog.locator('[data-shared-preview]')
  assert.equal(await once.getAttribute('lang'), 'zh-CN')
  await once.getByRole('heading', { name: /棘刺 3-5/ }).waitFor()
  await receiver.keyboard.press('Escape')
  await chinese.waitFor()
  assert.equal(
    await receiver.getByRole('button', { name: '阅读设置 · 完整攻略 · 仅第一章' }).isVisible(),
    true,
  )
  await receiver.close()
}

async function checkWelcomeLanguagePreference() {
  const guest = await visit(390, 844, '')
  await guest.goto(url + '?welcome#memory=zch1_1&lang=en', navigation)
  const guestWelcome = guest.locator('[data-welcome]')
  await guestWelcome.waitFor({ timeout: STARTUP_MS })
  assert.equal(
    await guestWelcome.getByRole('button', { name: 'English', exact: true }).getAttribute('aria-pressed'),
    'true',
    '仅访问过欢迎页时可采用分享语言',
  )
  await guest.close()

  const receiver = await visit(390, 844, '#lang=en')
  const welcome = receiver.locator('[data-welcome]')
  const english = welcome.getByRole('button', { name: 'English', exact: true })
  assert.equal(await english.getAttribute('aria-pressed'), 'true')
  await receiver.goto(url + '?welcome#memory=zch1_1&lang=zh', navigation)
  await welcome.waitFor({ timeout: STARTUP_MS })
  assert.equal(await english.getAttribute('aria-pressed'), 'true', '已有欢迎页语言选择优先于分享语言')
  await choose(receiver, 'full')
  await receiver
    .locator('dialog[open]')
    .getByRole('heading', { name: /The Hero and the Princess/ })
    .waitFor()
  await receiver.close()
}

try {
  await checkChapterColumns()
  await checkPrisonerAdvice()
  await checkIncomingShareLanguage()
  await checkWelcomeLanguagePreference()
  const settings = await visit(390, 844, '')
  await choose(settings, 'first')
  const summary = settings.getByRole('button', { name: '阅读设置 · 初次游玩 · 仅第一章' })
  assert.match(await summary.innerText(), /初次.*一/)
  await summary.click()
  assert.equal(
    await settings.locator('.reveal-menu [data-reading-mode=first]').getAttribute('aria-pressed'),
    'true',
  )
  await btn(settings, '.reveal-menu [data-level="2"]')
  const updated = settings.getByRole('button', { name: '阅读设置 · 初次游玩 · 至第二章' })
  assert.equal(await updated.evaluate((button) => document.activeElement === button), true)
  await updated.click()
  await settings.getByRole('button', { name: '欢迎页', exact: true }).click()
  const welcome = settings.locator('[data-welcome]')
  assert.equal(await welcome.locator('.opening-language [aria-pressed=true]').innerText(), '中文')
  await welcome.getByRole('button', { name: 'English', exact: true }).click()
  await welcome.locator('[data-reading-mode=first]').click()
  await settings
    .getByRole('button', { name: 'Reading settings · First playthrough · Chapter II' })
    .waitFor()
  const switchToChinese = settings.getByRole('button', {
    name: 'Current language is English. Switch to Chinese.',
  })
  assert.match(await switchToChinese.innerText(), /^EN\s+中$/)
  await switchToChinese.click()
  const switchToEnglish = settings.getByRole('button', { name: '当前使用中文，切换到英文' })
  assert.match(await switchToEnglish.innerText(), /^中\s+EN$/)
  await updated.click()
  await settings.getByRole('button', { name: '欢迎页', exact: true }).click()
  assert.equal(await welcome.locator('.opening-language [aria-pressed=true]').innerText(), '中文')
  await settings.keyboard.press('Escape')
  assert.equal(await updated.evaluate((button) => document.activeElement === button), true)
  await checkFit(settings, '.topbar,.mobile-brand')
  await settings.close()
  const englishSettings = await visit(390, 844, '#lang=en')
  await choose(englishSettings, 'first')
  const englishSummary = englishSettings.getByRole('button', {
    name: 'Reading settings · First playthrough · Chapter I',
  })
  assert.match(await englishSummary.innerText(), /First.*I/)
  await checkFit(englishSettings, '.topbar')
  await englishSettings.close()
  console.log('✓ 手机阅读状态、独立章节上限与键盘焦点')
  await checkCompanionDelivery(false)
  await checkCompanionDelivery(true)
  await checkCompanionPreviews()
  await checkWalkNavigation('confirm')
  await checkWalkNavigation('divert')
  await checkWalkNavigation('undo')
  console.log('✓ 伴随窗口预览、交付入口与异步操作后的查阅位置')
  const opening = await visit(1440, 900, '#route=zch1&view=guide&lang=zh')
  await choose(opening, 'full')
  await btn(opening, '[data-shared-follow]')
  await checkStepColumns(opening)
  await opening.close()
  const wraithLink = '#route=wraith&via=nightmare&view=guide&lang=zh'
  const wraith = await visit(1440, 900, wraithLink)
  await choose(wraith, 'full')
  await checkWraithColumns(wraith, wraithLink)
  await wraith.close()
  const limited = await visit(1440, 900, '#route=zch1&view=guide&lang=zh')
  await choose(limited, 'first')
  await btn(limited, '[data-shared-follow]')
  await limited.locator('.walk-action-cards button').first().click()
  await limited.locator(bladeChoices).waitFor()
  await checkSideAdvice(limited)
  assert.equal(await limited.locator('.walk-route-context').count(), 0, '收集未公开时省去收集栏内容')
  await limited.close()
  console.log('✓ 分步攻略的布局、伴随窗口与存档建议')
  for (const [width, height, lang] of screens) {
    const p = await visit(width, height, '#lang=' + lang)
    assert.deepEqual(sections(p), [])
    await capture(p, 'welcome-' + width)
    await checkFit(
      p,
      '.opening-title,#reading-question,.opening-copy,.opening-choices,.prologue-page,.opening-kicker',
    )
    const question = await p.locator('#reading-question').evaluate((heading) => {
      const title = document.querySelector('.opening-title h1')
      const center = (element) => {
        const rect = element.getBoundingClientRect()
        return Math.round(rect.x + rect.width / 2)
      }
      return {
        centered: getComputedStyle(heading).textAlign === 'center' && center(heading) === center(title),
        typeface: getComputedStyle(heading).fontFamily === getComputedStyle(title).fontFamily,
      }
    })
    assert.ok(question.centered && question.typeface, '欢迎问句与手绘标题共用字体和中线')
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
    await p.goto(url + '#route=thorn&via=witch&view=guide&lang=' + lang, navigation)
    await btn(p, '[data-shared-follow]')
    await p.locator('.walk-route').waitFor()
    await p.locator('.walk-action-cards, .walk-choice-list').first().waitFor()
    assert.deepEqual(sections(p), [INK_FILE, choiceFile('witch')])
    await p.mouse.move(0, 0)
    await p.locator('.hero-drawing').evaluate((i) => i.decode())
    const layout = await p.locator('.walk-guide-reading').evaluate((reading) => {
      const sequence = reading.querySelector('.walk-sequence')
      const context = sequence.querySelector('.walk-route-context')
      return {
        fullWidth: sequence.clientWidth === reading.clientWidth,
        entryCount: sequence.querySelectorAll('.walk-locate').length,
        hasCollection: !!context?.querySelector('[data-walk-event]'),
        columns:
          !!context &&
          sequence.querySelector('.walk-current').getBoundingClientRect().right <=
            context.getBoundingClientRect().left,
      }
    })
    assert.ok(layout.fullWidth, '分步攻略须占满阅读区域')
    assert.equal(layout.entryCount, 1, '分步攻略保留一个地图入口')
    if (width === 1440 && layout.hasCollection) assert.ok(layout.columns, '宽屏下当前操作与收集并排')
    await capture(p, 'guide-' + width)
    await checkFit(
      p,
      '.walk-current,.walk-controls,.hero-copy,.walk-toolbar,.chapter-hero,.walk-route-row,.walk-guide-reading,.walk-route-context,.topbar,.mobile-brand,.wordmark',
    )
    await btn(p, '.reveal > button')
    await capture(p, 'modes-' + width)
    await btn(p, '[data-settings]')
    await btn(p, '[data-size=largest]')
    await btn(p, '[data-option=still]')
    await btn(p, '[data-option=clearType]')
    await p.keyboard.press('Escape')
    await p.reload(navigation)
    await p.locator('.walk-current').waitFor()
    assert.equal(await p.locator('html').getAttribute('data-text-size'), 'largest')
    assert.equal(await p.locator('html').getAttribute('data-type'), 'plain')
    await checkFit(
      p,
      '.walk-current,.walk-controls,.hero-copy,.walk-toolbar,.chapter-hero,.walk-route-row,.walk-guide-reading,.walk-route-context,.topbar,.mobile-brand,.wordmark',
    )
    await p.locator('.walk-action-cards, .walk-choice-list').first().waitFor()
    assert.match(
      await p
        .locator('.walk-option-text')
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
  await freshGuide.locator('.walk-action-cards, .walk-choice-list').waitFor()
  assert.equal(await freshGuide.locator('html').getAttribute('lang'), 'en')
  await freshGuide.getByRole('button', { name: 'Current language is English. Switch to Chinese.' }).click()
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
  await razor.goto(url + '#memory=razor_3&view=guide&lang=zh', navigation)
  await btn(razor, '[data-shared-follow]')
  await razor.locator('.tracking-banner').waitFor()
  await nextStep()
  await nextStep()
  await nextStep()
  await btn(razor, '.walk-locate')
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
    await all.goto(url + '#route=' + key + '&via=' + via + '&view=guide&lang=en', navigation)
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
