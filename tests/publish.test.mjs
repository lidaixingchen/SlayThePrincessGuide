import assert from 'node:assert/strict'
import { test } from 'node:test'
import { access, readdir, readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { memories, chapters } from '../src/domain/catalog.ts'
import { imageList, displayFile, releaseFiles, settings } from '../tools/media.mjs'

test('公开版仅选用 WebP 预览，完整版本使用玩家本地资源', async () => {
  const names = await imageList()
  assert.equal(names.length, memories.size * 2 + chapters.size + 4)
  assert.equal(new Set(names.map(displayFile)).size, names.length)
  assert.ok(names.every((name) => displayFile(name).endsWith('.webp')))
  assert.ok(!releaseFiles.some((name) => name.startsWith('game/') || name.endsWith('.rpa')))
  assert.equal(displayFile('full/zch1_1.jpg'), 'full/zch1_1.webp')
})

test('网站目录满足发布清单，独立于本机高清原画', { skip: !process.env.STP_WEB_ROOT }, async () => {
  const dir = process.env.STP_WEB_ROOT
  const names = await imageList()
  const expected = new Set([
    ...releaseFiles,
    'guide.css',
    'index.html',
    'guide.js',
    ...names.map((n) => 'images/' + displayFile(n)),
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
})
