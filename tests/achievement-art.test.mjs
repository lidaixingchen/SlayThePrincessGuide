import assert from 'node:assert/strict'
import { copyFile, mkdir, mkdtemp, readFile, rename, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import sharp from 'sharp'
import { achievementArtState, achievementIndexFile } from '../src/domain/achievement-art.ts'
import {
  encodeAchievementIndex,
  planAchievementArt,
  prepareAchievementPreviews,
  writeAchievementArt,
} from '../tools/achievement-art.mjs'

const catalog = [{ id: 'ACH_A' }, { id: 'ACH_B' }]
const definition = {
  ACH_A: { hidden: false, icon: 'a.jpg', icon_gray: 'locked.jpg' },
  ACH_B: { hidden: true, icon: 'b.jpg', icon_gray: 'own-gray.jpg' },
}
const entry = {
  id: 'ACH_A',
  state: 'icon',
  source: 'a.jpg',
  preview: 'a.webp',
  permission: '测试素材授权',
}

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'guide-achievement-art-'))
  const originals = join(root, 'originals')
  const previews = join(root, 'previews')
  for (const dir of [originals, previews]) await mkdir(dir)
  const image = () => sharp({ create: { width: 2, height: 2, channels: 3, background: '#722' } })
  await image().jpeg().toFile(join(originals, 'a.jpg'))
  await image().jpeg().toFile(join(originals, 'locked.jpg'))
  await image().jpeg().toFile(join(originals, 'own-gray.jpg'))
  await image().webp().toFile(join(previews, 'a.webp'))
  return { root, originals, previews, catalog, definition, crown: 'locked.jpg' }
}

test('完整版核对两态定义，只打包统一皇冠与各项专属图，缺图仍能构建', async () => {
  const plan = await planAchievementArt({ ...(await fixture()), mode: 'offline' })
  assert.deepEqual(plan.index, {
    crown: './achievements/locked.jpg',
    icons: { ACH_A: './achievements/a.jpg', ACH_B: null },
  })
  assert.deepEqual([...plan.files.keys()], ['achievements/a.jpg', 'achievements/locked.jpg'])
  assert.equal(plan.report.availableStates, 3)
  assert.equal(plan.report.packagedFiles, 2)
  assert.equal(plan.report.missing, 1)
  assert.equal(plan.report.errors.length, 0)
})

test('未收集皇冠由清单指定，其他灰图仅供核对，缺少皇冠时保留专属图', async () => {
  const paths = await fixture()
  const normal = await planAchievementArt({ ...paths, mode: 'offline', crown: 'own-gray.jpg' })
  assert.equal(normal.index.crown, './achievements/own-gray.jpg')
  assert.equal(normal.files.has('achievements/locked.jpg'), false)
  assert.equal(normal.index.icons.ACH_B, null)
  const incomplete = await planAchievementArt({ ...paths, mode: 'offline', crown: 'absent.jpg' })
  assert.equal(incomplete.index.crown, null)
  assert.equal(incomplete.index.icons.ACH_A, './achievements/a.jpg')
})

test('网页版仅打包获准状态，无需本机定义或原图即可复建', async () => {
  const paths = await fixture()
  const plan = await planAchievementArt({ ...paths, definition: null, mode: 'web', publication: [entry] })
  assert.equal(plan.report.verifiedDefinitions, 0)
  assert.equal(plan.report.availableStates, 1)
  assert.equal(plan.report.omitted, 3)
  assert.equal(plan.report.errors.length, 0)
  assert.deepEqual([...plan.files.keys()], ['achievements/a.webp'])
  const dest = join(paths.root, 'package')
  await writeAchievementArt(plan, dest, join(paths.root, 'report.json'))
  assert.equal(await readFile(join(dest, achievementIndexFile), 'utf8'), encodeAchievementIndex(plan.index))
})

