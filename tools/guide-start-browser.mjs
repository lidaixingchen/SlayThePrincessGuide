import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { START, variant } from '../src/domain/catalog.ts'
import { shareURL } from '../src/domain/sharing.ts'
import { chooseChapter, stored } from './browser-actions.mjs'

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

const browser = await chromium.launch({ executablePath })
const desktop = { width: 1260, height: 820 }
const compact = { width: 320, height: 560 }
const errors = []
const firstChoice = 'script:1625'

async function snapshot(page) {
  const progress = await stored(page)
  const walks = await page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open('stp-guide-progress')
        open.onerror = () => reject(open.error)
        open.onsuccess = () => {
          const db = open.result
          const read = db.transaction('walk').objectStore('walk').getAll()
          read.onerror = () => {
            db.close()
            reject(read.error)
          }
          read.onsuccess = () => {
            db.close()
            resolve(read.result)
          }
        }
      }),
  )
  return { ...progress, walks }
}

function observe(page) {
  page.setDefaultTimeout(18000)
  page.on('pageerror', (error) => errors.push(error.message))
  return page
}

function contextOptions(viewport) {
  return { viewport, locale: 'zh-CN', reducedMotion: 'reduce' }
}

async function open(viewport, mode = 'full', context) {
  const page = observe(context ? await context.newPage() : await browser.newPage(contextOptions(viewport)))
  await page.goto(entry, { waitUntil: 'commit' })
  await page.locator(`[data-welcome] [data-reading-mode="${mode}"]`).click()
  await page.locator('[data-page="guide"]').click()
  return page
}

async function openShare(page, location) {
  const url = new URL(shareURL({ origin: '', page: 'guide', lang: 'zh', ...location }))
  await page.goto(entry + url.hash, { waitUntil: 'commit' })
}

async function guideStart(page) {
  const start = page.locator('[data-guide-start]')
  await start.waitFor()
  assert.equal(await start.locator('h1').innerText(), '从哪里开始？')
  assert.equal(await page.locator('.walk-current, .walk-locate, .walk-counter').count(), 0)
  return start
}

async function desktopStart() {
  const page = await open(desktop)
  const tab = (name) => page.locator(`[data-page="${name}"]`)
  const selected = page.locator('.sidebar [aria-current="location"]')
  const search = page.locator('.sidebar input')
  const walk = page.locator('.walk-current')
  try {
    let start = await guideStart(page)
    const initial = await snapshot(page)
    assert.equal(await selected.count(), 1)
    assert.equal(await selected.getAttribute('data-guide-start-link'), '')
    const forestLabel = start.locator('[data-guide-forest] strong')
    assert.equal(
      await forestLabel.evaluate((label) => {
        const text = document.createRange()
        text.selectNodeContents(label.firstChild)
        const line = text.getBoundingClientRect()
        const arrow = label.querySelector('svg').getBoundingClientRect()
        return arrow.y < line.bottom && arrow.x >= line.right
      }),
      true,
      '宽屏题图的箭头紧接标题',
    )
    await start.locator('[data-guide-memory]').click()
    await page.locator('.album-page').waitFor()
    assert.equal(await tab('gallery').getAttribute('aria-current'), 'page')
    await tab('guide').click()
    start = await guideStart(page)
    await start.locator('[data-guide-achievement]').click()
    await page.locator('.album-page').waitFor()
    assert.equal(await tab('achievements').getAttribute('aria-current'), 'page')
    await tab('guide').click()
    start = await guideStart(page)

    await start.locator('[data-guide-find]').click()
    assert.equal(await search.getAttribute('aria-label'), '查找章节')
    assert.equal(await search.evaluate((element) => element === document.activeElement), true)
    await page.keyboard.type('第2章')
    assert.ok((await page.locator('[data-chapter-result]').count()) > 1)
    await search.fill('The Adversary')
    assert.equal(await page.locator('[data-chapter-result]').count(), 1)
    await search.press('Enter')
    await walk.waitFor()
    assert.equal(await selected.count(), 1)
    assert.equal(await selected.getAttribute('data-chapter'), 'adversary')
    await page.goBack({ waitUntil: 'commit' })
    start = await guideStart(page)
    assert.deepEqual(await snapshot(page), initial)

    await start.locator('[data-guide-forest]').click()
    await walk.locator(`[data-walk-option="${firstChoice}"]`).waitFor()
    await walk.locator(`[data-walk-option="${firstChoice}"]`).click()
    await walk.locator(`[data-walk-option="${firstChoice}"]`).waitFor({ state: 'detached' })
    const step = await walk.getAttribute('data-step')
    const progress = await snapshot(page)

    await page.locator('[data-guide-start-link]').click()
    await guideStart(page)
    await page.reload({ waitUntil: 'commit' })
    start = await guideStart(page)
    assert.deepEqual(await snapshot(page), progress)
    await start.locator('[data-guide-forest]').click()
    await page.locator('.walk-current[data-preview="true"]').waitFor()
    assert.notEqual(await walk.getAttribute('data-step'), step)
    await tab('guide').click()
    await page.locator(`.walk-current[data-step="${step}"][data-preview="false"]`).waitFor()
    assert.deepEqual(await snapshot(page), progress)

    await page.getByRole('button', { name: '结束跟随', exact: true }).click()
    await tab('guide').click()
    start = await guideStart(page)
    await start.locator('[data-guide-forest]').click()
    await start.getByRole('button', { name: '从头查看' }).click()
    await page.locator('.walk-current[data-preview="true"]').waitFor()
    assert.deepEqual(await snapshot(page), progress)

    await tab('guide').click()
    await guideStart(page)
    await search.fill('[拒绝接受她的款待。]')
    const result = page.locator('[data-search-kind="option"]').filter({ hasText: '游戏之夜' }).first()
    const group = page.locator('.sidebar .match-group').filter({ hasText: '拒绝接受她的款待' }).first()
    await result.or(group).first().waitFor()
    if (!(await result.isVisible())) await group.click()
    await result.click()
    await page.locator('[data-option-menu="happily_ever_after:851"]').waitFor()
    assert.equal(await page.locator('[data-guide-start]').count(), 0)
    await page.reload({ waitUntil: 'commit' })
    await page.locator('[data-option-menu="happily_ever_after:851"]').waitFor()

    const sharedStep = variant(START).steps[1].id
    const link = shareURL(
      { kind: 'route', id: START, origin: '', page: 'guide', lang: 'zh', stepId: sharedStep },
      4,
    )
    assert.ok(link)
    const hash = link.slice(link.indexOf('#'))
    await chooseChapter(page, START)
    await page.goto(entry + hash, { waitUntil: 'commit' })
    await page.locator(`.walk-current[data-step="${sharedStep}"]`).waitFor()
    assert.equal(await page.locator('[data-guide-start]').count(), 0)
  } finally {
    await page.close()
  }
}

