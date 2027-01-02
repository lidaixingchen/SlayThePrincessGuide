import assert from 'node:assert/strict'
import test from 'node:test'
import { gzipSync } from 'node:zlib'
import { fromGroup } from '../src/domain/navigation.ts'
import { variants } from '../src/domain/catalog.ts'
import { findChapters } from '../src/domain/chapter-search.ts'
import { walkContextKey } from '../src/domain/walk-progress.ts'
import { DATA_READY, choiceFile } from '../src/domain/sections.ts'
import { searchGuide } from '../src/domain/search.ts'
import choices from '../src/data/choices.json' with { type: 'json' }
import { chapterChoices, indexOptions } from '../tools/sections.mjs'

const session = new Map()
globalThis.window = Object.assign(new EventTarget(), {
  innerWidth: 1200,
  setTimeout,
  clearTimeout,
  requestAnimationFrame: (callback) => callback(),
})
globalThis.document = Object.assign(new EventTarget(), {
  documentElement: { dataset: {} },
  createElement: () => ({}),
  querySelector: () => null,
})
globalThis.history = { state: null, replaceState() {}, pushState() {} }
globalThis.sessionStorage = {
  getItem: (key) => session.get(key) ?? null,
  setItem: (key, value) => session.set(key, value),
  removeItem: (key) => session.delete(key),
}
Object.defineProperty(globalThis, 'localStorage', { value: { getItem: () => null, setItem() {} } })

const state = await import('../src/state.ts')
const walk = await import('../src/walk.ts')
const { storageStatus } = await import('../src/progress-store.ts')
const { chapterNavigation, installChapterNavigation } = await import('../src/chapter-navigation.ts')
const { nextTick } = await import('vue')
storageStatus.value = 'unavailable'
installChapterNavigation()

test('从空手路线打开持刀路线的分享时，两条走法分别接续', async () => {
  state.prefs.reading.mode = 'full'
  state.level(4)
  await loadChoices('adversary')
  state.showGroup('adversary', 'guide', '', 'chapter')
  assert.equal(await walk.followDirection('fury', { start: 0, index: 0 }), true)
  const unarmed = walk.captureWalkContext()
  const shared = { kind: 'route', id: 'adversary', origin: '', lang: 'zh', page: 'guide' }
  state.openSharedView({ ...shared, direction: 'needle' })
  assert.equal(await walk.followOpenedRoute('guide'), 'followed')
  const armed = walk.captureWalkContext()
  assert.equal(armed.direction, 'needle')
  assert.equal(walk.getWalkProgress(armed, state.steps.value).index, 0)
  assert.equal(walk.followingSession.value.stepId, state.steps.value[0].id)
  state.openSharedView({ ...shared, direction: 'fury' })
  assert.equal(await walk.followOpenedRoute('guide'), 'followed')
  assert.deepEqual(walk.getWalkProgress(unarmed, state.steps.value).complete, [0])
  assert.equal(await walk.undoWalk(unarmed), true)
  walk.endFollowing()
})

test('选路后按章节内的原文跟随，换路和查阅前章保留进度', async () => {
  state.prefs.reading.mode = 'full'
  state.level(4)
  state.showGroup('adversary', 'guide', '', 'chapter')
  assert.equal(await walk.followDirection('needle'), true)
  const selected = walk.captureWalkContext()
  assert.equal(selected.direction, 'needle')
  assert.equal(state.steps.value[0].choice, 'adversary_1_start:458')
  assert.equal(state.view.walkReading?.previewId, undefined)
  const note = state.steps.value[2]
  assert.equal(await walk.startFollowingAt(selected, state.steps.value, 2), true)
  state.showGroup('adversary', 'guide', '', 'entry')
  assert.equal(state.view.direction, undefined)
  assert.equal(state.view.walkReading.section, 'entry')
  assert.equal(walk.followingSession.value.context.direction, 'needle')
  state.showGroup('adversary', 'guide', '', 'chapter')
  assert.equal(await walk.followDirection('fury'), true)
  assert.equal(state.steps.value[0].choice, 'adversary_1_start:469')
  state.showGroup('adversary', 'guide', '', 'chapter')
  assert.equal(await walk.followDirection('needle'), true)
  assert.equal(walk.followingSession.value.stepId, note.id)
  chapterNavigation.openChapter('tower')
  assert.equal(state.view.direction, undefined)
  walk.resumeWalkSession('guide')
  assert.equal(state.view.direction, 'needle')
  assert.equal(state.steps.value[2].id, note.id)
  state.level(2)
  await nextTick()
  assert.equal(state.view.direction, undefined)
  assert.equal(walk.canSeeWalk(selected), false)
  assert.equal(await walk.followDirection('needle'), false)
  walk.endFollowing()
  state.level(4)
  state.showGroup('zch1', 'guide')
})

