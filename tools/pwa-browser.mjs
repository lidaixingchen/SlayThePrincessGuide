import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { access, readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname, join, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright-core'
import { achievementIndexFile, displayFile, imageList, localFolder, onlineFolder } from './media.mjs'
import { workerFile } from './pwa-assets.mjs'
import { INK_FILE, choiceFile } from '../src/domain/sections.ts'
import { START } from '../src/domain/catalog.ts'
import { woodsCabin, woodsLeave } from '../src/domain/menu-opening.ts'

const root = resolve(process.env.STP_WEB_ROOT ?? onlineFolder)
const localRoot = resolve(process.env.STP_LOCAL_ROOT ?? localFolder)
const fileRoots = [root]
if (process.env.STP_LOCAL_ROOT || existsSync(join(localRoot, 'index.html'))) fileRoots.push(localRoot)
const site = JSON.parse(await readFile('src/data/site.json', 'utf8'))
const packageInfo = JSON.parse(await readFile('package.json', 'utf8'))
const scope = new URL(site.homepage).pathname
const workerPath = scope + workerFile
const workerSource = await readFile(join(root, workerFile), 'utf8')
const workerDataJson = workerSource.match(/\)\(\s*(\{[^\r\n]*\})\s*\)\s*;?\s*$/)?.[1]
assert.ok(workerDataJson, `${workerFile} 的末尾应包含工作线程配置 JSON`)
const workerData = JSON.parse(workerDataJson)
const [viewedAchievement, otherAchievement] = workerData.achievementFiles
assert.ok(viewedAchievement && otherAchievement, '断网检查需要可分别访问的成就预览图')
const galleries = (await imageList()).filter((name) => /^(?:full|thumb)\//.test(name))
const [viewed, retryImage] = galleries.filter((name) => name.startsWith('full/')).map(displayFile)
const viewPath = 'images/' + viewed
const retryPath = 'images/' + retryImage
const browserTimeout = 30_000
const address = '127.0.0.1'
const ephemeralPort = 0
const unrelatedCache = 'princess-guide-' + encodeURIComponent('/AnotherProject/') + ':example:previews'
const contentTypes = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
}