async function mobileStart() {
  const page = await open(compact)
  const search = page.locator('.sidebar input')
  try {
    const start = await guideStart(page)
    const find = start.locator('[data-guide-find]')
    await find.click()
    await page.locator('.shell.menu-open').waitFor()
    assert.equal(await search.evaluate((element) => element === document.activeElement), true)
    await page.keyboard.type('幽灵')
    assert.equal(await page.locator('[data-chapter-result]').getAttribute('data-chapter-result'), 'spectre')
    await page.keyboard.press('Escape')
    assert.equal(await search.getAttribute('aria-label'), '搜索全攻略')
    await page.keyboard.press('Escape')
    await page.locator('.shell.menu-open').waitFor({ state: 'detached' })
    assert.equal(await find.evaluate((element) => element === document.activeElement), true)
    await find.click()
    await search.fill('Specter')
    await page.locator('[data-chapter-result="spectre"]').click()
    await page.locator('.shell.menu-open').waitFor({ state: 'detached' })
    const heading = page.locator('.workspace h1')
    assert.equal(await heading.evaluate((element) => element === document.activeElement), true)
  } finally {
    await page.close()
  }
}

async function mobileChoicePosition() {
  const context = await browser.newContext({ ...contextOptions(compact), isMobile: true, hasTouch: true })
  const page = await open(compact, 'full', context)
  const reader = page.locator('.paper-scroll')
  const choice = page.locator(`[data-walk-option="${firstChoice}"]`)
  const choicePosition = () =>
    choice.evaluate(
      (button) => button.getBoundingClientRect().top + button.closest('.paper-scroll').scrollTop,
    )
  const theme = page.locator('.mobile-brand .tool').last()
  const centerChoice = () =>
    choice.evaluate(async (option) => {
      option.scrollIntoView({ block: 'center' })
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    })
  try {
    await page.locator('[data-guide-forest]').click()
    await choice.waitFor()
    await page.evaluate(() => document.fonts.ready)
    await page.locator('.mobile-language').focus()
    await page.keyboard.press('Tab')
    await centerChoice()
    assert.ok(await theme.evaluate((button) => button.matches(':focus-visible')))
    assert.ok(await theme.isVisible())
    await page.keyboard.press('Shift+Tab')
    await reader.evaluate((element) => (element.scrollTop = 0))
    await theme.tap()
    const initial = await choicePosition()
    await centerChoice()
    await page.locator('.paper-scroll.fold-brand').waitFor()
    assert.ok(await theme.isHidden(), '触控滚动时收起页头')
    assert.equal(await choicePosition(), initial, '页头收起时选项只随正文滚动')
    await reader.evaluate((element) => (element.scrollTop = 0))
    await theme.waitFor()
    assert.equal(await choicePosition(), initial, '页头展开时保持选项位置')
    await centerChoice()
    await choice.tap()
    await choice.waitFor({ state: 'detached' })
  } finally {
    await context.close()
  }
}

