import test from 'node:test'
import assert from 'node:assert/strict'
import { deflateSync } from 'node:zlib'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { readFileData, exportNotes } from '../src/domain/import.ts'
import { readSlotFields, readLog } from '../src/domain/renpy.ts'
import {
  blankRun,
  startRun,
  runStatus,
  runCount,
  CAPACITY,
  FIELDS,
  deliveryOrder,
  deliveryPositions,
  encountered,
  record,
  projectState,
  runMapConditions,
  suggest,
  buildItinerary,
} from '../src/domain/planner.ts'
import { blankProgress, chapters, memories, roots, states } from '../src/domain/catalog.ts'
import { galleryVerified } from '../src/domain/collection.ts'
import { replayMapConditions } from '../src/domain/map-replay.ts'
import script from '../src/data/route-stops.json' with { type: 'json' }
import {
  reconcileReturnSave,
  recordReturn,
  repeatVoidChoice,
  returnPhase,
  undoReturn,
} from '../src/domain/return-progress.ts'
import { walkContextKey } from '../src/domain/walk-progress.ts'
import choiceData from '../src/data/choices.json' with { type: 'json' }
import { indexChoices } from '../src/domain/choices.ts'
import { detailSteps, START } from '../src/domain/catalog.ts'
import {
  confirmWalkAction,
  createWalkRoute,
  currentWalkActions,
  menuForWalkStep,
  walkMenuStart,
} from '../src/domain/walk-actions.ts'
import { startWalkAt } from '../src/domain/walk-progress.ts'

const loadChoices = () => indexChoices(choiceData)
const readBackup = (notes) =>
  readFileData(Buffer.from(exportNotes(blankProgress(), blankRun(), notes)), loadChoices)

test('备份预览确认真实起点、游标和操作历史，接纳手动从指定菜单另开走法', async () => {
  const context = { key: START, origin: '', track: null }
  const route = createWalkRoute(context, detailSteps(START), loadChoices)
  const first = confirmWalkAction(route, undefined, currentWalkActions(route)[0])
  const groups = menuForWalkStep(route, 1).groups
  const pick = groups.find((group) => group.blade === 'unarmed')
  const manual = startWalkAt(undefined, route.steps, 1, walkMenuStart(pick, pick.options[0]))
  const branch = confirmWalkAction(route, manual, currentWalkActions(route, manual)[0])
  const key = walkContextKey(context)
  const branchKey = walkContextKey({ ...context, branch: 'independent' })
  assert.deepEqual((await readBackup({ [key]: first, [branchKey]: branch })).steps, {
    [key]: first,
    [branchKey]: branch,
  })
  const nonexistent = { ...manual, start: { ...manual.start, stepId: 'missing' }, cursor: 'missing' }
  await assert.rejects(readBackup({ [key]: nonexistent }), { message: 'steps' })
  const fabricatedAction = {
    ...first,
    history: [{ ...first.history[0], option: 'invented', menu: 'invented' }],
  }
  await assert.rejects(readBackup({ [key]: fabricatedAction }), { message: 'steps' })
  const fabricatedResult = {
    ...first,
    cursor: first.start.stepId,
    history: [{ ...first.history[0], nextStepId: first.start.stepId }],
  }
  await assert.rejects(readBackup({ [key]: fabricatedResult }), { message: 'steps' })
  const fabricatedCondition = {
    ...first,
    history: [{ ...first.history[0], after: { voice: 'skeptic' } }],
  }
  await assert.rejects(readBackup({ [key]: fabricatedCondition }), { message: 'steps' })
  const fabricatedAnchor = {
    ...manual,
    start: { ...manual.start, anchor: { ...manual.start.anchor, conditions: { voice: 'skeptic' } } },
  }
  await assert.rejects(readBackup({ [branchKey]: fabricatedAnchor }), { message: 'steps' })
})

const word = (s) => {
  const b = Buffer.from(s),
    n = Buffer.alloc(4)
  n.writeUInt32LE(b.length)
  return Buffer.concat([Buffer.from('X'), n, b])
}
const toBuf = (data) =>
  Buffer.concat(data.map((d) => (typeof d === 'string' ? Buffer.from(d, 'binary') : Buffer.from(d))))
