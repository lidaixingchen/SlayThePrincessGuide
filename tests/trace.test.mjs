import test from 'node:test'
import 'fake-indexeddb/auto'
import { gzipSync } from 'node:zlib'
import { DATA_READY } from '../src/domain/sections.ts'
import choices from '../src/data/choices.json' with { type: 'json' }
import assert from 'node:assert/strict'
import { nextTick } from 'vue'
import { mapLinksFrom, originAt, search, vertices } from '../src/domain/navigation.ts'
import { stablePosition } from '../src/domain/map-positions.ts'
import { mapChoicePaths } from '../tools/map-forks.mjs'

const optionData = gzipSync(JSON.stringify(choices)).toString('base64')
const saved = new Map()
const tabReading = new Map()
const frames = []
let persistOriginalWindow
globalThis.window = Object.assign(new EventTarget(), {
  setTimeout,
  clearTimeout,
  innerWidth: 1280,
  addEventListener(type, listener, options) {
    if (type === 'pagehide') persistOriginalWindow ??= listener
    EventTarget.prototype.addEventListener.call(this, type, listener, options)
  },
})
globalThis.document = {
  documentElement: { dataset: {} },
  createElement: () => Object.assign(new EventTarget(), { remove() {} }),
  head: {
    append(script) {
      script.dispatchEvent(new CustomEvent(DATA_READY, { detail: optionData }))
      script.onload()
    },
  },
  querySelector: () => null,
  addEventListener() {},
}
globalThis.history = {
  state: null,
  pushState(value) {
    this.state = value
    frames.push(value)
  },
  replaceState(value) {
    this.state = value
    frames[frames.length - 1] = value
  },
}
Object.defineProperty(globalThis, 'localStorage', {
  value: {
    getItem: (key) => saved.get(key) ?? null,
    setItem: (key, value) => saved.set(key, value),
  },
})
Object.defineProperty(globalThis, 'sessionStorage', {
  value: {
    getItem: (key) => tabReading.get(key) ?? null,
    setItem: (key, value) => tabReading.set(key, value),
    removeItem: (key) => tabReading.delete(key),
  },
})
const store = await import('../src/progress-store.ts')
assert.equal(await store.refreshProgress(), true)
async function setRun(run) {
  assert.equal((await store.commitRun(store.runRevision.value, run)).status, 'saved')
}
const state = await import('../src/state.ts')
const { view, prefs, ui, steps, trace, inspect, page, moveToStep, home } = state
const walk = await import('../src/walk.ts')
const thorn = { kind: 'memory', id: 'thorn_15' }

for (const { id, option, next, browse } of [
  { id: 'nightmare_4', option: 'nightmare_encounter:504', next: 'nightmare_encounter:881', browse: true },
  { id: 'needle_14', option: 'adversary_2_start:1127', next: 'adversary_2_start:1273', browse: false },
]) {
  test(`原文加载中同一步切换菜单时，${browse ? '保留跨章查图，返回后对准新菜单' : '跟随到最新原文'}`, async () => {
    const tracking = await import('../src/map/tracking.ts')
    const { createWalkRoute, currentWalkActions, confirmWalkAction } = await import(
      '../src/domain/walk-actions.ts'
    )
    const { indexChoices } = await import('../src/domain/choices.ts')
    const append = document.head.append
    const delayed = []
    document.head.append = (script) => delayed.push(script)
    try {
      prefs.reading.mode = 'full'
      state.level(4)
      trace({ kind: 'memory', id })
      const context = walk.captureWalkContext()
      const index = steps.value.findIndex((step) => step.id === 'goal-' + id)
      const step = steps.value[index]
      assert.ok(await walk.startFollowingAt(context, steps.value, index))
      tracking.resumeRoute()
      await nextTick()
      assert.equal(delayed.length, 1)
      assert.equal(tracking.mapTurn.value, undefined)
      const key = tracking.trackingKey.value
      const previous = walk.walkNotes.value[key]
      const lookup = indexChoices(choices)
      const route = createWalkRoute(
        context,
        steps.value,
        () => lookup,
        state.chapterConditions(context.key),
      )
      const action = currentWalkActions(route, previous).find((item) => item.option === option)
      assert.ok(action)
      const updated = confirmWalkAction(route, previous, action)
      assert.equal(updated.cursor, previous.cursor)
      const oldCamera = { x: 789, y: 471, scale: 0.4 }
      view.camera = oldCamera
      if (browse) state.fromHit(search('荒野', 4)[0])
      const reading = view.mapReading
      const focus = view.focus
      const camera = { ...view.camera }
      // 伴随窗口已完成确认，本窗口仍在等待上一个菜单的数据。
      walk.walkNotes.value = {
        ...walk.walkNotes.value,
        [key]: { ...updated, revision: previous.revision + 1 },
      }
      await nextTick()
      const loaded = walk.loadWalkTurn(context, steps.value)
      for (const script of delayed.splice(0)) append(script)
      await loaded
      await nextTick()
      if (browse) {
        assert.equal(view.focus, focus)
        assert.equal(vertices[focus].key, 'wild')
        assert.equal(view.mapReading, reading)
        assert.deepEqual(view.camera, camera)
        assert.equal(tracking.mapTurn.value, undefined)
        tracking.resumeRoute()
        await nextTick()
        await walk.loadWalkTurn(context, steps.value)
        await nextTick()
      }
      assert.equal(state.mapStepId.value, step.id)
      assert.equal(tracking.mapTurn.value?.expected?.revision, walk.walkNotes.value[key].revision)
      assert.deepEqual(
        tracking.mapTurn.value.actions.map((item) => item.option),
        [next],
      )
      assert.equal(view.focus, state.routePlan.value.steps.find((item) => item.id === step.id).point)
      assert.equal(view.focus, tracking.followingPoint.value)
      assert.notDeepEqual(view.camera, oldCamera)
    } finally {
      document.head.append = append
      for (const script of delayed) append(script)
      walk.endFollowing()
      state.closeTrace()
      await store.refreshProgress()
    }
  })
}

