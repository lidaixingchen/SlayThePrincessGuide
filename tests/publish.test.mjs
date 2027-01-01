import assert from 'node:assert/strict'
import { test } from 'node:test'
import { access, readdir, readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { achievements, memories, chapters } from '../src/domain/catalog.ts'
import { achievementIndexFile, imageList, displayFile, releaseFiles, settings } from '../tools/media.mjs'
import { appShellFiles, manifests, pwaReleaseFiles, workerFile } from '../tools/pwa-assets.mjs'
import {
  achievementPreviewWidth,
  encodeAchievementIndex,
  planAchievementArt,
} from '../tools/achievement-art.mjs'

test('公开版仅选用 WebP 预览，完整版本使用玩家本地资源', async () => {
  const names = await imageList()
  assert.equal(names.length, memories.size * 2 + chapters.size + 4)
  assert.equal(new Set(names.map(displayFile)).size, names.length)
  assert.ok(names.every((name) => displayFile(name).endsWith('.webp')))
  assert.ok(!releaseFiles.some((name) => name.startsWith('game/') || name.endsWith('.rpa')))
  assert.equal(displayFile('full/zch1_1.jpg'), 'full/zch1_1.webp')
})

test('网页版仅凭仓库预览即可为每项成就提供共用皇冠和各自的解锁图', async () => {
  const { index, files, report } = await planAchievementArt({ mode: 'web', definition: null })
  assert.deepEqual(report.errors, [])
  assert.ok(index.crown, '缺少未收集时的共用皇冠')
  const pictures = new Set([index.crown])
  for (const id of achievements.keys()) {
    const icon = index.icons[id]
    assert.ok(icon, `${id} 缺少解锁图`)
    assert.ok(!pictures.has(icon), `${id} 与皇冠或其他成就共用了解锁图`)
    pictures.add(icon)
  }
  assert.deepEqual(new Set([...files.keys()].map((name) => './' + name)), pictures)
})

test('网站目录满足发布清单，独立于本机高清原画', { skip: !process.env.STP_WEB_ROOT }, async () => {
  const dir = process.env.STP_WEB_ROOT
  const names = await imageList()
  const art = await planAchievementArt({ mode: 'web', definition: null })
  assert.deepEqual(art.report.errors, [])
  const expected = new Set([
    ...releaseFiles,
    ...appShellFiles,
    ...pwaReleaseFiles,
    ...names.map((n) => 'images/' + displayFile(n)),
    achievementIndexFile,
    ...art.files.keys(),
  ])
  const files = (await readdir(dir, { recursive: true, withFileTypes: true })).filter((f) => f.isFile())
  assert.equal(files.length, expected.size)
  for (const name of expected) await access(join(dir, name))
  assert.equal(existsSync(join(dir, 'game')), false)
  const { default: sharp } = await import('sharp')
  for (const name of names) {
    const { format, width } = await sharp(join(dir, 'images', displayFile(name))).metadata()
    assert.equal(format, 'webp', name)
    assert.ok(width <= settings(name).width, name)
  }
  const html = await readFile(join(dir, 'index.html'), 'utf8')
  assert.ok(html.includes('./guide.js') && html.includes('./guide.css'))
  assert.ok(!html.includes('src/main.ts'))
  assert.match(html, /worker-src 'self'/)
  const { version } = JSON.parse(await readFile('package.json', 'utf8'))
  const worker = await readFile(join(dir, workerFile), 'utf8')
  const workerManifest = worker.match(/\)\((\{[^\n]*\})\)\n$/)?.[1]
  assert.ok(workerManifest)
  const { coreFiles, previewFiles, achievementFiles } = JSON.parse(workerManifest)
  assert.deepEqual(achievementFiles, [...art.files.keys()])
  assert.ok(coreFiles.includes(achievementIndexFile))
  assert.ok(![...coreFiles, ...previewFiles].some((file) => art.files.has(file)))
  assert.equal(await readFile(join(dir, achievementIndexFile), 'utf8'), encodeAchievementIndex(art.index))
  for (const file of achievementFiles) {
    const picture = sharp(join(dir, file))
    const { format, width, height } = await picture.metadata()
    assert.equal(format, 'webp', file)
    assert.ok(Math.max(width, height) <= achievementPreviewWidth, file)
    await picture.stats()
  }
  assert.ok(worker.includes(JSON.stringify({ version }).slice(1, -1)))
  assert.match(worker, /"buildId":"[^"]+"/)
  for (const name of [...releaseFiles, ...appShellFiles])
    assert.equal(worker.includes(JSON.stringify(name)), !name.endsWith('.excalidraw'), name)
  for (const [file, labels] of Object.entries(manifests)) {
    const manifest = JSON.parse(await readFile(join(dir, file), 'utf8'))
    assert.equal(manifest.lang, labels.lang)
    assert.equal(manifest.name, labels.name)
    assert.equal(manifest.display, 'standalone')
    assert.equal(manifest.start_url, './')
    assert.equal(manifest.scope, './')
    assert.deepEqual(
      manifest.icons.map(({ sizes }) => sizes),
      ['192x192', '512x512'],
    )
    for (const { src, sizes } of manifest.icons) {
      const { format, width, height } = await sharp(join(dir, src)).metadata()
      assert.equal(format, 'png')
      assert.equal(width + 'x' + height, sizes)
    }
  }
})
