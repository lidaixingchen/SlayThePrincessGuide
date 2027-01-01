import { copyFile, mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { gzipSync } from 'node:zlib'
import sharp from 'sharp'
import { achievementIndexFile } from '../src/domain/achievement-art.ts'
import { DATA_READY } from '../src/domain/sections.ts'
import catalogData from '../src/data/achievements.json' with { type: 'json' }
import artwork from './achievement-art.json' with { type: 'json' }

export const achievementFolder = 'achievements'
export const achievementPreviewWidth = 96
const assets = join('artifacts', '成就素材')
const localOriginals = join(assets, '原图')
const localDefinition = join(assets, '定义.json')
const webPreviews = join('web-art', achievementFolder)
const previewQuality = 82
const webpEffort = 5
const states = ['icon', 'icon_gray']
const sourceName = /^[a-zA-Z0-9_-]+\.(?:jpe?g|png)$/
const previewName = (source) => source.slice(0, source.lastIndexOf('.')) + '.webp'

export function achievementReportPath(mode) {
  return join(assets, mode === 'web' ? '网页版核对.json' : '完整版核对.json')
}

export function encodeAchievementIndex(index) {
  const encoded = gzipSync(JSON.stringify(index)).toString('base64')
  return `document.currentScript.dispatchEvent(new CustomEvent("${DATA_READY}",{detail:"${encoded}"}))`
}

async function readDefinition() {
  try {
    return JSON.parse(await readFile(localDefinition, 'utf8'))
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
    return null
  }
}

async function folderFiles(folder) {
  try {
    return (await readdir(folder, { recursive: true, withFileTypes: true }))
      .filter((entry) => !entry.isDirectory())
      .map((entry) => join(entry.parentPath, entry.name))
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
    return []
  }
}

async function readableImage(path, preview) {
  try {
    const image = sharp(path)
    const { format, width, height } = await image.metadata()
    const expected = preview ? 'webp' : path.endsWith('.png') ? 'png' : 'jpeg'
    if (format !== expected) return '文件格式与扩展名不一致'
    if (preview && Math.max(width, height) > achievementPreviewWidth) return '超过预览尺寸'
    await image.stats()
    return null
  } catch (error) {
    return error.code === 'ENOENT' || error.message.startsWith('Input file is missing')
      ? '缺少文件'
      : '图片无法读取'
  }
}

async function planArtwork(
  {
    mode,
    catalog = catalogData,
    definition = undefined,
    crown = artwork.crown,
    publication = artwork.publication,
    originals = localOriginals,
    previews = webPreviews,
  },
  prepare = false,
) {
  const local = definition === undefined ? await readDefinition() : definition
  const web = mode === 'web'
  const ids = new Set(catalog.map(({ id }) => id))
  const errors = []
  const rows = []
  const approvals = new Map()
  const previewFiles = new Map()
  if (ids.size !== catalog.length) errors.push('成就目录包含重复标识')
  for (const id of Object.keys(local ?? {})) if (!ids.has(id)) errors.push(`${id} 定义超出成就目录`)
  if (web) {
    for (const item of publication) {
      if (!item || typeof item !== 'object') {
        errors.push('发布条目格式有误')
        continue
      }
      const { id, state, source, preview, permission } = item
      const key = `${id}/${state}`
      if (
        !ids.has(id) ||
        !states.includes(state) ||
        (state === 'icon_gray' && source !== crown) ||
        typeof source !== 'string' ||
        !sourceName.test(source) ||
        typeof permission !== 'string' ||
        !permission.trim()
      ) {
        errors.push(`${key} 发布条目格式或发布依据有误`)
        continue
      }
      const expectedPreview = previewName(source)
      if (preview !== expectedPreview) {
        errors.push(`${key} 预览文件名应为 ${expectedPreview}`)
        continue
      }
      if (approvals.has(key)) {
        errors.push(`${key} 发布条目重复`)
        continue
      }
      const path = join(previews, preview)
      if (previewFiles.has(path) && previewFiles.get(path) !== source) {
        errors.push(`${key} 与其他来源共用预览文件名 ${preview}`)
        continue
      }
      approvals.set(key, item)
      previewFiles.set(path, source)
    }
    for (const path of await folderFiles(previews)) {
      if (!previewFiles.has(path)) errors.push(`发布预览目录包含额外文件 ${path}`)
    }
  }
  const index = { crown: null, icons: Object.fromEntries([...ids].map((id) => [id, null])) }
  const files = new Map()
  const checked = new Map()
  const sources = new Map()
  for (const id of ids) {
    for (const state of states) {
      const row = { id, state, source: local?.[id]?.[state] ?? null, status: '', reason: '' }
      rows.push(row)
      const key = `${id}/${state}`
      const approved = approvals.get(key)
      if (local && (!sourceName.test(row.source ?? '') || typeof local[id]?.hidden !== 'boolean')) {
        row.status = 'mismatch'
        row.reason = '缺少有效的成就定义'
      } else if (web && !approved) {
        row.status = 'omitted'
        row.reason = '未列入发布清单'
      } else if (!web && !local) {
        row.status = 'unchecked'
        row.reason = '未核对本机成就定义'
      } else if (approved && local && approved.source !== row.source) {
        row.status = 'mismatch'
        row.reason = '发布来源与成就定义错配'
      } else {
        row.source = approved?.source ?? row.source
        const target = `${achievementFolder}/${approved?.preview ?? row.source}`
        const validatePreview = web && !prepare
        const path = validatePreview ? join(previews, approved.preview) : join(originals, row.source)
        const usage = (sources.get(row.source) ?? 0) + 1
        sources.set(row.source, usage)
        if (!checked.has(path)) checked.set(path, await readableImage(path, validatePreview))
        const reason = checked.get(path)
        if (reason) {
          row.status = 'missing'
          row.reason = reason
        } else {
          row.status = 'available'
          // Steam 的灰图用于核对定义。攻略的未收集状态共用一张皇冠。
          if (state === 'icon') index.icons[id] = './' + target
          else if (row.source === crown) index.crown = './' + target
          else continue
          files.set(target, path)
        }
      }
      if (row.status === 'mismatch' || (web && row.status === 'missing'))
        errors.push(`${key} ${row.reason}`)
    }
  }
  const count = (status) => rows.filter((row) => row.status === status).length
  const report = {
    mode,
    expectedStates: ids.size * states.length,
    verifiedDefinitions: [...ids].filter(
      (id) =>
        typeof local?.[id]?.hidden === 'boolean' &&
        states.every((state) => sourceName.test(local[id][state] ?? '')),
    ).length,
    availableStates: count('available'),
    packagedFiles: files.size,
    crown: index.crown,
    originals: Object.values(index.icons).filter(Boolean).length,
    sharedFiles: [...sources.values()].filter((usage) => usage > 1).length,
    omitted: count('omitted'),
    unchecked: count('unchecked'),
    missing: count('missing'),
    mismatched: count('mismatch'),
    errors,
    rows,
  }
  return { files, index, report }
}

export function planAchievementArt(options) {
  return planArtwork(options)
}

export async function prepareAchievementPreviews({ previews = webPreviews, ...options } = {}, report) {
  const plan = await planArtwork({ ...options, previews, mode: 'web' }, true)
  if (plan.report.errors.length) await writeAchievementReport(plan.report, report)
  let size = 0
  for (const [name, source] of plan.files) {
    const target = join(previews, basename(name))
    await mkdir(dirname(target), { recursive: true })
    const output = await sharp(source)
      .resize({
        width: achievementPreviewWidth,
        height: achievementPreviewWidth,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .webp({ quality: previewQuality, effort: webpEffort })
      .toFile(target)
    size += output.size
  }
  return { count: plan.files.size, size }
}

export async function writeAchievementReport(report, path = achievementReportPath(report.mode)) {
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, JSON.stringify(report, null, 2) + '\n')
  if (report.errors.length) throw Error(report.errors.join('\n'))
}

export async function writeAchievementArt(
  plan,
  destination,
  report = achievementReportPath(plan.report.mode),
) {
  await writeAchievementReport(plan.report, report)
  await mkdir(destination, { recursive: true })
  for (const [name, source] of plan.files) {
    const target = join(destination, name)
    await mkdir(dirname(target), { recursive: true })
    await copyFile(source, target)
  }
  await writeFile(join(destination, achievementIndexFile), encodeAchievementIndex(plan.index))
}