test('查看分岔、跨章搜索和起点都保留原追踪，选中回应女巫后仅预览攻略第六步', async () => {
  prefs.reading.mode = 'full'
  state.level(4)
  view.galleryQuery = '棘刺'
  view.planTab = 'collection'
  trace(thorn)
  assert.equal(view.focus, 934)
  const context = walk.captureWalkContext()
  walk.openCompanion()
  inspect(511)
  assert.equal(view.track?.id, thorn.id)
  inspect(513)
  assert.equal(view.focus, 513)
  assert.ok(!state.currentTrail.value.nodes.includes(513))
  assert.equal(view.track?.id, thorn.id)
  state.fromHit(search('荒野', 4)[0])
  assert.equal(vertices[view.focus].key, 'wild')
  assert.equal(view.key, 'thorn')
  assert.equal(view.origin, 'witch')
  home()
  assert.equal(view.galleryQuery, '棘刺')
  assert.equal(view.planTab, 'collection')
  assert.equal(view.track?.id, thorn.id)
  moveToStep(steps.value[5], 5)
  assert.equal(view.focus, 405)
  assert.equal(state.mapStepId.value, 'thorn-answer-witch')
  page('guide')
  assert.equal(view.walkReading.previewId, 'thorn-answer-witch')
  assert.deepEqual(walk.getWalkProgress(context, steps.value), { index: 0, complete: [], finished: false })
  assert.deepEqual(walk.companionSession.value.context, context)
  await nextTick()
})

test('分享位置只增加一条历史，保留接收者语言、跟随与收集，刷新按图元标识恢复', async () => {
  state.setLanguage('zh')
  trace(thorn)
  const context = walk.captureWalkContext()
  assert.ok(await walk.startFollowingAt(context, steps.value, 5))
  const before = frames.length
  state.openSharedView({ kind: 'route', id: 'ztlq', page: 'map', origin: '', point: 915, lang: 'en' })
  assert.equal(frames.length, before + 1)
  assert.equal(view.focus, 915)
  assert.equal(view.track.id, 'thorn_15')
  assert.equal(prefs.lang, 'zh')
  assert.equal(walk.getWalkProgress(context, steps.value).index, 5)
  assert.equal(history.state.frame.position, vertices[915].id)
  assert.equal('focus' in history.state.frame, false)
  window.dispatchEvent(new Event('pagehide'))
  const reloaded = await import('../src/state.ts?stored')
  assert.equal(reloaded.prefs.lang, 'zh')
  assert.equal(reloaded.view.focus, 915)
  assert.equal(reloaded.view.track.id, 'thorn_15')
  assert.deepEqual(state.progress.value.images, [])
})

test('从筛选后的成就经关联记忆返回，原查询与追踪保留，确认只改变指定条目', async () => {
  prefs.lang = 'zh'
  page('achievements')
  view.awardFilter = 'missing'
  view.awardQuery = '真爱'
  const award = { kind: 'achievement', id: 'ACH_THORN_KISS' }
  const { previewAlbumEntry } = await import('../src/album.ts')
  previewAlbumEntry(award, { filter: 'missing', ids: [award.id] })
  state.preview(thorn)
  state.closeOverlay()
  assert.equal(ui.preview?.id, award.id)
  trace(ui.preview)
  assert.equal(view.focus, 934)
  await state.mark('images', thorn.id)
  assert.deepEqual(state.progress.value.images, ['thorn_15'])
  assert.deepEqual(state.progress.value.badges, [])
  assert.deepEqual(state.progress.value.vessels, [])
  assert.equal(state.run.value.source, 'unrecorded')
  state.returnToSource()
  assert.equal(view.page, 'achievements')
  assert.equal(view.awardQuery, '真爱')
  assert.equal(view.awardFilter, 'missing')
  assert.equal(view.track.id, award.id)
  await state.undoMark()
  assert.deepEqual(state.progress.value.images, [])
  await nextTick()
})

test('回到跟随位置恢复镜头，小窗推进后改为定位最新步骤', async () => {
  const tracking = await import('../src/map/tracking.ts')
  prefs.reading.mode = 'full'
  state.level(4)
  trace(thorn)
  const context = walk.captureWalkContext()
  assert.ok(await walk.startFollowingAt(context, steps.value, 5))
  tracking.resumeRoute()
  assert.equal(view.focus, 405)
  const remembered = { x: 1200, y: 2300, scale: 0.66 }
  view.camera = remembered
  tracking.locateTarget()
  assert.equal(view.focus, 934)
  const previous = tracking.beforeBranch.value
  assert.equal(previous.point, 511)
  tracking.visitBranch(previous)
  assert.equal(view.focus, 511)
  assert.equal(tracking.exits.value.find((e) => e.option === 512).returnsToTarget, 'no')
  tracking.enterBranch(tracking.exits.value.find((e) => e.option === 512))
  assert.equal(view.focus, 513)
  assert.deepEqual(view.mapReading.trail.slice(-2), [vertices[512].id, vertices[513].id])
  assert.equal(view.track.id, 'thorn_15')
  tracking.resumeRoute()
  assert.deepEqual(view.camera, remembered)
  assert.equal(view.focus, 405)
  inspect(513)
  const turn = await walk.loadWalkTurn(context, steps.value)
  const answer = turn.actions.find(({ option }) => option === 'witch_1_encounter:444')
  assert.ok(answer)
  assert.ok(await walk.confirmCurrentWalkAction(turn, answer, true))
  tracking.resumeRoute()
  assert.equal(view.focus, 403)
  assert.equal(state.mapStepId.value, 'thorn-enter-thorn')
  assert.equal(walk.getWalkProgress(context, steps.value).index, 6)
  moveToStep(steps.value[1], 1)
  await tracking.continueFromMap()
  assert.deepEqual(walk.getWalkProgress(walk.captureWalkContext(), steps.value), {
    index: 1,
    complete: [],
    finished: false,
  })
  assert.deepEqual(walk.getWalkProgress(context, steps.value), { index: 6, complete: [5], finished: false })
})

