import assert from 'node:assert/strict'
import { access, readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { deflateSync } from 'node:zlib'
import { chromium } from 'playwright-core'
import {
  blankProgress,
  chapters,
  detailSteps,
  memories,
  progressKinds,
  states,
} from '../src/domain/catalog.ts'
import { exportNotes } from '../src/domain/import.ts'
import { record, startRun } from '../src/domain/planner.ts'
import {
  beginOpening,
  confirmScriptTurn,
  restoreScriptWalk,
  scriptTurns,
  scriptWalkKey,
} from '../src/domain/route-session.ts'
import { walkContextKey } from '../src/domain/walk-progress.ts'

const DATABASE = 'stp-guide-progress'
const STORES = ['collections', 'run', 'walk']
const WAIT_MS = 8000
const STARTUP_MS = 30000
const entry = process.argv[2] ?? 'web-dist/index.html'
const address = /^https?:/.test(entry) ? entry : pathToFileURL(resolve(entry)).href
const browserRoots = [
  process.env.LOCALAPPDATA,
  process.env.USERPROFILE && join(process.env.USERPROFILE, 'AppData', 'Local'),
  process.env.ProgramFiles,
  process.env['ProgramFiles(x86)'],
]
const candidates = [
  process.env.GUIDE_BROWSER,
  ...browserRoots
    .filter(Boolean)
    .flatMap((root) => [
      join(root, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      join(root, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    ]),
]
let executablePath
for (const path of candidates.filter(Boolean)) {
  try {
    await access(path)
    executablePath = path
    break
  } catch {}
}
if (!executablePath) throw new Error('请将 GUIDE_BROWSER 设为 Chrome 或 Edge 可执行文件。')

const browser = await chromium.launch({ executablePath, headless: true })
const context = await browser.newContext({
  viewport: { width: 1260, height: 900 },
  reducedMotion: 'reduce',
})
context.setDefaultTimeout(WAIT_MS)
const errors = []
context.on('page', (page) => page.on('pageerror', (error) => errors.push(error.message)))

const launch = (page) => page.locator('.progress-launch').click()
const show = (page, tab) => page.locator('[data-page=' + tab + ']').click()
const checkbox = (page, id) => page.locator('[data-mark=' + id + ']').first()
const clicked = async (page, id, checked) => {
  await checkbox(page, id).click()
  await page.waitForFunction(
    ([id, checked]) =>
      document.querySelector('[data-mark=' + id + ']')?.getAttribute('aria-checked') === String(checked),
    [id, checked],
  )
}
const close = async (page) => {
  await page.keyboard.press('Escape')
  await page.locator('dialog[open]').waitFor({ state: 'hidden' })
}
const activate = (button) => button.press('Enter')
const focused = (locator) => locator.evaluate((element) => element === document.activeElement)
const first = 'zch1_1'
const second = 'zch1_2'
const firstBadge = 'ACH_RAZOR'
const queriedBadge = 'ACH_MIRROR_BREAK'
const walkKey = walkContextKey({ key: 'witch', origin: '', track: null })
const witchStart = detailSteps('witch')[0].id
const walk = {
  revision: 500,
  start: { kind: 'route', stepId: witchStart },
  cursor: witchStart,
  history: [],
}
const importedRun = startRun()
const backup = {
  name: '攻略备份.json',
  mimeType: 'application/json',
  buffer: Buffer.from(
    exportNotes({ ...blankProgress(), images: [second] }, importedRun, { [walkKey]: walk }),
  ),
}

function pickle(fields) {
  const string = (value) => {
    const text = Buffer.from(value)
    const size = Buffer.alloc(4)
    size.writeUInt32LE(text.length)
    return [Buffer.from('X'), size, text]
  }
  const payload = Object.entries(fields).flatMap(([name, value]) => [
    ...string(name),
    ...(typeof value === 'string'
      ? string(value)
      : [
          Buffer.from(
            typeof value === 'number'
              ? [0x4b, value]
              : [value === true ? 0x88 : value === false ? 0x89 : 0x4e],
          ),
        ]),
  ])
  return Buffer.concat([Buffer.from([0x80, 2]), Buffer.from('}('), ...payload, Buffer.from('u.')])
}

function persistent(omit) {
  assert.ok(memories.has(omit), `画廊样例应省略目录中的记忆 ${omit}`)
  const fields = Object.fromEntries([
    ['gallery_unlocked', true],
    ...[...chapters.keys()].map((key) => [key + '_flag', true]),
    ...[...memories.keys()].map((id) => ['gallery_' + id, id !== omit]),
  ])
  return { name: 'persistent', mimeType: 'application/octet-stream', buffer: deflateSync(pickle(fields)) }
}

function saveSlot(count, active, encounters = { prisoner: true }) {
  const log = pickle({
    'store.first_mound': null,
    'store.loops_finished': 0,
    'store.loops_destroyed': count,
    ...Object.fromEntries(
      Object.entries(encounters).map(([key, encountered]) => [
        'store.' + key + '_encountered',
        encountered,
      ]),
    ),
    ...(active ? { 'store.current_princess': active } : {}),
  })
  const name = Buffer.from('log')
  const local = Buffer.alloc(30)
  const central = Buffer.alloc(46)
  const footer = Buffer.alloc(22)
  local.writeUInt32LE(0x04034b50)
  local.writeUInt32LE(log.length, 18)
  local.writeUInt16LE(name.length, 26)
  central.writeUInt32LE(0x02014b50)
  central.writeUInt32LE(log.length, 20)
  central.writeUInt16LE(name.length, 28)
  footer.writeUInt32LE(0x06054b50)
  footer.writeUInt16LE(1, 10)
  footer.writeUInt32LE(central.length + name.length, 12)
  footer.writeUInt32LE(local.length + name.length + log.length, 16)
  return {
    name: '合成记录.save',
    mimeType: 'application/octet-stream',
    buffer: Buffer.concat([local, name, log, central, name, footer]),
  }
}

async function ignoreUpdates(page) {
  await page.addInitScript((database) => {
    window.BroadcastChannel = class extends BroadcastChannel {
      constructor(name) {
        if (name === database) throw new DOMException('测试窗口接收延迟', 'SecurityError')
        super(name)
      }
    }
    window.addEventListener('focus', (event) => event.stopImmediatePropagation(), true)
    document.addEventListener('visibilitychange', (event) => event.stopImmediatePropagation(), true)
  }, DATABASE)
}
async function abortAfterWrite(page, store) {
  await page.evaluate((name) => {
    const put = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (...args) {
      const request = put.apply(this, args)
      if (this.name === name)
        request.addEventListener('success', () => this.transaction.abort(), { once: true })
      return request
    }
    window.resumeProgressWrites = () => {
      IDBObjectStore.prototype.put = put
    }
  }, store)
}
const resumeWrites = (page) => page.evaluate(() => window.resumeProgressWrites())

async function open(page) {
  await page.goto(address, { waitUntil: 'commit', timeout: STARTUP_MS })
  try {
    await page.locator('[data-welcome],.shell').first().waitFor({ timeout: STARTUP_MS })
  } catch (error) {
    throw Error(['进度测试页面未加载', ...errors].join('\n'), { cause: error })
  }
  if (await page.locator('[data-welcome]').count())
    await page.locator('[data-welcome] [data-reading-mode=full]').click()
  await page.locator('.progress-launch').waitFor({ state: 'attached' })
}

async function snapshot(page) {
  return page.evaluate(
    async ({ name, stores }) => {
      const database = await new Promise((resolve, reject) => {
        const request = indexedDB.open(name)
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      })
      const transaction = database.transaction(stores, 'readonly')
      const done = new Promise((resolve, reject) => {
        transaction.oncomplete = resolve
        transaction.onabort = () => reject(transaction.error)
      })
      const result = await Promise.all(
        stores.map(
          (store) =>
            new Promise((resolve, reject) => {
              const request = transaction.objectStore(store).getAll()
              request.onsuccess = () => resolve(request.result)
              request.onerror = () => reject(request.error)
            }),
        ),
      )
      await done
      database.close()
      return result
    },
    { name: DATABASE, stores: STORES },
  )
}

async function holdRunWrites(page) {
  await page.evaluate(
    (name) =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open(name)
        open.onerror = () => reject(open.error)
        open.onsuccess = () => {
          const connection = open.result
          const transaction = connection.transaction('run', 'readwrite')
          const store = transaction.objectStore('run')
          const finished = new Promise((done) => {
            transaction.oncomplete = () => {
              connection.close()
              done()
            }
          })
          let held = true
          window.releaseRunWrites = () => {
            held = false
            return finished
          }
          const keepActive = () => {
            const read = store.count()
            read.onsuccess = () => {
              if (held) keepActive()
              resolve()
            }
            read.onerror = () => reject(read.error)
          }
          keepActive()
        }
      }),
    DATABASE,
  )
}

const plannerButton = (page, name) => page.getByRole('button', { name, exact: true })
const plannerSlots = (page) => page.locator('.plan-slot.filled')
const clearRunPrompt = '清除这次游戏的记录'
const confirmClearRun = '确认清除这次游戏的记录'
const newRunPrompt = '新周目'
const confirmNewRun = '确认另起周目'
const openRunManagement = (page) => page.locator('[data-run-management] > summary').click()
async function openProgressManagement(page) {
  const management = page.locator('[data-progress-management]')
  if ((await management.getAttribute('open')) === null) await management.locator('summary').click()
}

async function openPlanner(page) {
  await open(page)
  await show(page, 'plan')
  await page.locator('[data-run-status]').waitFor()
}

async function startPlannerRun(page) {
  await plannerButton(page, '从「新游戏」开始记录').click()
  await plannerButton(page, '确认开始记录').click()
  await page.locator('[data-run-status=started]').waitFor()
}

async function verifyProgressEntry() {
  const viewport = { width: 390, height: 844 }
  const profile = await browser.newContext({ viewport, reducedMotion: 'reduce' })
  try {
    const page = await profile.newPage()
    page.setDefaultTimeout(WAIT_MS)
    page.on('pageerror', (error) => errors.push(error.message))
    await openPlanner(page)
    const progressButton = page.locator('.book-line').getByRole('button', { name: '进度与存档' })
    await progressButton.click()
    const dialog = page.locator('dialog[open]')
    const empty = dialog.locator('[data-progress-entry=empty]')
    assert.match(await empty.innerText(), /persistent.*\.save.*JSON/s)
    assert.match(await empty.innerText(), /仅在本机/)
    assert.equal(await dialog.getByRole('button', { name: '导出攻略备份' }).isVisible(), false)
    const before = await snapshot(page)
    await dialog.locator('input[type=file]').setInputFiles(backup)
    const preview = dialog.locator('[data-import-preview]')
    await preview.getByRole('button', { name: '取消', exact: true }).click()
    assert.deepEqual(await snapshot(page), before)
    await close(page)

    await startPlannerRun(page)
    await pickDelivery(page, 'tower', 'tower', 'tower-submit')
    const delivery = page.locator('[data-deliver]')
    const bounds = await delivery.boundingBox()
    assert.ok(
      bounds && bounds.y >= 0 && bounds.y + bounds.height <= viewport.height,
      '首屏完整显示交付操作',
    )
    assert.equal(await plannerButton(page, clearRunPrompt).isVisible(), false)
    assert.equal(await page.locator('[data-pick=cruel]').isVisible(), false)
    await deliver(page, 1)
    const delivered = await snapshot(page)
    await page.locator('[data-run-forecast] > summary').click()
    assert.equal(await page.locator('[data-pick=cruel]').isVisible(), false)
    assert.match(await page.locator('[data-run-forecast]').innerText(), /结局推演/)
    assert.deepEqual(await snapshot(page), delivered)
    await openRunManagement(page)
    await plannerButton(page, clearRunPrompt).click()
    assert.match(await page.locator('[data-run-management]').innerText(), /攻略累计.*跟随/s)
    await page.locator('[data-run-management]').getByRole('button', { name: '取消', exact: true }).click()
    assert.deepEqual(await snapshot(page), delivered)
    await plannerButton(page, '撤销').click()
    await plannerSlots(page).first().waitFor({ state: 'hidden' })
    await progressButton.click()
    assert.equal(
      await dialog
        .locator('[data-progress-entry=recorded]')
        .getByRole('button', { name: '导出攻略备份' })
        .isVisible(),
      true,
    )
    console.log('✓ 手机首屏交付，查看推演与取消管理保持周目，进度入口随已保存数据更新')
  } finally {
    await profile.close()
  }
}

async function pickDelivery(page, origin, chapter, outcome) {
  await page.locator('[data-pick=origin]').selectOption(origin)
  await page.locator('[data-pick=chapter]').selectOption(chapter)
  await page.locator('[data-pick=outcome]').selectOption(outcome)
}

async function deliver(page, count) {
  await page.locator('[data-deliver]').click()
  await plannerSlots(page)
    .nth(count - 1)
    .waitFor()
}

async function verifyPlannerImportAndUndo(page) {
  await pickDelivery(page, 'tower', 'tower', 'tower-submit')
  await deliver(page, 1)
  const [, before] = await snapshot(page)
  await openRunManagement(page)
  await plannerButton(page, clearRunPrompt).click()
  await plannerButton(page, confirmClearRun).click()
  await page.locator('[data-run-status=unrecorded]').waitFor()

  const restore = plannerButton(page, '撤销')
  const importSave = plannerButton(page, '导入游戏存档')
  await restore.waitFor()
  assert.equal(await restore.isEnabled(), true)
  assert.equal(await importSave.isVisible(), true, '清除后仍应显示导入游戏存档')
  await importSave.click()
  await page.locator('dialog[open] input[type=file]').waitFor({ state: 'attached' })
  await close(page)
  await holdRunWrites(page)
  try {
    await restore.click()
    assert.equal(await restore.isDisabled(), true)
    assert.equal(await importSave.isDisabled(), true)
  } finally {
    await page.evaluate(() => window.releaseRunWrites())
  }
  await plannerSlots(page).first().waitFor()
  assert.deepEqual((await snapshot(page))[1][0].value, before[0].value)
}

async function verifyPlannerStaleConfirmation(a, profile) {
  const b = await profile.newPage()
  const stale = await profile.newPage()
  await ignoreUpdates(stale)
  await openPlanner(b)
  await openPlanner(stale)
  await openRunManagement(a)
  await openRunManagement(stale)
  await plannerButton(a, newRunPrompt).click()
  await plannerButton(stale, newRunPrompt).click()

  await pickDelivery(b, 'tower', 'tower', 'tower-submit')
  await deliver(b, 1)
  await plannerSlots(a).first().waitFor()
  assert.equal(await plannerButton(a, confirmNewRun).count(), 0, '周目更新后应撤销另起周目的确认')
  assert.equal(await plannerButton(a, newRunPrompt).isEnabled(), true)

  await plannerButton(a, clearRunPrompt).click()
  await pickDelivery(b, 'damsel', 'grey', 'grey-burn')
  await deliver(b, 2)
  await plannerSlots(a).nth(1).waitFor()
  assert.equal(await plannerButton(a, confirmClearRun).count(), 0, '周目更新后应撤销清除周目的确认')
  assert.equal(await plannerButton(a, clearRunPrompt).isEnabled(), true)

  const [, latest] = await snapshot(b)
  await plannerButton(stale, confirmNewRun).click()
  await stale.getByText('其他窗口已更新进度，请核对后重新操作。', { exact: true }).waitFor()
  await plannerSlots(stale).nth(1).waitFor()
  assert.deepEqual((await snapshot(b))[1], latest)
}

async function verifyPlannerPendingWrites(page) {
  await pickDelivery(page, 'tower', 'tower', 'tower-submit')
  await deliver(page, 1)
  await pickDelivery(page, 'damsel', 'grey', 'grey-burn')
  await deliver(page, 2)
  await pickDelivery(page, 'prisoner', 'cage', 'cage-drop')
  await openRunManagement(page)
  await page.locator('[data-run-replies] > summary').click()

  const slots = plannerSlots(page)
  const firstSlot = slots.first()
  const lastSlot = slots.last()
  const moveLater = firstSlot.getByRole('button', { name: '推后' })
  const moveEarlier = lastSlot.getByRole('button', { name: '提前' })
  const removeFirst = firstSlot.getByRole('button', { name: '移除' })
  const removeLast = lastSlot.getByRole('button', { name: '移除' })
  const add = page.locator('[data-deliver]')
  const reply = page.locator('[data-pick=cruel]')
  const greyGoal = await lastSlot.locator('.slot-info').getAttribute('data-goal')
  const [tower, grey] = (await snapshot(page))[1][0].value.slots
  const controls = [
    removeLast,
    moveLater,
    moveEarlier,
    add,
    reply,
    plannerButton(page, '撤销'),
    plannerButton(page, newRunPrompt),
    plannerButton(page, clearRunPrompt),
  ]
  for (const control of controls) assert.equal(await control.isEnabled(), true)

  await holdRunWrites(page)
  try {
    await removeFirst.click()
    for (const control of controls) {
      assert.equal(await control.isDisabled(), true, `保存周目时应停用 ${control}`)
    }
    assert.equal(await slots.count(), 2)
    await show(page, 'gallery')
    await show(page, 'plan')
    assert.equal(await removeLast.isDisabled(), true, '切回规划页面后仍应等待当前周目写入')
  } finally {
    await page.evaluate(() => window.releaseRunWrites())
  }

  await slots.nth(1).waitFor({ state: 'hidden' })
  assert.deepEqual((await snapshot(page))[1][0].value.slots, [grey])
  await plannerButton(page, '撤销').click()
  await slots.nth(1).waitFor()
  assert.deepEqual((await snapshot(page))[1][0].value.slots, [tower, grey])
  await moveLater.click()
  await firstSlot.locator(`[data-goal="${greyGoal}"]`).waitFor()
  await page.locator('[data-run-replies] > summary').click()
  await reply.selectOption('1')
  await page.waitForFunction(() => document.querySelector('[data-pick=cruel]')?.matches(':enabled'))
  const [, edited] = await snapshot(page)
  assert.deepEqual(edited[0].value.slots, [grey, tower])
  assert.equal(edited[0].value.cruel, 1)
  await lastSlot.getByRole('button', { name: '移除' }).click()
  await slots.nth(1).waitFor({ state: 'hidden' })
  await firstSlot.getByRole('button', { name: '移除' }).click()
  await slots.first().waitFor({ state: 'hidden' })
  assert.deepEqual((await snapshot(page))[1][0].value.slots, [])
}

async function continueSlot(page, slot) {
  await launch(page)
  await page.locator('input[type=file]').setInputFiles(slot)
  await page.locator('[data-import-preview]').waitFor()
  const apply = page.locator('[data-import-run]')
  assert.equal(await apply.isEnabled(), true)
  await activate(apply)
  await page.locator('[data-import-preview]').waitFor({ state: 'hidden' })
  await close(page)
}

async function verifyOpeningChoice(page) {
  await continueSlot(page, saveSlot(0, 'spectre', { spectre: false, razor: false }))
  const origin = page.locator('[data-pick=origin]')
  assert.equal(await origin.inputValue(), 'spectre')
  await origin.selectOption('razor')
  const advice = page.locator('#delivery-entry-advice')
  assert.equal(await advice.getAttribute('data-entry-availability'), 'unknown')
  assert.match(await advice.innerText(), /检查脉搏/)
  assert.equal(await page.locator('[data-deliver]').isEnabled(), true)
  await continueSlot(page, saveSlot(0, 'razor', { spectre: false, razor: true }))
  assert.equal(await origin.inputValue(), 'razor')
  assert.equal(await origin.isDisabled(), true)
  const active = (await snapshot(page))[1][0].value.active
  assert.equal(active.key, 'razor')
  assert.equal(active.entryPending, undefined)
}

async function verifyChapterProgress(page) {
  const prisoner = saveSlot(0, 'prisoner', { prisoner: true, cage: false })
  await continueSlot(page, prisoner)
  await continueSlot(page, saveSlot(0, 'cage', { prisoner: true, cage: true }))
  assert.equal(await page.locator('[data-pick=origin]').inputValue(), 'prisoner')
  assert.equal(await page.locator('[data-pick=chapter]').inputValue(), 'cage')
  await launch(page)
  await page.locator('input[type=file]').setInputFiles(prisoner)
  await page.locator('[data-save-conflict]').waitFor()
  assert.equal(await page.locator('[data-import-run]').isDisabled(), true)
  assert.equal((await snapshot(page))[1][0].value.active.key, 'cage')
}

async function verifyPlannerControls() {
  const checks = [
    verifyPlannerImportAndUndo,
    verifyPlannerStaleConfirmation,
    verifyPlannerPendingWrites,
    verifyOpeningChoice,
    verifyChapterProgress,
  ]
  const results = await Promise.allSettled(
    checks.map(async (check) => {
      const profile = await browser.newContext({ reducedMotion: 'reduce' })
      profile.setDefaultTimeout(WAIT_MS)
      profile.on('page', (page) => page.on('pageerror', (error) => errors.push(error.message)))
      try {
        const page = await profile.newPage()
        await openPlanner(page)
        await startPlannerRun(page)
        await check(page, profile)
      } finally {
        await profile.close()
      }
    }),
  )
  const failures = results.flatMap((result) => (result.status === 'rejected' ? [result.reason] : []))
  if (failures.length) throw new AggregateError(failures, '周目规划交互验收失败')
  console.log('✓ 清除周目后可导入和撤销，双窗口刷新确认，等待写入期间停用编辑并可续改')
}

async function verifyScriptRecovery() {
  const profile = await browser.newContext({ reducedMotion: 'reduce' })
  const page = await profile.newPage()
  page.setDefaultTimeout(WAIT_MS)
  page.on('pageerror', (error) => errors.push(error.message))
  try {
    await open(page)
    await launch(page)
    let note = beginOpening()
    for (const option of ['script:1625', 'script:2074']) {
      const turn = scriptTurns(restoreScriptWalk(note)).find((item) => item.action?.option === option)
      note = confirmScriptTurn(note, turn)
    }
    const damaged = structuredClone(note)
    damaged.history.at(-1).transition.events = []
    assert.notDeepEqual(damaged, note)
    const before = await snapshot(page)
    await page.locator('input[type=file]').setInputFiles({
      ...backup,
      buffer: Buffer.from(exportNotes(blankProgress(), startRun(), { [scriptWalkKey]: damaged })),
    })
    await page.locator('[data-progress-message]').filter({ hasText: '请核对第 2 步' }).waitFor()
    assert.equal(await page.locator('[data-import-preview]').count(), 0)
    assert.deepEqual(await snapshot(page), before)
    await page.evaluate(
      async ({ name, key, value }) => {
        const db = await new Promise((resolve, reject) => {
          const request = indexedDB.open(name)
          request.onsuccess = () => resolve(request.result)
          request.onerror = () => reject(request.error)
        })
        const tx = db.transaction('walk', 'readwrite')
        tx.objectStore('walk').put({ key, revision: value.revision, value }, key)
        await new Promise((resolve, reject) => {
          tx.oncomplete = resolve
          tx.onabort = () => reject(tx.error)
        })
        db.close()
      },
      { name: DATABASE, key: scriptWalkKey, value: { ...damaged, revision: 1 } },
    )
    await page.reload()
    await launch(page)
    await openProgressManagement(page)
    const review = page.locator('[data-walk-review]')
    await review.filter({ hasText: '请核对第 2 步' }).waitFor()
    const download = page.waitForEvent('download')
    await page.getByRole('button', { name: '导出攻略备份', exact: true }).click()
    const file = JSON.parse(await readFile(await (await download).path(), 'utf8'))
    assert.deepEqual(file.steps[scriptWalkKey].history, damaged.history)
    await review.getByRole('button', { name: '只保留核对通过的步骤' }).click()
    const current = async () => (await snapshot(page))[2].find((row) => row.key === scriptWalkKey).value
    assert.deepEqual((await current()).history, damaged.history)
    await review.getByRole('button', { name: '确认覆盖这条记录' }).click()
    await review.waitFor({ state: 'hidden' })
    const recovered = await current()
    assert.deepEqual(recovered.history, note.history.slice(0, -1))
    assert.equal(restoreScriptWalk(recovered).context.menu, note.history.at(-1).menu)
    await page.reload()
    await launch(page)
    assert.equal(await review.count(), 0)
    assert.deepEqual(await current(), recovered)
  } finally {
    await profile.close()
  }
}

async function imageReset(page) {
  await launch(page)
  await openProgressManagement(page)
  await page.locator('[data-reset-start]').click()
  const confirm = page.locator('[data-reset-confirm]')
  assert.equal(await confirm.isDisabled(), true)
  assert.equal(await page.locator('[data-reset-kind=images]').isChecked(), false)
  await page.locator('[data-reset-kind=images]').check()
  return confirm
}

async function verifyCollectionResets() {
  const progress = {
    images: [first, second, 'zch1_13'],
    badges: [firstBadge, 'ACH_HAPPY_GAMES'],
    vessels: [states[0].state],
  }
  const sample = {
    ...backup,
    buffer: Buffer.from(exportNotes(progress, importedRun, { [walkKey]: walk })),
  }
  const fresh = await browser.newContext({ reducedMotion: 'reduce' })
  fresh.setDefaultTimeout(WAIT_MS)
  try {
    const page = await fresh.newPage()
    page.on('pageerror', (error) => errors.push(error.message))
    await open(page)
    await launch(page)
    const choose = page.locator('input[type=file]')
    const apply = page.locator('[data-import-go]')
    const reset = page.locator('[data-reset-start]')
    const confirm = page.locator('[data-reset-confirm]')
    const undo = page.locator('[data-reset-undo]')
    const review = page.locator('[data-reset-preview]')
    const compareCounts = async (cleared = []) => {
      const actual = await page.locator('.score-sheet strong').allTextContents()
      assert.deepEqual(
        actual.map((value) => Number.parseInt(value, 10)),
        progressKinds.map((kind) => (cleared.includes(kind) ? 0 : progress[kind].length)),
      )
    }
    const select = async (kinds) => {
      await reset.click()
      assert.equal(await confirm.isDisabled(), true)
      if (kinds.length === progressKinds.length)
        await review.getByRole('button', { name: '全选', exact: true }).click()
      else for (const kind of kinds) await review.locator('[data-reset-kind=' + kind + ']').check()
      const lines = await review.locator('[data-reset-impact] li').allTextContents()
      assert.deepEqual(
        lines.map((line) => Number(line.split('·').at(-1))),
        kinds.map((kind) => progress[kind].length),
      )
    }
    await page.locator('[data-progress-entry=empty]').waitFor()
    assert.equal(await reset.count(), 0)
    await choose.setInputFiles(sample)
    await page.locator('[data-import-select-run]').check()
    await page.locator('[data-import-walk]').check()
    await apply.click()
    await apply.waitFor({ state: 'hidden' })
    await compareCounts()
    await openProgressManagement(page)
    const initial = await snapshot(page)
    const compareStory = async () => assert.deepEqual((await snapshot(page)).slice(1), initial.slice(1))
    const pair = ['images', 'badges']
    await select(pair)
    const downloaded = page.waitForEvent('download')
    await review.locator('.row-opts button').first().click()
    const saved = await readFile(await (await downloaded).path())
    assert.deepEqual(JSON.parse(saved.toString('utf8')).progress, progress)
    await review.getByRole('button', { name: '取消', exact: true }).click()
    assert.deepEqual(await snapshot(page), initial)
    const combinations = progressKinds
      .reduce((groups, kind) => [...groups, ...groups.map((group) => [...group, kind])], [[]])
      .filter((group) => group.length)
    for (const kinds of combinations) {
      await select(kinds)
      await confirm.click()
      await undo.waitFor()
      await compareCounts(kinds)
      await compareStory()
      await undo.click()
      await undo.waitFor({ state: 'hidden' })
      await compareCounts()
      await compareStory()
    }
    await select(pair)
    await confirm.click()
    await undo.waitFor()
    await page.reload({ waitUntil: 'commit' })
    await launch(page)
    await compareCounts(pair)
    assert.equal(await undo.count(), 0)
    await choose.setInputFiles({ ...sample, buffer: saved })
    await apply.filter({ hasText: '仅恢复收集记录' }).waitFor()
    assert.equal(await page.locator('[data-import-select-run]').isChecked(), false)
    await apply.click()
    await apply.waitFor({ state: 'hidden' })
    await compareCounts()
    await compareStory()
    console.log(
      '✓ 空记录、取消、' + combinations.length + ' 种重置组合、撤销、刷新和仅恢复收集，周目与跟随保持原值',
    )
  } finally {
    await fresh.close()
  }
}

async function verifyAlbumProgressControls() {
  const fresh = await browser.newContext({ viewport: { width: 1260, height: 900 } })
  fresh.setDefaultTimeout(WAIT_MS)
  try {
    const page = await fresh.newPage()
    page.on('pageerror', (error) => errors.push(error.message))
    await open(page)
    for (const [tab, kind, id] of [
      ['gallery', 'images', first],
      ['achievements', 'badges', firstBadge],
    ]) {
      await show(page, tab)
      await clicked(page, id, true)
      const before = await snapshot(page)
      const counter = page.locator('.album-page .counter')
      assert.equal(await counter.getAttribute('aria-haspopup'), 'dialog')
      if (tab === 'gallery') await activate(counter)
      else await counter.click()
      const dialog = page.getByRole('dialog', { name: '进度与存档' })
      await dialog.waitFor()
      const category = dialog.locator('[data-progress-category=' + kind + ']')
      assert.equal(await focused(category), true)
      assert.equal(await dialog.locator('[data-reset-preview]').count(), 0)
      await openProgressManagement(page)
      await dialog.locator('[data-reset-start]').click()
      await dialog.locator('[data-reset-preview]').waitFor()
      assert.equal(await dialog.locator('[data-reset-kind]:checked').count(), 0)
      assert.equal(await dialog.locator('[data-reset-confirm]').isDisabled(), true)
      await close(page)
      assert.equal(await focused(counter), true)
      assert.deepEqual(await snapshot(page), before)

      const dismiss = page.getByRole('button', { name: '关闭撤销提示' })
      await activate(dismiss)
      await dismiss.waitFor({ state: 'hidden' })
      assert.equal(await focused(checkbox(page, id)), true)
      assert.deepEqual(await snapshot(page), before)
    }

    await show(page, 'gallery')
    await clicked(page, first, false)
    const dismiss = page.getByRole('button', { name: '关闭撤销提示' })
    await activate(dismiss)
    await page.locator('[data-filter=missing]').click()
    await activate(checkbox(page, first))
    await checkbox(page, first).waitFor({ state: 'hidden' })
    await activate(dismiss)
    assert.equal(await focused(page.locator('[data-memory=' + second + ']')), true)

    await show(page, 'achievements')
    await page.getByRole('textbox', { name: '搜索成就或解锁条件' }).fill(queriedBadge)
    await page.locator('[data-filter=missing]').click()
    await activate(checkbox(page, queriedBadge))
    await page.locator('[data-list-empty]').waitFor()
    await activate(dismiss)
    assert.equal(await focused(page.locator('[data-list-empty]')), true)
    assert.ok((await snapshot(page))[0].some((row) => row?.ids?.includes(queriedBadge)))
    console.log('✓ 画廊与成就进度入口定位类别，关闭撤销提示回到原项、下一项或结果说明')
  } finally {
    await fresh.close()
  }
}

async function verifyJournal(key) {
  const profile = await browser.newContext({ reducedMotion: 'reduce' })
  profile.setDefaultTimeout(WAIT_MS)
  profile.on('page', (page) => page.on('pageerror', (error) => errors.push(error.message)))
  try {
    const page = await profile.newPage()
    const recorded = record(startRun(), 'tower-submit')
    const earlier = key === 'princess-guide.reader'
    const run = earlier ? { ...recorded, source: 'imported' } : recorded
    const { slots, away, locks, empty, cruel } = recorded
    const progress = { ...blankProgress(), images: [first], vessels: [run.slots[0].state] }
    const raw = {
      [key]: JSON.stringify({ progress, run: earlier ? { slots, away, locks, empty, cruel } : run }),
      'princess-guide.reading-notes': JSON.stringify({ witch: { cursor: witchStart } }),
    }
    await page.addInitScript((records) => {
      for (const [key, value] of Object.entries(records)) {
        if (localStorage.getItem(key) === null) localStorage.setItem(key, value)
      }
    }, raw)
    await openPlanner(page)
    await plannerSlots(page).first().waitFor()
    await launch(page)
    const backup = page.waitForEvent('download')
    await page.locator('dialog[open] .file-actions button').first().click()
    const saved = JSON.parse(await readFile(await (await backup).path(), 'utf8'))
    assert.deepEqual(saved.progress, progress)
    assert.deepEqual(saved.run, run)
    assert.deepEqual(saved.steps, {})
    const archive = page.waitForEvent('download')
    await page.locator('[data-progress-help] > summary').click()
    await page.getByRole('button', { name: '导出原始记录' }).click()
    assert.deepEqual(JSON.parse(await readFile(await (await archive).path(), 'utf8')), raw)
    await close(page)
    await openRunManagement(page)
    await plannerButton(page, clearRunPrompt).click()
    await plannerButton(page, confirmClearRun).click()
    await page.locator('[data-run-status=unrecorded]').waitFor()
    await page.waitForFunction(() => localStorage.getItem('princess-guide.reader-settings') !== null)
    for (const [key, value] of Object.entries(raw))
      assert.equal(await page.evaluate((key) => localStorage.getItem(key), key), value)

    const reader = await profile.newPage()
    await holdRunWrites(page)
    const loading = reader.locator('#app [role=status]')
    try {
      await reader.goto(address, { waitUntil: 'domcontentloaded', timeout: STARTUP_MS })
      await loading.waitFor({ timeout: STARTUP_MS })
      assert.match(await loading.innerText(), /读取.*进度/)
      assert.equal(await reader.locator('.shell').count(), 0)
    } finally {
      await page.evaluate(() => window.releaseRunWrites())
    }
    await reader.locator('.shell').waitFor()
    await loading.waitFor({ state: 'hidden' })
    await show(reader, 'plan')
    await reader.locator('[data-run-status=unrecorded]').waitFor()
    assert.equal(await plannerSlots(reader).count(), 0)
    assert.ok((await snapshot(reader))[0].some((row) => row?.ids?.includes(first)))
  } finally {
    await profile.close()
  }
}

async function verifyProgress() {
  for (const key of ['princess-guide.journal', 'princess-guide.reader']) await verifyJournal(key)
  await verifyAlbumProgressControls()
  await verifyCollectionResets()
  const a = await context.newPage()
  const b = await context.newPage()
  await open(a)
  await open(b)
  await show(a, 'gallery')
  await show(b, 'gallery')
  await Promise.all([clicked(a, first, true), clicked(b, second, true)])
  await a.waitForFunction(
    (id) => document.querySelector('[data-mark=' + id + ']')?.getAttribute('aria-checked') === 'true',
    second,
  )
  await b.waitForFunction(
    (id) => document.querySelector('[data-mark=' + id + ']')?.getAttribute('aria-checked') === 'true',
    first,
  )
  const old = await context.newPage()
  await ignoreUpdates(old)
  await open(old)
  await show(old, 'achievements')

  const confirm = await imageReset(a)
  await clicked(b, second, false)
  await confirm.click()
  await a.getByText('已刷新预览，请核对最新影响后再确认。', { exact: true }).first().waitFor()
  assert.equal(await a.locator('[data-reset-impact] li').textContent(), '记忆 · 1')
  await clicked(b, first, false)
  await clicked(b, second, true)
  await confirm.click()
  await a.locator('[data-reset-preview]').waitFor()
  assert.equal(await a.locator('[data-reset-impact] li').textContent(), '记忆 · 1')
  await confirm.click()
  await a.locator('[data-reset-undo]').waitFor()

  await clicked(old, firstBadge, true)
  await old.close()
  const [cleared] = await snapshot(a)
  assert.deepEqual(cleared.find((value) => value?.cleared > 0)?.ids, [])
  await close(a)
  await launch(a)
  await openProgressManagement(a)
  await a.locator('[data-reset-undo]').click()
  await a.getByText('已恢复清除的收集记录。', { exact: true }).waitFor()
  const [restored] = await snapshot(a)
  assert.ok(restored.some((row) => row?.ids?.includes(second)))
  assert.ok(restored.some((row) => row?.ids?.includes(firstBadge)))

  await close(a)
  await clicked(a, second, false)
  await launch(a)
  const input = a.locator('input[type=file]')
  await input.setInputFiles(backup)
  await a.locator('[data-import-select-run]').check()
  await a.locator('[data-import-walk]').check()
  const before = await snapshot(a)
  await abortAfterWrite(a, 'collections')
  await a.locator('[data-import-go]').click()
  await a.locator('[data-progress-message]').filter({ hasText: '浏览器未能保存' }).waitFor()
  assert.deepEqual(await snapshot(a), before)
  assert.deepEqual(await snapshot(b), before)
  await resumeWrites(a)
  await a.locator('[data-import-select-run]').check()
  await a.locator('[data-import-walk]').check()
  await a.locator('[data-import-go]').click()
  await a.locator('[data-undo]').waitFor()
  const [collections, runs, paths] = await snapshot(b)
  assert.ok(collections.some((row) => row?.ids?.includes(second)))
  assert.deepEqual(runs[0].value, importedRun)
  assert.equal(paths.find(({ key }) => key === walkKey)?.value.revision, 1)
  const importWalk = (note) => ({
    ...backup,
    buffer: Buffer.from(exportNotes(blankProgress(), startRun(), { [walkKey]: note })),
  })
  await input.setInputFiles(
    importWalk({
      ...walk,
      start: { kind: 'manual', stepId: 'missing' },
      cursor: 'missing',
    }),
  )
  await a.locator('[data-progress-message]').filter({ hasText: '请核对跟随起点。' }).waitFor()
  assert.equal(await a.locator('[data-import-preview]').count(), 0)
  assert.deepEqual(await snapshot(b), [collections, runs, paths])
  await input.setInputFiles(backup)
  await a.locator('[data-import-select-run]').check()
  assert.equal(await a.locator('[data-import-walk]').count(), 0)
  await a.locator('[data-import-go]').click()
  await a.locator('[data-undo]').waitFor()
  assert.deepEqual(await snapshot(b), [collections, runs, paths])
  await a.locator('[data-undo]').click()
  await a.getByText('已撤销导入。', { exact: true }).waitFor()
  const [undoneCollections, undoneRuns, undonePaths] = await snapshot(b)
  assert.equal(
    undoneCollections.some((row) => row?.ids?.includes(second)),
    false,
  )
  assert.equal(undoneRuns[0].value.source, 'unrecorded')
  assert.equal(undonePaths.find(({ key }) => key === walkKey)?.value, undefined)

  await input.setInputFiles(backup)
  await a.locator('[data-import-preview]').waitFor()
  await clicked(b, first, true)
  await a.locator('[data-import-go]').click()
  await a.locator('[data-progress-message]').filter({ hasText: '已刷新预览' }).waitFor()
  const [afterConflict] = await snapshot(b)
  assert.equal(
    afterConflict.some((row) => row?.ids?.includes(second)),
    false,
  )
  assert.equal(
    afterConflict.some((row) => row?.ids?.includes(first)),
    true,
  )

  const galleryA = persistent('ztlq_9')
  const galleryB = persistent('zch1_13')
  const galleryCount = `${memories.size - 1} / ${memories.size}`
  await input.setInputFiles(galleryA)
  await a
    .locator('[data-gallery-evidence-preview]')
    .filter({ hasText: `这份文件的画廊记录 · ${galleryCount}` })
    .waitFor()
  await activate(a.locator('[data-import-go]'))
  await a.locator('[data-gallery-evidence]').waitFor()
  const [appliedA] = await snapshot(b)
  assert.equal(appliedA.find((row) => row?.gallery)?.gallery.cells.ztlq_9, 'closed')
  await input.setInputFiles(galleryB)
  await activate(a.locator('[data-import-preview]').getByRole('button', { name: '取消', exact: true }))
  assert.deepEqual((await snapshot(b))[0], appliedA)
  await input.setInputFiles(galleryB)
  await activate(a.locator('[data-import-go]'))
  await a.locator('[data-import-preview]').waitFor({ state: 'hidden' })
  const [appliedB] = await snapshot(b)
  assert.equal(appliedB.find((row) => row?.gallery)?.gallery.cells.zch1_13, 'closed')
  assert.equal(appliedB.find((row) => row?.gallery)?.ids.length, memories.size)
  await activate(a.locator('[data-undo]'))
  await a.getByText('已撤销导入。', { exact: true }).waitFor()
  const restoredA = (await snapshot(b))[0].find((row) => row?.gallery)
  assert.deepEqual(restoredA.gallery, appliedA.find((row) => row?.gallery)?.gallery)
  assert.equal(restoredA.ids.length, memories.size - 1)

  const slot3 = saveSlot(3, 'prisoner')
  const slot4 = saveSlot(4)
  await input.setInputFiles(saveSlot(3, 'prisoner', { prisoner: false }))
  const preview = a.locator('[data-import-preview]')
  await preview.filter({ hasText: '第一章当前走向' }).waitFor()
  await activate(preview.getByRole('button', { name: '取消', exact: true }))
  await preview.waitFor({ state: 'hidden' })
  await input.setInputFiles(slot3)
  await preview.filter({ hasText: '存档当前路线' }).waitFor()
  await activate(a.locator('[data-import-run]'))
  await a.locator('[data-import-preview]').waitFor({ state: 'hidden' })
  await close(a)
  await show(a, 'plan')
  await a.locator('[data-follow-return=prisoner][data-return-origin=prisoner]').click()
  for (const option of ['prisoner_1_start:244', 'script:1745', 'script:1840'])
    await a.locator('[data-return-option="' + option + '"]').click()
  const concurrent = await context.newPage()
  await ignoreUpdates(concurrent)
  await open(concurrent)
  await show(concurrent, 'plan')
  await a.locator('[data-return]').click()
  await concurrent.locator('[data-return]').click()
  await concurrent.getByText('其他窗口已更新进度，请核对后重新操作。', { exact: true }).waitFor()
  assert.equal((await snapshot(b))[1][0].value.empty, 4)
  await concurrent.close()
  await launch(a)
  await input.setInputFiles(slot3)
  await a
    .locator('[data-save-continues]')
    .filter({ hasText: /存档 3，另有 1 次手记/ })
    .waitFor()
  await activate(a.locator('[data-import-run]'))
  await a.locator('[data-import-preview]').waitFor({ state: 'hidden' })
  assert.equal((await snapshot(b))[1][0].value.empty, 4)
  await input.setInputFiles(slot4)
  await activate(a.locator('[data-import-run]'))
  await a.locator('[data-import-preview]').waitFor({ state: 'hidden' })
  const afterSave4 = (await snapshot(b))[1][0]
  assert.equal(afterSave4.value.empty, 4)
  assert.equal(afterSave4.value.returnHistory?.pending.length ?? 0, 0)

  const staleReturn = await context.newPage()
  await ignoreUpdates(staleReturn)
  await open(staleReturn)
  await show(staleReturn, 'plan')
  await staleReturn.locator('[data-pick=origin]').selectOption('damsel')
  await staleReturn.locator('[data-follow-return=damsel][data-return-origin=damsel]').click()
  await staleReturn.locator('[data-return-option]').first().waitFor()
  await input.setInputFiles(slot3)
  await a.locator('[data-save-conflict]').waitFor()
  assert.equal(await a.locator('[data-import-run]').isDisabled(), true)
  await activate(a.locator('[data-import-rewind]'))
  await a.locator('[data-import-preview]').waitFor({ state: 'hidden' })
  await staleReturn.locator('[data-return-option]').first().click()
  await staleReturn.getByText('其他窗口已更新进度，请核对后重新操作。', { exact: true }).waitFor()
  const rewind = (await snapshot(b))[1][0]
  assert.equal(rewind.value.empty, 3)
  assert.equal(rewind.value.returnWalk, undefined)
  assert.equal(rewind.value.active.key, 'prisoner')
  await staleReturn.close()

  const beforeFailure = await snapshot(b)
  await input.setInputFiles(slot4)
  await abortAfterWrite(a, 'run')
  await activate(a.locator('[data-import-run]'))
  await a.locator('[data-progress-message]').filter({ hasText: '浏览器未能保存' }).waitFor()
  assert.deepEqual(await snapshot(b), beforeFailure)
  await resumeWrites(a)
  await activate(a.locator('[data-import-preview]').getByRole('button', { name: '取消', exact: true }))
  await openProgressManagement(a)
  await activate(a.locator('[data-reset-start]'))
  await a.locator('[data-reset-kind=images]').check()
  await abortAfterWrite(a, 'collections')
  await activate(a.locator('[data-reset-confirm]'))
  await a.locator('[data-progress-message]').filter({ hasText: '收集记录已保留' }).waitFor()
  assert.deepEqual(await snapshot(b), beforeFailure)
  await resumeWrites(a)
  await activate(a.locator('[data-reset-preview]').getByRole('button', { name: '取消', exact: true }))
  await input.setInputFiles(importWalk(walk))
  await a.locator('[data-import-walk]').check()
  await activate(a.locator('[data-import-go]'))
  await a.locator('[data-import-preview]').waitFor({ state: 'hidden' })
  const resumeAt = detailSteps('witch')[1].id
  const replacement = { ...walk, start: { kind: 'manual', stepId: resumeAt }, cursor: resumeAt }
  await input.setInputFiles(importWalk(replacement))
  await a.getByText('选中以替换本机跟随记录').waitFor()
  assert.equal(await a.locator('[data-import-walk]').isChecked(), false)
  await a.locator('[data-import-walk]').check()
  await activate(a.locator('[data-import-go]'))
  await a.locator('[data-import-preview]').waitFor({ state: 'hidden' })
  assert.equal((await snapshot(b))[2].find(({ key }) => key === walkKey)?.value.cursor, resumeAt)
  await activate(a.locator('[data-undo]'))
  await a.getByText('已撤销导入。', { exact: true }).waitFor()
  assert.equal((await snapshot(b))[2].find(({ key }) => key === walkKey)?.value.cursor, witchStart)

  const unavailable = await context.newPage()
  await unavailable.addInitScript(() => {
    const database = window.indexedDB
    let readable = false
    window.allowProgressStorage = () => {
      readable = true
    }
    Object.defineProperty(window, 'indexedDB', {
      get() {
        if (readable) return database
        throw new DOMException('测试存储不可用', 'SecurityError')
      },
    })
  })
  await open(unavailable)
  await show(unavailable, 'gallery')
  assert.equal(await checkbox(unavailable, first).isDisabled(), true)
  await launch(unavailable)
  await unavailable.getByRole('alert').filter({ hasText: '当前无法保存进度' }).waitFor()
  await close(unavailable)
  await unavailable.goto(new URL('#route=zch1&view=guide&lang=zh', address).href, { waitUntil: 'commit' })
  await unavailable.locator('[data-shared-follow]').click()
  await unavailable.locator('.walk-current').waitFor()
  await unavailable.locator('.walk-loading').waitFor({ state: 'hidden' })
  const startHere = unavailable.locator('[data-walk-here]:visible')
  if (await startHere.count()) await startHere.click()
  await unavailable.locator('.walk-action-card[data-walk-option="script:1625"]').click()
  const destination = unavailable.locator('.walk-current[data-step=zch1-cabin-blade]')
  await destination.waitFor()
  await launch(unavailable)
  await unavailable.locator('[data-temporary-walks]').waitFor()
  await unavailable.evaluate(() => window.allowProgressStorage())
  await unavailable.getByRole('button', { name: '重新读取进度', exact: true }).click()
  await unavailable.locator('[data-discard-temporary]').waitFor()
  const downloaded = unavailable.waitForEvent('download')
  await unavailable.locator('[data-export-temporary]').click()
  const contents = JSON.parse(await readFile(await (await downloaded).path(), 'utf8'))
  const woods = walkContextKey({ key: 'zch1', origin: '', track: null })
  assert.equal(contents.steps[woods].cursor, 'zch1-cabin-blade')
  assert.equal(
    (await snapshot(b))[2].some(({ key }) => key === woods),
    false,
  )
  await unavailable.locator('input[type=file]').setInputFiles({
    ...backup,
    buffer: Buffer.from(JSON.stringify(contents)),
  })
  await unavailable.locator('[data-import-preview] [data-import-walk]').waitFor()
  assert.equal(await unavailable.locator('[data-import-walk]').isChecked(), false)
  await close(unavailable)
  await destination.waitFor()
  await verifyScriptRecovery()
}

try {
  const plannerOnly = process.argv.includes('--planner-only')
  await verifyProgressEntry()
  await verifyPlannerControls()
  if (!plannerOnly) await verifyProgress()
  assert.deepEqual(errors, [])
  if (!plannerOnly) console.log('双窗口收集、画廊核对、周目回退、事务回滚、备份验证与临时跟随恢复通过')
} finally {
  await browser.close()
}