const boolean = (value) => [value ? 136 : 137]
const entries = (values) => values.flatMap(([key, value]) => [word(key), boolean(value)])
const persistent = (fields, root = 'dictionary') =>
  deflateSync(
    toBuf([
      [128, 2],
      ...(root === 'dictionary' ? [] : ['c', root, 'Persistent\n)', [129]]),
      '}(',
      ...entries(fields),
      'u',
      ...(root === 'dictionary' ? [] : ['b']),
      '.',
    ]),
  )

test('单份画廊区分明确关闭、可判断的缺省关闭与结构未知', async () => {
  const fields = [
    ['gallery_unlocked', true],
    ['zch1_flag', false],
    ['gallery_zch1_1', true],
  ]
  const complete = await readFileData(persistent(fields, 'renpy.persistent\n'))
  const opaque = await readFileData(persistent(fields, 'another\n'))
  assert.equal(complete.gallery.menu, 'open')
  assert.equal(complete.gallery.groups.zch1, 'closed')
  assert.equal(complete.gallery.cells.zch1_1, 'open')
  assert.equal(complete.gallery.cells.zch1_2, 'closed')
  assert.equal(opaque.gallery.groups.zch1, 'closed')
  assert.equal(opaque.gallery.cells.zch1_2, 'unknown')
})

test('只有成就的记录不提供独立画廊依据', async () => {
  const decoded = await readFileData(
    deflateSync(toBuf([[128, 2], '}(', word('_achievements'), '](', word('ACH_RAZOR'), 'eu.'])),
  )
  assert.deepEqual(decoded.progress.badges, ['ACH_RAZOR'])
  assert.equal(decoded.gallery, undefined)
})