test('网页版按清单发布共用皇冠，独立灰图不能充当未收集图标', async () => {
  const paths = await fixture()
  const approved = { ...entry, state: 'icon_gray', source: paths.crown, preview: 'locked.webp' }
  await sharp(join(paths.originals, approved.source)).webp().toFile(join(paths.previews, approved.preview))
  for (const local of [definition, null]) {
    const plan = await planAchievementArt({
      ...paths,
      definition: local,
      mode: 'web',
      publication: [entry, approved],
    })
    assert.deepEqual(plan.report.errors, [])
    assert.equal(plan.report.packagedFiles, 2)
    assert.deepEqual(plan.index, {
      crown: './achievements/locked.webp',
      icons: { ACH_A: './achievements/a.webp', ACH_B: null },
    })
  }
  const gray = { ...approved, id: 'ACH_B', source: definition.ACH_B.icon_gray, preview: 'own-gray.webp' }
  const rejected = await planAchievementArt({ ...paths, mode: 'web', publication: [entry, approved, gray] })
  assert.equal(rejected.report.errors.length, 1)
  assert.match(rejected.report.errors[0], /ACH_B\/icon_gray/)
  assert.equal(rejected.files.has('achievements/own-gray.webp'), false)
})

test('缺少定义时报告核对范围，空发布清单使用内置图标', async () => {
  const paths = await fixture()
  const offline = await planAchievementArt({ ...paths, definition: null, mode: 'offline' })
  const web = await planAchievementArt({ ...paths, mode: 'web', publication: [] })
  for (const plan of [offline, web]) {
    assert.equal(plan.files.size, 0)
    assert.deepEqual(plan.index, { crown: null, icons: { ACH_A: null, ACH_B: null } })
  }
  assert.equal(offline.report.unchecked, 4)
  assert.equal(web.report.omitted, 4)
})

test('重复、错配、未授权、缺图、损坏或发布目录多余文件均阻止发布', async () => {
  const paths = await fixture()
  const cases = [
    [entry, entry],
    [{ ...entry, state: 'icon_gray' }],
    [{ ...entry, id: 'ACH_UNKNOWN' }],
    [{ ...entry, permission: '' }],
    [{ ...entry, id: 'ACH_B', source: 'b.jpg', preview: 'b.webp' }],
    [],
  ]
  for (const publication of cases) {
    const plan = await planAchievementArt({ ...paths, mode: 'web', publication })
    assert.ok(plan.report.errors.length >= 1, JSON.stringify(publication))
  }
  const brokenPreviews = join(paths.root, 'broken')
  await mkdir(brokenPreviews)
  await writeFile(join(brokenPreviews, 'a.webp'), '损坏')
  const broken = await planAchievementArt({
    ...paths,
    previews: brokenPreviews,
    mode: 'web',
    publication: [entry],
  })
  assert.equal(broken.report.missing, 1)
  assert.equal(broken.report.errors.length, 1)
})

test('有效的 WebP 预览文件名必须与获准来源相对应', async () => {
  const paths = await fixture()
  const preview = 'other.webp'
  await rename(join(paths.previews, entry.preview), join(paths.previews, preview))
  const plan = await planAchievementArt({ ...paths, mode: 'web', publication: [{ ...entry, preview }] })
  assert.ok(plan.report.errors.includes(`ACH_A/icon 预览文件名应为 ${entry.preview}`))
  assert.equal(plan.files.size, 0)
})

test('预览制作将授权 JPEG 转为 WebP，发布只接受有效 WebP', async () => {
  const paths = await fixture()
  const options = { ...paths, publication: [entry] }
  const preview = join(paths.previews, entry.preview)
  const report = join(paths.root, 'report.json')
  const destination = join(paths.root, 'package')
  await copyFile(join(paths.originals, entry.source), preview)
  const rejected = await planAchievementArt({ ...options, mode: 'web' })
  assert.deepEqual(rejected.report.errors, ['ACH_A/icon 文件格式与扩展名不一致'])
  await assert.rejects(writeAchievementArt(rejected, destination, report), /文件格式与扩展名不一致/)

  const prepared = await prepareAchievementPreviews(options, report)
  assert.equal(prepared.count, 1)
  const plan = await planAchievementArt({ ...options, mode: 'web' })
  assert.deepEqual([...plan.files.values()], [preview])
  await writeAchievementArt(plan, destination, report)
  const packaged = join(destination, 'achievements', entry.preview)
  assert.equal((await sharp(packaged).metadata()).format, 'webp')
})

test('可见成就只根据收集记录切换皇冠与专属图，关闭插图和受保护条目保持星标', () => {
  assert.equal(achievementArtState(false, true, true), null)
  assert.equal(achievementArtState(false, true, false), null)
  assert.equal(achievementArtState(true, false, true), null)
  assert.equal(achievementArtState(true, false, false), null)
  assert.equal(achievementArtState(true, true, false), 'crown')
  assert.equal(achievementArtState(true, true, true), 'original')
})