test('切章只查阅，回到跟随位置恢复地图、目标和来路', async () => {
  state.prefs.reading.mode = 'full'
  state.level(4)
  const goal = { kind: 'achievement', id: 'ACH_HAPPY_GAMES' }
  assert.equal(await walk.followTarget(goal, 'map'), 'followed')
  const camera = { ...state.view.camera }
  const position = state.view.focus
  const record = walkContextKey(walk.captureWalkContext())
  chapterNavigation.openChapter('adversary')
  assert.equal(chapterNavigation.chapter(), 'adversary')
  assert.equal(state.view.focus, fromGroup('adversary'))
  assert.equal(chapterNavigation.following().target, '游戏之夜')
  chapterNavigation.resume()
  assert.equal(walkContextKey(walk.captureWalkContext()), record)
  assert.equal(state.view.focus, position)
  assert.deepEqual(state.view.camera, camera)
})

test('缩小剧透范围隐藏跟随，放宽后恢复原目标；刷新可恢复标签页记录', async () => {
  const goal = { kind: 'achievement', id: 'ACH_HAPPY_GAMES' }
  assert.equal(await walk.followTarget(goal), 'followed')
  const record = walkContextKey(walk.captureWalkContext())
  walk.followingSession.value = null
  walk.restoreFollowingSession()
  assert.equal(walkContextKey(walk.followingSession.value.context), record)
  state.level(1)
  await nextTick()
  assert.equal(state.view.key, 'zch1')
  assert.equal(chapterNavigation.following(), undefined)
  state.level(4)
  await nextTick()
  assert.equal(walkContextKey(walk.captureWalkContext()), record)
})

test('搜索结果只打开菜单查阅，改选可见目标后不自动恢复旧目标', async () => {
  const original = { kind: 'achievement', id: 'ACH_HAPPY_GAMES' }
  assert.equal(await walk.followTarget(original), 'followed')
  const previous = walk.followingSession.value
  const option = {
    option: 'happily_ever_after:854',
    label: ['[拒绝接受她的款待。]', '[Refuse her hospitality.]'],
    key: 'happy',
    origin: 'damsel',
    menu: 'happily_ever_after:851',
    sub: ['是否接受款待？', 'Accept her hospitality?'],
    level: 3,
    point: fromGroup('happy', 'damsel'),
    destination: { kind: 'memory', id: 'happy_5', origin: 'damsel', stepId: 'goal-happy_5' },
  }
  const notes = walk.walkNotes.value
  chapterNavigation.viewOption(option)
  assert.equal(state.view.walkReading.option.menu, option.menu)
  assert.equal(state.view.walkReading.previewId, 'goal-happy_5')
  assert.deepEqual(walk.followingSession.value.context, previous.context)
  assert.equal(walk.walkNotes.value, notes)
  state.level(1)
  assert.equal(chapterNavigation.following(), undefined)
  assert.equal(await walk.followTarget({ kind: 'memory', id: 'zch1_1' }), 'followed')
  state.level(4)
  assert.equal(state.view.track.id, 'zch1_1')
  assert.equal(walk.followingSession.value.context.track.id, 'zch1_1')
})

