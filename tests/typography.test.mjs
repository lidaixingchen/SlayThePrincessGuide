import test from 'node:test'
import assert from 'node:assert/strict'
import { access, readFile } from 'node:fs/promises'
import { fontFiles } from '../tools/typography.mjs'
import {
  hasLocalTypeface,
  installLocalTypeface,
  onTypefaceChange,
  resetLocalTypeface,
  typefaceFile,
} from '../src/typography.ts'

test('字体样式引用可分发的字体文件', async () => {
  const publicFile = (name) => new URL('../public/' + name, import.meta.url)
  const css = await readFile(publicFile('fonts.css'), 'utf8')
  const assets = [...css.matchAll(/url\('\.\/(.*?\.woff2?)'\)/g)].map((match) => match[1])
  const coreFonts = ['ink.woff2', 'serif.woff2', 'labels.woff']
  const listed = [...coreFonts, ...fontFiles.filter((name) => name.endsWith('.woff2'))]
  assert.deepEqual(assets.toSorted(), listed.toSorted())
  await Promise.all([...assets, 'OFL.txt', 'DejaVuSans.txt'].map((name) => access(publicFile(name))))
})

test('本地字体分别启用，加载错误保留正在使用的字体，复位后释放字库', async () => {
  const active = new Set()
  const properties = new Map()
  const document = {
    fonts: active,
    documentElement: {
      style: {
        setProperty: (key, value) => properties.set(key, value),
        removeProperty: (key) => properties.delete(key),
      },
    },
  }
  class TestFontFace {
    constructor(family, bytes) {
      this.family = family
      this.bytes = bytes
    }
    async load() {
      if (this.bytes.byteLength === 0) throw new Error('空字体')
      return this
    }
  }
  const globalDocument = globalThis.document
  const globalFontFace = globalThis.FontFace
  globalThis.document = document
  globalThis.FontFace = TestFontFace
  let changes = 0
  onTypefaceChange(() => changes++)
  try {
    await assert.rejects(installLocalTypeface(new File(['font'], '另一套.ttf')))
    assert.equal(changes, 0)
    await installLocalTypeface(new File(['font'], typefaceFile('kelmscott')))
    const [englishFace] = active
    assert.equal(hasLocalTypeface('kelmscott'), true)
    assert.equal(properties.get('--local-kelmscott'), '"Local Kelmscott"')
    await assert.rejects(installLocalTypeface(new File([], typefaceFile('kelmscott'))))
    assert.deepEqual([...active], [englishFace])
    assert.equal(changes, 1)
    await installLocalTypeface(new File(['font'], typefaceFile('kaiti')))
    assert.equal(hasLocalTypeface('kaiti'), true)
    assert.equal(properties.get('--local-kaiti'), '"Local KaiTi"')
    assert.equal(active.size, 2)
    resetLocalTypeface('kelmscott')
    assert.equal(hasLocalTypeface('kelmscott'), false)
    assert.equal(properties.has('--local-kelmscott'), false)
    assert.equal(active.has(englishFace), false)
    assert.equal(hasLocalTypeface('kaiti'), true)
    resetLocalTypeface('kaiti')
    assert.equal(changes, 4)
    assert.equal(active.size, 0)
    assert.equal(properties.size, 0)
  } finally {
    globalThis.document = globalDocument
    globalThis.FontFace = globalFontFace
  }
})
