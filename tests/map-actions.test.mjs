import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { memories, achievements, variants } from '../src/domain/catalog.ts'
import { actionsAt, eventTarget, eventsFor, eventPoint, replayPoint } from '../src/domain/map-events.ts'
import { mapRoute } from '../src/domain/navigation.ts'
import { stablePosition } from '../src/domain/map-positions.ts'
import {
  sharedSteps,
  sharedRoute,
  shareURL,
  readShare,
  routeStepPoint,
  unlockTier,
} from '../src/domain/sharing.ts'
import { walkContextKey } from '../src/domain/walk-progress.ts'
import { actionLabels } from '../src/domain/map-actions.ts'
import { indexChoices } from '../src/domain/choices.ts'
import choices from '../src/data/choices.json' with { type: 'json' }

const chart = JSON.parse(readFileSync('public/guide.excalidraw', 'utf8'))
const source = new Map(chart.elements.map((e) => [e.id, e.customData?.actions ?? []]))
const choiceFor = indexChoices(choices)
const steps = (id, origin = '') => sharedSteps(sharedRoute({ kind: 'memory', id, origin }))

test('每个目标的每个入口都能定位，场景内操作绑定图稿和实际授予行', () => {
  const missing = []
  for (const item of [...memories.values(), ...achievements.values()]) {
    const key = item.target ?? item.key
    for (const { origin } of variants[key]) {
      if (item.origin && origin !== item.origin) continue
      const event = eventTarget(item.id, origin)
      if (!event?.verified) {
        missing.push([item.id, origin])
        continue
      }
      if (!event.action) continue
      const route = mapRoute(key, origin, undefined, item.id)
      assert.equal(route.status, 'complete', item.id + '/' + origin)
      assert.equal(route.nodes.at(-1), eventPoint(event), item.id)
      assert.equal(route.action, event.action.id)
      for (const site of eventsFor(item.id, { origin })) {
        const { action } = site
        assert.ok(source.get(stablePosition(eventPoint(site))).includes(action.id), action.id)
        assert.ok(
          site.items
            .find((i) => i.id === item.id)
            .sources.every((s) => action.grants.includes(s.script + ':' + s.line)),
        )
        assert.ok(action.detail.every(Boolean) && action.title.every(Boolean))
        if (item.replay) {
          assert.equal(action.mode, 'replay')
          assert.ok(action.cue && action.delivery)
          assert.equal(replayPoint(site, 3), undefined)
          assert.notEqual(replayPoint(site, 4), eventPoint(site))
        }
      }
    }
  }
  assert.deepEqual(missing, [])
})
test('树林、门外、室内和地下室对应不同操作，攻略止于本格授予', () => {
  for (const [id, expected] of [
    ['needle_1', []],
    ['needle_2', ['adversary_2_start:184']],
    ['needle_3', ['adversary_2_start:250']],
    ['needle_4', ['adversary_2_start:536']],
    ['prisoner_1', ['prisoner_1_start:284']],
    ['thorn_3', ['witch_2_start:306']],
    ['spectre_13', ['spectre_encounter:620']],
    ['clarity_5', ['nightmare_2_start:470']],
    ['fury_2', ['fury_start:793']],
  ]) {
    const item = memories.get(id)
    const origin = item.origin || variants[item.target][0].origin
    const list = steps(id, origin)
    const finish = list.at(-1)
    assert.equal(finish.title[0], eventTarget(id, origin).action.title[0])
    const picks = choiceFor(finish, item.target, origin)?.pickIds ?? []
    assert.deepEqual(picks.slice(-1), expected, id)
    assert.ok(!list.slice(0, -1).some((s) => s.scene === item.target), id)
  }
  assert.equal(eventPoint(eventTarget('dragon_1', 'spectre')), 188)
  assert.equal(eventPoint(eventTarget('razor_7')), 144)
  assert.equal(eventPoint(eventTarget('razor_9')), 149)
  assert.equal(eventPoint(eventTarget('zfinale_5')), eventPoint(eventTarget('zfinale_6')))
  assert.match(steps('zfinale_5').at(-1).text[0], /室内/)
})
test('同格不同操作可独立定位，同一时刻解锁的六格共用一个动作', () => {
  for (const [id, count] of [
    ['zch1_2', 2],
    ['dragon_3', 2],
    ['dragon_5', 3],
    ['prisoner_17', 2],
    ['razor_20', 2],
  ]) {
    const actions = eventsFor(id)
    assert.equal(new Set(actions.map((e) => e.action.id)).size, count, id)
    assert.equal(new Set(actions.map((e) => e.action.title[0])).size, count, id)
  }
  assert.notEqual(eventTarget('fury_15', 'tower').action.id, eventTarget('fury_15', 'adversary').action.id)
  const batch = eventTarget('clarity_4', 'nightmare')
  assert.equal(batch.items.length, 6)
  for (const item of batch.items) assert.equal(eventTarget(item.id).action.id, batch.action.id)
})