test('地图单击共同操作只记原文，保留可能的去向并支持撤销与恢复', async () => {
  const tracking = await import('../src/map/tracking.ts')
  const { validateBackupWalk } = await import('../src/domain/walk-backup.ts')
  const { indexChoices } = await import('../src/domain/choices.ts')
  const lookup = indexChoices(choices)
  prefs.reading.mode = 'full'
  state.level(4)
  trace({ kind: 'memory', id: 'spectre_15' })
  const context = walk.captureWalkContext()
  const index = steps.value.findIndex((step) => step.id === 'goal-spectre_15')
  assert.ok(await walk.startFollowingAt(context, steps.value, index))
  tracking.resumeRoute()
  await walk.loadWalkTurn(context, steps.value)
  await nextTick()
  const key = tracking.trackingKey.value
  const option = 'spectre_encounter:1008'
  const exit = tracking.exits.value.find((item) => tracking.exitAction(item)?.option === option)
  assert.ok(exit)
  const action = tracking.exitAction(exit)
  assert.deepEqual(action.outcomes.map((choice) => choice.observed).sort(), [
    'spectre_encounter:142',
    'spectre_encounter:1747',
  ])
  const before = walk.walkNotes.value[key]
  await tracking.finishOnMap(action.outcomes[0])
  assert.deepEqual(walk.walkNotes.value[key], before)
  await Promise.all([tracking.finishOnMap(action), tracking.finishOnMap(action)])
  const confirmed = walk.walkNotes.value[key]
  assert.equal(confirmed.history.length, 1)
  const [entry] = confirmed.history
  assert.equal(entry.option, option)
  assert.equal(entry.observed, undefined)
  assert.equal(entry.transition.stop, undefined)
  assert.deepEqual(await validateBackupWalk(key, structuredClone(confirmed), () => lookup), confirmed)
  await tracking.undoOnMap()
  assert.deepEqual(walk.walkNotes.value[key].history, before.history)
  assert.equal(walk.walkNotes.value[key].cursor, before.cursor)
  await tracking.finishOnMap(action)
  assert.deepEqual(walk.walkNotes.value[key].history, before.history)
})

test('降低范围后保留可见记忆，位置回到当前章节最后一个可见选择', () => {
  state.level(4)
  trace({ kind: 'memory', id: 'nightmare_11' })
  assert.equal(view.focus, 206)
  state.level(2)
  assert.equal(view.track?.id, 'nightmare_11')
  assert.equal(view.focus, 205)
  assert.ok(!state.currentTrail.value.nodes.includes(206))
  trace({ kind: 'memory', id: 'nightmare_12' })
  assert.equal(view.focus, 205)
  assert.ok(!state.currentTrail.value.nodes.includes(206))
  state.level(4)
})

test('星标按可见成就计数，亲吻与故事节点共享查询，退出后清除临时揭示', async () => {
  const { here } = await import('../src/map/collection.ts')
  const map = await import('../src/map/access.ts')
  state.level(4)
  trace(thorn)
  assert.deepEqual(map.starProgress.value.get(555), { collected: 0, total: 2 })
  await state.mark('badges', 'ACH_MIRROR_BREAK')
  assert.deepEqual(map.starProgress.value.get(555), { collected: 1, total: 2 })
  await state.mark('badges', 'ACH_MIRROR5')
  assert.deepEqual(map.starProgress.value.get(555), { collected: 2, total: 2 })
  assert.deepEqual(
    here.value
      .filter((e) => e.status === 'satisfied')
      .map((e) => e.item.id)
      .sort(),
    ['ACH_THORN_KISS', 'thorn_15', 'thorn_16'],
  )
  map.openStar(683)
  assert.equal(ui.preview.id, 'ACH_THORN_KISS')
  state.closeOverlay()
  assert.equal(view.track.id, 'thorn_15')
  map.openStar(555)
  assert.equal(view.focus, 555)
  prefs.reading.mode = 'collect'
  assert.equal(map.starProgress.value.has(683), false)
  assert.equal(
    here.value.some((entry) => entry.item.id === 'thorn_16'),
    false,
  )
  state.level(2)
  assert.equal(map.starProgress.value.has(555), false)
  assert.equal(map.starProgress.value.has(706), false)
  prefs.reading.mode = 'full'
  state.level(4)
})

test('全局清单直达缺项与片尾列表，集齐一格后只提示手动核对成就', async () => {
  const { memories } = await import('../src/domain/catalog.ts')
  page('achievements')
  const imported = await store.applyProgress(
    { kind: 'persistent', progress: { images: [...memories.keys()].slice(1), badges: [], vessels: [] } },
    store.previewProgress(),
    { collections: ['images'], steps: [], run: false },
  )
  assert.equal(imported.status, 'saved')
  const gallery = { kind: 'achievement', id: 'ACH_GALLERY_FIXED' }
  trace(gallery)
  assert.equal(view.page, 'gallery')
  assert.equal(view.memoryFilter, 'missing')
  assert.equal(view.gallery, '*')
  assert.equal(view.track.id, gallery.id)
  assert.equal(state.currentTrail.value.nodes.length, 0)
  await state.mark('images', [...memories.keys()][0])
  assert.equal(state.progress.value.images.length, 439)
  assert.equal(state.progress.value.badges.includes(gallery.id), false)
  const lastCell = state.ui.changes[0]
  await state.mark('badges', gallery.id)
  await state.undoMark(lastCell)
  assert.equal(state.progress.value.images.length, 438)
  assert.equal(state.progress.value.badges.includes(gallery.id), true)
  assert.equal(state.ui.changes[0].id, gallery.id)
  state.returnToSource()
  assert.equal(view.page, 'achievements')
  trace({ kind: 'achievement', id: 'ACH_CREDITS' })
  assert.equal(view.page, 'achievements')
  assert.equal(view.focus, -1)
})

test('直接地图定位保留筛选来源和指定入口，返回后优先还原查看的格子', async () => {
  const { previewAlbumEntry } = await import('../src/album.ts')
  const tracking = await import('../src/map/tracking.ts')
  state.closeTrace()
  page('gallery')
  view.gallery = 'wild'
  view.galleryQuery = '荒野'
  previewAlbumEntry({ kind: 'memory', id: 'wild_1' }, { filter: 'missing', ids: ['wild_1', 'wild_2'] })
  const point = (await import('../src/domain/navigation.ts')).fromGroup('wild', 'witch')
  const before = frames.length
  inspect(point, { origin: 'witch' })
  assert.equal(frames.length, before + 1)
  assert.equal(view.source.id, 'wild_1')
  assert.equal(view.origin, 'witch')
  assert.equal(view.track, null)
  assert.equal(tracking.focusOrigin.value, 'witch')
  state.returnToSource()
  assert.equal(view.page, 'gallery')
  assert.equal(view.galleryQuery, '荒野')
  trace(thorn)
  inspect(point, { origin: 'beast' })
  assert.equal(tracking.focusOrigin.value, 'beast')
  assert.equal(view.origin, 'witch')
  assert.equal(view.track.id, thorn.id)
})