async function branchPreviewPosition() {
  const page = await open({ width: 1280, height: 720 })
  try {
    await page.getByRole('button', { name: 'English', exact: true }).click()
    await page.locator('[data-guide-forest]').click()
    const choice = page.locator(`[data-walk-option="${firstChoice}"]`)
    const menu = page.locator('[data-route-choices] summary').first()
    await choice.waitFor()
    await page.evaluate(() => document.fonts.ready)
    await menu.click()
    await page.locator(`[data-script-choice="${firstChoice}"]`).click()
    await menu.click()
    await page.mouse.move(0, 0)
    await page.locator('.paper-scroll').evaluate((reader) => (reader.scrollTop = reader.scrollHeight))
    const before = await choice.boundingBox()
    await choice.hover()
    await page.locator('.walk-event-preview').waitFor()
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    )
    assert.deepEqual(await choice.boundingBox(), before, '收集预览展开时，游戏选项保持原位')
    await choice.click()
    await choice.waitFor({ state: 'detached' })
  } finally {
    await page.close()
  }
}

async function checkTrackedDirectory(page, marker, resume) {
  const mobile = page.locator('.mobile-brand .tool').first()
  const drawer = (await mobile.count()) > 0
  if (drawer) {
    await page.locator('.paper-scroll').evaluate((reader) => (reader.scrollTop = 0))
    await mobile.click()
  }
  const row = page.locator('.catalog .chapter-link[aria-current="location"]')
  const title = await page.locator('.chapter-hero h1').innerText()
  assert.equal(await row.locator('span').innerText(), title)
  assert.equal(await row.locator('small').innerText(), marker)
  if (drawer) assert.ok(await row.evaluate((el) => el === document.activeElement))
  assert.ok(
    await row.evaluate((el) => {
      const box = el.closest('.catalog').getBoundingClientRect()
      const rect = el.getBoundingClientRect()
      return (
        Math.round(rect.top) >= Math.round(box.top) && Math.round(rect.bottom) <= Math.round(box.bottom)
      )
    }),
    '当前章在目录可见区域内',
  )
  const back = page.locator('[data-sidebar-return-following] small')
  if (resume) assert.equal(await back.innerText(), resume)
  else assert.equal(await back.count(), 0)
  if (drawer) {
    await page.keyboard.press('Escape')
    assert.ok(await mobile.evaluate((el) => el === document.activeElement))
  }
}

async function checkFoldedChapter(page) {
  const menu = page.locator('.mobile-brand .tool').first()
  const directory = page.locator('.sidebar .catalog')
  const current = directory.locator('[aria-current="location"]')
  await menu.click()
  const title = await current.locator('span').innerText()
  await directory.locator('section:has(.chapter-link.active) .sidebar-heading').click()
  assert.equal(await current.count(), 1)
  assert.equal(await current.locator('small').innerText(), title)
  await directory.evaluate((box) => (box.scrollTop = box.scrollHeight))
  assert.equal(
    await current.evaluate(
      (el) => el.getBoundingClientRect().bottom <= el.closest('.catalog').getBoundingClientRect().top,
    ),
    true,
  )
  await page.keyboard.press('Escape')
  await menu.click()
  assert.equal(await current.getAttribute('aria-expanded'), 'false')
  assert.ok(await current.evaluate((el) => el === document.activeElement))
  assert.ok(
    await current.evaluate(
      (el) => el.getBoundingClientRect().top >= el.closest('.catalog').getBoundingClientRect().top,
    ),
  )
  await current.click()
  assert.equal(await current.locator('span').innerText(), title)
  await page.keyboard.press('Escape')
}