test('同一个格位在图元下保留所有可选操作，并按入口、位置和剧透范围过滤', () => {
  for (const [id, origin, point, count] of [
    ['razor_10', '', 150, 2],
    ['fury_14', 'tower', 445, 5],
    ['dragon_5', 'spectre', 470, 3],
    ['fury_15', 'tower', 442, 1],
    ['prisoner_17', '', 338, 1],
    ['prisoner_17', '', 532, 2],
  ]) {
    const actions = actionsAt(id, point, { level: 4, origin })
    assert.equal(actions.length, count, id)
    assert.equal(new Set(actions.map((a) => a.id)).size, count)
    assert.deepEqual(actionsAt(id, point, { level: 1, origin }), [])
    assert.deepEqual(actionsAt(id, 127, { level: 4, origin }), [])
  }
})
test('场景内操作经过地图、攻略及分享链接仍指向同一走法', () => {
  for (const item of memories.values()) {
    const id = item.id
    for (const { origin } of variants[item.target]) {
      if (item.origin && item.origin !== origin) continue
      for (const site of eventsFor(id, { origin })) {
        if (!site.action) continue
        const action = site.action.id
        const point = eventPoint(site)
        const destination = { kind: 'memory', id, origin, action, page: 'map', point, lang: 'zh' }
        const location = shareURL(destination)
        assert.ok(location, action)
        const parsed = readShare(new URL(location).hash)
        assert.deepEqual(parsed, destination)
        const route = sharedRoute(parsed)
        const list = sharedSteps(route)
        const last = list.at(-1)
        assert.equal(last.action, action)
        assert.equal(routeStepPoint(item.target, origin, id, last, list.length - 1, action), point, action)
        const guide = { ...destination, page: 'guide', stepId: last.id }
        delete guide.point
        assert.deepEqual(readShare(new URL(shareURL(guide)).hash), guide)
        if (site.kind === 'replay') {
          const menu = site.action.deliverySteps[origin || item.target]
          assert.ok(menu.length && menu.every((id) => actionLabels[id].every(Boolean)))
          const finale = { ...destination, point: replayPoint(site, 4) }
          assert.equal(unlockTier(finale), 4)
          assert.equal(shareURL(finale, 3), '')
          assert.deepEqual(readShare(new URL(shareURL(finale)).hash), finale)
        }
      }
    }
  }
})
test('共用节点时拒绝与格位、入口或回合不匹配的操作，备选走法独立记步', () => {
  const a = eventTarget('dragon_3', 'spectre')
  const b = eventsFor('dragon_3').find((e) => e !== a && e.id !== a.id)
  const target = { kind: 'memory', origin: 'spectre', id: 'dragon_3', action: a.id }
  const link = { ...target, point: eventPoint(a), page: 'map', lang: 'en' }
  assert.equal(shareURL({ ...link, action: 'missing' }), '')
  assert.equal(shareURL({ ...link, id: 'dragon_5' }), '')
  assert.equal(shareURL({ ...link, point: eventPoint(eventTarget('needle_1')) }), '')
  assert.equal(shareURL({ ...link, point: undefined }), '')
  assert.equal(readShare(new URL(shareURL(link)).hash + '&action=missing'), null)
  const context = { key: 'dragon', origin: 'spectre', track: target }
  assert.notEqual(
    walkContextKey(context),
    walkContextKey({ ...context, track: { ...target, action: b.id } }),
  )
})