test('收集模式隐藏解法旁注与悬停，章节入口仍能打开', async () => {
  const map = await import('../src/map/access.ts')
  state.closeTrace()
  prefs.reading.mode = 'collect'
  assert.equal(map.readablePoint(765), true)
  assert.equal(map.starProgress.value.has(765), false)
  assert.equal(map.readablePoint(935), false)
  prefs.reading.mode = 'full'
  assert.equal(map.readablePoint(935), true)
})

test('从分步攻略查看另一处后切回原页，选择具体步骤才打开地图预览', () => {
  state.showGroup('zch1', 'guide')
  view.scroll = 230
  moveToStep(steps.value[2], 2)
  page('guide')
  assert.equal(view.walkReading?.previewId, undefined)
  assert.equal(view.scroll, 230)
  moveToStep(steps.value[2], 2)
  page('guide', steps.value[2].id)
  assert.equal(view.walkReading.previewId, steps.value[2].id)
})

test('分岔悬浮高亮保留原终点，选定走法后直接前进并可返回', async () => {
  const tracking = await import('../src/map/tracking.ts')
  state.level(4)
  state.closeTrace()
  inspect(934)
  const last = tracking.beforeBranch.value
  assert.equal(last.point, 511)
  tracking.visitBranch(last)
  assert.equal(state.routePlan.value.target, 934)
  const earlier = tracking.beforeBranch.value
  tracking.visitBranch(earlier)
  assert.equal(tracking.afterBranch.value.point, 511)
  tracking.visitBranch(tracking.afterBranch.value)
  const exit = tracking.exits.value.find((exit) => exit.option === 512)
  const count = frames.length
  assert.deepEqual(tracking.branchHighlight(exit.option).route.nodes.slice(-3), [511, 512, 513])
  assert.equal(view.focus, 511)
  assert.equal(frames.length, count)
  assert.equal(state.routePlan.value.target, 934)
  tracking.enterBranch(exit)
  assert.equal(view.focus, 513)
  assert.equal(frames.length, count + 1)
  assert.equal(tracking.beforeBranch.value.point, 511)
  assert.equal(state.routePlan.value.target, 513)
  assert.equal(tracking.arrival.value.source.point, 511)
  tracking.backToChoice(tracking.arrival.value)
  assert.equal(view.focus, 511)
  assert.equal(view.track, null)
})

test('全图每条可选路线悬浮保留位置，一次前进与高亮走法一致，返回时保持原有顺序', async () => {
  const tracking = await import('../src/map/tracking.ts')
  const { exitAtPoint } = await import('../src/map/inspector.ts')
  prefs.reading.mode = 'full'
  state.level(4)
  state.closeTrace()
  const options = () => tracking.exits.value.map((exit) => exit.option)
  const key = (point, exit) => [point, exit.option, exit.destination].join('/')
  const expected = new Set(vertices.flatMap((_, p) => mapLinksFrom(p).map((link) => key(p, link))))
  const checked = new Set()
  for (const path of mapChoicePaths()) {
    const point = path.at(-1)
    const previous = path.findLast((id) => vertices[id].key !== vertices[point].key)
    const origin = originAt(point, vertices[previous]?.key)
    inspect(point, { origin, trail: path.map(stablePosition) })
    const before = options()
    assert.ok(before.length, String(point))
    for (const exit of tracking.exits.value) {
      const id = key(point, exit)
      const count = frames.length
      const preview = tracking.branchHighlight(exit.option)
      if (exit.option !== exit.destination) {
        const marked = exitAtPoint(state.routePlan.value, exit.option, prefs.level)
        assert.equal(marked?.source.point, point, id)
        assert.equal(marked.exit.destination, exit.destination, id)
      }
      assert.equal(preview.route.nodes.at(-1), exit.destination, id)
      assert.equal(view.focus, point, id)
      assert.equal(frames.length, count, id)
      tracking.enterBranch(exit)
      assert.equal(view.focus, exit.destination, id)
      assert.equal(frames.length, count + 1, id)
      assert.deepEqual(state.currentTrail.value.nodes, preview.route.nodes, id)
      const arrival = tracking.arrival.value
      assert.equal(arrival?.exit.option, exit.option, id)
      assert.equal(arrival.source.point, point, id)
      assert.equal(tracking.arrowChoice.value, undefined, id)
      tracking.backToChoice(arrival)
      assert.equal(view.focus, point, id)
      assert.deepEqual(state.currentTrail.value.nodes, path, id)
      assert.equal(tracking.focusOrigin.value, origin, id)
      assert.deepEqual(options(), before, id)
      checked.add(id)
    }
  }
  assert.deepEqual(checked, expected)
})

test('从地图直接打开每个选项标注，在适用的周目中点击一次就到达后续地点', async () => {
  const tracking = await import('../src/map/tracking.ts')
  const { LAST_EMPTY, record, startRun } = await import('../src/domain/planner.ts')
  prefs.reading.mode = 'full'
  state.level(4)
  state.closeTrace()
  const saved = state.run.value
  const pending = new Set()
  for (const source of vertices.keys()) {
    for (const { option, destination } of mapLinksFrom(source)) {
      if (option !== destination) pending.add(option)
    }
  }
  try {
    const afterWild = record(startRun(), 'wild-joined', 'witch')
    const emptyEnding = { ...startRun(), empty: LAST_EMPTY }
    for (const run of [startRun(), afterWild, emptyEnding]) {
      await setRun(run)
      for (const point of pending) {
        inspect(point, { origin: originAt(point) })
        const choice = tracking.arrowChoice.value
        if (!choice) continue
        assert.equal(choice.exit.option, point)
        tracking.enterBranch(choice.exit)
        assert.equal(view.focus, choice.exit.destination, String(point))
        assert.equal(tracking.arrival.value?.exit.option, point)
        pending.delete(point)
      }
    }
    assert.deepEqual([...pending], [])
  } finally {
    await setRun(saved)
  }
})