test('两份画廊记录互补时各自仍缺一格，集齐独立于主菜单与成就', async () => {
  const groups = [...chapters.keys()].map((key) => [key + '_flag', true])
  const readGallery = (omit, extra = []) =>
    readFileData(
      persistent([
        ...groups,
        ...[...memories.keys()].filter((id) => id !== omit).map((id) => ['gallery_' + id, true]),
        ...extra,
      ]),
    )
  const a = await readGallery('ztlq_9')
  const b = await readGallery('zch1_13')
  assert.equal(new Set([...a.progress.images, ...b.progress.images]).size, memories.size)
  assert.equal(b.progress.images.length, memories.size - 1)
  assert.equal(b.gallery.cells.zch1_13, 'closed')
  assert.equal(galleryVerified(b.gallery), false)
  const all = await readGallery()
  assert.equal(galleryVerified(all.gallery), true)
  assert.equal(all.gallery.menu, 'closed')
  assert.deepEqual(all.progress.badges, [])
  const closed = await readGallery(null, [['zch1_flag', false]])
  assert.equal(galleryVerified(closed.gallery), false)
})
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
test('攻略备份保留收集、明确的周目与跟随起点', async () => {
  const run = record(startRun(), 'stranger-merge')
  const progress = { ...blankProgress(), images: ['den_7'], badges: ['ACH_DEN_LION'] }
  const witch = detailSteps('witch')[0].id
  const steps = {
    [walkContextKey({ key: 'witch', origin: '', track: null })]: {
      revision: 1,
      start: { kind: 'route', stepId: witch },
      cursor: witch,
      history: [],
    },
    [walkContextKey({ key: 'witch', origin: '', track: null, branch: 'branch' })]: {
      revision: 2,
      start: { kind: 'manual', stepId: witch },
      cursor: witch,
      history: [],
    },
  }
  const parsed = await readFileData(Buffer.from(exportNotes(progress, run, steps)), loadChoices)
  assert.deepEqual(parsed.steps, steps)
  assert.deepEqual(parsed.run, run)
  assert.deepEqual(parsed.progress, progress)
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
  for (const deliveryLayout of [[], ['witch']])
    await assert.rejects(backup({ ...blankRun(), deliveryLayout }), { message: 'format' })
  const wild = projectState({ wild_encountered: false, witch_encountered: true })
  assert.deepEqual((await backup(wild)).run, wild)
})
test('存档与备份分别保留首位公主和首个容器，只在确定时记录小屋条件', async () => {
  const saved = {
    first_mound: 'witch',
    loops_finished: 5,
    first_princess: 'harsh',
    first_princess_set: true,
    final_offer: true,
  }
  const run = projectState(saved)
  assert.equal(run.firstPrincess, 'harsh')
  assert.equal(run.finalOffer, true)
  const restored = await readFileData(Buffer.from(exportNotes(blankProgress(), run, {})))
  assert.deepEqual(restored.run, run)
  assert.equal(projectState({ ...saved, first_princess_set: false }).firstPrincess, undefined)
  assert.equal(projectState({ first_princess: 'stranger' }).firstPrincess, undefined)
  for (const change of [{ firstPrincess: 'witch' }, { finalOffer: 'yes' }])
    await assert.rejects(
      readFileData(Buffer.from(exportNotes(blankProgress(), { ...run, ...change }, {}))),
      { message: 'format' },
    )
})
test('导入的共享章节保留可能来源，备份来回不会变成已确定来源', async () => {
  const run = projectState({ first_mound: 'wildnerves', loops_finished: 1, current_princess: 'fury' })
  const restored = await readFileData(Buffer.from(exportNotes(blankProgress(), run, {})))
  assert.deepEqual(restored.run, run)
  assert.deepEqual(run.slots[0].possibleOrigins, ['beast', 'witch'])
  assert.deepEqual(run.active.possibleOrigins, ['adversary', 'tower'])
})
test('备份保留存档可确定的交付总数，不补写形态未知的容器', async () => {
  const imported = projectState({ first_mound: 'stranger', third_mound: 'needle', loops_finished: 4 })
  const backedUp = await readFileData(Buffer.from(exportNotes(blankProgress(), imported, {})))
  assert.deepEqual(backedUp.run, imported)
  assert.equal(deliveryOrder(backedUp.run, 'stranger'), 1)
  assert.equal(deliveryOrder(backedUp.run, 'needle'), 3)
  assert.deepEqual(backedUp.progress.vessels, [])
})
test('备份保留一次画廊核对依据，拒绝旧格式和无效跟随记录', async () => {
  const gallery = { menu: 'unknown', groups: { zch1: 'open' }, cells: { zch1_1: 'closed' } }
  const backup = exportNotes(blankProgress(), blankRun(), {}, gallery)
  assert.deepEqual((await readFileData(Buffer.from(backup))).gallery, gallery)
  const obsolete = JSON.stringify({ ...JSON.parse(backup), edition: 'slay-the-princess/reading-notes' })
  await assert.rejects(readFileData(Buffer.from(obsolete)), { message: 'backup-format' })
  const note = { revision: 0, start: { kind: 'manual', stepId: 'start' }, cursor: 'start', history: [] }
  for (const key of ['invalid', '{}'])
    await assert.rejects(readBackup({ [key]: note }), { message: 'steps' })
})
test('备份恢复在途菜单、空手返回手记及第六次阶段', async () => {
  const starting = projectState({ loops_destroyed: 3, current_princess: 'prisoner' })
  starting.returnWalk = {
    key: 'prisoner',
    origin: 'prisoner',
    choices: ['prisoner_1_start:244'],
  }
  const inFlight = await readFileData(Buffer.from(exportNotes(blankProgress(), starting, {})))
  assert.deepEqual(inFlight.run.returnWalk, starting.returnWalk)
  assert.equal(inFlight.run.returnHistory, undefined)
  const finished = {
    ...starting,
    returnWalk: {
      ...starting.returnWalk,
      choices: [...starting.returnWalk.choices, 'script:1745', 'script:1840'],
    },
  }
  const noted = recordReturn(finished, 'prisoner', 'prisoner')
  assert.equal(noted.returnHistory?.pending.length, 1)
  assert.deepEqual(noted.returnHistory.pending[0].undo?.walk, finished.returnWalk)
  const backed = await readFileData(Buffer.from(exportNotes(blankProgress(), noted, {})))
  assert.deepEqual(backed.run, noted)
  assert.deepEqual(backed.run.returnHistory, noted.returnHistory)
  const undone = undoReturn(backed.run)
  assert.equal(undone.returnHistory, undefined)
  assert.deepEqual(undone, finished)

  const loop = repeatVoidChoice(recordReturn(projectState({ loops_destroyed: 5 }), 'prisoner', 'prisoner'))
  const confirmed = await readFileData(Buffer.from(exportNotes(blankProgress(), loop, {})))
  assert.deepEqual(confirmed.run, loop)
  assert.equal(returnPhase(confirmed.run), 'awaitingChoice')
  const invalid = { ...starting, returnWalk: { ...starting.returnWalk, choices: ['invalid'] } }
  await assert.rejects(readFileData(Buffer.from(exportNotes(blankProgress(), invalid, {}))))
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
  const { data: values, rollback } = readSlotFields(raw)
  assert.equal(rollback, undefined)
  assert.equal(values.get('store.first_mound'), 'stranger')
  assert.equal(values.get('store.current_princess'), 'prisoner')
  const run = projectState(Object.fromEntries([...values].map(([k, v]) => [k.slice('store.'.length), v])))
  assert.equal(run.active.key, 'prisoner')
  const pending = await readFileData(Buffer.from(exportNotes(blankProgress(), run, {})))
  assert.deepEqual(pending.run, run)
})
test('第一章已选定的路线在进章前保留存档相遇状态，进章后按新记录判断', async () => {
  for (const { key } of roots) {
    const flags = { current_princess: key, loops_finished: 0 }
    const field = key + '_encountered'
    const fact = key + 'Encountered'
    const selected = projectState({ ...flags, [field]: false })
    assert.equal(selected.active.key, key)
    assert.equal(encountered(selected, key), false, key)
    const backup = await readFileData(Buffer.from(exportNotes(blankProgress(), selected, {})))
    assert.deepEqual(backup.run, selected)
    assert.equal(runMapConditions(backup.run)[fact], false, key)
    assert.equal(runMapConditions(backup.run, 'beforeActive')[fact], false, key)
    const reached = projectState({ ...flags, [field]: true })
    assert.equal(runMapConditions(reached)[fact], true, key)
    assert.equal(runMapConditions(reached, 'beforeActive')[fact], undefined, key)
    const choice = suggest(backup.run, []).find((item) => item.origin === key)
    const delivered = record(backup.run, choice.id, key)
    assert.equal(runMapConditions(delivered)[fact], true, key)
  }
})

