import sharp from 'sharp'
import { mkdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { displayFile, imageList, settings, originals, previews } from './media.mjs'
import { achievementPreviewWidth, planAchievementArt, writeAchievementReport } from './achievement-art.mjs'

const assets = process.argv.includes('--achievements') ? [] : await imageList()
const workers = 4
const webpEffort = 5
const bytesPerMiB = 1024 ** 2
const achievementPreviewQuality = 82
const achievements = await planAchievementArt({ mode: 'web', prepare: true })
if (achievements.report.errors.length) await writeAchievementReport(achievements.report)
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
let achievementSize = 0
for (const [name, source] of achievements.files) {
  const target = join(previews, name)
  await mkdir(dirname(target), { recursive: true })
  const out = await sharp(source)
    .resize({
      width: achievementPreviewWidth,
      height: achievementPreviewWidth,
      fit: 'inside',
      withoutEnlargement: true,
    })
    .webp({ quality: achievementPreviewQuality, effort: webpEffort })
    .toFile(target)
  achievementSize += out.size
}
await writeAchievementReport((await planAchievementArt({ mode: 'web' })).report)
if (assets.length)
  console.log('画廊与配图', assets.length, '张，共', (size / bytesPerMiB).toFixed(2), 'MiB')
console.log(
  '成就预览',
  achievements.files.size,
  '张，共',
  (achievementSize / bytesPerMiB).toFixed(2),
  'MiB',
)
