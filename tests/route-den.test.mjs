import assert from 'node:assert/strict'
import test from 'node:test'
import choices from '../src/data/choices.json' with { type: 'json' }
import { detailSteps } from '../src/domain/catalog.ts'
import { indexChoices } from '../src/domain/choices.ts'
import { fromGroup, mapRoute, vertices } from '../src/domain/navigation.ts'
import { readShare, sharedRoute, sharedSteps } from '../src/domain/sharing.ts'
import {
  confirmWalkAction,
  createWalkRoute,
  currentWalkActions,
  locateWalkMenu,
} from '../src/domain/walk-actions.ts'
import { confirmedMapRoute } from '../src/domain/walk-map.ts'
import { parseWalkNotes, startWalkAt } from '../src/domain/walk-progress.ts'

const chapter = 'den'
const origin = 'beast'
const steps = detailSteps(chapter, origin)
const first = steps.findIndex(({ scene }) => scene === chapter)
const lookup = indexChoices(choices)
const context = { key: chapter, origin, track: null }
const route = createWalkRoute(context, steps, () => lookup)
const optionIds = (note) => currentWalkActions(route, note).map(({ option }) => option)
const confirm = (note, option) => {
  const action = currentWalkActions(route, note).find((item) => item.option === option)
  assert.ok(action, option)
  return confirmWalkAction(route, note, action)
}

test('巢穴从林间菜单开始，野兽章的闪避留在前置，各菜单能定位到原图', () => {
  assert.equal(steps[first - 1]?.id, 'den-dodge-or-counter')
  assert.deepEqual(
    steps.slice(first).map(({ id }) => id),
    ['den-walk-to-cabin', 'den-enter-cabin', 'den-cabin-blade', 'den-descend', 'den-face-her'],
  )
  const plan = mapRoute(chapter, origin)
  const positions = plan.steps.filter(({ scene }) => scene === chapter)
  assert.equal(plan.status, 'complete')
  assert.equal(plan.target, positions.at(-1).point)
  assert.equal(plan.nodes.at(-1), plan.target)
  assert.deepEqual(
    positions.map(({ id }) => id),
    steps.slice(first).map(({ id }) => id),
  )
  assert.deepEqual(
    positions.map(({ point }) => vertices[point].id),
    [
      'hqFi0-txhJ_UiLd5pRmlU',
      'fMtBRv5bgeCjnwGOl4bSr',
      'moMVmpsNTNeo7HGIfr0LT',
      'SHpo6s7VWbMwKPK_vjV8g',
      'SHpo6s7VWbMwKPK_vjV8g',
    ],
  )
})

test('显式进章地点和巢穴收集目标各自保留终点', () => {
  const gate = fromGroup(chapter, origin)
  const chapterEntry = mapRoute(chapter, origin, gate)
  assert.equal(chapterEntry.status, 'complete')
  assert.equal(chapterEntry.target, gate)
  assert.equal(chapterEntry.nodes.at(-1), gate)
  assert.ok(chapterEntry.steps.every(({ scene }) => scene !== chapter))

  const exteriorMemory = mapRoute(chapter, origin, undefined, 'den_1')
  assert.equal(exteriorMemory.status, 'complete')
  assert.equal(vertices[exteriorMemory.target].id, 'fMtBRv5bgeCjnwGOl4bSr')
  assert.equal(exteriorMemory.steps.at(-1).id, 'goal-den_1')
})

test('同一步的镜子菜单从公开选项定位，查阅不带入持刀状态', () => {
  const at = steps.findIndex(({ id }) => id === 'den-cabin-blade')
  const anchor = locateWalkMenu(route, at, 'beast_2:405')
  assert.deepEqual(anchor, { menu: 'beast_2:405', option: 'beast_2:405', conditions: {} })
  const reading = startWalkAt(undefined, steps, at, anchor)
  assert.deepEqual(optionIds(reading), ['beast_2:405'])
  assert.deepEqual(reading.history, [])
  assert.equal(locateWalkMenu(route, at, 'beast_2:540'), undefined)
})

test('从本章首项跟随，桌边可持刀或空手，两条走法可分别恢复并分享', () => {
  const opening = startWalkAt(undefined, steps, first)
  assert.deepEqual(optionIds(opening), ['beast_2:186', 'beast_2:189'])
  const entered = confirm(confirm(opening, 'beast_2:189'), 'beast_2:281')
  assert.deepEqual(optionIds(entered), ['beast_2:345', 'beast_2:363'])
  for (const armed of [true, false]) {
    let note = armed ? confirm(entered, 'beast_2:345') : entered
    for (const option of ['beast_2:363', 'beast_2:405', 'beast_2:496']) note = confirm(note, option)
    note = parseWalkNotes(JSON.parse(JSON.stringify({ den: note }))).den
    assert.equal(note.cursor, 'den-face-her')
    const plan = confirmedMapRoute(mapRoute(chapter, origin), note)
    assert.equal(plan.status, 'complete')
    assert.equal(plan.visits.at(-1).conditions.blade, armed)
    const actual = currentWalkActions(route, note)
    assert.deepEqual(
      actual.map(({ option }) => option),
      ['beast_2:540', 'beast_2:543'],
    )
    assert.ok(actual.every(({ before }) => before.blade === (armed ? 'armed' : 'unarmed')))
    for (const lang of ['zh', 'en']) {
      const address = readShare('#route=den&via=beast&step=den-face-her&lang=' + lang)
      assert.equal(address.lang, lang)
      assert.ok(sharedSteps(sharedRoute(address)).some(({ id }) => id === address.stepId))
    }
  }
})