test('已遇灰公主时，地图袭击后回到初遇位置，关闭重试且保留原周目记录', async () => {
  const tracking = await import('../src/map/tracking.ts')
  const { record, startRun } = await import('../src/domain/planner.ts')
  const saved = state.run.value
  state.closeTrace()
  state.level(4)
  try {
    await setRun(record(startRun(), 'grey-burn', 'damsel'))
    const revision = store.runRevision.value
    inspect(326)
    const attack = tracking.exits.value.find((exit) => exit.option === 456)
    assert.equal(attack.history.kind, 'menu')
    tracking.enterBranch(attack)
    assert.equal(view.focus, 326)
    assert.deepEqual(view.mapReading.resumed.stops, ['prisoner_1_encounter:8'])
    assert.equal(tracking.currentConditions.value.prisonerCanSlayAttempt, false)
    assert.ok(!tracking.exits.value.some((exit) => exit.option === 456))
    assert.ok(tracking.exits.value.some((exit) => exit.option === 329))
    assert.equal(store.runRevision.value, revision)
  } finally {
    await setRun(saved)
  }
})

test('亡灵的离开卡片一次进入是否离开的分岔，沿用梦魇入口', async () => {
  const tracking = await import('../src/map/tracking.ts')
  state.closeTrace()
  inspect(210, { origin: 'nightmare' })
  const count = frames.length
  tracking.enterBranch(tracking.exits.value[0])
  assert.equal(view.focus, 488)
  assert.equal(frames.length, count + 1)
  assert.equal(tracking.focusOrigin.value, 'nightmare')
  assert.deepEqual(
    tracking.exits.value.map((x) => x.option),
    [490, 491],
  )
  tracking.enterBranch(tracking.exits.value.find((e) => e.option === 491))
  assert.equal(view.focus, 492)
  assert.deepEqual(state.currentTrail.value.nodes.slice(-4), [210, 488, 491, 492])
  tracking.backToChoice(tracking.arrival.value)
  assert.equal(view.focus, 488)
  assert.equal(tracking.focusOrigin.value, 'nightmare')
})

test('剃刀两条同终点路线按所选箭头前进，返回后能换走法', async () => {
  const tracking = await import('../src/map/tracking.ts')
  state.closeTrace()
  inspect(135)
  for (const option of [143, 142]) {
    const exit = tracking.exits.value.find((e) => e.option === option)
    tracking.enterBranch(exit)
    assert.equal(view.focus, 141)
    assert.deepEqual(state.currentTrail.value.nodes.slice(-3), [135, option, 141])
    assert.equal(tracking.arrival.value.exit.option, option)
    tracking.backToChoice(tracking.arrival.value)
    assert.equal(view.focus, 135)
  }
})

test('章节去向的地图逐步定位到操作绑定的原图位置，同文选项保留各自来路', async () => {
  const { default: directions } = await import('../src/data/chapter-directions.json', {
    with: { type: 'json' },
  })
  const { optionOperations } = await import('../src/domain/route-bindings.ts')
  const { positionIndex } = await import('../src/domain/map-positions.ts')
  const { fromGroup } = await import('../src/domain/navigation.ts')
  const tracking = await import('../src/map/tracking.ts')
  prefs.reading.mode = 'full'
  state.level(4)
  const checked = new Set()
  for (const { key, origin = '', id, options } of directions) {
    state.openDirection({ key, origin, direction: id, track: null })
    assert.deepEqual(
      steps.value.map((item) => item.choice),
      options,
    )
    for (const [index, step] of steps.value.entries()) {
      const label = [key, origin, id, step.choice].join(' / ')
      const bound = optionOperations(step.choice)
        .flatMap((operation) => [operation.from, operation.position])
        .map(positionIndex)
      assert.ok(bound.length && bound.every((point) => vertices[point]), label)
      const anchors = bound.filter(
        (point) => vertices[point].key === key && originAt(point, origin) === origin,
      )
      const point = state.focusedStepPoint(step, index)
      assert.equal(originAt(point, origin), origin, label)
      if (anchors.length) assert.ok(anchors.includes(point), label)
      else assert.equal(point, fromGroup(key, origin), label)
      assert.equal(step.mapPosition, stablePosition(point), label)
      moveToStep(step, index)
      assert.equal(view.focus, point, label)
      assert.equal(state.routePlan.value.target, point, label)
      assert.ok(state.routePlan.value.nodes.includes(point), label)
      assert.equal(state.mapStepId.value, step.id, label)
      assert.equal(tracking.stepPoint(index), point, label)
      assert.equal(walk.captureWalkContext().direction, id, label)
      checked.add(step.choice)
    }
  }
  assert.ok(checked.size)
  state.closeTrace()
})

test('同一选项的每次到访分别定位来路、步骤和返回分岔', async () => {
  const tracking = await import('../src/map/tracking.ts')
  const { displayedSteps } = await import('../src/map/inspector.ts')
  prefs.reading.mode = 'full'
  state.level(4)
  trace({ kind: 'memory', id: 'fury_1', origin: 'adversary' })
  const plan = state.routePlan.value
  const step = plan.steps.find((item) => item.id === 'fury-get-up-again')
  const visits = plan.nodes.flatMap((point, index) => (point === step.point ? [index] : []))
  assert.ok(visits.length > 1)
  for (const visit of visits) {
    inspect(step.point, { visit })
    assert.equal(tracking.visitIndex.value, visit)
    assert.equal(state.mapStepId.value, visit === step.index ? step.id : undefined)
    const shown = displayedSteps(
      steps.value,
      (_, index) => tracking.stepPoint(index),
      state.mapLocation.value,
      tracking.following.value,
    )
    assert.equal(shown.find((item) => item.step.id === step.id).here, visit === step.index)
    const choice = tracking.arrowChoice.value
    assert.equal(choice.index, visit - 1)
    assert.equal(choice.source.point, plan.nodes[visit - 1])
    tracking.backToChoice(choice)
    assert.equal(tracking.visitIndex.value, visit - 1)
  }
  state.closeTrace()
})