test('不识别的存档、无关 JSON 与残缺压缩流返回错误', async () => {
  for (const junk of ['{}', 'x', 'abc', deflateSync(Buffer.from([128, 2, 46]))])
    await assert.rejects(() => readFileData(Buffer.from(junk)))
})
const encounterFields = new Map(
  Object.values(script.nodes)
    .flatMap((node) => node.effects ?? [])
    .filter(({ name, set }) => name.endsWith('Encountered') && set === true)
    .map(({ name }) => [name, name.replace(/Encountered$/, '_encountered')]),
)

test('存档地图条件覆盖操作脚本中所有会写入的相遇标记', () => {
  for (const value of [false, true]) {
    const flags = Object.fromEntries([...encounterFields.values()].map((field) => [field, value]))
    const facts = runMapConditions(projectState(flags))
    assert.deepEqual(
      new Set(Object.keys(facts).filter((name) => name.endsWith('Encountered'))),
      new Set(encounterFields.keys()),
    )
    for (const name of encounterFields.keys()) assert.equal(facts[name], value, name)
  }
})

function expectedDeliveries(fields) {
  const reported = fields.get('store.loops_finished')
  if (reported !== CAPACITY - 1) return reported
  // 镜前先写入第五个容器，终局开场的第一条赋值才更新次数。
  const delivered = FIELDS.map((field) => fields.get('store.' + field))
  if (
    delivered.at(-1) === fields.get('store.current_princess') &&
    delivered.every((value) => states.some(({ state }) => state === value))
  )
    return CAPACITY
  return reported
}