test('画廊与成就分组只改变章节范围，空手返回目标可直接打开攻略', async () => {
  state.page('gallery')
  state.view.galleryQuery = '一'
  state.view.memoryFilter = 'missing'
  chapterNavigation.openChapter('adversary')
  chapterNavigation.openChapter('*')
  assert.equal(state.view.gallery, '*')
  assert.equal(state.view.galleryQuery, '一')
  assert.equal(state.view.memoryFilter, 'missing')
  walk.endFollowing()
  for (const target of [
    { kind: 'achievement', id: 'ACH_VOID1' },
    { kind: 'memory', id: 'ztlq_9' },
  ]) {
    assert.equal(await walk.followTarget(target), 'followed')
    assert.equal(state.view.page, 'guide')
    assert.equal(state.view.track.id, target.id)
    assert.equal(state.view.checklist, undefined)
  }
})

test('在分步攻略查阅棘刺时目录标明所选章节，第一章的前置步骤只在正文标明场景', () => {
  installChapterNavigation()
  state.prefs.reading.mode = 'full'
  state.level(4)
  state.page('guide')
  chapterNavigation.openChapter('thorn')
  assert.equal(state.view.key, 'thorn')
  assert.ok(state.view.walkReading?.previewId)
  assert.equal(chapterNavigation.chapter(), 'thorn')
})

test('跨章预览同步目录，返回入口保留跟随步骤的实际章节与路线序号', async () => {
  walk.endFollowing()
  state.prefs.reading.mode = 'full'
  state.level(4)
  const goal = { kind: 'achievement', id: 'ACH_DRAGON_FUSE_HEART' }
  assert.equal(await walk.followTarget(goal), 'followed')
  const context = walk.captureWalkContext()
  const steps = state.steps.value
  const dragon = steps.findIndex((step) => step.scene === context.key)
  assert.ok(dragon > 0)
  assert.equal(chapterNavigation.chapter(), 'zch1')
  state.view.walkReading = { previewId: steps[dragon].id }
  assert.equal(chapterNavigation.chapter(), context.key)
  assert.equal(chapterNavigation.following().key, 'zch1')
  assert.equal(chapterNavigation.following().step, 1)
  chapterNavigation.resume()
  assert.equal(chapterNavigation.chapter(), 'zch1')
  assert.equal(await walk.startFollowingAt(context, steps, dragon), true)
  const notes = walk.walkNotes.value
  for (const key of ['zch1', 'spectre']) {
    state.view.walkReading = { previewId: steps.find((step) => step.scene === key).id }
    assert.equal(chapterNavigation.chapter(), key)
    assert.equal(chapterNavigation.following().key, context.key)
    assert.equal(chapterNavigation.following().step, dragon + 1)
    assert.deepEqual(walk.captureWalkContext(), context)
    assert.equal(walk.walkNotes.value, notes)
  }
  chapterNavigation.resume()
  assert.equal(chapterNavigation.chapter(), context.key)
  assert.equal(chapterNavigation.following(), undefined)
  assert.equal(walk.getWalkProgress(context, steps).index, dragon)
  walk.endFollowing()
})