test('追踪愤怒时改选死去再返回，仍能在当次搏斗中选择站起来', async () => {
  const tracking = await import('../src/map/tracking.ts')
  prefs.reading.mode = 'full'
  state.level(4)
  trace({ kind: 'memory', id: 'fury_1', origin: 'adversary' })
  const fight = 373
  const stand = 375
  const die = 374
  const visits = state.routePlan.value.nodes.flatMap((point, index) => (point === fight ? [index] : []))
  assert.ok(visits.length > 1)
  for (const visit of visits.slice(0, -1)) {
    inspect(fight, { visit })
    const alternate = tracking.exits.value.find((exit) => exit.option === die)
    tracking.enterBranch(alternate)
    assert.equal(view.focus, alternate.destination)
    tracking.backToChoice(tracking.arrival.value)
    assert.equal(tracking.visitIndex.value, visit)
    assert.deepEqual(
      tracking.exits.value.map((exit) => exit.option),
      [stand, die],
    )
    assert.equal(view.track.id, 'fury_1')
    tracking.enterBranch(tracking.exits.value[0])
    assert.equal(tracking.arrival.value.index, visit)
  }
  state.closeTrace()
})

test('跟随荒野时跨章查图保留入章前经历和本章菜单状态，指定步骤与普通阅读采用相同条件', async () => {
  const { projectState } = await import('../src/domain/planner.ts')
  const { knownFacts } = await import('../src/domain/route-session.ts')
  const saved = state.run.value
  try {
    prefs.reading.mode = 'full'
    state.level(4)
    await setRun(
      projectState({
        current_princess: 'wild',
        wild_source: 'witch',
        wild_encountered: true,
        mound_can_attempt_flee: true,
      }),
    )
    trace({ kind: 'memory', id: 'wild_1', origin: 'witch' }, 'guide')
    const context = walk.captureWalkContext()
    const route = steps.value
    const start = 1
    const initial = await walk.loadWalkTurn(context, route, start, true)
    const expected = knownFacts(initial.route.facts)
    assert.equal(expected.wildEncountered, undefined)
    assert.equal(expected.canAttemptFlee, true)
    for (const key of ['wild', 'wraith', 'wild']) {
      const point = vertices.findIndex((node) => node.key === key)
      assert.ok(point >= 0)
      inspect(point)
      assert.equal(state.runConditions.value.canAttemptFlee, key === 'wild' ? true : undefined)
      page('guide')
      assert.equal(view.key, 'wild')
      assert.equal(view.track.id, 'wild_1')
      assert.deepEqual(knownFacts(state.runConditions.value), expected)
    }
    assert.ok(await walk.startFollowingAt(context, route, start))
    const resumed = await walk.loadWalkTurn(context, route)
    assert.deepEqual(resumed.expected.start.facts, expected)
    assert.deepEqual(
      resumed.actions.map((action) => action.option),
      initial.actions.map((action) => action.option),
    )
    assert.ok(resumed.actions.length > 0)
  } finally {
    await setRun(saved)
    state.closeTrace()
  }
})

test('明确冲突的终局条件标出读档原因，保留通用走法的两个出口', async () => {
  const tracking = await import('../src/map/tracking.ts')
  const saved = state.run.value
  await setRun({ ...saved, source: 'started', cruel: 2 })
  trace({ kind: 'achievement', id: 'ACH_END_SLAY' })
  inspect(546)
  assert.equal(state.routePlan.value.issue, 'conflict')
  assert.deepEqual(
    tracking.exits.value.map((x) => x.option),
    [548, 549],
  )
  assert.equal(tracking.exits.value[0].conditions[0].recorded, 'conflict')
  assert.equal(tracking.exits.value[1].conditions[0].recorded, 'satisfied')
  await setRun(saved)
})

test('收紧范围时保留六格梦魇记忆及其跟随进度，按实际操作位置隐藏末步、图片、解法和深层搜索', async () => {
  const { albumEntryReadable } = await import('../src/album.ts')
  for (let i = 11; i <= 16; i++) {
    const id = 'nightmare_' + i
    state.level(4)
    trace({ kind: 'memory', id })
    const context = walk.captureWalkContext()
    const last = steps.value.length - 1
    assert.ok(await walk.startFollowingAt(context, steps.value, last))
    const finish = steps.value[last]
    state.level(2)
    assert.equal(view.focus, 205)
    assert.equal(state.routePlan.value.status, 'partial')
    assert.equal(state.routePlan.value.issue, 'range')
    assert.equal(steps.value.length, last)
    assert.ok(!state.routePlan.value.steps.some((step) => step.id === finish.id))
    assert.ok(!search(finish.text[0], 2).some((hit) => hit.id === id))
    assert.equal(albumEntryReadable('memory', id, true), false)
    assert.equal(state.targetVisible(view.track), true)
    state.level(4)
    assert.equal(walk.getWalkProgress(context, steps.value).index, last)
  }
})