test('镜前写入第五个容器和终局更新次数之间，全部形态的交付顺序与回放一致', () => {
  const earlier = CAPACITY - 1
  const finalField = FIELDS.at(-1)
  for (const { state, origins } of states) {
    const previous = states
      .filter(
        (item) => item.key === item.state && item.origins.includes(item.key) && !origins.includes(item.key),
      )
      .slice(0, earlier)
      .map((item) => item.state)
    const flags = {
      ...Object.fromEntries(previous.map((value, index) => [FIELDS[index], value])),
      loops_finished: earlier,
      current_princess: state,
    }
    const mirror = { ...flags, [finalField]: state }
    const finale = { ...mirror, loops_finished: CAPACITY }
    for (const sample of [flags, mirror, finale]) {
      const fields = new Map(Object.entries(sample).map(([key, value]) => ['store.' + key, value]))
      const projected = replayMapConditions(projectState(sample))
      assert.equal(projected.deliveries, expectedDeliveries(fields), state)
      assert.equal(projected[script.replayFields[finalField]], sample[finalField], state)
    }
    assert.deepEqual(
      replayMapConditions(projectState(mirror)),
      replayMapConditions(projectState(finale)),
      state,
    )
  }
})

const mapFields = new Map([
  ...Object.entries(script.replayFields).map(([field, name]) => [name, field]),
  ['emptyReturns', 'loops_destroyed'],
  ['cruelMirrorReplies', 'mirror_n_cruel_count'],
  ['canAttemptFlee', 'mound_can_attempt_flee'],
  ['wraithExplored', 'wraith_woods_leave_explore'],
  ['clarityWaited', 'nightmare_2_wait_attempt'],
  ['firstPrincess', 'first_princess'],
  ['firstPrincessSet', 'first_princess_set'],
  ['finalOffer', 'final_offer'],
])

function rollbackTrace(rollback) {
  const history = rollback?.get('log') ?? []
  return history.map((row) => {
    const [generation, serial] = row.get('identifier') ?? []
    const location = row.get('context')?.get('current')
    if (!Number.isFinite(generation) || !Number.isInteger(serial) || location == null) return null
    return JSON.stringify([generation, serial, location])
  })
}

// 回滚日志只保留近期记录。前档末项出现在后档途中且重叠部分一致，才确认先后关系。
function* consecutiveSaves(saves) {
  const endpoints = new Map()
  for (const save of saves) {
    const last = save.trace.at(-1)
    if (!last) continue
    if (!endpoints.has(last)) endpoints.set(last, [])
    endpoints.get(last).push(save)
  }
  for (const after of saves) {
    for (const [index, point] of after.trace.slice(0, -1).entries()) {
      for (const before of endpoints.get(point) ?? []) {
        const overlap = Math.min(before.trace.length, index + 1)
        const start = index + 1 - overlap
        if (before.trace.slice(-overlap).every((id, offset) => id && id === after.trace[start + offset]))
          yield [before.run, after.run]
      }
    }
  }
}

test('只读配对按回滚编号、语句位置和共同历史区分先后、分支与同一落点', () => {
  const slot = (run, serial, location) => {
    const raw = toBuf([
      [128, 2],
      '}}',
      word('log'),
      ']}(',
      word('identifier'),
      'K',
      [1],
      'K',
      [serial],
      [134],
      word('context'),
      '}',
      word('current'),
      word(location),
      'suas',
      [134],
      '.',
    ])
    const { data, rollback } = readSlotFields(raw)
    assert.equal(data.size, 0)
    return { run, trace: rollbackTrace(rollback) }
  }
  const earlier = slot('prisoner', 1, 'woods')
  const later = slot('cage', 2, 'basement')
  const fork = slot('grey', 1, 'other')
  const shared = 'shared'
  const end = 'end'
  const before = { ...earlier, trace: ['start', shared, ...earlier.trace] }
  const after = { ...later, trace: [shared, ...earlier.trace, ...later.trace] }
  const other = { ...fork, trace: [shared, ...fork.trace, end] }
  const different = { run: 'different', trace: ['branch', ...earlier.trace, end] }
  const same = { run: 'same', trace: after.trace }
  const empty = { run: 'empty', trace: [] }
  const incomplete = { run: 'incomplete', trace: [null, ...earlier.trace, end] }
  assert.deepEqual([...consecutiveSaves([after, before, other, different, empty])], [['prisoner', 'cage']])
  assert.deepEqual([...consecutiveSaves([after, same])], [])
  assert.deepEqual([...consecutiveSaves([before, incomplete])], [])
})

