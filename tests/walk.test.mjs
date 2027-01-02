import test from 'node:test'
import assert from 'node:assert/strict'
import { detailSteps } from '../src/domain/catalog.ts'
import { confirmWalkAction, createWalkRoute, currentWalkActions } from '../src/domain/walk-actions.ts'
import { validateBackupWalk } from '../src/domain/walk-backup.ts'
import { walkContextKey } from '../src/domain/walk-progress.ts'
import { indexChoices } from '../src/domain/choices.ts'
import { sharedRoute, sharedSteps } from '../src/domain/sharing.ts'
import data from '../src/data/choices.json' with { type: 'json' }

const chapter = { key: 'zch1', origin: '', track: null }
const goal = { key: 'happy', origin: 'damsel', track: { kind: 'memory', id: 'happy_5' } }
const steps = detailSteps(chapter.key)
const lookup = indexChoices(data)
const route = createWalkRoute(chapter, steps, () => lookup)
const storage = new Map()

globalThis.window = Object.assign(new EventTarget(), { setTimeout, clearTimeout })
globalThis.document = Object.assign(new EventTarget(), {
  documentElement: { dataset: {} },
  createElement: () => ({}),
  querySelector: () => null,
})
globalThis.history = { state: null, replaceState: () => {} }
Object.defineProperty(globalThis, 'localStorage', {
  value: {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
  },
})

const walk = await import('../src/walk.ts')
const { commitWalk, storageStatus, runRevision } = await import('../src/progress-store.ts')
storageStatus.value = 'unavailable'

test('同一菜单同时两次提交只确认一次，撤销只影响当前路线', async () => {
  const action = currentWalkActions(route)[0]
  const turn = { route, expected: undefined, actions: [action], runRevision: runRevision.value }
  assert.equal(
    await walk.confirmCurrentWalkAction({ ...turn, runRevision: turn.runRevision - 1 }, action, true),
    false,
    '旧周目中的操作不能写入新周目',
  )
  const attempts = await Promise.all([
    walk.confirmCurrentWalkAction(turn, action, true),
    walk.confirmCurrentWalkAction(turn, action, true),
  ])
  assert.deepEqual(attempts.sort(), [false, true])
  const current = walk.walkNotes.value[walkContextKey(chapter)]
  assert.equal(current.history.length, 1)
  const reader = sharedRoute({ ...goal.track, origin: goal.origin })
  const goalRoute = createWalkRoute(goal, sharedSteps(reader), () => lookup)
  const goalAction = currentWalkActions(goalRoute).find(({ option }) => option === 'script:2139')
  assert.ok(goalAction, '棋局走法应包含空手下楼')
  const goalKey = walkContextKey(goal)
  const goalNote = await validateBackupWalk(
    goalKey,
    confirmWalkAction(goalRoute, undefined, goalAction),
    () => lookup,
  )
  assert.equal(await commitWalk(goalKey, undefined, goalNote), true)
  assert.equal(walk.canUndoWalk(chapter), true)
  assert.equal(walk.canUndoWalk(goal), false, '复制已有经历不产生新的撤销资格')
  assert.equal(await walk.undoWalk(chapter), true)
  assert.equal(walk.canUndoWalk(chapter), false)
  const restored = walk.walkNotes.value[walkContextKey(chapter)]
  assert.deepEqual(restored.history, [])
  assert.equal(restored.cursor, current.start.stepId)
  assert.deepEqual(restored.start, current.start)
  const changed = { ...route, facts: { deliveries: 4, currentLoop: 5 } }
  assert.deepEqual(currentWalkActions(changed, restored), currentWalkActions(route))
  const savedGoal = walk.walkNotes.value[goalKey]
  assert.deepEqual(
    savedGoal.history.map(({ option }) => option),
    [goalAction.option],
  )
  assert.deepEqual(
    currentWalkActions(goalRoute, savedGoal).map(({ option }) => option),
    ['basement_1_empty:64'],
  )
})

test('跟随请求尚未写完时，回到攻略起点或更换伴随章节都保留新位置', async () => {
  const { view } = await import('../src/state.ts')
  Object.assign(view, chapter, {
    page: 'guide',
    guideStart: undefined,
    walkReading: { previewId: steps[1].id },
  })
  const start = walk.startFollowingAt(chapter, steps, 1)
  view.guideStart = true
  view.walkReading = undefined
  assert.equal(await start, false)
  assert.equal(walk.followingSession.value, null)
  walk.companionSession.value = { context: chapter, steps }
  const fromPanel = walk.startFollowingAt(chapter, steps, 2, true)
  const next = { context: goal, steps: detailSteps(goal.key, goal.origin) }
  walk.companionSession.value = next
  assert.equal(await fromPanel, false)
  assert.equal(walk.companionSession.value, next)
  walk.companionSession.value = null
})

test('目录开关跨路线及刷新保留，并按阅读方式分别记住', async () => {
  assert.equal(walk.getWalkDisplay(chapter, 'full'), 'all')
  assert.equal(walk.getWalkDisplay(chapter, 'first'), 'step')
  walk.setWalkDisplay(chapter, 'full', 'step')
  walk.setWalkDisplay(chapter, 'first', 'all')
  assert.equal(walk.getWalkDisplay(goal, 'full'), 'step')

  const reloaded = await import('../src/walk.ts?reload')
  assert.equal(reloaded.getWalkDisplay(goal, 'full'), 'step')
  assert.equal(reloaded.getWalkDisplay(goal, 'first'), 'all')
})
