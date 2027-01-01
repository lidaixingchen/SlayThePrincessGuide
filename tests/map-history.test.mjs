import assert from 'node:assert/strict'
import test from 'node:test'
import histories from '../tools/route-histories.json' with { type: 'json' }
import { operationsAt } from '../src/domain/route-bindings.ts'
import { historyDetoursAt, historyExit } from '../src/domain/map-history.ts'
import { mapRoute, routeExits, vertices } from '../src/domain/navigation.ts'

test('所有历史改道在同一来源与操作位置只依赖一项经历', () => {
  let groups = 0
  for (const { id: position } of vertices) {
    const fieldsBySource = new Map()
    for (const { operation, field } of historyDetoursAt(position)) {
      const fields = fieldsBySource.get(operation.from) ?? new Set()
      fields.add(field)
      fieldsBySource.set(operation.from, fields)
    }
    for (const [from, fields] of fieldsBySource) {
      assert.equal(fields.size, 1, `${from} → ${position} / ${[...fields].join(', ')}`)
      groups++
    }
  }
  assert.ok(groups > 0)
})

test('共享章节的每个差分在图线起点读取经历，只有已遇到时改走实际停点', () => {
  for (const sample of histories.samples) {
    const ref = sample.choices.at(-1)
    const op = operationsAt(sample.position).find((act) => act.options.includes(ref))
    const key = sample.chapter + 'Encountered'
    const changed = historyExit(op.from, sample.position, { [key]: true })
    assert.ok(changed, ref)
    assert.equal(changed.field, key, ref)
    assert.ok(changed.stops.includes(sample.changedStop), ref)
    assert.ok(!changed.stops.includes(sample.freshStop), ref)
    assert.equal(changed.kind, sample.changedStop === 'mirror_start' ? 'stage' : 'menu')
    const unknown = historyExit(op.from, sample.position, {})
    assert.equal(unknown.kind, 'unknown', ref)
    assert.equal(historyExit(op.from, sample.position, { [key]: false }), undefined, ref)
  }
})

function exitAt(chapter, start, option, facts) {
  const route = mapRoute(chapter, '', start, '', { conditions: facts })
  const index = route.nodes.lastIndexOf(start)
  const visit = route.visits[index]
  assert.ok(visit, String(start))
  const visits = [...route.visits]
  visits[index] = { ...visit, conditions: { ...visit.conditions, ...facts } }
  return routeExits({ ...route, visits }, index, 4).find((e) => e.option === option)
}

test('历史使袭击回到初遇菜单，保留已锁门及站位，不能沿默认图线去勒颈或再次袭击', () => {
  const before = { greyEncountered: true, blade: true, prisonerLocked: true, prisonerPosition: 'start' }
  const exit = exitAt('prisoner', 326, 456, before)
  assert.equal(exit.destination, exit.source)
  assert.equal(exit.recommended, false)
  assert.deepEqual(exit.arrows, [])
  assert.equal(exit.outcome.prisonerCanSlayAttempt, false)
  assert.equal(exit.outcome.prisonerLocked, true)
  assert.equal(exit.outcome.prisonerPosition, 'start')
  assert.equal(exitAt('prisoner', 326, 456, exit.outcome), undefined)
  assert.equal(exitAt('prisoner', 326, 456, { ...before, greyEncountered: false }).destination, 328)
})

test('空手进小屋再回去拿刀，已遇灰公主时实际走到镜子', () => {
  const exit = exitAt('damsel', 86, 947, {
    greyEncountered: true,
    damselCanSlay: true,
    damselCabinBladeTaken: false,
  })
  assert.equal(vertices[exit.destination].id, exit.history.destination)
  assert.equal(exit.history.kind, 'stage')
  assert.deepEqual(exit.history.stops, ['mirror_start'])
  assert.equal(exit.outcome.damselCanSlay, false)
})

test('塔楼弑神只在愤怒仍可进入时推荐，未知经历允许预览，已遇则停回当前菜单', () => {
  for (const [furyEncountered, kind] of [
    [undefined, 'unknown'],
    [true, 'menu'],
  ]) {
    const route = mapRoute('tower', '', undefined, 'ACH_TOWER_SLAY', { conditions: { furyEncountered } })
    const exit = routeExits(route, route.nodes.indexOf(657), 4).find((item) => item.option === 943)
    assert.equal(exit.recommended, false)
    assert.equal(exit.history.kind, kind)
    assert.equal(exit.returnsToTarget, 'unknown')
    if (furyEncountered) {
      assert.equal(exit.destination, 657)
      assert.equal(exit.outcome.towerCanSlay, false)
    }
  }
})

test('野兽同一轮次的装死与站着不动均被拦下，之后只显示仍可用的选择', () => {
  for (const [from, actions] of [
    [242, [249, 1077]],
    [244, [250, 1078]],
    [246, [251, 1079]],
  ]) {
    for (const option of actions) {
      const exit = exitAt('beast', from, option, { wildEncountered: true, beastCantEaten: false })
      assert.equal(exit.destination, from)
      assert.equal(exit.outcome.beastCantEaten, true)
      for (const other of actions) assert.equal(exitAt('beast', from, other, exit.outcome), undefined)
    }
  }
})
