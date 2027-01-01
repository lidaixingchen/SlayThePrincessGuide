import assert from 'node:assert/strict'
import test from 'node:test'
import { parseWalkNotes, startWalkAt, walkContextKey } from '../src/domain/walk-progress.ts'
import { confirmWalkAction, createWalkRoute, currentWalkActions } from '../src/domain/walk-actions.ts'
import { indexChoices } from '../src/domain/choices.ts'
import data from '../src/data/choices.json' with { type: 'json' }

const local = new Map()
globalThis.window = Object.assign(new EventTarget(), { setTimeout, clearTimeout, innerWidth: 1280 })
globalThis.document = Object.assign(new EventTarget(), {
  documentElement: { dataset: {} },
  createElement: () => ({}),
  querySelector: () => null,
})
globalThis.history = { state: null, replaceState() {}, pushState() {} }
globalThis.sessionStorage = {
  getItem: (key) => local.get(key) ?? null,
  setItem: (key, value) => local.set(key, value),
  removeItem: (key) => local.delete(key),
}
Object.defineProperty(globalThis, 'localStorage', { value: { getItem: () => null, setItem() {} } })

const state = await import('../src/state.ts')
const walk = await import('../src/walk.ts')
const { walkBranches } = await import('../src/walk-context.ts')
const { storageStatus, walkNotes } = await import('../src/progress-store.ts')

const goal = { kind: 'achievement', id: 'ACH_HAPPY_GAMES' }
const main = { key: 'happy', origin: 'damsel', track: goal }
const later = { ...main, branch: 'parlor' }
const revision = 3
const referenceNumber = 1
const lateNumber = 7
const contextKey = walkContextKey(main)
const choices = indexChoices(data)

function sampleNotes(steps) {
  const route = createWalkRoute(main, steps, () => choices)
  const advance = (note) => confirmWalkAction(route, note, currentWalkActions(route, note)[0])
  const defaultNote = advance(advance())
  const branchNote = advance(startWalkAt(undefined, steps, lateNumber))
  return {
    [contextKey]: { ...defaultNote, revision },
    [walkContextKey(later)]: { ...branchNote, revision },
  }
}

test('新会话可以选回同目标的两条记录，切换保留存档和伴随窗口', () => {
  storageStatus.value = 'unavailable'
  state.level(4)
  state.trace(goal, 'guide')
  const steps = state.stepsFor(main)
  const notes = parseWalkNotes(JSON.parse(JSON.stringify(sampleNotes(steps))))
  walkNotes.value = notes
  assert.equal(walk.captureWalkContext().branch, undefined)
  const choices = walkBranches(main, steps, notes)
  assert.deepEqual(
    choices.map(({ context, progress, startIndex }) => [context.branch, progress.index, startIndex]),
    [
      [undefined, referenceNumber, 0],
      [later.branch, lateNumber, lateNumber],
    ],
  )

  walk.companionSession.value = { context: main, steps }
  state.view.walkReading = { previewId: steps[lateNumber].id }
  assert.equal(walk.resumeSavedWalk(later), true)
  assert.equal(walk.captureWalkContext().branch, later.branch)
  assert.equal(walk.followingSession.value.stepId, steps[lateNumber].id)
  assert.equal(state.view.walkReading, undefined)
  assert.equal(walk.companionSession.value.context, main)
  assert.equal(walkNotes.value, notes)

  assert.equal(walk.resumeSavedWalk(main), true)
  assert.equal(walk.captureWalkContext().branch, undefined)
  assert.equal(walk.getWalkProgress(main, steps).index, referenceNumber)
  assert.equal(walkNotes.value, notes)
  state.level(1)
  assert.equal(walk.resumeSavedWalk(later), false)
})

test('走法只在同一目标、入口和行动上下文中列出，普通路线保持原界面', () => {
  state.level(4)
  const steps = state.stepsFor(main)
  const notes = sampleNotes(steps)
  const unrelated = { ...main, track: { ...goal, id: 'ACH_HAPPY_GAMES_OTHER' }, branch: 'other' }
  const otherEntry = { ...main, origin: 'nightmare', branch: 'other-entry' }
  const otherAction = { ...main, track: { ...goal, action: 'different-action' }, branch: 'other-action' }
  for (const context of [unrelated, otherEntry, otherAction]) {
    notes[walkContextKey(context)] = notes[walkContextKey(later)]
  }
  assert.equal(walkBranches(main, steps, notes).length, 2)
  assert.deepEqual(walkBranches(main, steps, { [contextKey]: notes[contextKey] }), [])
  assert.deepEqual(walkBranches(main, steps.slice(0, lateNumber), notes), [])
  assert.deepEqual(
    walkBranches(main, steps, notes, (_, index) => index !== lateNumber),
    [],
  )
})