const folder = process.env.STP_TEST_SAVES
test('本机 Ren’Py 存档只读兼容性', { skip: !folder }, async () => {
  const p = await readFileData(readFileSync(join(folder, 'persistent')))
  assert.equal(p.kind, 'persistent')
  assert.ok(p.gallery, '本机 persistent 应包含游戏画廊记录')
  assert.deepEqual(Object.keys(p.gallery.groups).sort(), [...chapters.keys()].sort())
  assert.deepEqual(Object.keys(p.gallery.cells).sort(), [...memories.keys()].sort())
  for (const [id, state] of Object.entries({ ...p.gallery.groups, ...p.gallery.cells }))
    assert.ok(state === 'open' || state === 'closed', `完整的画廊记录应能判定 ${id} 的状态`)
  const openCells = Object.keys(p.gallery.cells).filter((id) => p.gallery.cells[id] === 'open')
  assert.deepEqual([...p.progress.images].sort(), openCells.sort())
  console.log(
    '已识别记忆、成就、可确定的交付形态',
    p.progress.images.length,
    p.progress.badges.length,
    p.progress.vessels.length,
  )
  const slots = readdirSync(folder).filter((f) => f.endsWith('.save'))
  const saves = []
  let total = 0,
    active = 0
  for (const slot of slots) {
    const bytes = readFileSync(join(folder, slot))
    const parsed = await readFileData(bytes)
    assert.equal(parsed.kind, 'slot')
    const { data: fields, rollback } = readSlotFields(await readLog(bytes))
    saves.push({ run: parsed.run, trace: rollbackTrace(rollback) })
    const facts = replayMapConditions(parsed.run)
    assert.ok(parsed.run.slots.length <= CAPACITY)
    assert.equal(facts.deliveries, expectedDeliveries(fields))
    for (const { order, slot: delivered } of deliveryPositions(parsed.run)) {
      if (delivered) assert.equal(delivered.state, fields.get('store.' + FIELDS[order - 1]))
    }
    for (const [name, field] of encounterFields)
      assert.equal(facts[name], fields.get('store.' + field), name)
    for (const [name, value] of Object.entries(facts)) {
      if (value === undefined || name === 'deliveries' || encounterFields.has(name)) continue
      assert.ok(mapFields.has(name), name)
      assert.equal(value, fields.get('store.' + mapFields.get(name)), name)
    }
    const restored = await readFileData(Buffer.from(exportNotes(p.progress, parsed.run, {}, p.gallery)))
    assert.deepEqual(restored.run, parsed.run)
    assert.deepEqual(restored.progress, p.progress)
    assert.deepEqual(restored.gallery, p.gallery)
    if (parsed.run.active) {
      assert.equal(
        !!parsed.run.active.entryPending,
        fields.get('store.current_loop') === script.defaults.currentLoop,
      )
      assert.ok(suggest(parsed.run, []).length)
      assert.equal(
        buildItinerary(['adversary', 'spectre', 'damsel'], parsed.run).every(
          (r) => r.slots.length <= CAPACITY,
        ),
        true,
      )
      active++
    }
    total += parsed.run.slots.length
  }
  let continued = 0
  const comparable = (run) => ({
    ...run,
    locks: new Set(run.locks),
    knownEncounters: new Set(run.knownEncounters),
  })
  for (const [before, after] of consecutiveSaves(saves)) {
    const result = reconcileReturnSave(before, after)
    assert.equal(result.status, 'ready')
    assert.deepEqual(comparable(result.run), comparable(after))
    continued++
  }
  console.log(
    '可读存档数、历次交付记录数、进行中的章节数、连续存档对数',
    slots.length,
    total,
    active,
    continued,
  )
})