async function trackedChapters(viewport, stopFrom) {
  const page = await open(viewport)
  const hero = page.locator('.chapter-hero')
  const tabs = page.locator('.chapter-hero + .walk-guide-heading .walk-section-switch')
  const route = tabs.locator('[data-guide-route]')
  const chapter = tabs.locator('[data-guide-chapter]')
  const entry = tabs.locator('[data-guide-entry]')
  const rows = page.locator('.walk-route-row button')
  const step = page.locator('.walk-current')
  const current = () => step.getAttribute('data-step')
  try {
    await page.locator('[data-page=achievements]').click()
    await page.locator('[data-album-chapter]').selectOption('dragon')
    await page.locator('[data-award=ACH_DRAGON_FUSE_HEART]').click()
    await page.locator('[data-follow-guide]').click()
    await page.locator('[data-walk-target]').waitFor()
    const target = await page.locator('[data-walk-target]').innerText()
    const followed = 8
    await checkTrackedDirectory(page, '第 1 步')
    if (viewport === compact) await checkFoldedChapter(page)
    await rows.nth(followed - 1).click()
    await checkTrackedDirectory(page, '正在预览', '英雄和公主 · 第 1 步')
    await page.locator('[data-walk-here]').click()
    await page.locator('.walk-current[data-preview=false]').waitFor()
    const tracked = await current()
    await step.getByRole('list', { name: '在游戏中选择' }).waitFor()
    assert.doesNotMatch(await step.innerText(), /在游戏中选择/)
    const initial = await snapshot(page)
    await page.evaluate(() => document.fonts.ready)
    const nav = page.locator('.walk-current-heading .walk-nav')
    const counter = nav.locator('.walk-counter')
    await rows.first().click()
    const position = await nav.boundingBox()
    await page.keyboard.press('ArrowRight')
    assert.equal(await counter.locator('[aria-hidden=true]').innerText(), '2 / 9')
    await page.keyboard.press('ArrowLeft')
    assert.equal(await counter.locator('[aria-hidden=true]').innerText(), '1 / 9')
    await checkTrackedDirectory(page, '正在预览', '公主与龙 · 第 8 步')
    const chapters = [
      { first: 1, title: '英雄和公主', palette: 'cabin', heading: '林间小路' },
      { first: 4, title: '幽灵', palette: 'veil', heading: '与幽灵交谈' },
      { first: followed, title: '公主与龙', palette: 'shards', heading: '表明身份的时机' },
    ]
    const images = new Set()
    const count = await rows.count()
    for (let n = 1; n <= count; n++) {
      const expected = chapters.findLast(({ first }) => n >= first)
      await rows.nth(n - 1).click()
      await hero.locator('img').evaluate((image) => image.decode())
      assert.equal(await hero.locator('h1').innerText(), expected.title)
      assert.equal(await page.locator('.catalog .chapter-link.active span').innerText(), expected.title)
      assert.equal(await hero.getAttribute('data-palette'), expected.palette)
      assert.ok((await hero.boundingBox()).y >= 0, '从目录选步后可看到所在章节')
      assert.equal(await page.locator('.walk-scene').count(), 0)
      assert.deepEqual(await nav.boundingBox(), position, '跨章预览时翻步按钮留在原位')
      assert.equal(await counter.locator('[aria-hidden=true]').innerText(), `${n} / ${count}`)
      assert.equal(await counter.locator('.walk-screen-reader').textContent(), `第 ${n} 步，共 ${count} 步`)
      assert.equal(await hero.locator('img').getAttribute('alt'), expected.title)
      images.add(await hero.locator('img').getAttribute('src'))
      assert.equal(await route.getAttribute('aria-pressed'), 'true')
      assert.equal(await chapter.innerText(), '本章攻略')
      assert.equal(await entry.count(), Number(expected !== chapters[0]))
      assert.equal(await page.locator('.origin-row .walk-parent').count(), 0)
      assert.equal(await page.locator('[data-walk-target]').innerText(), target)
      const before = await current()
      await chapter.click()
      assert.equal(await chapter.getAttribute('aria-pressed'), 'true')
      assert.equal(await page.locator('.walk-current-heading h3').innerText(), expected.heading)
      assert.equal(await hero.locator('h1').innerText(), expected.title)
      if (n === expected.first && (await entry.count())) {
        await entry.click()
        assert.equal(await entry.getAttribute('aria-pressed'), 'true')
        assert.equal(await hero.locator('h1').innerText(), expected.title)
        assert.equal(await page.locator('.catalog .chapter-link.active span').innerText(), expected.title)
        assert.equal(await page.locator('.walk-scene').innerText(), chapters[0].title)
        await page.locator('.walk-nav button').last().click()
        if (n === followed) {
          assert.equal(await page.locator('.walk-parent').innerText(), '查看「幽灵」攻略')
          await page.reload({ waitUntil: 'commit' })
          await route.waitFor()
          assert.equal(await entry.getAttribute('aria-pressed'), 'true')
          if (viewport === desktop) {
            await page.getByRole('button', { name: 'English', exact: true }).click()
            await page.setViewportSize(compact)
            await page.evaluate(() => document.fonts.ready)
            const map = page.locator('.walk-current-heading .walk-locate')
            assert.equal(
              (await nav.boundingBox()).y,
              (await map.boundingBox()).y,
              '长章名旁的翻步与地图保持同行',
            )
            await page.setViewportSize(desktop)
            await page.getByRole('button', { name: '中文', exact: true }).click()
          }
          await page.locator('.walk-parent').click()
          assert.equal(await hero.locator('h1').innerText(), chapters[1].title)
          assert.equal(await chapter.getAttribute('aria-pressed'), 'true')
        }
      }
      await route.click()
      assert.equal(await current(), before)
      assert.equal(
        await page.locator('.walk-route-row[aria-current=step] .walk-stage-number').innerText(),
        String(n),
      )
      assert.equal(
        await page.locator('.walk-route-row:has(small) .walk-stage-number').innerText(),
        String(followed),
      )
    }
    assert.equal(images.size, chapters.length)
    await page.locator('[data-sidebar-return-following]:visible,[data-walk-resume]:visible').first().click()
    assert.equal(await current(), tracked)
    await checkTrackedDirectory(page, '第 8 步')
    assert.deepEqual(await snapshot(page), initial)
    await rows.nth(chapters[1].first - 1).click()
    if (stopFrom === 'chapter') await chapter.click()
    await page.locator('[data-stop-guide-tracking]').click()
    assert.equal(await route.count(), 0)
    assert.equal(await hero.locator('h1').innerText(), chapters[1].title, '结束追踪后保留正在读的章')
    assert.equal(await page.locator('.walk-current-heading h3').innerText(), chapters[1].heading)
    assert.equal(await page.locator('[data-return-source]').count(), 0)
    assert.equal(await page.locator('[data-walk-target],[data-sidebar-return-following]').count(), 0)
    assert.deepEqual(await snapshot(page), initial)
    await page.reload({ waitUntil: 'commit' })
    await chapter.waitFor()
    assert.equal(await hero.locator('h1').innerText(), chapters[1].title)
    assert.equal(
      await page.locator('[data-return-source],[data-guide-route],[data-walk-target]').count(),
      0,
    )
  } finally {
    await page.close()
  }
}

