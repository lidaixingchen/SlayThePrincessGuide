import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import conditional from '../src/data/conditional-menus.json' with { type: 'json' }
import { shareURL } from '../src/domain/sharing.ts'

const address = process.argv[2]
assert.ok(address, '请提供正在运行的攻略网页地址。')
const browserPath = [
  process.env.GUIDE_BROWSER,
  ...[
    process.env.LOCALAPPDATA,
    process.env.USERPROFILE && join(process.env.USERPROFILE, 'AppData', 'Local'),
    process.env.ProgramFiles,
    process.env['ProgramFiles(x86)'],
  ]
    .filter(Boolean)
    .flatMap((folder) => [
      join(folder, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      join(folder, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    ]),
].find((path) => path && existsSync(path))
assert.ok(browserPath, '请将 GUIDE_BROWSER 设为 Chrome 或 Edge 可执行文件。')

const browser = await chromium.launch({ executablePath: browserPath, headless: true })
const context = await browser.newContext({ locale: 'zh-CN', viewport: { width: 1360, height: 900 } })
const TIMEOUT = 15000
context.setDefaultTimeout(TIMEOUT)
const errors = []
context.on('page', (page) => page.on('pageerror', (error) => errors.push(error.message)))

const panel = (page) => page.locator('[data-return-guide]')
const tab = (page, name) => page.locator(`[data-page="${name}"]`).click()
const action = (page, id) => panel(page).locator(`[data-return-option="${id}"]`).click()
const confirm = (page) => panel(page).locator('[data-return]')
const rewards = (page, id) => panel(page).locator(`[data-mark="${id}"]`)

async function open() {
  const page = await context.newPage()
  await page.goto(address, { waitUntil: 'commit' })
  await page.locator('[data-welcome], .shell').first().waitFor()
  if (await page.locator('[data-welcome]').count())
    await page.locator('[data-welcome] [data-reading-mode=full]').click()
  return page
}

async function followGoal(page, id) {
  if (process.argv.includes('--detail')) {
    await tab(page, 'achievements')
    await page.locator(`[data-award="${id}"]`).click()
    await page.getByRole('button', { name: '查看空手返回', exact: true }).click()
  } else {
    const share = shareURL({ kind: 'achievement', id, origin: '', lang: 'zh', page: 'guide' })
    const guide = new URL(address)
    guide.hash = new URL(share).hash
    await page.goto(guide.href, { waitUntil: 'commit' })
    await page.locator('[data-shared-follow]').click()
  }
  await panel(page).waitFor()
}

async function countIs(page, count) {
  await page.waitForFunction(
    (number) =>
      document.querySelector('[data-return-count]')?.textContent.includes(`${number} 次`) === true,
    count,
  )
}

async function selectRoute(page, chapter) {
  await page.locator('[data-pick=origin]').selectOption(chapter)
  await panel(page).locator(`[data-follow-return="${chapter}"][data-return-origin="${chapter}"]`).click()
}

const examples = ['prisoner', 'damsel', 'tower', 'beast', 'witch', 'adversary']
const { emptyReturn, menus } = conditional

try {
  const plan = await open()
  await tab(plan, 'plan')
  await panel(plan).waitFor()
  assert.equal(await panel(plan).locator('[data-return-count]').count(), 0)
  await plan.getByRole('button', { name: '从「新游戏」开始记录', exact: true }).click()
  await plan.getByRole('button', { name: '确认开始记录', exact: true }).click()
  await countIs(plan, 0)

  const guide = await open()
  await followGoal(guide, 'ACH_VOID4')
  await countIs(guide, 0)
  const firstGoal = await open()
  await followGoal(firstGoal, 'ACH_VOID1')
  const continueReturn = panel(firstGoal).getByRole('button', { name: '继续下一次', exact: true })

  for (const [index, chapter] of examples.entries()) {
    await selectRoute(plan, chapter)
    const site = emptyReturn.sites.find((site) => site.chapter === chapter)
    const actions = [...site.leave, ...emptyReturn.secondChapter]
    if (index === 0) actions.push(menus[emptyReturn.first][1])
    while (actions.length) {
      await action(plan, actions.shift())
      if (index === 0 && actions.length === emptyReturn.secondChapter.length + 1) {
        await panel(plan).locator(`[data-return-option="${actions[0]}"]`).waitFor()
        await plan.reload({ waitUntil: 'commit' })
        await countIs(plan, 0)
        await panel(plan).getByRole('button', { name: '查看本章地图', exact: true }).click()
        await plan.locator('canvas.world').waitFor()
        await tab(plan, 'plan')
      }
    }
    const next = index + 1
    if (next === 4) {
      const controls = await Promise.all([confirm(plan).elementHandle(), confirm(guide).elementHandle()])
      await Promise.all(controls.map((control) => control.evaluate((button) => button.click())))
      await Promise.all([countIs(plan, next), countIs(guide, next)])
      await rewards(guide, 'ACH_VOID4').click()
      await panel(plan)
        .locator('[data-mark="ACH_VOID4"][aria-checked="true"]')
        .waitFor({ state: 'attached' })
      await panel(plan).getByRole('button', { name: '撤销', exact: true }).click()
      await countIs(guide, next - 1)
      await confirm(guide).click()
      await countIs(plan, next)
      assert.equal(await rewards(plan, 'ACH_VOID4').getAttribute('aria-checked'), 'true')
    } else await confirm(plan).click()
    await countIs(plan, next)

    if (next === 1) {
      await continueReturn.click()
      await panel(firstGoal).locator('[data-follow-return]').first().waitFor()
    } else if (next === 2) {
      await countIs(firstGoal, next)
      await panel(firstGoal).getByRole('button', { name: '撤销', exact: true }).click()
      await countIs(firstGoal, next - 1)
      await panel(firstGoal).getByRole('button', { name: '重新选择路线', exact: true }).click()
      await continueReturn.waitFor()
      assert.equal(await panel(firstGoal).locator('[data-follow-return]').count(), 0)
      await continueReturn.click()
      await panel(firstGoal).locator('[data-follow-return]').first().waitFor()
      await selectRoute(plan, chapter)
      for (const id of [...site.leave, ...emptyReturn.secondChapter]) await action(plan, id)
      await confirm(plan).click()
      await countIs(plan, next)
      await firstGoal.close()
    }
  }

  const [repeat, dissolve] = menus[emptyReturn.sixth]
  await action(plan, repeat)
  await action(plan, repeat)
  await panel(plan).locator('[data-return-repeats="2"]').waitFor()
  await plan.reload({ waitUntil: 'commit' })
  await countIs(plan, examples.length)
  await panel(plan).locator('[data-return-final=awaitingChoice]').waitFor()
  await panel(plan).locator('[data-return-repeats="2"]').waitFor()
  assert.equal(await rewards(plan, 'ztlq_9').count(), 0)
  await action(plan, dissolve)
  await panel(plan).locator('[data-return-final=dissolved]').waitFor()
  await rewards(plan, 'ztlq_9').click()
  assert.equal(await rewards(plan, 'ACH_END_VOID').getAttribute('aria-checked'), 'false')
  await rewards(plan, 'ACH_END_VOID').click()
  await panel(plan)
    .locator('[data-mark="ACH_END_VOID"][aria-checked="true"]')
    .waitFor({ state: 'attached' })
  await panel(plan).locator('[data-return-result]').click()
  await panel(plan).locator('[data-return-final=completed]').waitFor()
  await plan.reload({ waitUntil: 'commit' })
  await panel(plan).locator('[data-return-final=completed]').waitFor()
  assert.equal(await rewards(plan, 'ztlq_9').getAttribute('aria-checked'), 'true')
  assert.equal(await rewards(plan, 'ACH_END_VOID').getAttribute('aria-checked'), 'true')
  assert.deepEqual(errors, [])
  console.log('✓ 攻略与规划共用确认，六次返回、撤销、刷新、回环与两项收集')
} finally {
  await browser.close()
}