const choices = [
  process.env.GUIDE_BROWSER,
  ...[process.env['ProgramFiles(x86)'], process.env.ProgramFiles]
    .filter(Boolean)
    .flatMap((base) => [
      join(base, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      join(base, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    ]),
].filter(Boolean)
let executablePath
for (const choice of choices) {
  try {
    await access(choice)
    executablePath = choice
    break
  } catch {}
}
if (!executablePath) throw Error('请将 GUIDE_BROWSER 设为 Edge 或 Chrome 可执行文件。')

let serverOffline = false
let brokenPreview = false
let serveUpdate = false
const publishedBuild = workerData.buildId
assert.ok(publishedBuild)
const updateBuild = publishedBuild + '-test-$&'
const namespace = 'princess-guide-' + encodeURIComponent(scope) + ':'
const publishedAchievementsCache = `${namespace}${publishedBuild}:achievements`
const updatedAchievementsCache = `${namespace}${updateBuild}:achievements`
const server = createServer(async (request, response) => {
  const path = new URL(request.url, 'http://' + address).pathname
  response.setHeader('Cache-Control', 'no-store')
  if (serverOffline || (brokenPreview && path === scope + retryPath)) {
    response.writeHead(503).end()
    return
  }
  if (path === '/AnotherProject/preview.webp') {
    response.writeHead(200, { 'Content-Type': 'text/plain' }).end('Another project')
    return
  }
  const name = path === scope ? 'index.html' : path.slice(scope.length)
  if (path === workerPath) {
    const data = {
      ...workerData,
      buildId: serveUpdate ? updateBuild : publishedBuild,
    }
    response
      .writeHead(200, { 'Content-Type': contentTypes['.js'] })
      .end(workerSource.replace(workerDataJson, () => JSON.stringify(data)))
    return
  }
  const file = resolve(root, name)
  if (!path.startsWith(scope) || !file.startsWith(root + sep)) {
    response.writeHead(404).end()
    return
  }
  try {
    const content = await readFile(file)
    response.writeHead(200, { 'Content-Type': contentTypes[extname(file)] ?? 'application/octet-stream' })
    response.end(content)
  } catch {
    response.writeHead(404).end()
  }
})

await new Promise((resolve, reject) => {
  server.once('error', reject)
  server.listen(ephemeralPort, address, resolve)
})
const entry = 'http://' + address + ':' + server.address().port + scope
async function openForest(page) {
  await page.locator('[data-page=guide]').click()
  await page.locator('[data-guide-start] [data-guide-forest]').click()
}
async function verifyOpening(page) {
  for (const option of [woodsCabin, woodsLeave]) {
    const card = page.locator('[data-walk-option="' + option + '"]')
    await card.waitFor()
    assert.ok(await card.isEnabled())
    assert.ok((await card.locator('.walk-option-text').innerText()).trim())
  }
}
async function retrySections() {
  const browser = await chromium.launch({ executablePath, headless: true })
  try {
    const tab = await browser.newPage({ serviceWorkers: 'block' })
    tab.setDefaultTimeout(browserTimeout)
    for (const file of [INK_FILE, choiceFile(START)])
      await tab.route(entry + file, (route) => route.fulfill({ status: 503, body: '' }), { times: 1 })
    await tab.goto(entry)
    await tab.locator('[data-reading-mode=full]').click()
    await tab.locator('[data-reload-map]').click()
    await tab.locator('canvas.world').waitFor()
    await openForest(tab)
    await tab.locator('[data-reload-choices]').waitFor()
    assert.ok(await tab.locator('.walk-instruction').innerText())
    await tab.locator('[data-reload-choices]').click()
    await verifyOpening(tab)
    console.log('✓ 地图与选项请求中断后可重试，路线步骤始终可读')
  } finally {
    await browser.close()
  }
}
let context
try {
  await retrySections()
  context = await chromium.launchPersistentContext('', {
    executablePath,
    headless: true,
    locale: 'zh-CN',
    args: ['--disable-background-networking', '--disable-extensions', '--no-first-run'],
  })
  const errors = []
  const watch = (page) => page.on('pageerror', (error) => errors.push(error.message))
  const [page] = context.pages()
  watch(page)
  page.setDefaultTimeout(browserTimeout)
  const openPanel = async (tab) => {
    const panel = tab.locator('[data-offline-panel]')
    if (!(await panel.isVisible())) await tab.locator('[data-artwork]').click()
    await panel.waitFor()
    return panel
  }
  const cacheContains = (tab, path, cacheName) =>
    tab.evaluate(
      async ({ path, cacheName }) => !!(await caches.match(new URL(path, document.baseURI), { cacheName })),
      { path, cacheName },
    )
  const loadAchievement = (tab, name) =>
    tab.evaluate(async (path) => {
      const image = new Image()
      image.src = new URL(path, document.baseURI).href
      try {
        await image.decode()
        return true
      } catch {
        return false
      }
    }, name)
  await page.goto(entry)
  await page.locator('[data-welcome] [data-reading-mode=full]').click()
  await page.locator('canvas.world').waitFor()
  await page.waitForFunction(() => navigator.serviceWorker.controller?.state === 'activated')
  assert.equal(await page.evaluate(() => navigator.serviceWorker.ready.then(({ scope }) => scope)), entry)
  const panel = await openPanel(page)
  await panel.locator('[data-offline-ready]').waitFor()
  const cdp = await context.newCDPSession(page)
  const appManifest = await cdp.send('Page.getAppManifest')
  assert.equal(appManifest.url, entry + 'app.webmanifest')
  assert.deepEqual(appManifest.errors, [])
  const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors')
  assert.deepEqual(installabilityErrors, [])
  await page.keyboard.press('Escape')
  await page.locator('.languages button:last-child').click()
  await page.waitForFunction(() =>
    document.querySelector('link[rel=manifest]')?.href.endsWith('.en.webmanifest'),
  )
  await openPanel(page)
  assert.match(await panel.innerText(), /Install and read offline/)
  await page.keyboard.press('Escape')
  await page.locator('.languages button:first-child').click()
  await openPanel(page)
  console.log('✓ 项目子路径 Service Worker、安装资格和双语安装清单')
  const bypass = await context.newPage()
  const bypassSession = await context.newCDPSession(bypass)
  await bypassSession.send('Network.enable')
  await bypassSession.send('Network.setBypassServiceWorker', { bypass: true })
  await bypass.goto(entry)
  assert.equal(await bypass.evaluate(() => navigator.serviceWorker.controller), null)
  const bypassPanel = await openPanel(bypass)
  await bypassPanel.locator('[data-offline-ready]').waitFor()
  await bypassPanel.locator('[data-offline-count]').waitFor()
  await bypass.close()
  assert.equal(await cacheContains(page, 'guide.excalidraw'), false)
  assert.equal(await cacheContains(page, achievementIndexFile), true)
  for (const name of workerData.achievementFiles) assert.equal(await cacheContains(page, name), false, name)
  console.log('✓ 强制刷新时可读取离线状态，图稿仅缓存压缩数据')

  assert.equal(await cacheContains(page, viewPath), false)
  assert.equal(await page.evaluate((path) => fetch(path).then(({ ok }) => ok), viewPath), true)
  assert.equal(await cacheContains(page, viewPath), true)
  await page.evaluate(async (name) => {
    const blob = URL.createObjectURL(new Blob(['private illustration']))
    try {
      const img = new Image()
      img.src = blob
      await img.decode().catch(() => {})
    } finally {
      URL.revokeObjectURL(blob)
    }
    await fetch('/AnotherProject/preview.webp')
    const other = await caches.open(name)
    await other.put('/AnotherProject/preview.webp', new Response('another project cache'))
  }, unrelatedCache)
  const ownCacheKeys = await page.evaluate(async (prefix) => {
    const cacheNames = await caches.keys()
    const owned = cacheNames.filter((name) => name.startsWith(prefix))
    const requests = await Promise.all(owned.map(async (name) => (await caches.open(name)).keys()))
    return requests.flat().map(({ url }) => url)
  }, namespace)
  assert.ok(ownCacheKeys.includes(entry + viewPath))
  assert.ok(ownCacheKeys.every((url) => url.startsWith(entry)))

  brokenPreview = true
  await panel.locator('[data-offline-save]').click()
  await panel.locator('[data-offline-partial]').waitFor({ timeout: browserTimeout })
  assert.equal(await cacheContains(page, retryPath), false)
  brokenPreview = false
  await panel.locator('[data-offline-save]').click()
  await panel.locator('[data-offline-saved]').waitFor({ timeout: browserTimeout })
  assert.equal(
    await panel.locator('[data-offline-count]').innerText(),
    galleries.length + ' / ' + galleries.length,
  )
  assert.equal(await cacheContains(page, retryPath), true)
  for (const name of workerData.achievementFiles) assert.equal(await cacheContains(page, name), false, name)
  assert.equal(await loadAchievement(page, viewedAchievement), true)
  assert.equal(await cacheContains(page, viewedAchievement, publishedAchievementsCache), true)
  console.log('✓ 按需缓存、整集保存、失败后续下、缓存范围')

  serverOffline = true
  await context.setOffline(true)
  const reopened = await context.newPage()
  await page.close()
  watch(reopened)
  await reopened.goto(entry + 'index.html?offline-test')
  assert.equal(await loadAchievement(reopened, viewedAchievement), true)
  assert.equal(await loadAchievement(reopened, otherAchievement), false)
  await reopened.locator('canvas.world').waitFor()
  await openForest(reopened)
  await verifyOpening(reopened)
  await reopened.locator('[data-page=map]').click()
  await reopened.locator('canvas.world').waitFor()
  const reopenedPanel = await openPanel(reopened)
  await reopenedPanel.locator('[data-offline-ready]').waitFor()
  await reopenedPanel.locator('[data-offline-clear]:enabled').waitFor()
  await reopened.keyboard.press('Escape')
  await reopenedPanel.waitFor({ state: 'detached' })
  // 再次打开面板时，保留这一次状态查询的真实回复，直到清除完成。
  await reopened.evaluate(() => {
    const Channel = window.MessageChannel
    window.MessageChannel = class extends Channel {
      constructor() {
        super()
        const port = this.port1
        port.addEventListener(
          'message',
          (event) => {
            if (!event.data?.done || !event.data?.version) return
            event.stopImmediatePropagation()
            window.MessageChannel = Channel
            window.deliverGalleryStatus = () => {
              port.onmessage(event)
              return event.data.saved
            }
          },
          { once: true },
        )
      }
    }
  })
  await openPanel(reopened)
  await reopened.waitForFunction(() => typeof window.deliverGalleryStatus === 'function')
  assert.equal(await reopened.evaluate((path) => fetch(path).then(({ ok }) => ok), retryPath), true)
  await reopenedPanel.locator('[data-offline-clear]').click()
  await reopened.waitForFunction(
    (total) => document.querySelector('[data-offline-count]')?.textContent === '0 / ' + total,
    galleries.length,
  )
  assert.equal(await cacheContains(reopened, retryPath), false)
  assert.equal(await cacheContains(reopened, viewedAchievement), true)
  assert.equal(await reopened.evaluate(() => window.deliverGalleryStatus()), galleries.length)
  assert.equal(await reopenedPanel.locator('[data-offline-count]').innerText(), '0 / ' + galleries.length)
  assert.equal(await reopenedPanel.locator('[data-offline-clear]').isDisabled(), true)
  assert.equal(await cacheContains(reopened, 'guide.js'), true)
  assert.equal(await reopened.evaluate((name) => caches.has(name), unrelatedCache), true)
  console.log('✓ 断网访问与取图、清除图集后保留攻略、延迟回复后的缓存计数')
  console.log('✓ 成就索引随安装取用，图标按需独立缓存，断网仅使用已有图标')

  serverOffline = false
  await context.setOffline(false)
  assert.equal(await reopened.evaluate((path) => fetch(path).then(({ ok }) => ok), viewPath), true)
  serveUpdate = true
  await reopenedPanel.locator('[data-offline-check]').click()
  await reopenedPanel.locator('[data-offline-update]').waitFor()
  // 模拟新版成就图标缓存已存在，激活时应保留该缓存。
  await reopened.evaluate(
    async ({ name, path, bytes }) => {
      const cache = await caches.open(name)
      await cache.put(
        path,
        new Response(Uint8Array.from(bytes), { headers: { 'Content-Type': 'image/webp' } }),
      )
    },
    {
      name: updatedAchievementsCache,
      path: entry + otherAchievement,
      bytes: [...(await readFile(join(root, otherAchievement)))],
    },
  )
  await Promise.all([
    reopened.waitForEvent('framenavigated'),
    reopenedPanel.locator('[data-offline-update]').click(),
  ])
  const updatedPanel = await openPanel(reopened)
  await updatedPanel.getByText('版本 ' + packageInfo.version, { exact: true }).waitFor()
  const cacheNames = await reopened.evaluate(() => caches.keys())
  assert.ok(cacheNames.includes(`${namespace}${updateBuild}:core`))
  assert.ok(cacheNames.includes(unrelatedCache))
  assert.equal(await cacheContains(reopened, viewPath), true)
  assert.ok(!cacheNames.includes(`${namespace}${publishedBuild}:core`))
  assert.ok(!cacheNames.includes(publishedAchievementsCache), '激活新版后应清理旧版成就缓存')
  assert.equal(await cacheContains(reopened, otherAchievement, updatedAchievementsCache), true)
  await context.setOffline(true)
  assert.equal(await loadAchievement(reopened, otherAchievement), true)
  assert.equal(await loadAchievement(reopened, viewedAchievement), false)
  await context.setOffline(false)
  console.log('✓ 同版本重新部署、激活后重新打开、旧缓存清理及图集保留')

  for (const directory of fileRoots) {
    const filePage = await context.newPage()
    watch(filePage)
    await filePage.goto(pathToFileURL(join(directory, 'index.html')).href)
    await filePage.locator('[data-welcome],.shell').first().waitFor()
    if (await filePage.locator('[data-welcome]').count())
      await filePage.locator('[data-welcome] [data-reading-mode=full]').click()
    await filePage.locator('canvas.world').waitFor()
    const localPanel = await openPanel(filePage)
    assert.match(await localPanel.innerText(), /当前文件可直接离线打开/)
    assert.equal(await filePage.locator('link[rel=manifest]').count(), 0)
    assert.equal(await filePage.evaluate(() => navigator.serviceWorker?.controller ?? null), null)
    await filePage.close()
  }
  assert.deepEqual(errors, [])
  console.log('✓ ' + (fileRoots.length === 1 ? '在线版' : '在线版和离线版') + '通过 file:// 双击打开')
} finally {
  await context?.close()
  server.close()
}