async function trackedOrigins() {
  const page = await open(desktop)
  try {
    await page.locator('[data-page=gallery]').click()
    const select = page.locator('[data-album-chapter]')
    await select.selectOption('wraith')
    await page.locator('[data-memory=wraith_5]').click()
    await page.locator('[data-follow-guide]').click()
    await page.locator('[data-walk-target]').waitFor()
    const hero = page.locator('.chapter-hero h1')
    const origins = page.locator('.origin-row button')
    assert.equal(await hero.innerText(), '英雄和公主')
    await checkTrackedDirectory(page, '第 1 步')
    assert.deepEqual(await origins.allInnerTexts(), ['梦魇', '幽灵'], '从第一步即可切换目标的来路')
    const saved = await snapshot(page)
    const other = page.locator('.origin-row button[aria-pressed=false]')
    const next = await other.innerText()
    await other.click()
    assert.equal(await page.locator('.origin-row button[aria-pressed=true]').innerText(), next)
    assert.equal(await hero.innerText(), '英雄和公主')
    assert.deepEqual(await snapshot(page), saved)
    for (const tab of ['记忆画廊', '成就']) {
      const notes = page.locator('.walk-chapter-notes')
      if (!(await notes.locator('.walk-note-links').isVisible())) await notes.locator('summary').click()
      await notes.getByRole('button', { name: tab, exact: true }).click()
      assert.equal(await select.inputValue(), START, '章节资料链接与横幅一致')
      await page.goBack()
      await hero.waitFor()
      assert.equal(await hero.innerText(), '英雄和公主')
    }
    assert.deepEqual(await snapshot(page), saved)
  } finally {
    await page.close()
  }
}

