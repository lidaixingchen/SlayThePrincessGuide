import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { blankProgress, chapterKey, memories } from '../src/domain/catalog.ts'
import { blankRun } from '../src/domain/planner.ts'
import { exportNotes } from '../src/domain/import.ts'
import { OPTIONS_FILE } from '../src/domain/sections.ts'
import { chooseChapter, stored, trackBrowserPageErrors } from './browser-actions.mjs'
import { chromium } from 'playwright-core'

const entry = process.argv[2] ?? 'http://127.0.0.1:4177/'
const executablePath = [
  process.env.GUIDE_BROWSER,
  ...[process.env.LOCALAPPDATA, process.env.ProgramFiles, process.env['ProgramFiles(x86)']]
    .filter(Boolean)
    .flatMap((base) => [
      join(base, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      join(base, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    ]),
].find((file) => file && existsSync(file))
assert.ok(executablePath, '请使用 GUIDE_BROWSER 指定 Edge 或 Chrome。')

const desktop = { width: 1260, height: 820 }
const compact = { width: 390, height: 560 }
const narrow = { ...compact, width: 320 }
const timeout = 30000
const browser = await chromium.launch({ executablePath })
const browserPages = trackBrowserPageErrors(browser)
const context = await browserPages.newContext({ viewport: desktop, locale: 'zh-CN' })
context.setDefaultTimeout(timeout)
const errors = browserPages.errors

function trackRequests(context, failures) {
  context.on('requestfailed', (request) => {
    const error = request.failure()?.errorText
    if (error === 'net::ERR_ABORTED') return
    failures.push(`${error} ${request.url()}`)
  })
  context.on('response', (response) => {
    if (response.status() >= 500) failures.push(`${response.status()} ${response.url()}`)
  })
}

trackRequests(context, errors)
const page = await context.newPage()
const tab = (name) => page.locator(`[data-page="${name}"]`).click()
const search = page.locator('.sidebar input')
const directory = page.locator('.sidebar .catalog')
const chapter = (key) => directory.locator(`[data-chapter="${key}"]`)
const backFollow = page.locator('[data-sidebar-return-following]')

async function checkRequestFailures() {
  const isolated = await browserPages.newContext()
  const failures = []
  trackRequests(isolated, failures)
  const reader = await isolated.newPage()
  try {
    const origin = 'https://chapter-navigation.test'
    for (const [reason, expected] of [
      ['aborted', []],
      ['failed', [`net::ERR_FAILED ${origin}/failed`]],
    ]) {
      const url = `${origin}/${reason}`
      await isolated.route(url, (route) => route.abort(reason))
      const requestFailed = reader.waitForEvent('requestfailed', (request) => request.url() === url)
      await assert.rejects(reader.goto(url), /net::ERR_/)
      await requestFailed
      assert.deepEqual(failures, expected)
    }
  } finally {
    await isolated.close()
  }
}

async function setLevel(value) {
  const option = page.locator(`[data-level="${value}"]`)
  if (!(await option.isVisible())) await page.locator('.reveal > button').click()
  await option.click()
}

async function searchChoice(query) {
  await search.fill(query)
  const group = directory
    .locator('[data-search-chapter="happy"] [data-search-section="option"] .match-group')
    .first()
  await group.click()
  const result = directory.locator('[data-search-kind="option"]').filter({ hasText: '游戏之夜' }).first()
  await result.click()
  const box = page.locator('[data-option-reading]')
  await box.waitFor()
  assert.match(await box.innerText(), /拒绝接受她的款待/)
  assert.equal(
    await box.locator('[data-option-menu]').getAttribute('data-option-menu'),
    'happily_ever_after:851',
  )
}

async function groupedSearch() {
  const reader = await browserPages.newPage({
    viewport: desktop,
    locale: 'zh-CN',
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
  })
  reader.setDefaultTimeout(timeout)
  const directory = reader.locator('.sidebar .catalog')
  const search = reader.locator('.sidebar input')
  const optionsFile = '**/' + OPTIONS_FILE
  let release
  const held = new Promise((resolve) => {
    release = resolve
  })
  const loading = '正在读取游戏选项'

  await reader.route(optionsFile, async (route) => {
    await held
    await route.continue()
  })
  try {
    await reader.goto(entry, { waitUntil: 'commit' })
    const welcome = reader.locator('[data-welcome]')
    const shell = reader.locator('.shell')
    await welcome.or(shell).first().waitFor()
    if (await welcome.count()) await welcome.locator('[data-reading-mode=full]').click()
    await reader.locator('[data-page="guide"]').click()
    await search.fill('没有这个搜索词条')
    const loadingStatus = directory.getByRole('status').filter({ hasText: loading })
    await loadingStatus.waitFor()
    assert.equal(await directory.getByText('未找到匹配内容', { exact: false }).count(), 0)

    await search.fill('The Tower')
    const tower = directory.locator('[data-search-chapter="tower"]')
    const title = directory.locator('[data-search-kind="chapter"]').first()
    assert.equal((await title.locator('.match-name').innerText()).trim(), '第二章 · 塔楼')
    const slots = tower.locator('[data-search-kind="memory"] .match-name')
    assert.equal(await slots.count(), 13)
    assert.deepEqual((await slots.allTextContents()).map((text) => text.trim()).slice(0, 3), [
      '1-1',
      '1-2',
      '1-3',
    ])
    assert.equal(await tower.getByRole('heading', { name: '记忆', exact: true }).count(), 1)
    assert.doesNotMatch(await tower.innerText(), /记忆 · 塔楼|The Tower/)
    const firstSlot = tower.locator('[data-search-kind="memory"]').first()
    assert.equal(await firstSlot.getAttribute('aria-description'), '记忆 · 塔楼')
    await firstSlot.focus()

    const optionResponse = reader.waitForResponse((response) => response.url().endsWith('/' + OPTIONS_FILE))
    release()
    const [loaded] = await Promise.all([optionResponse, loadingStatus.waitFor({ state: 'detached' })])
    assert.equal(loaded.fromServiceWorker(), false)
    assert.equal(await firstSlot.evaluate((element) => document.activeElement === element), true)
    const nextSlot = tower.locator('[data-search-kind="memory"]').nth(1)
    await firstSlot.press('ArrowDown')
    assert.equal(await nextSlot.evaluate((element) => document.activeElement === element), true)
    await nextSlot.press('Enter')
    const preview = reader.locator('.preview-heading')
    await preview.waitFor()
    await preview.getByRole('button', { name: '关闭', exact: true }).click()
    await nextSlot.waitFor()
    assert.equal(await nextSlot.evaluate((element) => document.activeElement === element), true)
    await search.fill('The Tower')
    await title.press('Enter')
    assert.equal(await reader.locator('.chapter-hero h1').innerText(), '塔楼')

    await reader.locator('.languages').getByRole('button', { name: 'English', exact: true }).click()
    await search.fill('塔楼')
    assert.equal((await title.locator('.match-name').innerText()).trim(), 'Chapter II · The Tower')
    const brand = reader.locator('.sidebar .image-brand')
    assert.doesNotMatch(await brand.innerText(), /再见公主|手绘攻略/)
    assert.equal(await brand.locator('.wordmark-sub').innerText(), 'The Pristine Cut · Illustrated guide')
    await reader.locator('.languages').getByRole('button', { name: '中文', exact: true }).click()
    assert.match(await brand.innerText(), /再见公主\s+手绘攻略/)
    assert.doesNotMatch(await brand.innerText(), /Slay the Princess/i)

    await reader.setViewportSize(compact)
    await reader.locator('.mobile-brand .tool').first().click()
    await search.fill('The Tower')
    assert.equal((await title.locator('.match-name').innerText()).trim(), '第二章 · 塔楼')
    assert.equal(await slots.count(), 13)

    await search.fill('没有这个搜索词条')
    await directory.getByRole('status').filter({ hasText: '未找到匹配内容' }).waitFor()
  } finally {
    release()
    await reader.close()
  }
}

async function chapterNotices() {
  const reader = await browserPages.newPage({ viewport: desktop, locale: 'zh-CN', reducedMotion: 'reduce' })
  reader.setDefaultTimeout(timeout)
  trackRequests(reader.context(), errors)
  const card = reader.locator('[data-sidebar-return-following]')
  try {
    await reader.goto(entry)
    await reader.locator('[data-welcome] [data-reading-mode=full]').click()
    await reader.locator('[data-page="guide"]').click()
    const followingLabel = reader
      .locator('.walk-current-heading, .walk-route')
      .getByText('正在跟随', { exact: true })
    await reader.locator('[data-guide-start]').waitFor()
    assert.equal(await followingLabel.count(), 0, '打开攻略不自动开始跟随')
    for (const [route, title, other] of [
      ['zch1', '第一章 · 英雄和公主', 'adversary'],
      ['adversary', '第二章 · 对手', 'stranger'],
      ['tower', '第二章 · 塔楼', 'adversary'],
    ]) {
      await chooseChapter(reader, route)
      await reader.locator('[data-find-choice]').click()
      await reader.locator('[data-follow-menus]').click()
      await reader.locator('.walk-current[data-preview="false"]').waitFor()
      const [tier, chapter] = title.split(' · ')
      assert.equal((await reader.locator('.chapter-hero .kicker').innerText()).trim(), tier)
      assert.equal(await reader.locator('.chapter-hero h1').innerText(), chapter)
      assert.equal(await reader.locator('.walk-scene').count(), 0, '横幅已标明当前章节')
      assert.equal(await reader.locator('.chapter-link.active small').innerText(), '第 1 步')
      const directory = reader.locator('.walk-route')
      if (route === 'zch1') {
        if (!(await directory.isVisible())) await reader.locator('.walk-toggle').click()
        const titles = await directory.locator('h4').allTextContents()
        assert.equal(titles[0], title, '从本章开始跟随，目录从本章计数')
        assert.equal(await followingLabel.count(), 2, '步骤和目录标明当前跟随位置')
      } else {
        assert.equal(await directory.count(), 0, '单步章节省去目录')
        assert.equal(await reader.locator('.walk-toggle, .walk-nav').count(), 0)
        assert.equal(await followingLabel.count(), 1, '单步跟随状态只在当前步骤显示一次')
      }
      assert.equal(
        await reader.locator('.chapter-link[aria-current="location"]').getAttribute('data-chapter'),
        route,
      )
      await chooseChapter(reader, other)
      await card.waitFor()
      assert.ok((await card.innerText()).includes(title), await card.innerText())
      await card.click()
    }
    const endRoute = reader.getByRole('button', { name: '结束跟随', exact: true })
    assert.equal(await endRoute.count(), 1)
    const choices = reader.locator('[data-chapter-directions]')
    await endRoute.click()
    await choices.waitFor()
    assert.equal(await reader.locator('.chapter-hero h1').innerText(), '塔楼')
    assert.equal(await reader.locator('.walk-current').count(), 0)
    assert.equal(await reader.locator('[data-walk-resume]').count(), 0)
    assert.equal(await followingLabel.count(), 0, '结束跟随后同步清除目录标识')
    await reader.reload({ waitUntil: 'commit' })
    await choices.waitFor()
    assert.equal(await reader.locator('.chapter-hero h1').innerText(), '塔楼', '结束跟随后刷新仍可选路')
    await reader.locator('[data-page="gallery"]').click()
    await reader.locator('[data-page="guide"]').click()
    await reader.locator('[data-guide-start]').waitFor()
    assert.equal(await followingLabel.count(), 0, '从画廊返回时保持已结束状态')
    await chooseChapter(reader, 'stranger')
    assert.equal(await card.count(), 0)
    await reader.locator('[data-page="achievements"]').click()
    await reader.locator('[data-award="ACH_HAPPY_GAMES"]').click()
    await reader.locator('[data-follow-guide]').click()
    const banner = reader.locator('.walk-guide-tracking')
    const source = reader.locator('.walk-guide-source')
    const goal = reader.locator('[data-walk-target]')
    const stop = reader.locator('[data-stop-guide-tracking]')
    await goal.waitFor()
    assert.match(await goal.innerText(), /游戏之夜/)
    assert.equal(await banner.count(), 0)
    assert.equal(await source.locator('[data-walk-target]').count(), 1, '在返回和结束追踪之间显示跟随目标')
    assert.equal(await reader.locator('.walk-current [data-walk-target]').count(), 0)
    const aligned = await source.evaluate((banner) => {
      const { right } = banner.getBoundingClientRect()
      const end = banner.querySelector('[data-stop-guide-tracking]').getBoundingClientRect()
      return Math.round(end.right) === Math.round(right - parseFloat(getComputedStyle(banner).paddingRight))
    })
    assert.ok(aligned, '结束追踪靠右对齐')
    await reader.getByRole('button', { name: 'English', exact: true }).click()
    await reader.setViewportSize(compact)
    const link = source.locator('[data-return-source]')
    await reader.evaluate(() => document.fonts.ready)
    const [backBox, stopBox] = await Promise.all([link.boundingBox(), stop.boundingBox()])
    assert.ok(backBox && stopBox && backBox.x + backBox.width <= stopBox.x, '返回与结束追踪分列左右')
    assert.ok(
      Math.max(backBox.y, stopBox.y) < Math.min(backBox.y + backBox.height, stopBox.y + stopBox.height),
      '返回与结束追踪在同一行',
    )
    await reader.setViewportSize(narrow)
    assert.ok(await goal.isVisible())
    await reader.setViewportSize(desktop)
    await reader.getByRole('button', { name: '中文', exact: true }).click()
    await chooseChapter(reader, 'stranger')
    await source.locator('[data-return-source]').waitFor()
    const closeReturn = source.getByRole('button', { name: '关闭返回提示' })
    assert.equal(await closeReturn.count(), 1)
    await closeReturn.click()
    assert.equal(await source.count(), 0)
    assert.equal(
      await reader.locator('.workspace h1').evaluate((element) => document.activeElement === element),
      true,
    )
    await chooseChapter(reader, 'adversary')
    assert.equal(await source.count(), 0)
    assert.match(await card.innerText(), /游戏之夜/)
    const closeFollow = reader.getByRole('button', { name: '关闭跟随提示' })
    assert.equal(await closeFollow.count(), 1)
    await closeFollow.click()
    assert.equal(await reader.locator('.sidebar .side-return').count(), 0)
    assert.equal(await card.evaluate((element) => document.activeElement === element), true)
    await reader.reload({ waitUntil: 'commit' })
    await card.waitFor()
    assert.equal(await source.count(), 0, '关闭的返回提示刷新后保持关闭')
    assert.equal(await card.getAttribute('aria-label'), '回到跟随位置', '刷新保留收起状态')
    await chooseChapter(reader, 'tower')
    assert.equal(await reader.locator('.sidebar .side-return').count(), 0)
    assert.equal(await card.getAttribute('aria-label'), '回到跟随位置')
    await card.click()
    await goal.waitFor()
    assert.match(await goal.innerText(), /游戏之夜/)
    assert.equal(await banner.count(), 0)
    const step = reader.locator('.walk-current')
    const activeStep = await step.getAttribute('data-step')
    assert.equal(await step.getAttribute('data-preview'), 'false')
    await chooseChapter(reader, 'stranger')
    assert.equal(await source.count(), 0, '恢复查阅时仍尊重关闭返回提示的选择')
    await card.click()
    await goal.waitFor()
    assert.equal(await step.getAttribute('data-step'), activeStep)
    await stop.click()
    assert.equal(await banner.count(), 0)
    assert.equal(await card.count(), 0)
    await choices.waitFor()
    assert.equal(await step.count(), 0, '结束追踪后回到本章选路')
    await reader.locator('[data-page="achievements"]').click()
    await reader.locator('[data-award="ACH_HAPPY_GAMES"]').click()
    await reader.locator('[data-track-map]').click()
    const map = reader.locator('.map-top')
    await map.locator('.map-tracking-copy').waitFor()
    await reader.locator('.inspector header .tool').click()
    await map.locator('.pinned-goal').waitFor()
    const hideMap = map.getByRole('button', { name: '收起追踪信息' })
    assert.equal(await hideMap.count(), 1)
    await hideMap.click()
    assert.equal(await map.locator('.map-tracking').count(), 0, '收起后也不保留重新打开详情的横栏')
    assert.equal(await map.locator('[data-map-clear-selection]').innerText(), '结束追踪')
    await map.locator('.map-controls [data-open-details]').click()
    await reader.locator('.inspector').waitFor()
    await map.getByRole('button', { name: '展开追踪信息' }).click()
    assert.match(await map.locator('.map-tracking-copy').innerText(), /游戏之夜/)
    await reader.locator('[data-page="guide"]').click()
    await chooseChapter(reader, 'stranger')
    await reader.locator('[data-page="map"]').click()
    await map.getByRole('button', { name: '关闭返回提示' }).click()
    assert.equal(await map.locator('.map-tracking-actions').count(), 0)
    await reader.locator('[data-page="guide"]').click()
    assert.equal(await banner.count(), 0)
    await reader.locator('[data-page="plan"]').click()
    await reader.locator('.sidebar input').fill('对手')
    await reader.locator('.catalog [data-search-kind="chapter"]').filter({ hasText: '对手' }).click()
    for (const label of ['关闭规划返回提示', '关闭搜索返回提示']) {
      await reader.getByRole('button', { name: label, exact: true }).click()
      assert.equal(
        await reader.locator('.workspace h1').evaluate((element) => document.activeElement === element),
        true,
      )
    }
    assert.equal(await reader.locator('.sidebar .side-notice').count(), 0)
    await reader.reload({ waitUntil: 'commit' })
    await reader.locator('.workspace h1').filter({ hasText: '对手' }).waitFor()
    assert.equal(await reader.getByRole('button', { name: '返回周目规划', exact: true }).count(), 0)
    console.log('✓ 章号与跟随目标一致，查阅、收起提示、恢复与结束追踪相互独立')
  } finally {
    await reader.close()
  }
}

async function crossChapterMemories() {
  const rows = [...memories.values()].filter(({ id, target }) => chapterKey(id) !== target)
  assert.ok(rows.length > 0, '跨章记忆检查需要至少一个触发章节与归属章节不同的格位')
  const isolated = await browserPages.newPage({
    viewport: desktop,
    locale: 'zh-CN',
    reducedMotion: 'reduce',
  })
  isolated.setDefaultTimeout(timeout)
  trackRequests(isolated.context(), errors)
  const gallery = () => isolated.locator('[data-page="gallery"]').first().click()
  const total = isolated.locator('.progress-counts span').first()
  const count = async (key, expected) => {
    await chooseChapter(isolated, key)
    const row = isolated.locator('.sidebar .chapter-link[data-chapter="' + key + '"] small')
    assert.equal(Number((await row.innerText()).split('/')[0]), expected, key)
  }
  try {
    await isolated.goto(entry)
    await isolated.locator('[data-welcome] [data-reading-mode=full]').click()
    for (const { id, target } of rows) {
      const owner = chapterKey(id)
      await gallery()
      await chooseChapter(isolated, owner)
      await isolated.locator('[data-memory="' + id + '"]').click()
      await isolated.locator('dialog [data-track-map]').click()
      const trigger = isolated.locator('.inspector [data-map-item="' + id + '"]').first()
      await trigger.locator('[data-linked-memory]').click()
      const mark = isolated.locator('dialog [data-mark="' + id + '"]')
      await mark.click()
      await total.filter({ hasText: '1 / ' + memories.size }).waitFor()
      assert.deepEqual((await stored(isolated)).progress.images, [id])
      await isolated.keyboard.press('Escape')
      await gallery()
      await count(owner, 1)
      await count(target, 0)
      await chooseChapter(isolated, owner)
      await isolated.locator('[data-mark="' + id + '"]').click()
      await total.filter({ hasText: '0 / ' + memories.size }).waitFor()
      await count(owner, 0)
    }
    const ids = rows.map(({ id }) => id)
    await isolated.locator('.progress-launch').click()
    await isolated.locator('input[type=file]').setInputFiles({
      name: '跨章记忆.json',
      mimeType: 'application/json',
      buffer: Buffer.from(exportNotes({ ...blankProgress(), images: ids }, blankRun(), {})),
    })
    await isolated.locator('[data-import-go]').click()
    await isolated.locator('[data-import-preview]').waitFor({ state: 'hidden' })
    await isolated.keyboard.press('Escape')
    assert.deepEqual((await stored(isolated)).progress.images.sort(), [...ids].sort())
    await total.filter({ hasText: ids.length + ' / ' + memories.size }).waitFor()
    for (const key of new Set(rows.flatMap(({ id, target }) => [chapterKey(id), target]))) {
      await count(key, rows.filter(({ id }) => chapterKey(id) === key).length)
    }
    console.log('✓ 从实际触发处逐一打开、勾选、取消并导入 ' + rows.length + ' 格跨章记忆，只计入归属章节')
  } finally {
    await isolated.close()
  }
}

async function reopenSavedPaths() {
  await tab('achievements')
  await page.locator('[data-award="ACH_HAPPY_GAMES"]').click()
  await page.locator('[data-follow-guide]').click()
  const main = page.locator('[data-walk-route-content]')
  const chooser = page.locator('[data-walk-branch-choice]')
  assert.equal(await chooser.count(), 0)
  await main.locator('[data-walk-option="script:2139"]').click()
  await main.locator('[data-walk-option="basement_1_empty:64"]').click()
  await main.locator('.walk-current[data-step="damsel-free-first-princess"]').waitFor()
  const chapters = main.locator('.walk-route section')
  assert.ok((await chapters.count()) > 1, '跨章目录按章节分组')
  const numbers = await chapters.locator('.walk-stage-number').allTextContents()
  assert.deepEqual(
    numbers.map(Number),
    numbers.map((_, index) => index + 1),
    '跨章编号连续',
  )
  await main.locator('.walk-stage').filter({ hasText: '游戏之夜' }).click()
  assert.match(await main.locator('.walk-route [aria-current="step"]').innerText(), /游戏之夜/)
  await main.locator('[data-walk-here]').click()
  await main.locator('[data-hospitality-start="pendingMeal"]').click()
  await main.locator('[data-walk-option="happily_ever_after:854"]').click()
  assert.equal(await main.locator('.walk-observation').count(), 0)
  assert.equal(await main.locator('[data-walk-option="happily_ever_after:1038"]').count(), 0)
  await main.locator('[data-walk-option="happily_ever_after:1225"]').waitFor()

  const fresh = await context.newPage()
  try {
    await fresh.goto(entry, { waitUntil: 'commit' })
    await fresh.locator('[data-page="achievements"]').click()
    await fresh.locator('[data-award="ACH_HAPPY_GAMES"]').click()
    await fresh.locator('[data-follow-guide]').click()
    const saved = fresh.locator('[data-walk-branch-choice]')
    const read = fresh.locator('[data-walk-route-content]')
    await saved.waitFor()
    const labels = await saved.locator('option').allTextContents()
    assert.match(labels[0], /默认走法 · 第 2 步，共 8 步/)
    assert.match(labels[1], /走法 2 · 第 8 步，共 8 步 · 从第 8 步开始/)
    await read.locator('.walk-current[data-step="damsel-free-first-princess"]').waitFor()
    await saved.selectOption({ index: 1 })
    await read.locator('[data-walk-option="happily_ever_after:1225"]').waitFor()
    await saved.selectOption({ index: 0 })
    await read.locator('.walk-current[data-step="damsel-free-first-princess"]').waitFor()
    await saved.selectOption({ index: 1 })
    await read.locator('[data-walk-option="happily_ever_after:1225"]').waitFor()
  } finally {
    await fresh.close()
  }
}

try {
  await checkRequestFailures()
  await groupedSearch()
  await chapterNotices()
  await page.goto(entry, { waitUntil: 'commit' })
  await page.locator('[data-welcome], .shell').first().waitFor()
  if (await page.locator('[data-welcome]').count())
    await page.locator('[data-welcome] [data-reading-mode=full]').click()
  await page.locator('.shell').waitFor()
  await searchChoice('[Refuse her hospitality.]')
  assert.equal(await backFollow.count(), 0)
  await tab('guide')
  await searchChoice('[拒绝接受她的款待。]')

  await tab('gallery')
  const filter = page.locator('.paper-search input')
  await filter.fill('没有这个格位')
  await page.locator('[data-filter="missing"]').click()
  await search.fill('对手')
  await directory.locator('[data-search-kind="chapter"]').filter({ hasText: '对手' }).click()
  assert.equal(await filter.inputValue(), '没有这个格位')
  assert.equal(await page.locator('[data-filter="missing"]').getAttribute('aria-pressed'), 'true')
  assert.equal(await chapter('adversary').getAttribute('aria-current'), 'location')
  await directory.getByRole('button', { name: '全部章节' }).click()
  assert.equal(await filter.inputValue(), '没有这个格位')

  await tab('plan')
  await directory.locator('.plan-link').first().waitFor()
  await directory.locator('.plan-link').first().click()
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'current-run')
  await page.locator('[data-plan-tab="collection"]').click()
  const scrollBody = page.locator('.paper-scroll')
  const planScroll = await scrollBody.evaluate((element) => {
    element.scrollTop = Math.floor((element.scrollHeight - element.clientHeight) / 2)
    return element.scrollTop
  })
  assert.ok(planScroll > 0)
  await search.fill('对手')
  await directory.locator('[data-search-kind="chapter"]').filter({ hasText: '对手' }).click()
  await page.reload({ waitUntil: 'commit' })
  await page.getByRole('button', { name: '返回周目规划', exact: true }).click()
  assert.equal(await page.locator('[data-plan-tab="collection"]').getAttribute('aria-pressed'), 'true')
  assert.equal(await scrollBody.evaluate((element) => element.scrollTop), planScroll)
  const plannerReturn = page.getByRole('button', { name: '返回周目规划', exact: true })
  await search.fill('对手')
  await directory.locator('[data-search-kind="chapter"]').filter({ hasText: '对手' }).click()
  await plannerReturn.waitFor()
  await tab('plan')
  await tab('achievements')
  await tab('gallery')
  assert.equal(await plannerReturn.count(), 0)

  await tab('achievements')
  await page.locator('[data-award=ACH_HAPPY_GAMES]').click()
  await page.locator('[data-follow-guide]').click()
  await page.locator('.walk-locate').click()
  await page.locator('.map-tracking-copy').waitFor()
  const downstairs = page.locator('.inspector [data-walk-action="script:2139"]')
  await downstairs.waitFor()
  const here = await page.evaluate(() => history.state.frame.position)
  await chapter('adversary').click()
  await backFollow.waitFor()
  assert.match(await backFollow.innerText(), /游戏之夜/)
  assert.equal(await page.locator('[data-map-return-following]').count(), 0)
  await page.reload({ waitUntil: 'commit' })
  await backFollow.waitFor()
  await backFollow.click()
  await downstairs.waitFor()
  assert.equal(await page.evaluate(() => history.state.frame.position), here)
  await backFollow.waitFor({ state: 'detached' })
  await setLevel(1)
  assert.doesNotMatch(await page.locator('.sidebar').innerText(), /游戏之夜/)
  await setLevel(4)
  await page.locator('.map-tracking-copy').filter({ hasText: '游戏之夜' }).waitFor()

  await reopenSavedPaths()
  await crossChapterMemories()

  await page.setViewportSize(compact)
  const menu = page.locator('.mobile-brand .tool').first()
  await menu.click()
  await search.fill('选择')
  await page.keyboard.press('Escape')
  assert.equal(await search.inputValue(), '')
  assert.equal(await page.locator('.shell.menu-open').count(), 1)
  await page.keyboard.press('Escape')
  await page.locator('.shell.menu-open').waitFor({ state: 'detached' })
  assert.equal(await menu.evaluate((element) => document.activeElement === element), true)

  assert.deepEqual(errors, [])
  console.log('章节目录、双语原文、跟随恢复、已保存走法、规划返回和窄屏抽屉验收通过。')
} catch (error) {
  console.error(await page.title())
  if (errors.length) console.error(errors)
  throw error
} finally {
  await browser.close()
}
