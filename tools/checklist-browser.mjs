import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { deflateSync } from 'node:zlib'
import { chromium } from 'playwright-core'
import { blankProgress, chapters, memories, totals } from '../src/domain/catalog.ts'
import { exportNotes } from '../src/domain/import.ts'
import { blankRun, LAST_EMPTY, startRun } from '../src/domain/planner.ts'
import { dissolveReturnOption } from '../src/domain/return-guide.ts'
import { seedProgress } from './browser-actions.mjs'

const entry = process.argv[2] ?? 'web-dist/index.html'
const address = /^https?:\/\//.test(entry) ? entry : pathToFileURL(resolve(entry)).href
const executablePath = [
  process.env.GUIDE_BROWSER,
  ...[process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA]
    .filter(Boolean)
    .flatMap((root) => [
      join(root, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      join(root, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    ]),
].find((path) => path && existsSync(path))
assert.ok(executablePath, '请使用 GUIDE_BROWSER 指定 Edge 或 Chrome 的可执行文件。')

const browser = await chromium.launch({ executablePath })
const page = await browser.newPage({ viewport: { width: 1260, height: 900 }, reducedMotion: 'reduce' })
page.setDefaultTimeout(8000)
const errors = []
page.on('pageerror', (error) => errors.push(error.message))

const galleryId = 'ACH_GALLERY_FIXED'
const creditsId = 'ACH_CREDITS'
const midpoint = 'ztlq_9'
const firstChapter = 'zch1_13'
const fileCount = totals.images - 1 + ' / ' + totals.images
const fullCount = totals.images + ' / ' + totals.images
const gallery = page.locator('[data-album-checklist=gallery]')
const endings = page.locator('[data-album-checklist=endings]')
const award = (id) => page.locator('[data-award=' + id + ']')
const button = (container, name) => container.getByRole('button', { name, exact: true })
const checklistEntry = (container, id) => container.locator('[data-checklist-entry=' + id + ']')
const count = (basis) => gallery.locator('[data-checklist-total=' + basis + '] strong')
const openProgress = () => page.locator('.progress-launch').click()
const closeProgress = async () => {
  await page.keyboard.press('Escape')
  await page.locator('dialog[open]').waitFor({ state: 'hidden' })
}

function makeRecord(missing, groupKey) {
  const fields = [
    ['gallery_unlocked', true],
    ...Array.from(chapters.keys(), (key) => [key + '_flag', key !== groupKey]),
    ...Array.from(memories.keys(), (id) => ['gallery_' + id, id !== missing]),
  ]
  const words = fields.flatMap(([key, value]) => {
    const text = Buffer.from(key)
    const length = Buffer.alloc(4)
    length.writeUInt32LE(text.length)
    return [Buffer.from('X'), length, text, Buffer.from([value ? 136 : 137])]
  })
  return {
    name: 'persistent',
    mimeType: 'application/octet-stream',
    buffer: deflateSync(
      Buffer.concat([Buffer.from([128, 2]), Buffer.from('}('), ...words, Buffer.from('u.')]),
    ),
  }
}

async function upload(file, apply) {
  await openProgress()
  await page.locator('input[type=file]').setInputFiles(file)
  await page.locator('[data-import-preview]').waitFor()
  if (apply) {
    await page.locator('[data-import-go]').click()
    await page.locator('[data-import-preview]').waitFor({ state: 'hidden' })
  }
}

function makeBackup(images) {
  return {
    name: 'backup.json',
    mimeType: 'application/json',
    buffer: Buffer.from(exportNotes({ ...blankProgress(), images }, blankRun(), {})),
  }
}

async function startChecklist(id, label, container) {
  await page.locator('[data-page=achievements]').click()
  await page.locator('[data-filter=missing]').click()
  await award(id).click()
  const dialog = page.locator('dialog[open]')
  const show = button(dialog, '显示解锁方法')
  if (await show.isVisible()) await show.click()
  await button(dialog, id === galleryId ? '查看缺失记忆' : '选择片尾路线').click()
  await container.waitFor()
  assert.equal(await container.locator('[data-checklist-result]').innerText(), label)
}

try {
  await page.goto(address)
  const welcome = page.locator('[data-welcome] [data-reading-mode=full]')
  await welcome.click()
  await startChecklist(galleryId, '记忆缺项清单', gallery)
  await upload(makeRecord(midpoint), true)
  await closeProgress()
  assert.equal(await count('cumulative').innerText(), fileCount)
  assert.equal(await count('file').innerText(), fileCount)
  await upload(makeBackup([]), false)
  assert.equal(await page.locator('[data-import-kind=images]').isDisabled(), true)
  assert.equal(await page.locator('[data-import-go]').isDisabled(), true)
  await closeProgress()
  await upload(makeBackup([firstChapter]), true)
  await closeProgress()
  assert.equal(await count('cumulative').innerText(), fileCount)
  assert.equal(await count('file').innerText(), fileCount)
  await checklistEntry(gallery, midpoint).click()
  const emptyReturn = page.locator('[data-return-guide]')
  await button(emptyReturn, '从新游戏开始记录').click()
  const adversary = 'adversary'
  await emptyReturn.locator(`[data-follow-return="${adversary}"]`).click()
  await emptyReturn.locator('[data-return-option="adversary_1_start:247"]').click()
  const nextReturnChoice = emptyReturn.locator('[data-return-option="script:1745"]')
  await nextReturnChoice.waitFor()
  await page.reload()
  await nextReturnChoice.waitFor()
  await button(emptyReturn, '查看本章地图').click()
  await page.locator('.map-tracking-copy').filter({ hasText: '中点 2-4' }).waitFor()
  await page.locator('.map-tracking [data-return-checklist]').waitFor({ state: 'attached' })
  await page.locator('[data-page=guide]').click()
  await nextReturnChoice.waitFor()
  await page.locator('[data-return-checklist]').first().click()
  await gallery.waitFor()
  assert.ok(await checklistEntry(gallery, midpoint).evaluate((node) => node === document.activeElement))
  await gallery.locator('[data-return-source]').click()
  assert.ok(await award(galleryId).evaluate((node) => node === document.activeElement))

  await startChecklist(galleryId, '记忆缺项清单', gallery)
  await upload(makeRecord(firstChapter), false)
  await closeProgress()
  await checklistEntry(gallery, midpoint).waitFor()
  await upload(makeRecord(firstChapter), true)
  await closeProgress()
  assert.equal(await count('cumulative').innerText(), fullCount)
  assert.equal(await count('file').innerText(), fileCount)
  await checklistEntry(gallery, firstChapter).waitFor()
  await upload(makeRecord(undefined, 'zch1'), true)
  await closeProgress()
  await gallery.locator('[data-checklist-closed]').waitFor()
  await upload(makeRecord(), true)
  await closeProgress()
  await gallery.locator('[data-checklist-verified]').waitFor()
  assert.equal(await gallery.locator('[data-mark=' + galleryId + ']').getAttribute('aria-checked'), 'false')
  await openProgress()
  await page.locator('[data-undo]').click()
  await page.locator('[data-undo]').waitFor({ state: 'hidden' })
  await closeProgress()
  await gallery.locator('[data-checklist-closed]').waitFor()
  await gallery.locator('[data-return-source]').click()

  await startChecklist(creditsId, '能播放正常片尾的结局', endings)
  await button(endings, '选择一个结局').click()
  const creditIds = await endings
    .locator('ul [data-checklist-entry]')
    .evaluateAll((items) => items.map((item) => item.dataset.checklistEntry))
  assert.equal(new Set(creditIds).size, 7)
  await checklistEntry(endings, 'ACH_END_FREE1').click()
  const mark = endings.locator('[data-mark=' + creditsId + ']')
  assert.equal(await mark.count(), 0)
  await button(endings, '我已进入片尾').click()
  await endings.locator('ul [data-checklist-entry=ACH_END_FREE1]').click()
  await endings.locator('[data-current-credits]').waitFor()
  await button(endings, '换一个结局').click()
  await endings.locator('ul [data-checklist-entry=ACH_END_FREE1]').click()
  await button(endings, '撤回片尾确认').click()
  await endings.locator('[data-current-credits]').waitFor({ state: 'hidden' })
  await checklistEntry(endings, 'ACH_END_FREE1').waitFor()
  assert.equal(await mark.count(), 0)
  await button(endings, '换一个结局').click()
  await checklistEntry(endings, 'ACH_END_VOID').click()
  await checklistEntry(endings, 'ACH_END_VOID').click()
  await emptyReturn.waitFor()
  await seedProgress(page, {
    run: {
      ...startRun(),
      empty: LAST_EMPTY,
      returnHistory: { reported: LAST_EMPTY, pending: [], phase: 'awaitingChoice' },
    },
  })
  await emptyReturn.locator(`[data-return-option="${dissolveReturnOption}"]`).click()
  await emptyReturn.locator('[data-return-final=dissolved]').waitFor()
  assert.equal(await mark.count(), 0)
  await page.reload()
  await emptyReturn.locator('[data-return-final=dissolved]').waitFor()
  assert.equal(await mark.count(), 0)
  await emptyReturn.locator('[data-return-result]').click()
  await endings.locator('[data-current-credits]').waitFor()
  assert.equal(await mark.getAttribute('aria-checked'), 'false')
  await page.locator('[data-return-checklist]').first().click()
  await endings.waitFor()
  await endings.locator('[data-current-credits]:focus').waitFor()
  await seedProgress(page, { run: startRun() })
  await button(endings, '选择一个结局').click()
  await endings.locator('ul [data-checklist-entry=ACH_END_VOID]').click()
  await checklistEntry(endings, 'ACH_END_VOID').waitFor()
  await button(endings, '我已进入片尾').click()
  await button(endings, '第一章「好结局」').click()
  assert.match(await endings.getByRole('status').innerText(), /不满足/)
  for (const id of creditIds) {
    const choice = endings.locator('ul [data-checklist-entry=' + id + ']')
    if (await endings.locator('[data-current-credits]').count()) {
      await button(endings, '换一个结局').click()
      await choice.click()
    }
    await button(endings, '我已进入片尾').click()
    const title = (await choice.locator('strong').innerText()).trim()
    await choice.click()
    await endings.locator('[data-current-credits]').filter({ hasText: title }).waitFor()
    assert.equal(await mark.getAttribute('aria-checked'), 'false')
  }
  await mark.click()
  await mark.and(page.locator('[aria-checked=true]')).waitFor()
  for (const [id, list] of [
    [creditsId, endings],
    [galleryId, gallery],
  ]) {
    await page.goto(new URL('#achievement=' + id + '&lang=zh&view=guide', address).href)
    await page.locator('[data-shared-follow]').click()
    await list.waitFor()
    assert.equal(await page.locator('.walk-sequence').count(), 0)
  }
  console.log('✓ 两份全局清单的分享链接各自打开片尾或画廊清单')
  assert.deepEqual(errors, [])
  console.log('✓ 单份画廊证据、逐层返回、七种片尾、改选及手动成就确认')
} finally {
  await browser.close()
}