async function chapterSections() {
  const page = await open({ width: 1570, height: 834 })
  const heading = page.locator('.walk-current-heading h3')
  const counter = page.locator('.walk-counter')
  const sections = page.locator('.chapter-hero + .walk-guide-heading .walk-section-switch')
  const sectionPosition = () =>
    sections.evaluate((element) => {
      const box = element.getBoundingClientRect()
      const hero = document.querySelector('.chapter-hero').getBoundingClientRect()
      return [box.left - hero.left, box.top - hero.bottom, box.width, box.height]
    })
  const button = (name) => page.getByRole('button', { name, exact: true })
  const checkWidth = async () => {
    await page.evaluate(() => document.fonts.ready)
    const { x, width } = await page.locator('.walk-current').boundingBox()
    assert.equal(await page.locator('.walk-locate').count(), 1)
    return { x, width }
  }
  try {
    await page.locator('[data-guide-forest]').click()
    await page.locator(`[data-walk-option="${firstChoice}"]`).click()
    await page.locator(`[data-walk-option="${firstChoice}"]`).waitFor({ state: 'detached' })
    await page.locator('[data-walk-option]').first().waitFor()
    const original = await snapshot(page)
    const following = await heading.innerText()
    let sectionLayout
    for (const [key, title] of [
      ['adversary', '再见对手'],
      ['tower', '塔楼里的命令'],
      ['wraith', '走向镜子'],
    ]) {
      await chooseChapter(page, key)
      assert.equal(await heading.innerText(), title)
      assert.equal(await counter.count(), 0, '单步章节省去翻步和计数')
      assert.equal(await button('本章攻略').getAttribute('aria-pressed'), 'true')
      assert.ok(await sections.isVisible())
      const position = await sectionPosition()
      sectionLayout ??= position
      assert.deepEqual(position, sectionLayout, '切换章节时攻略范围相对章图的位置保持稳定')
      assert.ok(await page.locator('.walk-current-heading .walk-locate').isVisible())
      const companion = page.locator('.walk-guide-actions .walk-companion-entry')
      if (await companion.isVisible()) {
        const group = await sections.boundingBox()
        const action = await companion.boundingBox()
        assert.equal(group.y + group.height / 2, action.y + action.height / 2)
      }
    }
    assert.equal(await page.locator('.origin-row button[aria-pressed=true]').count(), 0)
    const shape = await checkWidth()
    await button('怎么进入').click()
    await page.locator('[data-choose-origin]').waitFor()
    assert.deepEqual(await sectionPosition(), sectionLayout)
    assert.equal(await page.locator('.walk-current').count(), 0)
    await button('本章攻略').click()
    assert.deepEqual(await sectionPosition(), sectionLayout)
    for (const [origin, title, count] of [
      ['梦魇', '空手下楼', 5],
      ['幽灵', '直接动手', 6],
    ]) {
      await page.locator('.origin-row').getByText(origin, { exact: true }).click()
      assert.match(await page.locator('[data-walk-here]').innerText(), /改为跟随「亡灵」/)
      assert.deepEqual(await sectionPosition(), sectionLayout, '选择来路后攻略范围保持原位')
      await button('怎么进入').click()
      assert.equal(await heading.innerText(), title)
      assert.equal(await counter.locator('[aria-hidden=true]').innerText(), `1 / ${count}`)
      assert.equal(await counter.locator('.walk-screen-reader').textContent(), `第 1 步，共 ${count} 步`)
      assert.equal(await page.locator('[data-walk-here],[data-start-menu]').count(), 0)
      assert.equal(
        await page.locator('.sidebar [aria-current=location]').getAttribute('data-chapter'),
        'wraith',
      )
      const next = page.locator('.walk-nav button').last()
      const previous = page.locator('.walk-nav button').first()
      for (let n = 0; n < count; n++) {
        assert.deepEqual(await checkWidth(), shape)
        if (n + 1 < count) await next.click()
      }
      assert.equal(await next.isDisabled(), true)
      for (let step = count - 1; step > 0; step--) await previous.click()
      assert.equal(await previous.isDisabled(), true)
      await button('逐步查看如何进入「亡灵」').click()
      const advance = page.locator('[data-entry-option]').first()
      await advance.click()
      await advance.waitFor()
      const option = await advance.getAttribute('data-entry-option')
      await page.locator('.walk-companion-entry').click()
      const companion = page.locator('.walk-companion[open]')
      assert.equal(
        await companion.locator('[data-entry-option]').first().getAttribute('data-entry-option'),
        option,
      )
      assert.equal(await companion.locator('[data-walk-option]').count(), 0)
      await companion.locator('.walk-return').click()
      await page.reload({ waitUntil: 'commit' })
      assert.equal(await advance.getAttribute('data-entry-option'), option)
      await button('查看整步选项').click()
      await button('逐步查看如何进入「亡灵」').click()
      assert.equal(await advance.getAttribute('data-entry-option'), option)
      const origins = page.locator('.origin-row')
      const other = origin === '梦魇' ? '幽灵' : '梦魇'
      await origins.getByText(other, { exact: true }).click()
      await origins.getByText(origin, { exact: true }).click()
      assert.equal(await advance.getAttribute('data-entry-option'), option)
      const arrived = button('查看本章攻略')
      const observations = new Map([
        ['nightmare_encounter:528', 'nightmare_encounter:1303'],
        ['basement_1_knife:1121', 'basement_1_knife:1203'],
        ['spectre_hostile:199', 'spectre_encounter:1747'],
      ])
      const selected = new Set()
      const observed = (menu) => page.locator('[data-walk-outcome="' + menu + '"]')
      while (!(await arrived.isVisible())) {
        const ref = await advance.getAttribute('data-entry-option')
        const step = await page.locator('.walk-current').getAttribute('data-step')
        const key = [step, ref].join('/')
        assert.ok(!selected.has(key), origin + ' 的进入步骤停在 ' + key)
        selected.add(key)
        await advance.click()
        if (observations.has(ref)) {
          const target = observations.get(ref)
          await observed(target).waitFor()
          if (ref === 'spectre_hostile:199') {
            await observed('spectre_hostile:126').click()
            await page.locator('[data-walk-blocked]').waitFor()
            assert.equal(await arrived.isVisible(), false)
            assert.deepEqual(await snapshot(page), original)
            await page.locator('[data-entry-undo]').click()
            assert.equal(await advance.getAttribute('data-entry-option'), ref)
            await advance.click()
          }
          await observed(target).click()
        }
        await advance.or(arrived).first().waitFor()
      }
      await arrived.click()
      assert.equal(await heading.innerText(), '走向镜子')
      assert.deepEqual(await checkWidth(), shape)
      assert.deepEqual(await snapshot(page), original)
    }
    await page.locator('[data-page="guide"]').click()
    await page.locator('[data-walk-option]').first().waitFor()
    assert.equal(await heading.innerText(), following)
    assert.deepEqual(await snapshot(page), original)
  } finally {
    await page.close()
  }
}

