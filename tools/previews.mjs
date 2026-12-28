import sharp from 'sharp'
import { mkdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { displayFile, imageList, settings, originals, previews } from './media.mjs'

const assets = await imageList()
const workers = 4
const webpEffort = 5
const bytesPerMiB = 1024 ** 2
let size = 0
for (const folder of new Set(assets.map((name) => dirname(join(previews, name)))))
  await mkdir(folder, { recursive: true })
async function convert(name) {
  const { width, quality } = settings(name)
  const out = await sharp(join(originals, name))
    .resize({ width, withoutEnlargement: true })
    .webp({ quality, effort: webpEffort })
    .toFile(join(previews, displayFile(name)))
  size += out.size
}
for (let i = 0; i < assets.length; i += workers)
  await Promise.all(assets.slice(i, i + workers).map(convert))
console.log('WebP 预览已生成', assets.length, '张，共', (size / bytesPerMiB).toFixed(2), 'MiB')
