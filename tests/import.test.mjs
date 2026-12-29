import test from 'node:test'
import assert from 'node:assert/strict'
import { deflateSync } from 'node:zlib'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { readFileData, merge, exportNotes, progressDifference } from '../src/domain/import.ts'
import { readFields } from '../src/domain/renpy.ts'
import {
  blankRun,
  startRun,
  runStatus,
  runCount,
  record,
  projectState,
  suggest,
  buildItinerary,
} from '../src/domain/planner.ts'
import { blankProgress } from '../src/domain/catalog.ts'
import { walkContextKey } from '../src/domain/walk-progress.ts'

const word = (s) => {
  const b = Buffer.from(s),
    n = Buffer.alloc(4)
  n.writeUInt32LE(b.length)
  return Buffer.concat([Buffer.from('X'), n, b])
}
const toBuf = (data) =>
  Buffer.concat(data.map((d) => (typeof d === 'string' ? Buffer.from(d, 'binary') : Buffer.from(d))))
test('同名时间戳、假值和普通剧情文本不会解锁记忆，引用的真值按格合并', async () => {
  const raw = toBuf([
    [128, 2],
    '}(',
    word('_changed'),
    '}(',
    word('gallery_zch1_1'),
    'q',
    [0],
    'G',
    Buffer.alloc(8),
    word('gallery_zch1_3'),
    'G',
    Buffer.alloc(8),
    'u',
    'h',
    [0, 136],
    word('gallery_zch1_2'),
    [137],
    word('_achievements'),
    '](',
    word('ACH_RAZOR'),
    word('ACH_WINDOW'),
    'e',
    word('_seen_ever'),
    '}',
    word('gallery_zch1_4'),
    [136],
    'su.',
  ])
  const decoded = await readFileData(deflateSync(raw))
  assert.deepEqual(decoded.progress, { images: ['zch1_1'], badges: ['ACH_RAZOR'], vessels: ['razor'] })
  assert.equal(decoded.kind, 'persistent')
})
test('本地攻略进度可导出、恢复周目和合并，重复合并幂等', async () => {
  const run = record(startRun(), 'stranger-merge')
  const progress = { ...blankProgress(), images: ['den_7'], badges: ['ACH_DEN_LION'] }
  const steps = {
    [walkContextKey({ key: 'witch', origin: '', track: null })]: {
      stepId: 'witch-choice',
      complete: ['witch-cabin'],
    },
  }
  const parsed = await readFileData(Buffer.from(exportNotes(progress, run, steps)))
  assert.deepEqual(parsed.steps, steps)
  assert.deepEqual(parsed.run, run)
  const merged = merge({ ...blankProgress(), images: ['den_3'] }, parsed.progress)
  assert.deepEqual(merged.images, ['den_3', 'den_7'])
  assert.deepEqual(merge(merged, parsed.progress), merged)
})
test('攻略备份原样保留未记录、明确开始和存档导入的周目', async () => {
  const backup = (run) => readFileData(Buffer.from(exportNotes(blankProgress(), run, {})))
  const blank = await backup(blankRun())
  const started = await backup(startRun())
  const imported = await backup(projectState({ first_mound: 'stranger', loops_destroyed: 1 }))
  assert.equal(runStatus(blank.run), 'unrecorded')
  assert.equal(runStatus(started.run), 'started')
  assert.equal(runCount(started.run, 'empty'), 0)
  assert.equal(runStatus(imported.run), 'imported')
  assert.equal(runCount(imported.run, 'empty'), 1)
  assert.equal(runCount(imported.run, 'cruel'), null)
  const wild = projectState({ wild_encountered: false, witch_encountered: true })
  assert.deepEqual((await backup(wild)).run, wild)
})
test('导入的共享章节保留可能来源，备份来回不会变成已确定来源', async () => {
  const run = projectState({ first_mound: 'wildnerves', loops_finished: 1, current_princess: 'fury' })
  const restored = await readFileData(Buffer.from(exportNotes(blankProgress(), run, {})))
  assert.deepEqual(restored.run, run)
  assert.deepEqual(run.slots[0].possibleOrigins, ['beast', 'witch'])
  assert.deepEqual(run.active.possibleOrigins, ['adversary', 'tower'])
})
test('备份保留存档可确定的交付总数，不补写形态未知的容器', async () => {
  const imported = projectState({ first_mound: 'stranger', loops_finished: 3 })
  const backedUp = await readFileData(Buffer.from(exportNotes(blankProgress(), imported, {})))
  assert.deepEqual(backedUp.run, imported)
  assert.deepEqual(backedUp.progress.vessels, [])
})
test('存档字典分批写入时读取末批字段，导出再导入保留进行中的章节', async () => {
  const raw = toBuf([
    [128, 2],
    '}(',
    word('store.first_mound'),
    word('stranger'),
    word('store.loops_finished'),
    'K',
    [1],
    'u(',
    word('store.current_princess'),
    word('prisoner'),
    word('store.prisoner_encountered'),
    [136],
    'uN',
    [134],
    '.',
  ])
  const values = readFields(raw, true)
  assert.equal(values.get('store.first_mound'), 'stranger')
  assert.equal(values.get('store.current_princess'), 'prisoner')
  const run = projectState(Object.fromEntries([...values].map(([k, v]) => [k.slice('store.'.length), v])))
  assert.equal(run.active.key, 'prisoner')
  const pending = await readFileData(Buffer.from(exportNotes(blankProgress(), run, {})))
  assert.deepEqual(pending.run, run)
})
test('不识别的存档、无关 JSON 与残缺压缩流返回错误', async () => {
  for (const junk of ['{}', 'x', 'abc', deflateSync(Buffer.from([128, 2, 46]))])
    await assert.rejects(() => readFileData(Buffer.from(junk)))
})
const folder = process.env.STP_TEST_SAVES
test('本机 Ren’Py 存档只读兼容性', { skip: !folder }, async () => {
  const p = await readFileData(readFileSync(join(folder, 'persistent')))
  assert.equal(p.kind, 'persistent')
  console.log(
    '已识别记忆、成就、可确定的交付形态',
    p.progress.images.length,
    p.progress.badges.length,
    p.progress.vessels.length,
  )
  const slots = readdirSync(folder).filter((f) => f.endsWith('.save'))
  let total = 0,
    active = 0
  for (const slot of slots) {
    const parsed = await readFileData(readFileSync(join(folder, slot)))
    assert.equal(parsed.kind, 'slot')
    assert.ok(parsed.run.slots.length <= 5)
    if (parsed.run.active) {
      assert.ok(suggest(parsed.run, []).length)
      assert.equal(
        buildItinerary(['adversary', 'spectre', 'damsel'], parsed.run).every((r) => r.slots.length <= 5),
        true,
      )
      active++
    }
    total += parsed.run.slots.length
  }
  console.log('可读存档数、历次交付记录数、进行中的章节数', slots.length, total, active)
})

test('撤销导入只移除本次新增的收集项，保留导入后手动确认或取消的收集', () => {
  const before = { ...blankProgress(), images: ['zch1_1'] }
  const imported = { ...blankProgress(), images: ['zch1_3'], badges: ['ACH_RAZOR'] }
  const after = merge(before, imported)
  const added = progressDifference(after, before)
  const live = { ...after, images: ['zch1_3', 'zch1_2'], badges: ['ACH_RAZOR', 'ACH_WINDOW'] }
  assert.deepEqual(progressDifference(live, added), {
    images: ['zch1_2'],
    badges: ['ACH_WINDOW'],
    vessels: [],
  })
})