async function denMenus(armed) {
  const context = await browser.newContext(contextOptions(desktop))
  const page = await open(desktop, 'full', context)
  const reader = await open(desktop)
  const menu = 'beast_2:405'
  const option = (id) => page.locator('[data-walk-option="' + id + '"]')
  try {
    await chooseChapter(page, 'den')
    await page.locator('[data-walk-here]').click()
    await option('beast_2:189').click()
    await option('beast_2:281').waitFor()
    assert.equal(await page.locator('[data-walk-outcome]').count(), 0)
    await option('beast_2:281').click()
    if (armed) await option('beast_2:345').click()
    await option('beast_2:363').click()
    await option(menu).waitFor()
    const original = await snapshot(page)
    await page.getByRole('button', { name: '怎么进入', exact: true }).click()
    await page.getByRole('button', { name: '本章攻略', exact: true }).click()
    await option(menu).waitFor()
    assert.deepEqual(await snapshot(page), original)
    await page.reload({ waitUntil: 'commit' })
    await option(menu).waitFor()
    await page.locator('.languages').getByText('EN', { exact: true }).click()
    assert.match(await option(menu).innerText(), /mirror/i)
    await page.evaluate(() =>
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText: async (url) => {
            window.copied = url
          },
        },
      }),
    )
    await page.locator('.walk-share summary').click()
    await page.locator('.walk-share [data-share]').first().click()
    const url = new URL(await page.evaluate(() => window.copied))
    const location = new URLSearchParams(url.hash.slice(1))
    assert.equal(location.get('section'), 'chapter')
    assert.equal(location.get('step'), 'den-cabin-blade')
    assert.equal(location.get('menu'), menu)
    assert.equal(location.get('lang'), 'en')
    assert.deepEqual([...location.keys()].sort(), [
      'lang',
      'menu',
      'route',
      'section',
      'step',
      'via',
      'view',
    ])
    const clean = await snapshot(reader)
    await reader.goto(entry + url.hash, { waitUntil: 'commit' })
    const target = reader.locator('[data-shared-menu="' + menu + '"]')
    await target.waitFor()
    assert.match(await target.innerText(), /把镜子擦干净/)
    assert.doesNotMatch(await target.innerText(), /mirror/i)
    assert.deepEqual(await snapshot(reader), clean)
    await reader.locator('[data-walk-here]').click()
    await reader.locator('[data-walk-option="' + menu + '"]').waitFor()
    assert.deepEqual(await snapshot(page), original)
    if (new URL(entry).origin !== 'null') {
      const tab = observe(await context.newPage())
      try {
        const nextMenu = 'beast_2:496'
        await openShare(tab, {
          kind: 'route',
          id: 'den',
          origin: 'beast',
          stepId: 'den-descend',
          section: 'chapter',
          menu: nextMenu,
        })
        await tab.locator(`[data-shared-menu="${nextMenu}"]`).waitFor()
        assert.equal(await tab.locator('[data-walk-option]').count(), 0)
        assert.deepEqual(await snapshot(tab), original)
        assert.deepEqual(await snapshot(page), original)
        await tab.locator('[data-walk-here]').click()
        await tab.locator(`[data-walk-option="${nextMenu}"]`).waitFor()
        const resumed = await snapshot(tab)
        assert.equal(resumed.walks.length, original.walks.length + 1)
        assert.deepEqual(
          resumed.walks.filter((row) => original.walks.some((saved) => saved.key === row.key)),
          original.walks,
        )
        assert.deepEqual(resumed.progress, original.progress)
        assert.deepEqual(resumed.run, original.run)
        assert.deepEqual(await snapshot(page), resumed)
        await option(menu).waitFor()
      } finally {
        await tab.close()
      }
    }

    await page.goto(entry + url.hash, { waitUntil: 'commit' })
    const originalMenu = page.locator('[data-shared-menu="' + menu + '"]')
    await originalMenu.waitFor()
    assert.match(await originalMenu.innerText(), /mirror/i)
    assert.doesNotMatch(await originalMenu.innerText(), /镜子/)
    await page.locator('[data-walk-here]').click()
    await option(menu).waitFor()
    assert.deepEqual(
      (await snapshot(page)).walks.filter((row) => original.walks.some((saved) => saved.key === row.key)),
      original.walks,
    )
    await option(menu).click()
    await option('beast_2:496').click()
    await option('beast_2:540').waitFor()
    await page.locator('[data-walk-undo]').click()
    await option('beast_2:496').waitFor()
    return url.hash
  } finally {
    await reader.close()
    await context.close()
  }
}

async function shareMenuFallback() {
  const page = await open(desktop)
  try {
    for (const menu of ['beast_2:540', 'event:missing']) {
      await openShare(page, {
        kind: 'route',
        id: 'den',
        origin: 'beast',
        stepId: 'den-cabin-blade',
        section: 'chapter',
        menu,
      })
      const step = page.locator('.walk-current[data-step="den-cabin-blade"][data-preview="true"]')
      await step.waitFor()
      await step.getByRole('status').filter({ hasText: '分享链接中的菜单已失效' }).waitFor()
      await step.getByRole('button', { name: '从这一步跟随' }).click()
      await page.locator('.walk-current[data-step="den-cabin-blade"][data-preview="false"]').waitFor()
      for (const choice of ['beast_2:345', 'beast_2:363'])
        await page.locator(`[data-walk-option="${choice}"]`).waitFor()
      if (menu === 'beast_2:540') {
        await page.locator('[data-walk-option="beast_2:345"]').click()
        await page.locator('[data-walk-option="beast_2:345"]').waitFor({ state: 'detached' })
      }
    }
  } finally {
    await page.close()
  }
}