test('伴随窗口固定路线后，按当前范围重算可见步骤', () => {
  state.level(4)
  trace({ kind: 'memory', id: 'nightmare_11' })
  walk.openCompanion()
  const session = walk.companionSession.value
  assert.equal(session.steps.at(-1).id, 'goal-nightmare_11')
  trace(thorn)
  state.level(2)
  assert.ok(!session.steps.some((s) => s.id === 'goal-nightmare_11'))
  state.level(4)
  assert.equal(session.steps.at(-1).id, 'goal-nightmare_11')
})
test('规划列表回到原来源和收集模式，空列表聚焦原页签', async () => {
  const { captureSource, applySource, focusSource } = await import('../src/list-return.ts')
  const plan = { ...view, page: 'plan', planTab: 'plans', collect: true, planOrigins: { wild_1: 'witch' } }
  const source = captureSource(plan, null, 'wild_1', ['wild_1'])
  const next = { ...plan, planTab: 'collection', collect: false, planOrigins: { wild_1: 'beast' } }
  applySource(next, source)
  assert.equal(next.planTab, 'plans')
  assert.equal(next.collect, true)
  assert.equal(next.planOrigins.wild_1, 'witch')
  let focused
  const bounds = () => ({ top: 0, bottom: 10 })
  const container = {
    querySelectorAll: () => [],
    querySelector: (s) => ({
      focus() {
        focused = s
      },
      closest: () => null,
      getBoundingClientRect: bounds,
    }),
    getBoundingClientRect: bounds,
  }
  focusSource(container, source)
  assert.match(focused, /data-plan-tab.+(plans|aria-pressed)/)
})
test('事件核对读取到达分岔当时的刀和声音，首个容器只采纳已知顺序', async () => {
  const map = await import('../src/map/collection.ts')
  const { projectState } = await import('../src/domain/planner.ts')
  const run = state.run.value
  state.level(4)
  trace({ kind: 'memory', id: 'den_3' })
  assert.equal(map.here.value.find((entry) => entry.item.id === 'den_3').status, 'satisfied')
  const first = { key: 'stranger', origin: 'stranger', certain: true }
  await setRun({ ...run, source: 'started', slots: [first], unresolvedSlots: 0 })
  assert.equal(map.collectionQuery().firstVessel, 'stranger')
  await setRun({ ...state.run.value, unresolvedSlots: 1 })
  assert.equal(map.collectionQuery().firstVessel, undefined)
  await setRun(projectState({ first_mound: 'stranger', third_mound: 'needle' }))
  assert.equal(map.collectionQuery().firstVessel, 'stranger')
  assert.equal(map.collectionQuery().deliveries, undefined)
  assert.equal(map.collectionQuery().deliveryMinimum, 3)
  await setRun(projectState({ third_mound: 'needle', loops_finished: 4 }))
  assert.equal(map.collectionQuery().firstVessel, undefined)
  assert.equal(map.collectionQuery().deliveries, 4)
  await setRun(projectState({ loops_destroyed: 0 }))
  assert.equal(map.collectionQuery().deliveries, undefined)
  await setRun(projectState({ loops_finished: 0 }))
  assert.equal(map.collectionQuery().deliveries, 0)
  await setRun(run)
})

test('上一个分岔按同一阅读模式过滤可用出口和隐藏的去向', async () => {
  const tracking = await import('../src/map/tracking.ts')
  state.closeTrace()
  state.level(4)
  prefs.reading.mode = 'first'
  inspect(765)
  const previous = tracking.beforeBranch.value
  assert.notEqual(previous?.point, 185)
  if (previous) {
    tracking.visitBranch(previous)
    assert.ok(tracking.exits.value.length >= 2)
  }
  inspect(185)
  assert.deepEqual(
    tracking.exits.value.map((x) => x.option),
    [190],
  )
  prefs.reading.mode = 'full'
  assert.deepEqual(tracking.exits.value.map((x) => x.option).sort(), [189, 190])
})

test('清除地图路线后保留镜头和章节，经历史、刷新及页签恢复选择状态', async () => {
  const tracking = await import('../src/map/tracking.ts')
  state.showGroup('witch', 'map')
  moveToStep(steps.value[0], 0)
  view.inspect = false
  const camera = { x: 260, y: 180, scale: 1.25 }
  view.camera = camera
  const source = { key: view.key, origin: view.origin }
  assert.ok(state.currentTrail.value.nodes.length > 0)
  assert.ok(tracking.followingPoint.value !== undefined)

  state.clearMapSelection()
  const selectedFrame = frames.at(-2)
  const clearedFrame = frames.at(-1)
  assert.equal(state.hasMapSelection.value, false)
  assert.equal(view.focus, -1)
  assert.equal(view.inspect, false)
  assert.equal(state.mapStepId.value, undefined)
  assert.equal(tracking.followingPoint.value, undefined)
  assert.equal(tracking.nextPoint.value, undefined)
  assert.equal(tracking.beforeBranch.value, undefined)
  assert.equal(tracking.afterBranch.value, undefined)
  assert.deepEqual(state.currentTrail.value, { nodes: [], arrows: [] })
  assert.deepEqual(view.camera, camera)
  assert.deepEqual({ key: view.key, origin: view.origin }, source)
  state.clearMapSelection()
  assert.equal(frames.at(-1), clearedFrame)

  window.dispatchEvent(Object.assign(new Event('popstate'), { state: selectedFrame }))
  assert.equal(state.hasMapSelection.value, true)
  assert.ok(state.currentTrail.value.nodes.length > 0)
  window.dispatchEvent(Object.assign(new Event('popstate'), { state: clearedFrame }))
  assert.equal(state.hasMapSelection.value, false)
  assert.deepEqual(view.camera, camera)
  page('guide')
  state.clearMapSelection({ ...camera, scale: 1 })
  assert.equal(view.key, source.key)
  page('map')
  assert.equal(state.hasMapSelection.value, false)
  assert.deepEqual(view.camera, camera)

  persistOriginalWindow(new Event('pagehide'))
  const reloaded = await import('../src/state.ts?clear-map-selection')
  assert.equal(reloaded.hasMapSelection.value, false)
  assert.deepEqual(reloaded.view.camera, camera)
  inspect(511)
  assert.equal(state.hasMapSelection.value, true)
  assert.equal(view.focus, 511)
})

test('地图空白交互保留主动追踪，明确结束时保留进度与显示镜头', async () => {
  trace(thorn)
  const context = walk.captureWalkContext()
  const route = steps.value
  assert.ok(await walk.startFollowingAt(context, route, 1))
  const progress = walk.getWalkProgress(context, route)
  const collection = { ...state.progress.value }
  const run = { ...state.run.value }
  const displayedCamera = { x: 340, y: 210, scale: 0.82 }

  state.dismissMapSelection(displayedCamera)
  assert.equal(view.inspect, false)
  assert.equal(view.track.id, thorn.id)
  assert.ok(state.currentTrail.value.nodes.length > 0)
  state.clearMapSelection(displayedCamera)
  assert.equal(view.track, null)
  assert.equal(state.hasMapSelection.value, false)
  assert.deepEqual(view.camera, displayedCamera)
  assert.deepEqual(walk.getWalkProgress(context, route), progress)
  assert.deepEqual(state.progress.value, collection)
  assert.deepEqual(state.run.value, run)
})