test('顶栏、攻略起点、林间小路和指定菜单分别保持各自的导航意图', async () => {
  walk.endFollowing()
  state.prefs.reading.mode = 'full'
  state.level(4)
  state.page('map')
  chapterNavigation.openGuideTab()
  assert.equal(state.view.page, 'guide')
  assert.equal(state.view.guideStart, true)
  assert.equal(chapterNavigation.chapter(), undefined)

  await chapterNavigation.startForest()
  assert.equal(state.view.key, 'zch1')
  assert.equal(Boolean(state.view.guideStart), false)
  assert.equal(walk.followingSession.value.context.key, 'zch1')
  assert.equal(state.view.walkReading, undefined)

  const originalRun = state.run.value
  const originalContext = walk.followingSession.value.context
  const originalNotes = walk.walkNotes.value
  const first = originalNotes[walkContextKey(originalContext)]
  assert.equal(first.start.at.opening, true)
  assert.deepEqual(first.history, [])
  assert.equal(first.cursor, state.steps.value[0].id)
  chapterNavigation.openGuideStart()
  assert.equal(state.view.guideStart, true)
  assert.equal(chapterNavigation.following().key, 'zch1')
  await chapterNavigation.startForest()
  assert.ok(state.view.walkReading.previewId, '有跟随时只查看林间选择')
  assert.deepEqual(walk.followingSession.value.context, originalContext)
  assert.equal(walk.walkNotes.value, originalNotes)
  assert.equal(state.run.value, originalRun)

  chapterNavigation.openGuideTab()
  assert.equal(Boolean(state.view.guideStart), false)
  assert.equal(state.view.walkReading, undefined)
  assert.deepEqual(walk.followingSession.value.context, originalContext)

  walk.endFollowing()
  chapterNavigation.openGuideStart()
  const stepId = state.stepsFor({ key: 'zch1', origin: '', track: null })[1].id
  state.openSharedView({ kind: 'route', id: 'zch1', origin: '', stepId, page: 'guide', lang: 'zh' })
  assert.equal(Boolean(state.view.guideStart), false)
  assert.equal(state.view.walkReading.previewId, stepId)
})

test('只有地图追踪时，攻略起点可查阅同一目标，受保护的解法留在范围内', () => {
  installChapterNavigation()
  walk.endFollowing()
  state.level(4)
  state.trace({ kind: 'memory', id: 'nightmare_11' })
  state.level(2)
  chapterNavigation.openGuideTab()
  assert.equal(state.view.guideStart, true)
  assert.equal(walk.followingSession.value, null)
  chapterNavigation.openTrackedGuide()
  assert.equal(state.view.page, 'guide')
  assert.equal(Boolean(state.view.guideStart), false)
  assert.equal(state.view.track.id, 'nightmare_11')
  assert.ok(state.view.walkReading.previewId)
  assert.equal(
    state.stepsFor(state.view).some((step) => step.id === 'goal-nightmare_11'),
    false,
  )
  assert.equal(walk.followingSession.value, null)
  state.level(4)
})

test('章节查找匹配中英文、章号与别名，尊重剧透范围和目录顺序', () => {
  state.level(4)
  const visible = state.visibleGroups.value
  const keys = (query, groups = visible) => findChapters(query, groups).map(({ key }) => key)
  assert.deepEqual(keys('Chapter I'), ['zch1'])
  assert.deepEqual(keys('第二章 · 对手'), ['adversary'])
  assert.deepEqual(keys('The Adversary'), ['adversary'])
  assert.deepEqual(keys('Specter'), ['spectre'])
  assert.deepEqual(keys('灰色公主'), ['grey'])
  assert.deepEqual(keys('[拒绝接受她的款待。]'), [])
  assert.deepEqual(
    keys(' '),
    visible.map(({ key }) => key),
  )
  state.level(1)
  assert.deepEqual(keys('灰色公主', state.visibleGroups.value), [])
})

test('从目录打开任何章节都先看该章的首项，已在跟随的同一条路线直接接续', async () => {
  walk.endFollowing()
  state.level(4)
  chapterNavigation.openGuideStart()
  for (const key of Object.keys(variants)) {
    chapterNavigation.openChapter(key)
    const first = state.steps.value.find((step) => step.scene === key)
    assert.equal(state.view.walkReading?.previewId, first.id, key)
    assert.equal(chapterNavigation.chapter(), key)
    assert.equal(walk.followingSession.value, null)
  }
  chapterNavigation.openChapter('tower')
  const context = walk.captureWalkContext()
  const steps = state.steps.value
  const at = steps.findIndex((step) => step.scene === context.key)
  assert.equal(await walk.startFollowingAt(context, steps, at), true)
  chapterNavigation.openChapter('adversary')
  assert.equal(chapterNavigation.following().key, 'tower')
  assert.equal(chapterNavigation.following().step, 1, '侧栏与本章首项使用相同序号')
  chapterNavigation.openChapter('tower')
  assert.equal(state.view.walkReading, undefined)
  assert.equal(walk.getWalkProgress(context, steps).index, at)
  walk.endFollowing()
})