async function followConflict(action) {
  const page = await open(desktop)
  const memory = { kind: 'memory', id: 'happy_5' }
  const award = { kind: 'achievement', id: 'ACH_HAPPY_GAMES' }
  const keep = '继续此目标的记录'
  const use = '接续刚才的走法'
  const dialog = page.locator('dialog.follow-conflict[open]')
  const prepare = page.locator('[data-shared-follow]')
  try {
    await openShare(page, { ...memory, stepId: 'damsel-free-first-princess' })
    await page.locator('[data-walk-here]').click()
    await page.locator('[data-walk-option="basement_1_empty:605"]').waitFor()
    await openShare(page, award)
    await prepare.click()
    await page.locator('[data-walk-option="script:2139"]').click()
    await page.locator('[data-walk-option="basement_1_empty:64"]').waitFor()
    await openShare(page, memory)
    await prepare.click()
    const preview = page.locator('.walk-preview')
    await preview.getByRole('button', { name: keep, exact: true }).waitFor()
    const before = await snapshot(page)

    if (action === 'read-chapter') {
      await chooseChapter(page, 'adversary')
      await page.locator('[data-following-elsewhere]').waitFor()
      assert.match(await page.locator('[data-following-elsewhere]').innerText(), /仍在跟随/)
      assert.deepEqual(await snapshot(page), before)
    } else if (action === 'open-gallery') {
      await page.locator('[data-page="gallery"]').click()
      await page.locator('.album-page').waitFor()
    }

    await page.locator('[data-page="map"]').click()
    await page.locator('[data-page="map"][aria-current="page"]').waitFor()
    if (action === 'read-chapter' || action === 'open-gallery') {
      assert.equal(await dialog.count(), 0, '离开跟随交互后清除该次冲突')
      assert.deepEqual(await snapshot(page), before)
    } else {
      const keepTarget = action === 'keep-target'
      await dialog.getByRole('button', { name: keepTarget ? keep : use, exact: true }).click()
      await dialog.waitFor({ state: 'detached' })
      const option = keepTarget ? 'basement_1_empty:605' : 'basement_1_empty:64'
      await page.locator(`.inspector [data-walk-action="${option}"]`).waitFor()
      const after = await snapshot(page)
      if (keepTarget) assert.deepEqual(after, before)
      else assert.equal(after.walks.length, before.walks.length + 1)
    }
  } finally {
    await page.close()
  }
}

async function companionResults() {
  const page = await open(desktop, 'collect')
  const stepId = 'adversary-armed-conversation'
  try {
    await openShare(page, { kind: 'memory', id: 'needle_18', stepId })
    await page.locator('[data-walk-here]').click()
    await page.locator(`.walk-current[data-step="${stepId}"][data-preview="false"]`).waitFor()
    await page.locator('.walk-companion-entry').click()
    const nextWindow = page.waitForEvent('popup')
    await page.locator('.walk-companion-foot button').click()
    const popup = observe(await nextWindow)
    try {
      const pinned = popup.locator(`.walk-current[data-step="${stepId}"]`)
      const results = pinned.locator('.walk-reveal-results')
      await results.click()
      assert.equal(await results.getAttribute('aria-pressed'), 'true')
      const before = await snapshot(page)
      await page.locator('[data-guide-chapter]').click()
      assert.equal(await page.locator('[data-guide-route]').innerText(), '记忆路线')
      assert.match(await page.locator('[data-walk-target]').innerText(), /针眼/)
      assert.equal(await page.locator('.chapter-hero h1').innerText(), '英雄和公主')
      await page.locator('[data-guide-route]').click()
      const next = page.locator('.book-guide .walk-nav button').last()
      await next.click()
      await next.click()
      await page.locator('[data-guide-chapter]').click()
      assert.equal(await page.locator('.chapter-hero h1').innerText(), '对手')
      await page.getByRole('button', { name: '改为跟随「对手」', exact: true }).waitFor()
      assert.deepEqual(await snapshot(page), before)
      await page.locator('[data-page="gallery"]').click()
      await page.locator('.album-page').waitFor()
      await pinned.waitFor()
      assert.equal(await results.getAttribute('aria-pressed'), 'true')
    } finally {
      await popup.close()
    }
  } finally {
    await page.close()
  }
}

try {
  await trackedChapters(desktop, 'route')
  await trackedChapters(compact, 'chapter')
  await trackedOrigins()
  console.log('跨章跟随、查阅、返回预览与实际进度验收通过。')
  await mobileChoicePosition()
  await branchPreviewPosition()
  await shareMenuFallback()
  assert.equal(await denMenus(true), await denMenus(false))
  console.log('巢穴的菜单分享、失效回退、同源预览、独立接续和撤销验收通过。')
  for (const action of ['read-chapter', 'open-gallery', 'keep-target', 'use-source'])
    await followConflict(action)
  await companionResults()
  console.log('不同章节的跟随冲突与伴随窗口结果展开验收通过。')
  await chapterSections()
  await desktopStart()
  await mobileStart()
  assert.deepEqual(errors, [])
  console.log('攻略起点、四个入口、目录焦点、历史、刷新以及跟随与查阅验收通过。')
} finally {
  await browser.close()
}