test('回放交付示例从目标章开场列出，前置步骤截止到进章前', () => {
  for (const item of memories.values()) {
    if (!item.replay) continue
    for (const { origin } of variants[item.target]) {
      if (item.origin && item.origin !== origin) continue
      for (const site of eventsFor(item.id, { origin })) {
        const list = sharedSteps(
          sharedRoute({ kind: 'memory', id: item.id, origin, action: site.action.id }),
        )
        assert.ok(!list.slice(0, -1).some((s) => s.scene === item.target), site.id + '/' + origin)
        assert.ok(site.action.deliverySteps[origin || item.target].length, site.id)
      }
    }
  }
})

test('剃刀的两条进章路线分别列出拿刀、下楼和循环选项，止于画面解锁', () => {
  for (const id of ['razor_7', 'razor_9', 'razor_10', 'razor_12']) {
    const paths = eventsFor(id)
    assert.equal(paths.length, id === 'razor_9' ? 1 : 2, id)
    for (const { action } of paths) {
      const r = sharedRoute({ kind: 'memory', id, action: action.id })
      const list = sharedSteps(r)
      const path = mapRoute(r.key, r.origin, undefined, id, { action: action.id })
      assert.ok(!list.slice(0, -1).some((s) => s.scene === r.key), action.id)
      const picks = choiceFor(list.at(-1), r.key, r.origin).pickIds
      assert.equal(picks[0], 'razor_1_start:237')
      assert.equal(picks.includes('razor_1_start:440'), path.nodes.includes(145), action.id)
      assert.equal(picks.includes('razor_1_basement:443'), path.nodes.includes(144), action.id)
      assert.equal(picks.includes('razor_2_start:229'), id !== 'razor_7', action.id)
      if (id === 'razor_10') {
        const armed = path.nodes.includes(145)
        assert.equal(picks.at(-1), armed ? 'razor_2_nexus:515' : 'razor_2_nexus:1918')
        assert.deepEqual(action.grants, [armed ? 'razor_2_nexus:604' : 'razor_2_nexus:1996'])
      }
    }
  }
})

test('从第一章进章的完整菜单示例按走法和入口区分，菜单原文可追溯', async () => {
  const { entryExample } = await import('../src/domain/catalog.ts')
  const { mapActions } = await import('../src/domain/map-actions.ts')
  for (const action of mapActions) {
    const item = memories.get(action.items[0])
    if (!action.fromEntry && action.mode !== 'replay') continue
    for (const { origin } of variants[item.target]) {
      if ((action.origin || item.origin) && (action.origin || item.origin) !== origin) continue
      const path = entryExample(item.target, origin, action)
      assert.ok(path.length, action.id + '/' + origin)
      assert.ok(path[0].startsWith('script:'), action.id)
      for (const ref of path) assert.deepEqual(actionLabels[ref], choices.options[ref].label)
    }
  }
  const sample = (id, origin) =>
    entryExample(memories.get(id).target, origin, eventTarget(id, origin).action)
  assert.deepEqual(sample('wraith_2', 'nightmare').slice(-2), [
    'nightmare_encounter:1445',
    'nightmare_encounter:1470',
  ])
  assert.ok(sample('wraith_11', 'spectre').every((ref) => !ref.startsWith('nightmare_')))
  assert.ok(sample('dragon_1', 'spectre').includes('spectre_1_start:422'))
  assert.ok(sample('den_1', 'beast').includes('beast_1_encounter:656'))
  assert.notDeepEqual(sample('fury_4', 'adversary'), sample('fury_16', 'adversary'))
  assert.deepEqual(sample('zch1_2', ''), [])
})
