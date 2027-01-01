import assert from 'node:assert/strict'
import { setTimeout } from 'node:timers/promises'
import { blankProgress } from '../src/domain/catalog.ts'
import { blankRun } from '../src/domain/planner.ts'
import { seedProgress, stored, trackBrowserPageErrors } from './browser-actions.mjs'

const origin = 'https://browser-actions.test'
const timeout = 3000

async function withinTimeout(result) {
  const timer = new AbortController()
  try {
    return await Promise.race([
      result,
      setTimeout(timeout, undefined, { signal: timer.signal }).then(() => {
        throw Error('读取浏览器测试库超时')
      }),
    ])
  } finally {
    timer.abort()
  }
}

async function createDatabase(page, schema) {
  await page.evaluate(
    (schema) =>
      new Promise((resolve, reject) => {
        const request = indexedDB.open('stp-guide-progress')
        request.onupgradeneeded = () => {
          const db = request.result
          if (schema === 'missing-store') return
          const collections = db.createObjectStore(
            'collections',
            schema === 'inline-key' ? { keyPath: 'revision' } : {},
          )
          db.createObjectStore('run')
          if (schema === 'unique-index') {
            collections.createIndex('revision', 'revision', { unique: true })
            collections.put({ ids: [], revision: 1 }, 'badges')
          }
        }
        request.onerror = () => reject(request.error)
        request.onsuccess = () => {
          request.result.close()
          resolve()
        }
      }),
    schema,
  )
}

export async function checkBrowserActions(browser) {
  const { newContext, newPage, errors } = trackBrowserPageErrors(browser)
  const context = await newContext()
  const page = await newPage()
  try {
    // 隔离的站点只运行测试脚本，避免应用预先创建数据库。
    const contentType = 'text/html; charset=utf-8'
    await context.route('**/*', (route) => route.fulfill({ contentType, body: '<title>测试</title>' }))
    const storagePage = await context.newPage()
    await storagePage.goto(origin)
    const blank = { progress: blankProgress(), run: blankRun() }
    assert.deepEqual(await withinTimeout(stored(storagePage)), blank)
    assert.deepEqual(await storagePage.evaluate(() => indexedDB.databases()), [])
    await assert.rejects(withinTimeout(seedProgress(storagePage, {})), /测试库尚未创建/)
    assert.deepEqual(await storagePage.evaluate(() => indexedDB.databases()), [])

    for (const [schema, expected] of [
      ['missing-store', /NotFoundError/],
      ['inline-key', /DataError/],
      ['unique-index', /ConstraintError/],
    ]) {
      await storagePage.goto(`https://${schema}.browser-actions.test`)
      await createDatabase(storagePage, schema)
      const snapshot =
        schema === 'missing-store'
          ? stored(storagePage)
          : seedProgress(storagePage, { images: ['fixture'] })
      await assert.rejects(withinTimeout(snapshot), expected)
    }
    await storagePage.goto('https://valid.browser-actions.test')
    await createDatabase(storagePage, 'valid')
    await withinTimeout(seedProgress(storagePage, { images: ['fixture'] }))
    assert.deepEqual(await withinTimeout(stored(storagePage)), {
      ...blank,
      progress: { ...blank.progress, images: ['fixture'] },
    })
    assert.deepEqual(errors, [])

    const independentError = '独立页面异常'
    const popupError = '弹窗脚本异常'
    const independent = page.waitForEvent('pageerror', { timeout })
    await page.addScriptTag({ content: `throw Error(${JSON.stringify(independentError)})` })
    await independent
    const popup = page
      .context()
      .waitForEvent('weberror', { timeout, predicate: (event) => event.error().message === popupError })
    await page
      .context()
      .route(origin + '/popup', (route) =>
        route.fulfill({ contentType, body: `<script>throw Error(${JSON.stringify(popupError)})</script>` }),
      )
    await page.evaluate((url) => void window.open(url), `${origin}/popup`)
    await popup
    assert.deepEqual(
      errors.map(({ message }) => message),
      [independentError, popupError],
    )
    const reported = '组件渲染异常'
    await page.evaluate((message) => console.error(new TypeError(message)), reported)
    assert.ok(errors.some(({ message }) => message.includes(reported)))
  } finally {
    await page.close()
    await context.close()
  }
}