test('双入口不从目录顺序推断玩家来路，指定来路后按对应前置查阅', () => {
  walk.endFollowing()
  state.level(4)
  chapterNavigation.openGuideStart()
  chapterNavigation.openChapter('wraith')
  assert.equal(state.view.walkReading.pickOrigin, true)
  state.showGroup('wraith', 'guide', 'spectre', 'entry')
  assert.equal(state.view.walkReading.pickOrigin, undefined)
  assert.equal(state.steps.value[0].title[0], '直接动手')
  assert.equal(walk.followingSession.value, null)
})

test('亡灵两条来路的进入方法与本章各自保留阅读位置', () => {
  installChapterNavigation()
  walk.endFollowing()
  state.level(4)
  state.showGroup('wraith', 'guide', 'nightmare', 'entry')
  const nightmare = state.steps.value[1].id
  state.view.walkReading.previewId = nightmare
  state.showGroup('wraith', 'guide', 'spectre', 'entry')
  const spectre = state.steps.value[2].id
  assert.notEqual(state.view.walkReading.previewId, nightmare)
  state.view.walkReading.previewId = spectre
  state.showGroup('wraith', 'guide', 'nightmare', 'entry')
  assert.equal(state.view.walkReading.previewId, nightmare)
  state.showGroup('wraith', 'guide', 'spectre', 'chapter')
  assert.equal(state.view.walkReading.previewId, state.steps.value.at(-1).id)
  state.showGroup('wraith', 'guide', 'spectre', 'entry')
  assert.equal(state.view.walkReading.previewId, spectre)
  assert.equal(walk.followingSession.value, null)
})

test('攻略的追踪信息和来源提示分别收起，同一跟随恢复时各自保持', async () => {
  const notices = await import('../src/chapter-notices.ts')
  walk.endFollowing()
  state.level(4)
  const target = { kind: 'achievement', id: 'ACH_HAPPY_GAMES' }
  state.page('achievements')
  assert.equal(await walk.followTarget(target), 'followed')
  assert.equal(notices.guideTrackingCompact.value, false)
  assert.equal(notices.guideSourceHidden(), false)
  notices.hideGuideSource()
  assert.equal(notices.guideTrackingCompact.value, false)
  assert.equal(notices.guideSourceHidden(), true)
  notices.setGuideTrackingCompact(true)
  const refreshed = await import('../src/chapter-notices.ts?guide-notices-restored')
  assert.equal(refreshed.guideTrackingCompact.value, true)
  assert.equal(refreshed.guideSourceHidden(), true)
  chapterNavigation.openChapter('adversary')
  chapterNavigation.resume()
  assert.equal(notices.guideTrackingCompact.value, true)
  assert.equal(notices.guideSourceHidden(), true)
  notices.setGuideTrackingCompact(false)
  assert.equal(notices.guideSourceHidden(), true)
  state.page('gallery')
  assert.equal(await walk.followTarget(target), 'followed')
  assert.equal(notices.guideSourceHidden(), false, '新来源显示自己的返回提示')
  notices.setGuideTrackingCompact(true)
  assert.equal(await walk.followTarget({ kind: 'memory', id: 'zch1_1' }), 'followed')
  assert.equal(notices.guideTrackingCompact.value, false, '新目标显示自己的追踪信息')
})

test('从规划查阅章节后，标签页刷新保留返回提示、收起状态与原位置', async () => {
  const notices = await import('../src/chapter-notices.ts')
  state.page('plan')
  state.view.planTab = 'plans'
  state.view.scroll = 468
  chapterNavigation.openChapter('adversary')
  assert.equal(notices.plannerReminder.value, true)
  const refreshed = await import('../src/chapter-notices.ts?planner-return-visible')
  assert.equal(refreshed.plannerReminder.value, true)
  assert.equal(refreshed.plannerReturn.value.source.tab, 'plans')
  assert.equal(refreshed.plannerReturn.value.source.scroll, 468)
  notices.hidePlannerReturn()
  const closed = await import('../src/chapter-notices.ts?planner-return-hidden')
  assert.equal(closed.plannerReminder.value, false)
  assert.equal(closed.plannerReturn.value.source.scroll, 468)
  chapterNavigation.returnPlan()
  assert.equal(state.view.page, 'plan')
  assert.equal(state.view.planTab, 'plans')
  assert.equal(state.view.scroll, 468)
  assert.equal(notices.plannerReturn.value, undefined)
})

