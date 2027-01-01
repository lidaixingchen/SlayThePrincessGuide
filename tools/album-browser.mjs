import { chooseChapter as chapter, seedProgress } from './browser-actions.mjs'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright-core'
import { awards, cell, chapterKey, chapters, memories } from '../src/domain/catalog.ts'
import { albumLabels, eventStatusLabels, replayText } from '../src/i18n/album.ts'
import { conditionText } from '../src/i18n/inspector.ts'
import { chapterAdvice, plannerLabels } from '../src/i18n/planner.ts'

const browserPath = [
  process.env.GUIDE_BROWSER,
  ...[process.env['ProgramFiles(x86)'], process.env.ProgramFiles]
    .filter(Boolean)
    .flatMap((folder) => [
      join(folder, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      join(folder, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    ]),
].find((path) => path && existsSync(path))
assert.ok(browserPath, '请使用 GUIDE_BROWSER 指定 Edge 或 Chrome 的可执行文件')

const entry = process.argv[2] ?? 'dist/index.html'
const address = /^https?:\/\//.test(entry) ? entry : pathToFileURL(resolve(entry)).href
const browser = await chromium.launch({ executablePath: browserPath })
const errors = []
const button = (page, name) => page.getByRole('button', { name, exact: true })
const item = (page, id) => page.locator(`[data-memory="${id}"]`)
const mark = (page, id) => page.locator(`[data-mark="${id}"]`)
const tab = (page, name) => page.locator(`[data-page="${name}"]`).first().click()
const status = (page, filter) => page.locator(`[data-filter="${filter}"]`).click()
const search = (page, query) => page.locator('.paper-search input').fill(query)
const close = async (page) => {
  await page.keyboard.press('Escape')
  await page.locator('dialog').waitFor({ state: 'detached' })
}
async function showMode(page, mode) {
  const option = page.locator(`[data-reading-mode="${mode}"]`)
  if (!(await option.isVisible())) await button(page, '剧透范围').click()
  await option.click()
}
async function open() {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' })
  page.setDefaultTimeout(7000)
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(address)
  await page.locator('[data-welcome] [data-reading-mode=full]').click()
  await page.locator('canvas.world').waitFor()
  return page
}
async function title(page, expected) {
  assert.match(await page.locator('dialog #dialog-title').innerText(), expected)
}
async function titleIsMemory(page, id) {
  const mem = cell(id)
  const group = chapters.get(chapterKey(id))
  assert.equal(await page.locator('dialog #dialog-title').innerText(), group.title[0] + ' ' + mem.pos)
}
async function previewOrder() {
  const page = await open()
  await showMode(page, 'full')
  await tab(page, 'gallery')
  await chapter(page, 'zch1')
  await mark(page, 'zch1_2').click()
  await status(page, 'missing')
  await item(page, 'zch1_1').click()
  await button(page, '下一个').click()
  await titleIsMemory(page, 'zch1_3')
  await page.keyboard.press('ArrowLeft')
  await titleIsMemory(page, 'zch1_1')
  await page.locator('dialog [data-mark=zch1_1]').click()
  await titleIsMemory(page, 'zch1_1')
  await page.locator('.art-display').click()
  await page.keyboard.press('ArrowRight')
  await page.locator('.large-art .art-pan img').waitFor()
  await titleIsMemory(page, 'zch1_3')
  assert.equal(await button(page, '上一个').isDisabled(), true)
  await page.keyboard.press('Escape')
  await page.locator('.art-display').waitFor()
  await close(page)
  assert.equal(await item(page, 'zch1_1').count(), 0)
  await page.evaluate(() => {
    location.hash = 'memory=zch1_1&lang=zh'
  })
  await page.locator('dialog').waitFor()
  await page.keyboard.press('ArrowRight')
  await titleIsMemory(page, 'zch1_2')
  await close(page)

  await search(page, '英雄和公主 1-3')
  await item(page, 'zch1_3').click()
  assert.equal(await button(page, '上一个').isDisabled(), true)
  assert.equal(await button(page, '下一个').isDisabled(), true)
  await close(page)
  await status(page, 'displayAll')
  await chapter(page, '*')
  await search(page, '公主')
  const ids = await page
    .locator('[data-memory]')
    .evaluateAll((nodes) => nodes.map((node) => node.dataset.memory))
  const boundary = ids.findIndex((id) => chapterKey(id) !== 'zch1')
  assert.ok(boundary > 0, '跨章搜索需要包含第一章和后续章节')
  await item(page, ids[boundary - 1]).click()
  await page.keyboard.press('ArrowRight')
  await titleIsMemory(page, ids[boundary])
  await page.keyboard.press('ArrowLeft')
  await titleIsMemory(page, ids[boundary - 1])
  await close(page)

  await tab(page, 'achievements')
  await chapter(page, 'thorn')
  const first = page.locator('[data-award]').first()
  const second = page.locator('[data-award]').nth(1)
  await mark(page, await second.getAttribute('data-award')).click()
  await status(page, 'missing')
  const expected = await page.locator('[data-award] .award-name strong').nth(1).innerText()
  await first.click()
  await page.keyboard.press('ArrowRight')
  assert.equal(await page.locator('dialog #dialog-title').innerText(), expected)
  await page.close()
  console.log('✓ 缺图漏项、打勾保位、搜索、跨章、键盘和放大图翻页')
}

async function guarded() {
  for (const mode of ['first', 'collect']) {
    const page = await open()
    await showMode(page, mode)
    await tab(page, 'gallery')
    await chapter(page, 'zch1')
    assert.equal(await item(page, 'zch1_1').locator('img').count(), 0)
    assert.equal(await page.locator('.section-title img').count(), 0)
    assert.match(await item(page, 'zch1_1').getAttribute('aria-label'), /1-1$/)
    await search(page, '等旁白说完开场白')
    assert.equal(await item(page, 'zch1_1').count(), 0)
    await search(page, '林间小路')
    assert.equal(await item(page, 'zch1_1').count(), 0)
    await search(page, '')
    await item(page, 'zch1_1').click()
    const dialog = page.locator('dialog')
    assert.match(await dialog.locator('.game-quote').innerText(), /林间小路/)
    assert.match(await dialog.locator('.game-quote').innerText(), /a path in the woods/)
    assert.equal(await dialog.locator('img, .goal-text, .refs, .also, .dialog-actions .action').count(), 0)
    await dialog.locator('[data-reveal-art]').click()
    await dialog.locator('.art-display img').waitFor()
    assert.equal(await dialog.locator('.goal-text').count(), 0)
    await dialog.locator('.art-display').click()
    await page.keyboard.press('ArrowRight')
    await titleIsMemory(page, 'zch1_2')
    assert.equal(await dialog.locator('.art-pan img').count(), 0)
    await dialog.locator('[data-reveal-art]').waitFor()
    await page.keyboard.press('Escape')
    await dialog.locator('[data-reveal-answer]').click()
    assert.match(await dialog.locator('.goal-text').innerText(), /抵达小屋外/)
    assert.equal(await dialog.locator('.art-display').count(), 0)
    await close(page)

    await tab(page, 'achievements')
    await chapter(page, 'zch1')
    const good = page.locator('[data-award=ACH_GOOD]')
    assert.doesNotMatch(await good.innerText(), /接受旁白的奖励/)
    await good.click()
    assert.match(await dialog.locator('.game-quote').innerText(), /你拯救了所有人/)
    assert.match(await dialog.locator('.game-quote').innerText(), /You saved everyone/)
    assert.equal(await dialog.locator('img, .goal-text, .refs, .also').count(), 0)
    await dialog.locator('[data-reveal-answer]').click()
    assert.match(await dialog.locator('.goal-text').innerText(), /接受旁白的奖励/)
    await page.close()
  }
  console.log('✓ 初见与查漏模式保留双语提示，画面与解锁步骤分别揭示')
}

async function mobile() {
  const page = await open()
  await showMode(page, 'full')
  await button(page, '暗色模式').click()
  await button(page, 'EN').click()
  await page.setViewportSize({ width: 390, height: 844 })
  await tab(page, 'gallery')
  const toggle = button(page, 'Search & chapters')
  assert.equal(await toggle.getAttribute('aria-expanded'), 'false')
  assert.equal(await page.locator('.paper-search').isVisible(), false)
  const first = await page.locator('.memory-tile').first().boundingBox()
  assert.ok(first && first.y < 430, `390 像素屏幕首图纵坐标 ${first?.y}`)
  await status(page, 'missing')
  await toggle.click()
  await chapter(page, 'zch1')
  await search(page, 'The Hero and the Princess 1-3')
  await toggle.click()
  await page.setViewportSize({ width: 320, height: 650 })
  assert.equal(await page.locator('[data-memory]').count(), 1)
  await item(page, 'zch1_3').click()
  await title(page, /The Hero and the Princess 1-3/)
  await assertMobileWidth(page)
  await close(page)
  await tab(page, 'achievements')
  await page.locator('[data-award=ACH_SOULS]').click()
  await title(page, /The Real Slay the Princess Starts Here/)
  await assertMobileWidth(page)
  await close(page)
  await page.locator('[data-award=ACH_APOTH_GRACE]').click()
  await title(page, /Grace/)
  const grace = page.locator('dialog[open]')
  assert.match(await grace.innerText(), /Reach .*Apotheosis from .*Tower\./)
  assert.doesNotMatch(await grace.innerText(), /Run unrecorded|entrance to verify|View in run planner/)
  await assertMobileWidth(page)
  await close(page)
  await tab(page, 'plan')
  await button(page, 'Import a game save').waitFor()
  assert.deepEqual(
    await page
      .locator('.progress-setup, .progress-setup button')
      .evaluateAll((nodes) =>
        nodes.filter((node) => node.scrollWidth > node.clientWidth + 2).map((node) => node.className),
      ),
    [],
  )
  await page.close()
  console.log(`✓ 英文暗色 320/390 像素布局，390 像素首图 y=${Math.round(first.y)}`)
}

async function collectionReminders() {
  const page = await open()
  const undo = page.locator('[data-album-undo]')
  const dismiss = page.getByRole('button', { name: '关闭撤销提示' })
  await tab(page, 'achievements')
  const award = mark(page, 'ACH_HAPPY_GAMES')
  await award.click()
  await undo.waitFor()
  assert.equal(await dismiss.count(), 1)
  await dismiss.click()
  assert.equal(await undo.count(), 0)
  assert.equal(await award.getAttribute('aria-checked'), 'true')
  await tab(page, 'gallery')
  await chapter(page, 'zch1')
  assert.equal(await undo.count(), 0)
  const memory = mark(page, 'zch1_1')
  await memory.click()
  await undo.waitFor()
  await dismiss.click()
  assert.equal(await page.locator('.album-undo').count(), 0)
  assert.equal(await memory.getAttribute('aria-checked'), 'true')
  await memory.click()
  await undo.click()
  await page.locator('[data-mark="zch1_1"][aria-checked=true]').waitFor()
  assert.equal(await undo.count(), 0)
  await tab(page, 'achievements')
  assert.equal(await award.getAttribute('aria-checked'), 'true')
  await page.close()
  console.log('✓ 关闭收集撤销提示保留勾选，下一次标记可独立撤销')
}

async function relatedCollection() {
  const page = await open()
  await tab(page, 'achievements')
  await chapter(page, 'thorn')
  await status(page, 'missing')
  await search(page, '真爱之吻')
  const award = page.locator('[data-award=ACH_THORN_KISS]')
  const dialog = page.locator('dialog')
  await award.click()
  const sameTrigger = dialog.locator('[data-event-relation=together]')
  assert.deepEqual(
    await sameTrigger
      .locator('[data-linked-memory]')
      .evaluateAll((nodes) => nodes.map((node) => node.dataset.linkedMemory).sort()),
    ['thorn_15', 'thorn_16'],
  )
  await sameTrigger.locator('[data-linked-memory=thorn_15]').click()
  await titleIsMemory(page, 'thorn_15')
  assert.equal(await dialog.locator('[data-related-item=thorn_15]').count(), 0)
  await page.keyboard.press('Escape')
  await title(page, /真爱之吻/)
  await dialog.locator('[data-track-map]').click()
  await page.locator('.map-tracking-copy').waitFor()
  assert.match(await page.locator('.map-tracking-copy').innerText(), /真爱之吻/)
  await page.locator('.inspector [data-linked-memory=thorn_15]').first().click()
  await dialog.locator('[data-mark=thorn_15]').click()
  await dialog.locator('[data-mark=thorn_15][aria-checked=true]').waitFor()
  assert.equal(await dialog.locator('[data-track-map]').innerText(), '切换追踪')
  await dialog.locator('[data-return-source]').click()
  assert.equal(await page.locator('.paper-search input').inputValue(), '真爱之吻')
  assert.equal(await page.locator('[data-filter=missing]').getAttribute('aria-pressed'), 'true')
  assert.equal(await award.evaluate((item) => document.activeElement === item), true)
  assert.equal(await mark(page, 'ACH_THORN_KISS').getAttribute('aria-checked'), 'false')
  await page.locator('[data-album-undo]').click()
  await tab(page, 'gallery')
  await chapter(page, 'thorn')
  assert.equal(await mark(page, 'thorn_15').getAttribute('aria-checked'), 'false')
  assert.equal(await mark(page, 'thorn_16').getAttribute('aria-checked'), 'false')
  await page.close()
  console.log('✓ 按同次触发反查、保留追踪、恢复筛选焦点和撤销单格')
}

async function creditChecklist() {
  const page = await open()
  await tab(page, 'achievements')
  const award = page.locator('[data-award=ACH_CREDITS]')
  await award.click()
  await page.locator('dialog .dialog-actions .ink').click()
  const list = page.locator('[data-album-checklist=endings]')
  await list.waitFor()
  assert.doesNotMatch(await list.innerText(), /条件待核对|本轮可达|以后周目/)
  assert.equal(await list.locator('[data-award=ACH_GOOD]').count(), 0)
  await button(list, '选择一个结局').click()
  await list.locator('[data-checklist-entry=ACH_END_SLAY]').click()
  await list.locator('[data-checklist-entry=ACH_END_SLAY]').click()
  await page.locator('.walk-guide-tracking .target-label').click()
  const alternative = page.locator('dialog [data-event-relation=exclusive]')
  assert.doesNotMatch(await alternative.innerText(), /当前条件冲突|条件待核对/)
  assert.match(await alternative.innerText(), /至少两次残酷回应/)
  assert.equal(await alternative.locator('[data-related-item=ACH_END_SLAY_ALT]').count(), 1)
  await close(page)
  await page.locator('[data-return-checklist]').first().click()
  await list.locator('[data-return-source]').click()
  assert.equal(await award.evaluate((item) => document.activeElement === item), true)
  await page.close()
  console.log('✓ 正常片尾清单、互斥条件和原成就焦点')
}

async function galleryChecklist() {
  const page = await open()
  const lastCell = 'thorn_15'
  const knownImages = [...memories.keys()].filter((id) => id !== lastCell)
  await seedProgress(page, { images: knownImages })
  await tab(page, 'achievements')
  await page.locator('[data-award=ACH_GALLERY_FIXED]').click()
  await page.locator('dialog .dialog-actions .ink').click()
  const list = page.locator('[data-album-checklist=gallery]')
  const counter = list.locator('[data-checklist-total=cumulative] strong')
  await list.waitFor()
  assert.equal(await counter.innerText(), `${knownImages.length} / ${memories.size}`)
  assert.equal(await list.locator('[data-checklist-entry]').count(), 1)
  await mark(page, lastCell).click()
  await list.locator('[data-checklist-empty]').waitFor()
  assert.equal(await counter.innerText(), `${memories.size} / ${memories.size}`)
  const galleryAward = list.locator('[data-mark=ACH_GALLERY_FIXED]')
  assert.equal(await galleryAward.getAttribute('aria-checked'), 'false')
  await galleryAward.click()
  await list.locator('[data-mark=ACH_GALLERY_FIXED][aria-checked=true]').waitFor()
  assert.equal(await galleryAward.getAttribute('aria-checked'), 'true')
  await list.locator('[data-return-source]').click()
  await tab(page, 'gallery')
  await chapter(page, 'thorn')
  await mark(page, lastCell).click()
  await tab(page, 'achievements')
  await page.locator('[data-award=ACH_GALLERY_FIXED]').click()
  await page.locator('dialog [data-follow-guide]').click()
  assert.equal(await counter.innerText(), `${knownImages.length} / ${memories.size}`)
  assert.equal(await galleryAward.getAttribute('aria-checked'), 'true')
  await list.locator('[data-checklist-entry=' + lastCell + ']').waitFor()
  await page.close()
  console.log('✓ 记忆缺项清单显示实际格数，集齐后单独确认成就')
}

async function collectionProgress(language) {
  const page = await open()
  if (language === 'en') await button(page, 'EN').click()
  await tab(page, 'plan')
  await page.locator('[data-plan-tab=plans]').click()
  await page.locator('[data-collection-plan]').click()
  const expected = [...memories.keys(), ...awards.map((award) => award.id)].sort()
  const rows = page.locator('[data-plan-item]')
  const ids = await rows.evaluateAll((items) => items.map((item) => item.dataset.planItem))
  assert.deepEqual(ids.sort(), expected)
  const markers = [
    'data-entry-state',
    'data-preview-progress',
    'data-empty-returns',
    'data-event-status',
    'data-action-condition',
    'data-condition',
  ]
  const hintPatterns = [
    ...Object.values(chapterAdvice),
    ...Object.values(eventStatusLabels),
    conditionText.unknown,
    plannerLabels.verifyEntries,
    albumLabels.endingAvailable,
    albumLabels.endingLater,
    albumLabels.missingReturns,
    albumLabels.nextThreshold,
    replayText.recordedPath,
  ]
    .flat()
    .map((label) =>
      label
        .split(/\{\w+\}/)
        .map(RegExp.escape)
        .join('[^\\r\\n]+?'),
    )
  const sampleHints = chapterAdvice.active.map((label, index) =>
    label.replace('{chapter}', chapters.get('witch').title[index]),
  )
  const findings = await rows.evaluateAll(
    async (items, { markers, hintPatterns, sampleHints }) => {
      const issues = []
      const selector = markers.map((attribute) => `[${attribute}]`).join(', ')
      const wording = new RegExp(hintPatterns.join('|'), 'i')
      const personalHint = (node) =>
        node.textContent.match(wording)?.[0] ??
        (node.matches(selector) || node.querySelector(selector) ? '显示个人进度' : undefined)

      const sample = document.createElement('div')
      const hint = sample.appendChild(document.createElement('p'))
      if (personalHint(sample)) throw Error('空白收集提示触发误报')
      for (const label of sampleHints) {
        hint.textContent = label
        if (personalHint(sample) !== label) throw Error('未识别双语个人周目提示：' + label)
      }
      hint.textContent = ''
      for (const attribute of markers) {
        hint.setAttribute(attribute, '')
        if (!personalHint(sample)) throw Error('未识别个人周目提示结构：' + attribute)
        hint.removeAttribute(attribute)
      }

      for (const item of items) {
        const id = item.dataset.planItem
        item.querySelector('[data-goal]').click()
        await new Promise(requestAnimationFrame)
        const dialog = document.querySelector('dialog[open]')
        if (!dialog?.querySelector(`[data-mark="${id}"]`)) throw Error('未打开收集项 ' + id)
        if (!dialog.querySelector('[data-follow-guide]')?.textContent.trim())
          issues.push([id, '缺少跟随入口'])
        const match = personalHint(item) ?? personalHint(dialog)
        if (match) issues.push([id, match])
        const origins = (node) => Array.from(node?.options ?? [], (option) => option.value).sort()
        const goalOptions = origins(item.querySelector('select'))
        const detailOptions = origins(dialog.querySelector('[data-preview-entry]'))
        if (goalOptions.join() !== detailOptions.join()) issues.push([id, goalOptions, detailOptions])
        dialog.querySelector('.preview-heading .tools > button:last-child').click()
        await new Promise(requestAnimationFrame)
        if (document.querySelector('dialog[open]')) throw Error('未关闭收集项 ' + id)
      }
      return issues
    },
    { markers, hintPatterns, sampleHints },
  )
  assert.deepEqual(findings, [])
  await page.close()
  console.log(
    `✓ ${language} 逐项核对 ${awards.length} 个成就和 ${memories.size} 格记忆，默认仅显示攻略条件和可选来路`,
  )
}

async function assertMobileWidth(page) {
  const overflow = await page
    .locator('.album-page, .catalog-filters, .section-title, dialog, .preview-heading, .detail-scroll')
    .evaluateAll((nodes) =>
      nodes.filter((node) => node.scrollWidth > node.clientWidth + 2).map((node) => node.className),
    )
  assert.deepEqual(overflow, [])
}

try {
  await collectionReminders()
  await previewOrder()
  await guarded()
  await relatedCollection()
  await creditChecklist()
  await galleryChecklist()
  for (const language of ['zh', 'en']) await collectionProgress(language)
  await mobile()
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
