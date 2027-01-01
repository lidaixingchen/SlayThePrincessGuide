import assert from 'node:assert/strict'
import test from 'node:test'
import choices from '../src/data/choices.json' with { type: 'json' }
import { detailSteps } from '../src/domain/catalog.ts'
import { indexChoices } from '../src/domain/choices.ts'
import { fromGroup, mapRoute, vertices } from '../src/domain/navigation.ts'
import { readShare, sharedRoute, sharedSteps, shareURL } from '../src/domain/sharing.ts'
import {
  confirmWalkAction,
  createWalkRoute,
  currentWalkActions,
  locateWalkMenu,
  menuForWalkStep,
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

test('诱入隧道的目标示例在桌边标明持刀或空手，章节中可查两种选择', () => {
  const armed = ['den_8', 'ACH_DEN_COUP']
  const unarmed = ['den_9', 'den_10', 'den_11', 'den_12', 'den_13', 'den_14', 'den_15', 'ACH_DEN_STARVE']
  for (const id of [...armed, ...unarmed]) {
    const track = { kind: id.startsWith('ACH_') ? 'achievement' : 'memory', id }
    const path = sharedSteps(sharedRoute({ ...track, origin }))
    const example = createWalkRoute({ ...context, track }, path, () => lookup)
    const step = path.findIndex(({ id }) => id === 'den-lure-into-tunnel')
    const menu = menuForWalkStep(example, step)
    const options = menu.groups.flatMap((group) => group.options)
    const table = options.find((item) => ['beast_2:345', 'beast_2:363'].includes(item.id))
    assert.equal(table.id, armed.includes(id) ? 'beast_2:345' : 'beast_2:363', id)
    assert.match(table.when[0], armed.includes(id) ? /持刀/ : /空手/, id)
    assert.match(table.when[1], armed.includes(id) ? /Take the blade/ : /unarmed/, id)
    assert.match(table.when[0], /本章攻略/, id)
    assert.match(table.when[1], /This chapter/, id)
  }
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
  const restored = parseWalkNotes(JSON.parse(JSON.stringify({ den: reading }))).den
  assert.deepEqual(restored, reading)
  assert.deepEqual(restored.start.anchor, anchor)
  assert.deepEqual(optionIds(restored), ['beast_2:405'])
  assert.equal(locateWalkMenu(route, at, 'beast_2:540'), undefined)
})

test('从本章首项跟随，持刀和空手的完整确认记录都能恢复', () => {
  const opening = startWalkAt(undefined, steps, first)
  assert.deepEqual(optionIds(opening), ['beast_2:186', 'beast_2:189'])
  const entered = confirm(confirm(opening, 'beast_2:189'), 'beast_2:281')
  assert.deepEqual(optionIds(entered), ['beast_2:345', 'beast_2:363'])
  for (const armed of [true, false]) {
    let note = armed ? confirm(entered, 'beast_2:345') : entered
    for (const option of ['beast_2:363', 'beast_2:405', 'beast_2:496']) note = confirm(note, option)
    const restored = parseWalkNotes(JSON.parse(JSON.stringify({ den: note }))).den
    assert.deepEqual(restored, note)
    assert.equal(restored.cursor, 'den-face-her')
    const plan = confirmedMapRoute(mapRoute(chapter, origin), restored)
    assert.equal(plan.status, 'complete')
    assert.equal(plan.visits.at(-1).conditions.blade, armed)
    const actual = currentWalkActions(route, restored)
    assert.deepEqual(
      actual.map(({ option }) => option),
      ['beast_2:540', 'beast_2:543'],
    )
    assert.ok(actual.every(({ before }) => before.blade === (armed ? 'armed' : 'unarmed')))
  }
})

test('中英文分享均打开巢穴的同一步，并保留公开的章节和来路', () => {
  for (const lang of ['zh', 'en']) {
    const address = { kind: 'route', id: chapter, origin, stepId: 'den-face-her', page: 'guide', lang }
    const hash = new URL(shareURL(address)).hash
    assert.deepEqual(Object.fromEntries(new URLSearchParams(hash.slice(1))), {
      route: chapter,
      via: origin,
      step: 'den-face-her',
      view: 'guide',
      lang,
    })
    const shared = readShare(hash)
    assert.deepEqual(shared, address)
    assert.equal(sharedSteps(sharedRoute(shared)).at(-1).id, address.stepId)
  }
})