test('直接回到规划后，离开规划再切章不会显示旧返回位置', async () => {
  const notices = await import('../src/chapter-notices.ts')
  state.page('plan')
  state.view.scroll = 468
  chapterNavigation.openChapter('adversary')
  assert.equal(notices.plannerReminder.value, true)
  state.page('plan')
  state.page('achievements')
  chapterNavigation.openChapter('adversary')
  assert.equal(notices.plannerReminder.value, false)
  assert.equal(notices.plannerReturn.value, undefined)
})

async function loadChoices(from) {
  const chapter = gzipSync(JSON.stringify(chapterChoices(choices, from))).toString('base64')
  document.createElement = () => Object.assign(new EventTarget(), { remove() {} })
  document.head = {
    append(script) {
      assert.equal(script.src, './' + choiceFile(from))
      script.dispatchEvent(new CustomEvent(DATA_READY, { detail: chapter }))
      script.onload()
    },
  }
  const { getChoices } = await import('../src/sections.ts')
  await getChoices(from)
}

test('按当前原文接续只确认实际点过的选项，支持逐步撤销', async () => {
  await loadChoices('adversary')
  state.prefs.reading.mode = 'full'
  state.level(4)
  walk.endFollowing()
  state.showGroup('adversary', 'guide', '', 'chapter')
  assert.equal(await walk.followDirection('adversary-fight', { start: 0, index: 2 }), true)
  const context = walk.captureWalkContext()
  const steps = state.stepsFor(context)
  assert.equal(walk.getWalkProgress(context, steps).index, 3)
  assert.equal(await walk.undoWalk(context), true)
  assert.equal(walk.getWalkProgress(context, steps).index, 2)
  state.showGroup('adversary', 'guide', '', 'chapter')
  assert.equal(await walk.followDirection('fury', { start: 1, index: 1 }), true)
  const resumed = walk.captureWalkContext()
  assert.deepEqual(walk.getWalkProgress(resumed, state.steps.value).complete, [1])
  assert.equal(walk.getWalkProgress(context, steps).index, 2)
  walk.endFollowing()
})

test('初次阅读真实跟随驱魔人时，仅搜索得到当前幽灵动作', async () => {
  const from = 'spectre'
  await loadChoices(from)
  walk.endFollowing()
  state.level(3)
  state.prefs.reading.mode = 'first'
  const track = { kind: 'achievement', id: 'ACH_SPECTRE_EXORCIST' }
  state.trace(track, 'guide')
  const context = walk.captureWalkContext()
  assert.equal(context.key, from)
  const steps = state.stepsFor(context)
  const at = steps.findIndex((step) => step.id === 'goal-' + track.id)
  assert.ok(at >= 0)
  assert.equal(await walk.startFollowingAt(context, steps, at), true)
  await nextTick()
  const turn = await walk.loadWalkTurn(context, steps, at)
  const current = 'spectre_encounter:431'
  assert.ok(turn.actions.some(({ option, scene }) => option === current && scene === from))
  const scope = {
    ...context,
    mode: 'first',
    level: state.prefs.level,
    readableOption: chapterNavigation.readableOption,
    options: indexOptions(choices),
  }
  const matches = searchGuide(choices.options[current].label[0], scope)
  assert.ok(
    matches.some(
      (item) => item.kind === 'option' && item.option === current && item.destination.id === track.id,
    ),
  )
  const upcoming = 'spectre_encounter:1533'
  assert.ok(searchGuide(choices.options[upcoming].label[0], scope).every((item) => item.kind !== 'option'))
})
