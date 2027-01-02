import assert from 'node:assert/strict'
import { access, mkdir, readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright-core'
import { positionIndex } from '../src/domain/map-positions.ts'
import { record, startRun } from '../src/domain/planner.ts'
import { chooseChapter, seedProgress, trackBrowserPageErrors } from './browser-actions.mjs'
import { checkBrowserActions } from './browser-actions-checks.mjs'
import { pointOperations } from '../src/domain/walk-map.ts'

const WAIT_MS = 15000
const NARROW_VIEWPORT = { width: 320, height: 700 }
const PHONE_VIEWPORT = { width: 390, height: 844 }
const WIDE_VIEWPORT = { width: 1720, height: 900 }
const DESKTOP_VIEWPORT = { width: 1260, height: 900 }
const CHAPTER_TITLE_LIMIT = 88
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
const { newContext, newPage, errors } = trackBrowserPageErrors(browser)
const context = await newContext({
  viewport: DESKTOP_VIEWPORT,
  reducedMotion: 'reduce',
})
context.setDefaultTimeout(WAIT_MS)

const button = (page, name) => page.getByRole('button', { name, exact: true })
const resumeButton = (page) =>
  page.locator('[data-walk-resume]:visible,[data-sidebar-return-following]:visible')
const card = (page, id) =>
  page.locator('.walk-action-card').and(page.locator('[data-walk-option="' + id + '"]'))
const narrative = (page, step) => page.locator('.walk-current[data-step="' + step + '"]')
const directLink = (kind, id, step = '', lang = 'zh') =>
  new URL('#' + new URLSearchParams({ [kind]: id, ...(step && { step }), view: 'guide', lang }), address)
    .href
const route = (chapter, step, lang) => directLink('route', chapter, step, lang)
const achievement = (id) => directLink('achievement', id)
const memory = (id) => directLink('memory', id)
const chapter = 'zch1'
const start = 'zch1-forest-path'
const table = 'zch1-cabin-blade'
const basement = 'zch1-basement-encounter'
const cabinChoice = 'script:1625'
const leaveChoice = 'script:1628'
const bladeChoice = 'script:2125'
const descend = 'script:2139'
const armedStairs = 'basement_1_knife:55'
const emptyStairs = 'basement_1_empty:64'

async function loadGuide(page, destination, { browsing = false } = {}) {
  await page.goto(destination, { waitUntil: 'commit' })
  await page.locator('[data-welcome],.shell').first().waitFor()
  if (await page.locator('[data-welcome]').count())
    await page.locator('[data-welcome] [data-reading-mode=full]').click()
  const follow = page.locator(browsing ? '[data-shared-read]' : '[data-shared-follow]')
  const step = new URLSearchParams(new URL(destination).hash.slice(1)).has('step')
  if (!step) await follow.click()
  await page.locator('.walk-current').waitFor()
  await page.locator('.walk-loading').waitFor({ state: 'hidden' })
  if (!browsing && !step) {
    assert.equal(
      await page.locator('[data-walk-here]:visible').count(),
      0,
      '明确跟随分享路线后，无需再点一次继续',
    )
    assert.equal(await resumeButton(page).count(), 0)
  }
}

async function expectHere(page, step, count, lang = 'zh') {
  await narrative(page, step).waitFor()
  const label = (lang === 'zh' ? '已完成 ' : '') + count + (lang === 'zh' ? ' 步' : ' steps completed')
  await page.locator('.walk-tally small').getByText(label, { exact: true }).waitFor()
}

async function noHorizontalOverflow(page, selector) {
  const overflow = await page
    .locator(selector)
    .evaluateAll((nodes) =>
      nodes.filter((node) => node.scrollWidth > node.clientWidth + 1).map((node) => node.className),
    )
  assert.deepEqual(overflow, [])
}

async function press(page, id) {
  await card(page, id).click()
  await page.locator('.walk-loading').waitFor({ state: 'hidden' })
}

async function chapterTitleLayout(page, title) {
  const heading = page.locator('.chapter-hero h1')
  await heading.getByText(title, { exact: true }).waitFor()
  const layout = await heading.evaluate(async (element) => {
    await document.fonts.ready
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    const hero = element.closest('.chapter-hero')
    const frame = hero.getBoundingClientRect()
    const label = hero.querySelector('.kicker').getBoundingClientRect()
    const text = document.createRange()
    text.selectNodeContents(element.firstChild)
    const title = text.getBoundingClientRect()
    return {
      size: parseFloat(getComputedStyle(element).fontSize),
      height: frame.height,
      lines: text.getClientRects().length,
      centered: Math.abs(title.left + title.right - label.left - label.right) <= 2,
      contained: title.left >= frame.left && title.right <= frame.right && title.bottom <= frame.bottom,
    }
  })
  assert.ok(layout.centered, title + ' 与章节信息共用中心线')
  assert.ok(layout.contained, title + ' 完整显示在横幅内')
  return layout
}

async function checkChapterFocus(page, point) {
  const layout = await page.locator('.chapter-hero .hero-drawing').evaluate(async (image, point) => {
    await image.decode()
    const frame = image.getBoundingClientRect()
    const text = document.createRange()
    text.selectNodeContents(image.closest('.chapter-hero').querySelector('h1').firstChild)
    const title = text.getBoundingClientRect()
    const [left, top] = getComputedStyle(image)
      .objectPosition.split(' ')
      .map((value) => parseFloat(value) / 100)
    const scale = Math.max(frame.width / image.naturalWidth, frame.height / image.naturalHeight)
    const width = image.naturalWidth * scale
    const height = image.naturalHeight * scale
    const x = frame.left + (frame.width - width) * left + width * point.x
    const y = frame.top + (frame.height - height) * top + height * point.y
    return {
      visible: x > frame.left && x < frame.right && y > frame.top && y < frame.bottom,
      besideTitle: x > title.right,
    }
  }, point)
  assert.ok(layout.visible, point.name + '在横幅内')
  assert.ok(layout.besideTitle, point.name + '与章名错开')
}

async function verifyChapterTitles() {
  const page = await newPage({ viewport: WIDE_VIEWPORT, reducedMotion: 'reduce' })
  const towerCrown = { name: '塔楼的王冠', x: 0.5, y: 0.06 }
  const happyEye = { name: '楼梯边公主的左侧眼睛', x: 0.25, y: 0.25 }
  const strangerFace = { name: '陌生人正中的脸', x: 0.49, y: 0.62 }
  const dragonEye = { name: '公主与龙的左侧眼睛', x: 0.43, y: 0.2 }
  const beastLight = { name: '野兽地下室的光束', x: 0.5, y: 0.49 }
  page.setDefaultTimeout(WAIT_MS)
  await loadGuide(page, route('tower'), { browsing: true })
  const tower = await chapterTitleLayout(page, '塔楼')
  await checkChapterFocus(page, towerCrown)
  assert.equal(tower.size, CHAPTER_TITLE_LIMIT, '宽屏短标题用足横幅空间')
  await loadGuide(page, route('happy'), { browsing: true })
  const longTitle = '从此过上幸福的生活'
  const wide = await chapterTitleLayout(page, longTitle)
  await checkChapterFocus(page, happyEye)
  assert.ok(wide.size < tower.size, '长标题按字宽收小字号')
  assert.equal(wide.height, tower.height, '长标题维持横幅高度')
  await page.setViewportSize(DESKTOP_VIEWPORT)
  const withSidebar = await chapterTitleLayout(page, longTitle)
  await checkChapterFocus(page, happyEye)
  await page.locator('.panel-toggle').click()
  const expanded = await chapterTitleLayout(page, longTitle)
  assert.ok(expanded.size > withSidebar.size, '收起侧栏时按新增空间放大标题')
  await page.setViewportSize(NARROW_VIEWPORT)
  const narrow = await chapterTitleLayout(page, longTitle)
  await checkChapterFocus(page, happyEye)
  assert.ok(narrow.size < wide.size, '手机长标题随横幅收窄')
  await page.setViewportSize(WIDE_VIEWPORT)
  await button(page, 'English').click()
  const english = await chapterTitleLayout(page, 'Happily Ever After')
  await checkChapterFocus(page, happyEye)
  assert.ok(english.size > wide.size, '切换语言后按英文标题的实际宽度排版')
  await page.setViewportSize(PHONE_VIEWPORT)
  await loadGuide(page, route('stranger', '', 'en'), { browsing: true })
  await chapterTitleLayout(page, 'The Stranger')
  await checkChapterFocus(page, strangerFace)
  await page.setViewportSize(WIDE_VIEWPORT)
  await loadGuide(page, route('dragon', '', 'en'), { browsing: true })
  const dragon = 'The Princess and the Dragon'
  const desktop = await chapterTitleLayout(page, dragon)
  assert.ok(desktop.size < english.size, '较长的英文标题使用较小字号')
  await page.setViewportSize(PHONE_VIEWPORT)
  const phone = await chapterTitleLayout(page, dragon)
  await checkChapterFocus(page, dragonEye)
  assert.ok(phone.size < desktop.size, '手机英文标题适配可用空间')
  await page.setViewportSize(NARROW_VIEWPORT)
  await page.locator('.reveal > button').click()
  await page.locator('[data-settings]').click()
  await page.locator('[data-option=clearType]').check()
  await page.keyboard.press('Escape')
  const plain = await chapterTitleLayout(page, dragon)
  await checkChapterFocus(page, dragonEye)
  assert.ok(plain.lines <= 2, '窄屏清晰字体下，英文长章名最多占两行')
  await loadGuide(page, route('beast', '', 'en'), { browsing: true })
  await chapterTitleLayout(page, 'The Beast')
  await checkChapterFocus(page, beastLight)
  await page.close()
  console.log('✓ 中英文章节标题按字宽、侧栏和手机视宽调整字号与对齐')
}

async function verifyShortFollow() {
  for (const lang of ['zh', 'en']) {
    const page = await newPage({ viewport: PHONE_VIEWPORT, reducedMotion: 'reduce' })
    page.setDefaultTimeout(WAIT_MS)
    await page.goto(address, { waitUntil: 'commit' })
    if (lang === 'en') await button(page, 'English').click()
    await page.locator('[data-welcome] [data-reading-mode=full]').click()
    await page.locator('[data-page=achievements]').first().click()
    await chooseChapter(page, chapter)
    const award = page.locator('[data-award=ACH_GOOD]')
    const detail = page.locator('dialog')
    await award.click()
    if (await detail.locator('[data-reveal-answer]').isVisible())
      await detail.locator('[data-reveal-answer]').click()
    await detail.locator('[data-follow-guide]').click()
    const action = card(page, 'continue')
    await action.waitFor()
    await page.locator('.paper-scroll').evaluate((reader) => {
      reader.scrollTop = 0
    })
    const box = await action.boundingBox()
    assert.ok(box.y >= 0 && box.y + box.height <= PHONE_VIEWPORT.height, JSON.stringify({ lang, box }))
    assert.equal(await action.innerText(), lang === 'zh' ? '核对是否达成' : 'Review result')
    assert.equal(await page.locator('.chapter-hero .hero-copy p,.walk-nav,.walk-toggle').count(), 0)
    assert.equal(await page.locator('.walk-current [data-walk-record]').count(), 0)
    await page.locator('[data-walk-target]').click()
    await detail.locator('[data-mark=ACH_GOOD][aria-checked=false]').waitFor()
    await page.keyboard.press('Escape')
    const related = page.locator('[data-walk-event=zch1_18] .walk-event-open')
    await related.waitFor()
    assert.equal(await related.locator('small').count(), 0, '同一事件的解法只在当前步骤显示一次')
    await related.click()
    await detail.locator('[data-mark=zch1_18]').waitFor()
    await page.keyboard.press('Escape')
    await action.waitFor()
    await action.click()
    const confirm = page.locator('[data-walk-record]')
    await confirm.waitFor()
    await page.locator('[data-walk-check-later]').click()
    await page.locator('[data-return-source]').click()
    await award.click()
    assert.equal(await detail.locator('[data-mark=ACH_GOOD]').getAttribute('aria-checked'), 'false')
    if (await detail.locator('[data-reveal-answer]').isVisible())
      await detail.locator('[data-reveal-answer]').click()
    await detail.locator('[data-follow-guide]').click()
    await confirm.waitFor()
    await page.setViewportSize(NARROW_VIEWPORT)
    const root = page.locator('html')
    await root.evaluate((element) => element.setAttribute('data-text-size', 'largest'))
    await noHorizontalOverflow(page, '.walk-current,.walk-follow-source,.walk-toolbar')
    await confirm.scrollIntoViewIfNeeded()
    const narrowBox = await confirm.boundingBox()
    assert.ok(
      narrowBox.y >= 0 && narrowBox.y + narrowBox.height <= NARROW_VIEWPORT.height,
      JSON.stringify({ lang, narrowBox }),
    )
    await root.evaluate((element) => element.removeAttribute('data-text-size'))
    await page.setViewportSize(PHONE_VIEWPORT)
    await page.locator('[data-stop-guide-tracking]').click()
    await page.locator('[data-stop-guide-tracking]').waitFor({ state: 'hidden' })
    await page.locator('[data-page=achievements]').first().click()
    await chooseChapter(page, chapter)
    await award.click()
    if (await detail.locator('[data-reveal-answer]').isVisible())
      await detail.locator('[data-reveal-answer]').click()
    await detail.locator('[data-follow-guide]').click()
    await confirm.click()
    await page.locator('[data-return-source]').click()
    await award.click()
    assert.equal(await detail.locator('[data-mark=ACH_GOOD]').getAttribute('aria-checked'), 'true')
    console.log('✓', lang, '好结局首屏按钮', box.y, box.y + box.height, '返回来源并继续核对')
    await page.close()
  }
}

async function followGameMenus() {
  const reader = await newPage({ viewport: NARROW_VIEWPORT, reducedMotion: 'reduce' })
  reader.setDefaultTimeout(WAIT_MS)
  await loadGuide(reader, route(chapter))
  const panel = reader.locator('[data-route-choices]')
  const option = (ref) => panel.locator('[data-script-choice="' + ref + '"]')
  const confirm = async (choice) => {
    await option(choice).click()
    await panel.locator('[data-script-confirm]').click()
    await panel.locator('[data-script-confirm]').waitFor({ state: 'hidden' })
  }
  const crossing = 'script:2074'
  await panel.locator('summary').first().click()
  const cabin = option(cabinChoice)
  await cabin.waitFor()
  await reader.evaluate(() => document.fonts.ready)
  const dimensions = () => cabin.evaluate((node) => [node.offsetWidth, node.offsetHeight])
  const initial = await dimensions()
  assert.equal(await cabin.getAttribute('aria-pressed'), 'false')
  await cabin.press('Space')
  await panel.locator('[data-script-preview]').waitFor()
  assert.equal(await cabin.getAttribute('aria-pressed'), 'true')
  assert.equal(await panel.locator('[data-script-choice][aria-pressed=true]').count(), 1)
  assert.deepEqual(await dimensions(), initial, '选中游戏原文时保留选项尺寸')
  const other = option(leaveChoice)
  const markerColor = (choice) =>
    choice.evaluate((node) => getComputedStyle(node, '::after').backgroundColor)
  await other.hover()
  assert.notEqual(
    await markerColor(cabin),
    await markerColor(other),
    '鼠标移到相邻选项时只有当前选择为实心',
  )
  await reader.emulateMedia({ forcedColors: 'active' })
  assert.ok(await cabin.evaluate((node) => node.matches(':focus-visible')), '强制颜色下保留键盘焦点')
  assert.notEqual(await markerColor(cabin), await markerColor(other), '强制颜色下保留选中标记')
  await reader.emulateMedia({ forcedColors: 'none' })
  await panel.locator('[data-script-preview]').click()
  await option(crossing).waitFor()
  await option(crossing).click()
  assert.equal(await panel.locator('[data-script-confirm]').count(), 0)
  await panel.locator('[data-script-back]').click()
  await confirm(cabinChoice)
  await confirm(crossing)
  await confirm(bladeChoice)
  await option(descend).waitFor()
  assert.equal(await option(bladeChoice).count(), 0)
  await noHorizontalOverflow(reader, '.route-choices,.route-choices-list,.route-result')
  await reader.reload()
  await panel.locator('summary').first().click()
  await option(descend).waitFor()
  assert.equal(await option(bladeChoice).count(), 0)
  await panel.locator('[data-script-undo]').click()
  await option(bladeChoice).waitFor()
  await confirm(descend)
  await option(emptyStairs).waitFor()
  assert.equal(await option(armedStairs).count(), 0)
  await expectHere(reader, start, 0)
  await panel.locator('[data-script-map]').click()
  const inspector = reader.locator('.inspector [data-route-choices]')
  await inspector.locator('summary').first().click()
  const resume = inspector.locator('[data-script-resume]')
  if (await resume.isVisible()) await resume.click()
  await inspector.locator('[data-script-choice="' + emptyStairs + '"]').waitFor()
  await noHorizontalOverflow(reader, '.inspector .route-choices,.inspector .route-choices-list')
  await reader.close()
  console.log('✓ 游戏菜单逐项确认，预览只读，刷新、撤回改选与地图接续共用记录')
}

async function followFinalMirror() {
  const reader = await newPage({ reducedMotion: 'reduce' })
  reader.setDefaultTimeout(WAIT_MS)
  const mirror = 'mirror:395'
  await loadGuide(reader, route('zfinale', 'zfinale-speak-at-final-mirror'))
  await reader.locator('[data-walk-here]').click()
  await card(reader, mirror).waitFor()
  const panel = reader.locator('[data-route-choices]')
  await panel.locator('summary').first().click()
  await panel.locator('[data-script-choice="' + mirror + '"]').click()
  await panel.locator('[data-script-result]').first().waitFor()
  assert.ok((await panel.locator('[data-script-result]').count()) > 1)
  assert.equal(await panel.locator('[data-script-choice="' + cabinChoice + '"]').count(), 0)
  await reader.close()
  console.log('✓ 从最后一面镜子接续当前菜单并展开各项结果')
}

async function capture(page, file) {
  if (!process.argv.includes('--evidence')) return
  const directory = resolve('artifacts', '分步攻略验收', '跟随')
  await mkdir(directory, { recursive: true })
  await page.screenshot({ path: join(directory, file + '.png'), animations: 'disabled' })
}
async function verifyDirectGuide() {
  const refusal = 'basement_1_knife:1121'
  const response = 'basement_1_knife:1283'
  const step = 'spectre-refuse-cabin-reward'
  for (const [lang, viewport] of [
    ['zh', WIDE_VIEWPORT],
    ['en', PHONE_VIEWPORT],
  ]) {
    const page = await newPage({ viewport, reducedMotion: 'reduce' })
    page.setDefaultTimeout(WAIT_MS)
    await loadGuide(page, directLink('memory', 'dragon_8', '', lang))
    for (const ref of [
      bladeChoice,
      descend,
      'basement_1_knife:55',
      'basement_1_knife:159',
      'basement_1_knife:370',
      'basement_1_knife:845',
      'basement_1_knife:1029',
    ])
      await press(page, ref)
    await expectHere(page, step, 2, lang)
    const current = narrative(page, step)
    await card(page, refusal).waitFor()
    assert.equal(await card(page, refusal).locator(':scope > .icon').count(), 1)
    assert.equal(await current.locator('.walk-observation,.walk-choice-heading').count(), 0)
    const hint = current.locator('.walk-help')
    assert.equal(await hint.count(), 1)
    assert.equal(await hint.evaluate((node) => node.open), false)
    await hint.locator('summary').click()
    assert.deepEqual(await hint.locator('ol li').allInnerTexts(), [
      lang === 'zh' ? '哦，好吧。' : 'Oh. Okay.',
    ])
    await hint.locator('summary').click()
    await expectHere(page, step, 2, lang)
    const others = current.locator('.walk-alternatives:not(.walk-help)')
    await others.locator('summary').click()
    await others.locator('li').first().waitFor()
    assert.equal(await others.locator('li').count(), 1)
    await others.locator('li button').first().click()
    await others.locator('[role=status]').last().waitFor()
    await others.locator('summary').click()
    await card(page, refusal).focus()
    await capture(page, '拒绝留在小屋-' + lang)
    await page.keyboard.press('Enter')
    await card(page, response).waitFor()
    await expectHere(page, step, 2, lang)
    assert.equal(await current.locator('.walk-observation,.walk-choice-heading').count(), 0)
    assert.equal(await others.count(), 0)
    assert.equal(await hint.locator('ol').count(), 0)
    assert.equal(
      await card(page, response).evaluate((node) => node === node.ownerDocument.activeElement),
      true,
      '焦点跟到同一步的下一句',
    )
    await noHorizontalOverflow(page, '.walk-action-card,.walk-current')
    await page.reload()
    await card(page, response).waitFor()
    await page.locator('[data-walk-undo]').click()
    await card(page, refusal).waitFor()
    await press(page, refusal)
    await press(page, response)
    await expectHere(page, 'spectre-cabin-arrival', 3, lang)
    assert.equal(await page.locator('[data-mark="dragon_8"]:checked').count(), 0)
    await page.close()
  }
  const arms = await newPage({ viewport: WIDE_VIEWPORT, reducedMotion: 'reduce' })
  arms.setDefaultTimeout(WAIT_MS)
  const cut = 'cage:1023'
  await loadGuide(arms, directLink('achievement', 'ACH_CAGE_RIDDLE', 'goal-ACH_CAGE_RIDDLE'))
  await arms.locator('[data-walk-here]').click()
  await press(arms, 'cage:709')
  await press(arms, 'cage:802')
  await card(arms, cut).waitFor()
  const help = arms.locator('.walk-help')
  assert.equal(await help.evaluate((node) => node.open), false)
  await help.locator('summary').click()
  assert.match(await help.innerText(), /试着用利刃挣脱束缚/)
  await capture(arms, '牢笼-切割帮助')
  await help.locator('summary').click()
  await help.locator('summary').click()
  await press(arms, cut)
  await card(arms, 'cage:1136').waitFor()
  assert.equal(await help.evaluate((node) => node.open), false)
  await arms.locator('[data-walk-undo]').click()
  await card(arms, cut).waitFor()
  await arms.close()
  console.log('✓ 公主与龙 2-3 中英文原句直接跟随，键盘、刷新、撤销和牢笼帮助一致')
}

async function observeDeparture() {
  const reader = await newPage({ viewport: NARROW_VIEWPORT, reducedMotion: 'reduce' })
  reader.setDefaultTimeout(WAIT_MS)
  const turnBack = 'script:1840'
  const continuePath = 'script:1862'
  await loadGuide(reader, route('stranger', 'stranger-walk-away'))
  await reader.locator('[data-walk-here]').click()
  await press(reader, leaveChoice)
  await press(reader, 'script:1745')
  await press(reader, turnBack)
  await card(reader, continuePath).waitFor()
  assert.equal(await reader.locator('.walk-observation').count(), 0)
  await noHorizontalOverflow(reader, '.walk-action-card,.walk-current')
  await reader.reload()
  await card(reader, continuePath).waitFor()
  await reader.locator('[data-walk-undo]').click()
  await card(reader, turnBack).waitFor()
  await press(reader, turnBack)
  await card(reader, continuePath).waitFor()
  const panel = reader.locator('[data-route-choices]')
  await panel.locator('summary').first().click()
  const onward = panel.locator('[data-script-choice="' + continuePath + '"]')
  await onward.click()
  await panel.locator('[data-script-result="script:1928"]').waitFor()
  assert.equal(await panel.locator('[data-script-result]').count(), 1)
  assert.equal(await panel.locator('[data-script-confirm]').count(), 0)
  await press(reader, continuePath)
  await card(reader, 'script:1970').waitFor()
  await onward.waitFor({ state: 'detached' })
  await reader.close()
  console.log('✓ 陌生人直接接续下一句，刷新和撤销保留真实的选择顺序')
}

async function scriptRecovery() {
  const tabs = await newContext({ reducedMotion: 'reduce' })
  tabs.setDefaultTimeout(WAIT_MS)
  try {
    const writer = await tabs.newPage()
    const viewer = await tabs.newPage()
    const panel = (page) => page.locator('[data-route-choices]')
    const option = (page, choice) => panel(page).locator('[data-script-choice="' + choice + '"]')
    const controls = (page, name) => panel(page).locator('[data-script-' + name + ']')
    const openMenus = async (page) => {
      await loadGuide(page, route(chapter))
      await panel(page).locator('summary').first().click()
    }
    const confirm = async (page, choice) => {
      await option(page, choice).click()
      await controls(page, 'confirm').click()
      await controls(page, 'confirm').waitFor({ state: 'hidden' })
    }
    const crossing = 'script:2074'
    await openMenus(writer)
    await confirm(writer, cabinChoice)
    await option(writer, crossing).waitFor()
    await openMenus(viewer)
    await controls(viewer, 'new').click()
    await option(viewer, cabinChoice).click()
    await controls(viewer, 'preview').click()
    await option(viewer, crossing).waitFor()

    await confirm(writer, crossing)
    await controls(viewer, 'review').waitFor()
    await option(viewer, crossing).waitFor()
    await controls(viewer, 'back').click()
    await option(viewer, cabinChoice).click()
    assert.equal(await controls(viewer, 'confirm').isDisabled(), true)
    assert.match(await controls(viewer, 'problem').innerText(), /走法有更新/)
    await controls(viewer, 'review').click()
    await option(viewer, cabinChoice).click()
    assert.equal(await controls(viewer, 'confirm').isEnabled(), true)
    assert.match(await controls(viewer, 'confirm').innerText(), /重新开始跟随/)

    await controls(viewer, 'resume').click()
    await option(viewer, descend).click()
    await controls(viewer, 'preview').click()
    await option(viewer, emptyStairs).waitFor()
    await confirm(writer, bladeChoice)
    await controls(viewer, 'back').waitFor({ state: 'hidden' })
    await option(viewer, descend).waitFor()
    assert.match(await controls(viewer, 'problem').innerText(), /走法有更新/)

    await press(viewer, cabinChoice)
    await card(viewer, bladeChoice).waitFor()
    await panel(viewer).locator('details:has([data-script-menu]) > summary').click()
    await panel(viewer).locator('[data-script-menu="script:2071"]').click()
    await option(viewer, crossing).click()
    await panel(viewer).locator('[data-script-result="script:2122"] [data-script-preview]').first().click()
    await confirm(writer, descend)
    await controls(viewer, 'review').waitFor()
    await option(viewer, bladeChoice).waitFor()
    await press(viewer, bladeChoice)
    await controls(viewer, 'back').waitFor({ state: 'hidden' })
    await option(viewer, descend).waitFor()
    assert.equal(await option(viewer, bladeChoice).count(), 0)
    await option(writer, armedStairs).click()

    await writer.evaluate(() => {
      const put = IDBObjectStore.prototype.put
      IDBObjectStore.prototype.put = function (...args) {
        const request = put.apply(this, args)
        if (this.name === 'walk') {
          IDBObjectStore.prototype.put = put
          request.addEventListener('success', () => this.transaction.abort(), { once: true })
        }
        return request
      }
    })
    await controls(writer, 'confirm').click()
    await controls(writer, 'problem').waitFor()
    assert.match(await controls(writer, 'problem').innerText(), /未能保存/)
    await option(writer, armedStairs).waitFor()
    await controls(writer, 'confirm').click()
    await controls(writer, 'problem').waitFor({ state: 'hidden' })
    await option(writer, armedStairs).waitFor({ state: 'hidden' })
    assert.equal(await controls(writer, 'undo').count(), 1)
  } finally {
    await tabs.close()
  }
  console.log('✓ 两个标签同时跟随时保留独立预览，阻止覆盖更新后的手记，保存失败可原地重试')
}

async function confirmSharedMapChoices() {
  for (const [id, option, direct] of [
    ['spectre_15', 'spectre_encounter:1008', true],
    ['happy_5', 'happily_ever_after:1038', false],
  ]) {
    const page = await newPage({ viewport: DESKTOP_VIEWPORT, reducedMotion: 'reduce' })
    page.setDefaultTimeout(WAIT_MS)
    try {
      await loadGuide(page, directLink('memory', id, 'goal-' + id))
      await page.locator('[data-walk-here]').click()
      await card(page, option).waitFor()
      await page.locator('.walk-locate').click()
      const choice = page.locator('.inspector [data-walk-action="' + option + '"]')
      await choice.waitFor()
      assert.equal(await choice.evaluate((node) => !!node.closest('[data-exit]')), direct)
      if (!direct) {
        for (const other of ['happily_ever_after:181', 'happily_ever_after:1225'])
          await page.locator('.inspector [data-walk-action="' + other + '"]').waitFor()
      }
      const undo = page.locator('[data-map-undo-step]')
      await choice.click()
      await choice.waitFor({ state: 'detached' })
      await undo.waitFor()
      assert.equal(await page.locator('[data-walk-outcome]').count(), 0)
      await page.reload()
      await undo.click()
      await choice.waitFor()
      assert.equal(await undo.count(), 0)
    } finally {
      await page.close()
    }
  }
}

async function verifyWalkthrough() {
  await checkBrowserActions(browser)
  console.log('✓ 浏览器测试库与独立窗口异常检查')
  await followGameMenus()
  await followFinalMirror()
  await observeDeparture()
  await scriptRecovery()
  const page = await context.newPage()
  await loadGuide(page, route(chapter))
  await expectHere(page, start, 0)
  const collection = page.locator('.walk-route-context')
  const guideMap = page.locator('.walk-guide-reading .walk-locate')
  assert.equal(await guideMap.count(), 1)
  assert.equal(await page.locator('.walk-local-map,.walk-show-path').count(), 0)
  const event = (id) => collection.locator(`[data-walk-event="${id}"]`)
  await event('zch1_1').locator('[data-mark]').waitFor()
  await page.mouse.move(0, 0)
  const forest = await narrative(page, start).boundingBox()
  const optionStyle = () =>
    card(page, cabinChoice).evaluate((button) => {
      const surface = getComputedStyle(button, '::before')
      const buttonStyle = getComputedStyle(button)
      return {
        text: getComputedStyle(button.querySelector('.walk-option-text')).color,
        shape: surface.clipPath,
        fill: surface.backgroundColor,
        button: buttonStyle.backgroundColor,
        group: getComputedStyle(button.closest('.game-options')).backgroundColor,
        focus: buttonStyle.outlineStyle,
      }
    })
  const normal = await optionStyle()
  assert.match(normal.shape, /^polygon\(/)
  assert.equal(normal.group, 'rgba(0, 0, 0, 0)', '选项之间露出纸面')
  assert.equal(normal.button, normal.group, '按钮只由手绘轮廓着色')
  assert.notEqual(normal.fill, normal.button)
  await card(page, cabinChoice).hover()
  await card(page, cabinChoice).and(page.locator('[data-highlighted=true]')).waitFor()
  await event('zch1_3').waitFor()
  assert.match(await event('zch1_2').innerText(), /抵达小屋外/)
  const highlighted = await optionStyle()
  assert.equal(highlighted.text, normal.text, '选项文字悬浮时仍为浅色')
  assert.equal(highlighted.shape, normal.shape)
  assert.notEqual(highlighted.fill, normal.fill)
  assert.equal(await event('zch1_14').count(), 0)
  await card(page, leaveChoice).hover()
  await event('zch1_14').waitFor()
  assert.equal(await event('zch1_3').count(), 0)
  assert.match(await event('zch1_2').innerText(), /继续远离小屋/)
  assert.equal(await collection.locator('[data-walk-timing="next"] [data-mark]').count(), 0)
  assert.deepEqual(await narrative(page, start).boundingBox(), forest)
  await expectHere(page, start, 0)
  await page.mouse.move(0, 0)
  await event('zch1_2').waitFor({ state: 'detached' })
  await guideMap.focus()
  await card(page, leaveChoice).hover()
  await event('zch1_14').waitFor()
  await page.keyboard.press('Tab')
  await card(page, cabinChoice).and(page.locator(':focus-visible')).waitFor()
  const focused = await optionStyle()
  assert.equal(focused.fill, highlighted.fill)
  assert.equal(focused.shape, normal.shape)
  assert.equal(focused.focus, 'solid')
  assert.equal(
    await card(page, cabinChoice).getAttribute('data-highlighted'),
    'true',
    '按 Tab 后预览跟随焦点',
  )
  await event('zch1_3').waitFor()
  assert.equal(await event('zch1_14').count(), 0)
  await page.mouse.move(0, 0)
  await page.keyboard.press('Escape')
  assert.equal(await card(page, cabinChoice).getAttribute('data-highlighted'), 'false')
  assert.equal((await optionStyle()).fill, normal.fill)
  await event('zch1_2').waitFor({ state: 'detached' })
  await card(page, cabinChoice).press('Enter')
  await expectHere(page, table, 1)
  await card(page, bladeChoice).waitFor()
  await card(page, descend).waitFor()
  await event('zch1_2').locator('[data-mark]').waitFor()
  await event('zch1_3').locator('[data-mark]').waitFor()
  const beforePreview = await narrative(page, table).boundingBox()
  await card(page, bladeChoice).hover()
  await event('zch1_4').waitFor()
  assert.equal(await event('zch1_4').locator('[data-mark]').count(), 0)
  await card(page, descend).hover()
  await event('zch1_4').waitFor()
  assert.deepEqual(await narrative(page, table).boundingBox(), beforePreview)
  await page.keyboard.press('Escape')
  await event('zch1_4').waitFor({ state: 'detached' })
  await press(page, bladeChoice)
  await expectHere(page, table, 1)
  await card(page, bladeChoice).waitFor({ state: 'hidden' })
  assert.equal(await card(page, bladeChoice).count(), 0)
  assert.equal(await narrative(page, table).getByText('持刀', { exact: true }).count(), 0)
  await page.reload()
  await expectHere(page, table, 1)
  await card(page, descend).waitFor()
  assert.equal(await card(page, bladeChoice).count(), 0)
  assert.equal(await narrative(page, table).getByText('持刀', { exact: true }).count(), 0)
  await press(page, descend)
  await expectHere(page, basement, 2)
  await card(page, armedStairs).waitFor()
  assert.equal(await card(page, emptyStairs).count(), 0)
  await page.locator('[data-walk-undo]').click()
  await expectHere(page, table, 1)
  await card(page, descend).waitFor()
  assert.equal(await card(page, bladeChoice).count(), 0)
  console.log('✓ 拿刀留在桌边，刷新、下楼与撤销保持实际持刀状态')

  const left = await context.newPage()
  const right = await context.newPage()
  await Promise.all([loadGuide(left, route(chapter)), loadGuide(right, route(chapter))])
  const clickDescent = (tab) =>
    tab.evaluate((id) => {
      const option = [...document.querySelectorAll('[data-walk-option]')].find(
        (node) => node.dataset.walkOption === id,
      )
      option?.click()
    }, descend)
  await Promise.all([card(left, descend).waitFor(), card(right, descend).waitFor()])
  await Promise.all([clickDescent(left), clickDescent(right)])
  for (const tab of [left, right]) {
    await expectHere(tab, basement, 2)
    await card(tab, armedStairs).waitFor()
    assert.equal(await card(tab, emptyStairs).count(), 0)
  }
  await right.reload()
  await card(right, armedStairs).waitFor()
  assert.equal(await right.locator('[data-walk-undo]').count(), 1, '刷新可撤销同一份跟随记录的最新确认')
  await right.locator('[data-walk-undo]').click()
  for (const tab of [left, right]) {
    await card(tab, descend).waitFor()
    assert.equal(await card(tab, bladeChoice).count(), 0)
    assert.equal(await tab.locator('[data-walk-undo]').count(), 0)
  }
  await press(left, descend)
  await card(right, armedStairs).waitFor()
  await right.locator('[data-walk-undo]').waitFor()
  await Promise.all([left.close(), right.close()])
  console.log('✓ 两窗只确认一次下楼，刷新后可跨窗撤销最后一次确认并恢复持刀状态')

  const touch = await newContext({ viewport: NARROW_VIEWPORT, hasTouch: true, isMobile: true })
  touch.setDefaultTimeout(WAIT_MS)
  const unarmed = await touch.newPage()
  await unarmed.setViewportSize(PHONE_VIEWPORT)
  await loadGuide(unarmed, route(chapter))
  await unarmed.locator('[data-walk-event=zch1_1] .walk-event-open').tap()
  await unarmed.locator('dialog #dialog-title').waitFor()
  await unarmed.keyboard.press('Escape')
  await card(unarmed, cabinChoice).tap()
  await expectHere(unarmed, table, 1)
  await unarmed.locator('.walk-route-collect [data-mark=zch1_2]').waitFor()
  await card(unarmed, bladeChoice).waitFor()
  await unarmed.waitForFunction(() => {
    const reader = document.querySelector('.walk-sequence').closest('.paper-scroll').getBoundingClientRect()
    const locate = document.querySelector('.walk-locate').getBoundingClientRect()
    const step = document.querySelector('.walk-current').getBoundingClientRect()
    return (
      Math.round(locate.top) >= Math.round(reader.top) &&
      Math.round(step.bottom) <= Math.round(reader.bottom)
    )
  })
  await unarmed.setViewportSize(NARROW_VIEWPORT)
  await card(unarmed, descend).tap()
  await expectHere(unarmed, basement, 2)
  await card(unarmed, emptyStairs).waitFor()
  await unarmed.locator('.walk-route-collect [data-mark=zch1_4]').waitFor()
  assert.equal(await unarmed.locator('.walk-route-collect [data-mark=zch1_2]').count(), 0)
  await unarmed.locator('.walk-locate').tap()
  await unarmed.locator('canvas.world').waitFor()
  const activePoint = await unarmed.evaluate(() => history.state?.frame?.position)
  assert.ok(
    pointOperations(positionIndex(activePoint)).includes(emptyStairs),
    '空手下楼后须定位到温柔的公主一侧',
  )
  await unarmed.locator('[data-page=guide]').click()
  if (await resumeButton(unarmed).count()) await resumeButton(unarmed).click()
  await unarmed.locator('.paper-scroll').evaluate((reader) => reader.scrollTo({ top: 0 }))
  await unarmed.locator('.mobile-language').click()
  await unarmed.reload()
  await expectHere(unarmed, basement, 2, 'en')
  await card(unarmed, emptyStairs).waitFor()
  assert.equal(await card(unarmed, armedStairs).count(), 0)
  await noHorizontalOverflow(unarmed, '.walk-current,.walk-controls')
  await touch.close()
  console.log('✓ 触屏选择、地图返回、英文和刷新保留空手分支')

  await loadGuide(page, achievement('ACH_HAPPY_GAMES'))
  await press(page, descend)
  await press(page, emptyStairs)
  await expectHere(page, 'damsel-free-first-princess', 1)
  await page.locator('.walk-companion-entry').click()
  const popupEvent = page.waitForEvent('popup')
  const dialog = page.locator('.walk-companion[open]')
  const scheme = (surface) => surface.evaluate((element) => getComputedStyle(element).colorScheme)
  assert.equal(await scheme(dialog), 'dark')
  await dialog.getByRole('button', { name: '在小窗口打开' }).click()
  const companion = await popupEvent
  await companion.setViewportSize(NARROW_VIEWPORT)
  await companion.locator('.walk-companion-popup[open]').waitFor()
  assert.equal(await scheme(companion.locator('.walk-companion-popup[open]')), 'dark')
  const pinned = await companion.locator('.walk-companion h2').innerText()
  assert.match(pinned, /游戏之夜/)
  await loadGuide(page, memory('happy_5'), { browsing: true })
  await resumeButton(page).waitFor()
  assert.equal(await resumeButton(page).count(), 1)
  assert.equal(await companion.locator('.walk-companion h2').innerText(), pinned)
  await page.locator('[data-walk-here]').click()
  await expectHere(page, 'damsel-free-first-princess', 1)
  const sharedChoice = 'basement_1_empty:605'
  await companion.locator('.walk-nav button').first().click()
  await companion.locator('.walk-current[data-preview=true]').waitFor()
  assert.equal(await companion.locator('[data-walk-undo]').count(), 0)
  await card(page, sharedChoice).waitFor()
  await companion.locator('[data-walk-resume]').click()
  await card(companion, sharedChoice).waitFor()
  await press(page, sharedChoice)
  await card(companion, sharedChoice).waitFor()
  await page.locator('[data-walk-undo]').click()
  await card(page, sharedChoice).waitFor()
  await card(companion, sharedChoice).waitFor()
  await noHorizontalOverflow(companion, '.walk-companion,.walk-current,.walk-controls')
  await button(page, '在伴随窗口跟随').click()
  await companion.locator('.walk-companion h2').filter({ hasText: '1-5' }).waitFor()
  await card(companion, sharedChoice).waitFor()
  await companion.close()
  console.log('✓ 仅主动换目标时接续共同操作，小窗固定原目标且可独立撤销')

  await page.locator('.progress-launch').click()
  const download = page.waitForEvent('download')
  await page.locator('.file-actions button.action').click()
  const saved = await readFile(await (await download).path())
  const savedPaths = Object.keys(JSON.parse(saved.toString('utf8')).steps)
  const goals = ['ACH_HAPPY_GAMES', 'happy_5']
  for (const id of goals) assert.ok(savedPaths.some((key) => JSON.parse(key)[3] === id))
  const restored = await newContext({ reducedMotion: 'reduce' })
  restored.setDefaultTimeout(WAIT_MS)
  try {
    const importer = await restored.newPage()
    await importer.goto(address)
    await importer.locator('[data-welcome] [data-reading-mode=full]').click()
    await importer.locator('.progress-launch').click()
    await importer.locator('input[type=file]').setInputFiles({
      name: '两份跟随记录.json',
      mimeType: 'application/json',
      buffer: saved,
    })
    const rows = importer.locator('[data-import-walk]')
    await rows.first().waitFor()
    assert.equal(await rows.count(), savedPaths.length)
    for (const row of await rows.all()) await row.check()
    await importer.locator('[data-import-go]').click()
    await importer.locator('[data-import-preview]').waitFor({ state: 'hidden' })
    for (const link of [achievement('ACH_HAPPY_GAMES'), memory('happy_5')]) {
      const tab = await restored.newPage()
      await loadGuide(tab, link)
      await expectHere(tab, 'damsel-free-first-princess', 1)
      await card(tab, sharedChoice).waitFor()
      await tab.close()
    }
  } finally {
    await restored.close()
  }
  console.log('✓ 从导出的真实攻略备份在空环境恢复，成就和记忆各自接上最后一次选择')

  await confirmSharedMapChoices()
  console.log('✓ 地图直连和补充原文均可单击记录共同操作，刷新后一步撤销')
  const mapGuide = await newPage()
  mapGuide.setDefaultTimeout(WAIT_MS)
  await loadGuide(mapGuide, route(chapter))
  await press(mapGuide, cabinChoice)
  await card(mapGuide, descend).waitFor()
  await button(mapGuide, '游戏伴随模式').click()
  const mapPopup = mapGuide.waitForEvent('popup')
  await mapGuide.locator('.walk-companion[open]').getByRole('button', { name: '在小窗口打开' }).click()
  const companionMap = await mapPopup
  await card(companionMap, descend).waitFor()
  await mapGuide.locator('.walk-locate').click()
  const onMap = (option) => mapGuide.locator('.inspector [data-walk-action="' + option + '"]')
  await onMap(bladeChoice).waitFor()
  const tablePoint = await mapGuide.evaluate(() => history.state.frame.position)
  await mapGuide.locator('[data-map-step="' + table + '"]').click()
  await onMap(bladeChoice).waitFor({ state: 'detached', timeout: 3000 })
  assert.equal(await onMap(descend).count(), 0)
  await mapGuide.locator('[data-map-continue]').click()
  await onMap(bladeChoice).waitFor()
  await press(companionMap, descend)
  await onMap(emptyStairs).waitFor()
  await mapGuide.locator('[data-map-step="' + basement + '"]').click()
  await onMap(emptyStairs).waitFor({ state: 'detached' })
  const viewed = await mapGuide.evaluate(() => history.state.frame.position)
  await companionMap.locator('[data-walk-undo]').click()
  await card(companionMap, bladeChoice).waitFor()
  assert.equal(await mapGuide.evaluate(() => history.state.frame.position), viewed)
  await mapGuide
    .locator('[data-map-return-following]:visible,[data-sidebar-return-following]:visible')
    .click()
  await onMap(bladeChoice).waitFor()
  await companionMap.close()
  await onMap(descend).hover()
  assert.equal(await mapGuide.evaluate(() => history.state.frame.position), tablePoint)
  await onMap(bladeChoice).click()
  await onMap(bladeChoice).waitFor({ state: 'detached' })
  await onMap(descend).waitFor()
  assert.equal(await mapGuide.evaluate(() => history.state.frame.position), tablePoint)
  await onMap(descend).click()
  await onMap(armedStairs).waitFor()
  assert.equal(await onMap(emptyStairs).count(), 0)
  await mapGuide.locator('[data-map-undo-step]').click()
  await onMap(descend).waitFor()
  assert.equal(await onMap(bladeChoice).count(), 0)
  await mapGuide.close()
  console.log('✓ 路线图整卡确认一次只前进一项，拿刀后仍在桌边，下楼后可在图中撤销')

  for (const [target, entry, stairs] of [
    [achievement('ACH_HAPPY_GAMES'), descend, emptyStairs],
    [route('razor'), bladeChoice, armedStairs],
  ]) {
    const guided = await newPage()
    guided.setDefaultTimeout(WAIT_MS)
    await loadGuide(guided, target)
    await card(guided, entry).waitFor()
    await guided.locator('.walk-locate').click()
    const pending = (id) => guided.locator('.inspector [data-walk-action="' + id + '"]')
    const targetBorder = (id) =>
      pending(id).evaluate((node) => {
        const card = node.closest('[data-recommended="true"]')
        const style = getComputedStyle(card)
        return [style.borderStyle, style.borderColor]
      })
    await pending(entry).waitFor()
    const tableBorder = entry === descend ? await targetBorder(entry) : undefined
    assert.equal(await guided.evaluate(() => history.state.frame.position), tablePoint)
    if (entry === bladeChoice) {
      await pending(entry).click()
      await pending(descend).waitFor()
      assert.equal(await guided.evaluate(() => history.state.frame.position), tablePoint)
    }
    await pending(descend).click()
    await pending(stairs).waitFor()
    if (tableBorder) {
      assert.equal(tableBorder[0], 'solid')
      assert.deepEqual(await targetBorder(stairs), tableBorder, '有无关联收集项时目标路线的边框一致')
    }
    assert.notEqual(await guided.evaluate(() => history.state.frame.position), tablePoint)
    await guided.locator('[data-map-undo-step]').click()
    await pending(descend).waitFor()
    assert.equal(await guided.evaluate(() => history.state.frame.position), tablePoint)
    await guided.close()
  }
  console.log('✓ 游戏之夜和剃刀的复合步骤按实际菜单定位，撤销下楼回到桌边')

  const detour = await newPage({ viewport: { width: 1260, height: 900 }, reducedMotion: 'reduce' })
  detour.setDefaultTimeout(WAIT_MS)
  await detour.goto(address, { waitUntil: 'commit' })
  await detour.locator('[data-welcome] [data-reading-mode=full]').click()
  await detour.locator('[data-page=achievements]').click()
  await detour.locator('[data-award=ACH_HAPPY_GAMES]').click()
  await detour.locator('[data-follow-guide]').click()
  for (const choice of [
    descend,
    emptyStairs,
    'basement_1_empty:605',
    'basement_1_empty:668',
    'basement_1_empty:726',
    'basement_1_empty:789',
    'basement_1_empty:842',
    'basement_1_empty:1010',
    'basement_1_empty:1105',
    'continue',
  ])
    await press(detour, choice)
  await expectHere(detour, 'happy-rescue-and-go-upstairs', 4)
  const pendingChoice = 'damsel_1_start:463'
  await detour.locator('.walk-locate').click()
  const activeChoice = detour.locator('.inspector [data-walk-action="' + pendingChoice + '"]')
  await activeChoice.waitFor()
  const frame = () =>
    detour.evaluate(() => {
      const { position, origin, source, mapReading } = history.state.frame
      return { position, origin, source, step: mapReading.stepId }
    })
  const initial = await frame()
  assert.ok(initial.position)
  assert.equal(initial.step, 'happy-rescue-and-go-upstairs')
  await activeChoice.hover()
  await detour.locator('.inspector header').hover()
  await activeChoice.focus()
  await detour.keyboard.press('Escape')
  assert.deepEqual(await frame(), initial)
  for (const key of ['prisoner', 'adversary']) {
    await chooseChapter(detour, key)
    await resumeButton(detour).waitFor()
    assert.equal(await resumeButton(detour).count(), 1)
    await resumeButton(detour).click()
    await activeChoice.waitFor()
    assert.deepEqual(await frame(), initial)
  }
  await detour.close()
  console.log('✓ 游戏之夜第五步从囚徒和对手返回，恢复原菜单、来路、位置及来源列表')

  const change = await newPage()
  change.setDefaultTimeout(WAIT_MS)
  await change.addInitScript(() => sessionStorage.setItem('princess-guide.checklist-parent', '{}'))
  await loadGuide(change, achievement('ACH_HAPPY_GAMES'))
  await card(change, descend).waitFor()
  assert.equal(await card(change, bladeChoice).count(), 0)
  await change.locator('.walk-alternatives:not(.walk-help) summary').click()
  const other = change.locator('[data-other-choice="' + bladeChoice + '"]')
  await other.click()
  const keepGoal = button(change, '保留目标')
  await change.emulateMedia({ forcedColors: 'active' })
  assert.ok(
    await keepGoal.evaluate((node) => {
      const style = getComputedStyle(node)
      return style.borderStyle === 'solid' && style.clipPath === 'none'
    }),
    '强制颜色下保留完整的主操作边框',
  )
  await change.emulateMedia({ forcedColors: 'none' })
  await keepGoal.click()
  await card(change, descend).waitFor()
  const descent = card(change, descend)
  await descent.scrollIntoViewIfNeeded()
  const position = await descent.boundingBox()
  await descent.hover()
  await change.locator('.walk-event-preview').waitFor()
  assert.deepEqual(await descent.boundingBox(), position, '收集预览展开时下楼选项保持原位')
  await press(change, descend)
  await card(change, emptyStairs).waitFor()
  await change.locator('[data-walk-undo]').click()
  await card(change, descend).waitFor()
  const alternatives = change.locator('.walk-alternatives:not(.walk-help)')
  if (!(await alternatives.evaluate((element) => element.open)))
    await alternatives.locator('summary').click()
  await other.click()
  await button(change, '改走这条路').click()
  await expectHere(change, table, 0)
  await card(change, descend).waitFor()
  assert.equal(await card(change, bladeChoice).count(), 0)
  assert.equal(await narrative(change, table).getByText('持刀', { exact: true }).count(), 0)
  assert.equal(await change.locator('.walk-guide-tracking .target-label').count(), 0)
  await loadGuide(change, achievement('ACH_HAPPY_GAMES'))
  await card(change, descend).waitFor()
  assert.equal(await card(change, bladeChoice).count(), 0)
  await change.close()
  console.log('✓ 改走持刀分支须先确认，原目标可重新接续，未走过的步骤保持空白')

  const fromSave = await newPage()
  fromSave.setDefaultTimeout(WAIT_MS)
  const gameStep = 'goal-ACH_HAPPY_GAMES'
  await loadGuide(fromSave, directLink('achievement', 'ACH_HAPPY_GAMES', gameStep))
  await fromSave.locator('[data-walk-here]').click()
  await expectHere(fromSave, gameStep, 0)
  await card(fromSave, 'happily_ever_after:1038').waitFor()
  await card(fromSave, 'happily_ever_after:1225').waitFor()
  assert.equal(await fromSave.getByText('你接受了她的款待吗？').count(), 0)
  assert.equal(await fromSave.locator('.walk-finished').count(), 0)
  await capture(fromSave, '游戏之夜-中途接续')
  await press(fromSave, 'happily_ever_after:1225')
  assert.equal(await fromSave.locator('.walk-observation').count(), 0)
  await card(fromSave, 'verify:happy-opportunist').waitFor()
  assert.equal(await card(fromSave, 'event:ACH_HAPPY_GAMES').count(), 0)
  await press(fromSave, 'verify:happy-opportunist')
  await press(fromSave, 'event:ACH_HAPPY_GAMES')
  await fromSave.locator('.walk-finished').waitFor()
  await fromSave.locator('[data-walk-check-later]').click()
  assert.equal(await button(fromSave, '我已获得，记入收集').count(), 0)
  await fromSave.close()

  const alreadyPlaying = await newPage()
  alreadyPlaying.setDefaultTimeout(WAIT_MS)
  await loadGuide(alreadyPlaying, directLink('achievement', 'ACH_HAPPY_GAMES', gameStep))
  await alreadyPlaying.locator('[data-walk-here]').click()
  await alreadyPlaying.locator('[data-hospitality-start=alreadyPlaying]').click()
  await card(alreadyPlaying, 'verify:happy-skeptic').waitFor()
  assert.equal(await card(alreadyPlaying, 'event:ACH_HAPPY_GAMES').count(), 0)
  await press(alreadyPlaying, 'verify:happy-skeptic')
  assert.equal(await card(alreadyPlaying, 'event:ACH_HAPPY_GAMES').count(), 0)
  await button(alreadyPlaying, '回看少女的分岔').waitFor()
  assert.equal(await alreadyPlaying.locator('[data-walk-recovery]').count(), 1)
  assert.equal(await alreadyPlaying.locator('[data-hospitality-start]').count(), 0)
  await capture(alreadyPlaying, '游戏之夜-回看分岔')
  await button(alreadyPlaying, '回看少女的分岔').click()
  await narrative(alreadyPlaying, 'happy-stand-by-staying').waitFor()
  await alreadyPlaying.close()
  console.log('✓ 从存档或已开始的棋局接续先核对同行声音，怀疑路线可以回看少女的分岔')

  const board = await newPage()
  board.setDefaultTimeout(WAIT_MS)
  await loadGuide(board, directLink('memory', 'happy_5', 'goal-happy_5'))
  await board.locator('[data-walk-here]').click()
  await board.locator('[data-hospitality-start=alreadyPlaying]').click()
  await card(board, 'verify:happy-opportunist').waitFor()
  await board.locator('.walk-locate').click()
  const boardAction = (id) => board.locator('.inspector [data-walk-action="' + id + '"]')
  const awardCheck = board.locator('.inspector [data-mark="ACH_HAPPY_GAMES"]')
  const memoryCheck = board.locator('.inspector [data-mark="happy_5"]')
  await boardAction('verify:happy-opportunist').click()
  await boardAction('event:ACH_HAPPY_GAMES').waitFor()
  assert.match(await boardAction('event:ACH_HAPPY_GAMES').innerText(), /获胜/)
  assert.equal(await awardCheck.count(), 0)
  assert.equal(await memoryCheck.count(), 0)
  await boardAction('event:ACH_HAPPY_GAMES').click()
  await boardAction('event:happy_5').waitFor()
  await awardCheck.waitFor()
  assert.equal(await memoryCheck.count(), 0)
  await boardAction('event:happy_5').click()
  await memoryCheck.waitFor()
  await board.close()
  console.log('✓ 地图和分步攻略都在棋局获胜后确认成就，看完后续剧情再确认记忆')

  const replay = await newPage()
  replay.setDefaultTimeout(WAIT_MS)
  await loadGuide(replay, directLink('memory', 'thorn_19', 'goal-thorn_19'))
  await replay.locator('[data-walk-here]').click()
  const waitForDelivery = replay.locator('.walk-current [data-await-delivery]')
  await waitForDelivery.waitFor()
  assert.equal(await replay.locator('.walk-current [data-replay-menu]').count(), 0)
  assert.equal(await card(replay, 'continue').count(), 0)
  const delivered = record(startRun(), 'thorn-free_kiss')
  await seedProgress(replay, { run: delivered })
  await waitForDelivery.waitFor()
  assert.equal(await card(replay, 'continue').count(), 0)
  const finishedRun = ['stranger-merge', 'prisoner-free', 'tower-submit', 'razor-fight'].reduce(
    (run, id) => record(run, id),
    delivered,
  )
  await seedProgress(replay, { run: finishedRun })
  await replay.locator('.walk-current [data-replay-menu][open]').waitFor()
  assert.match(await card(replay, 'continue').innerText(), /我已在终局见到棘刺/)
  await press(replay, 'continue')
  await replay.locator('.walk-finished-target').waitFor()
  await replay.close()
  console.log('✓ 交付棘刺后可查出场顺序，五次交付完成后才核对终局记忆')

  const shared = await newPage({ viewport: NARROW_VIEWPORT })
  shared.setDefaultTimeout(WAIT_MS)
  await loadGuide(shared, route(chapter, start))
  assert.equal(await resumeButton(shared).count(), 0)
  await shared.locator('[data-walk-here]').click()
  await press(shared, cabinChoice)
  await loadGuide(shared, route(chapter))
  await expectHere(shared, table, 1)
  await card(shared, bladeChoice).waitFor()
  await shared.close()
  console.log('✓ 整条分享路线一次跟随并回到上次操作，首步只读预览仅提供一个开始入口')

  const review = await newPage({ viewport: NARROW_VIEWPORT })
  review.setDefaultTimeout(WAIT_MS)
  await loadGuide(review, route(chapter, table))
  const startChoice = review.locator('button[data-start-menu="' + descend + '"]').first()
  await startChoice.waitFor()
  const resumeBox = await review.locator('[data-walk-here]').boundingBox()
  assert.ok(resumeBox.y < (await startChoice.boundingBox()).y)
  assert.equal(await review.getByText('从这个菜单继续', { exact: true }).count(), 0)
  const branchLabel = await startChoice.innerText()
  assert.match(branchLabel, /走进地下室/)
  await startChoice.press('Enter')
  await card(review, descend).waitFor()
  await expectHere(review, table, 0)
  await noHorizontalOverflow(review, '.walk-current,.walk-task-actions')
  await review.close()
  console.log('✓ 预览先给出接续入口，整行游戏原文可从对应菜单接上，接续不代选')

  const fresh = await newPage({ viewport: NARROW_VIEWPORT })
  fresh.setDefaultTimeout(WAIT_MS)
  await loadGuide(fresh, route(chapter, basement))
  await expectHere(fresh, basement, 0)
  assert.match(await resumeButton(fresh).innerText(), /从第一步开始/)
  assert.equal(await fresh.locator('.walk-action-card').count(), 0)
  await fresh.locator('[data-walk-here]').click()
  await expectHere(fresh, basement, 0)
  await fresh.reload()
  await expectHere(fresh, basement, 0)
  await fresh.close()
  console.log('✓ 深链接只查阅公开步骤，手动接入不补填此前选择')

  const first = await newPage({ viewport: NARROW_VIEWPORT })
  const requested = []
  first.on('request', (request) => requested.push(new URL(request.url()).pathname))
  await first.goto(route(chapter, table), { waitUntil: 'commit' })
  await first.locator('[data-welcome] [data-reading-mode=first]').click()
  await expectHere(first, table, 0)
  assert.equal(await first.locator('[data-route-choices]').count(), 0)
  assert.equal(await first.locator('.hero-drawing,.walk-route-collect,[data-achievement-image]').count(), 0)
  assert.equal(await first.locator('[data-walk-timing=next]').count(), 0)
  assert.ok(requested.every((path) => !path.includes('/images/full/')))
  await first.close()
  console.log('✓ 初次游玩只显示当前允许阅读的内容，未请求整章插图')
}

try {
  if (process.argv.includes('--direct-guide')) await verifyDirectGuide()
  else if (process.argv.includes('--short-follow')) await verifyShortFollow()
  else if (process.argv.includes('--menu-recovery')) await scriptRecovery()
  else {
    await verifyChapterTitles()
    await verifyShortFollow()
    await verifyDirectGuide()
    await verifyWalkthrough()
  }
  assert.deepEqual(errors, [])
} catch (error) {
  for (const { url, message } of errors) console.error(url, message)
  const openPages = browser.contexts().flatMap((item) => item.pages())
  for (const page of openPages.filter((item) => !item.isClosed())) {
    const current = await page
      .locator('.walk-current')
      .first()
      .innerText({ timeout: 1000 })
      .catch(() => '')
    console.error(page.url(), current)
  }
  throw error
} finally {
  await browser.close()
}