test('切换愤怒入口时沿用收集目标并匹配新入口的场景操作', async () => {
  const { currentRouteDestination } = await import('../src/links.ts')
  const { shareURL, readShare } = await import('../src/domain/sharing.ts')
  state.level(4)
  trace({ kind: 'memory', id: 'fury_15', origin: 'adversary', action: 'fury-give-up-with-contrarian' })
  trace({ ...view.track, origin: 'tower' })
  assert.equal(view.focus, 442)
  assert.equal(view.track.id, 'fury_15')
  assert.equal(view.origin, 'tower')
  assert.equal(state.focusedAction.value.action.id, 'fury-unwind-after-tower-unarmed')
  assert.equal(state.routePlan.value.action, state.focusedAction.value.action.id)
  assert.ok(readShare(new URL(shareURL(currentRouteDestination())).hash))
  trace({ kind: 'memory', id: 'fury_20', origin: 'adversary', action: 'fury-heart-replay' })
  trace({ ...view.track, origin: 'tower' })
  assert.equal(view.track.action, 'fury-heart-replay')
})
test('在同一图元预览另一走法时保留原路线，分享仅指向当前查看的位置和原路线', async () => {
  const { currentRouteDestination, currentMapDestination } = await import('../src/links.ts')
  prefs.reading.mode = 'full'
  const id = 'razor_10'
  trace({ kind: 'memory', id, action: 'razor-make-her-blush' })
  assert.equal(state.mapStepId.value, 'goal-' + id)
  state.inspectAction(id, '', 'razor-flirt-armed')
  assert.equal(currentMapDestination().action, 'razor-flirt-armed')
  assert.equal(currentRouteDestination().action, 'razor-make-her-blush')
  assert.equal(state.mapStepId.value, undefined)
  assert.equal(view.focus, 150)
  assert.ok(state.routePlan.value.nodes.includes(144))
})
test('从独立操作位置回看分岔和出口，按该操作的必经点重算路线', async () => {
  const tracking = await import('../src/map/tracking.ts')
  state.closeTrace()
  state.inspectAction('razor_10', '', 'razor-flirt-armed')
  const path = state.routePlan.value
  assert.ok(path.nodes.includes(145))
  tracking.visitBranch(tracking.beforeBranch.value)
  assert.equal(view.mapReading.scene?.action, 'razor-flirt-armed')
  assert.deepEqual(state.routePlan.value.nodes, path.nodes)
  assert.equal(state.focusedAction.value, undefined)
  const chosen = tracking.exits.value.find((exit) => exit.recommended)
  tracking.enterBranch(chosen)
  assert.equal(view.focus, chosen.destination)
  assert.equal(view.mapReading.scene?.action, 'razor-flirt-armed')
  assert.deepEqual(state.routePlan.value.nodes, path.nodes)
  inspect(150)
  assert.equal(view.mapReading.scene, undefined)
  assert.equal(state.focusedAction.value, undefined)
})

test('三类进度目标从详情进入攻略，缺项和结局保持在原清单内', async () => {
  const checklist = await import('../src/checklist.ts')
  state.level(4)
  prefs.reading.mode = 'full'
  for (const [id, kind, child] of [
    ['ACH_GALLERY_FIXED', 'gallery', { kind: 'memory', id: 'ztlq_9' }],
    ['ACH_CREDITS', 'endings', { kind: 'achievement', id: 'ACH_END_VOID' }],
  ]) {
    page('achievements')
    view.awardQuery = id
    const target = { kind: 'achievement', id }
    assert.equal(await walk.followTarget(target), 'followed')
    assert.equal(view.page, 'guide')
    assert.equal(view.checklist, kind)
    await checklist.followChecklistTarget(child, [child.id])
    assert.equal(view.page, 'guide')
    assert.equal(view.track.id, child.id)
    assert.equal(view.checklist, undefined)
    assert.ok(checklist.canReturnToChecklist.value)
    checklist.returnToChecklist()
    assert.equal(view.page, 'guide')
    assert.equal(view.checklist, kind)
    assert.equal(view.track.id, id)
    state.returnToSource()
    assert.equal(view.page, 'achievements')
    assert.equal(view.awardQuery, id)
  }
})

test('刷新子攻略后从本标签页恢复父清单、阅读位置和原列表', async () => {
  const checklist = await import('../src/checklist.ts')
  state.level(4)
  prefs.reading.mode = 'full'
  const cases = [
    ['ACH_GALLERY_FIXED', { kind: 'memory', id: 'ztlq_9' }, 'gallery', 'gallery-refresh'],
    ['ACH_CREDITS', { kind: 'achievement', id: 'ACH_END_FREE1' }, 'endings', 'credits-refresh'],
  ]
  for (const [id, child, kind, reload] of cases) {
    page('achievements')
    view.awardQuery = id
    await walk.followTarget({ kind: 'achievement', id })
    const top = 72
    view.scroll = top
    checklist.gallerySelection.chapter = 'ztlq'
    checklist.gallerySelection.all = true
    await checklist.followChecklistTarget(child, [child.id, 'ztlq_10'])
    const restored = await import('../src/checklist.ts?' + reload)
    assert.equal(restored.canReturnToChecklist.value, true)
    const savedTab = new Map(tabReading)
    tabReading.clear()
    const otherTab = await import('../src/checklist.ts?new-' + reload)
    assert.equal(otherTab.canReturnToChecklist.value, false)
    for (const [key, value] of savedTab) tabReading.set(key, value)
    prefs.level = 1
    assert.equal(restored.canReturnToChecklist.value, false)
    prefs.level = 4
    if (kind === 'endings') assert.equal(restored.creditsParent.value.id, id)
    restored.returnToChecklist()
    assert.equal(view.checklist, kind)
    assert.equal(view.scroll, top)
    assert.equal(view.source.id, id)
    assert.deepEqual(restored.checklistReturning.value.items, [child.id, 'ztlq_10'])
    if (kind === 'gallery') {
      assert.equal(restored.gallerySelection.chapter, 'ztlq')
      assert.equal(restored.gallerySelection.all, true)
    } else assert.equal(restored.endingSelection.item, child.id)
    state.returnToSource()
    assert.equal(view.awardQuery, id)
  }
})
