import assert from 'node:assert/strict'
import test from 'node:test'
import { mapRoute, mapLinksFrom, routeExits, vertices } from '../src/domain/navigation.ts'
import { positionIndex } from '../src/domain/map-positions.ts'
import { pointOperations } from '../src/domain/walk-map.ts'
import { chapterTrails } from '../tools/map-forks.mjs'
import { leaveSites } from '../src/domain/leave.ts'
import { branchOperations, optionOperations } from '../src/domain/route-bindings.ts'

const full = 4
test('收集攻略把本轮的必经操作排在目标之前', () => {
  for (const goal of [
    'damsel_5',
    'damsel_6',
    'damsel_7',
    'ACH_DAMSEL_FREE',
    'damsel_20',
    'happy_5',
    'ACH_HAPPY_GAMES',
    'happy_12',
    'damsel_16',
  ]) {
    const happy = goal.startsWith('happy_') || goal === 'damsel_16' || goal === 'ACH_HAPPY_GAMES'
    const route = mapRoute(happy ? 'happy' : 'damsel', happy ? 'damsel' : '', undefined, goal)
    assert.ok(route.nodes.includes(810) && route.nodes.includes(811), goal)
    assert.ok(!route.nodes.includes(195), goal)
  }
  const tower = mapRoute('tower', '', undefined, 'tower_13')
  assert.ok(tower.nodes.includes(647) && !tower.nodes.includes(646))
})

function exitsAt(point, conditions = {}) {
  const route = mapRoute(vertices[point].key, '', point, '', { conditions })
  const index = route.nodes.lastIndexOf(point)
  assert.ok(index >= 0, point)
  return routeExits(route, index, full)
}

test('第一章好结局依据成功交付分流，空手返回次数独立', () => {
  for (const deliveries of [0, 1]) {
    for (const emptyReturns of [0, 1]) {
      const exits = exitsAt(40, { deliveries, emptyReturns })
      assert.deepEqual(
        exits.map((choice) => choice.option),
        [deliveries ? 41 : 42],
      )
      assert.equal(exits[0].destination, deliveries ? 35 : 43)
    }
  }
  assert.deepEqual(
    exitsAt(40, { deliveryMinimum: 1 }).map((exit) => exit.option),
    [41],
  )
  assert.equal(exitsAt(40).length, 2)
})

test('离开卡按来源和本章尝试标记回到实际菜单，保留各说法的可见前提', () => {
  for (const site of leaveSites) {
    for (const [which, option] of site.leave.entries()) {
      for (const action of optionOperations(option)) {
        const point = positionIndex(action.from)
        const base = { canAttemptFlee: true, wraithExplored: which === 0, emptyReturns: 1 }
        const plan = mapRoute(site.chapter, action.origin, point)
        function attempt(extra) {
          const visits = [{ point, next: 0, conditions: { ...base, ...extra } }]
          return routeExits({ ...plan, visits }, 0, full).find((exit) =>
            exit.leave?.options.includes(option),
          )
        }
        const blocked = attempt({ deliveries: 2 })
        assert.equal(blocked?.destination, point, option)
        assert.equal(blocked.leave.menu, site.blockedMenu ?? site.menu)
        assert.equal(blocked.outcome.canAttemptFlee, false)
        assert.equal(blocked.outcome.emptyReturns, 1)
        assert.equal(blocked.recommended, false)
        assert.equal(attempt(blocked.outcome), undefined)
        assert.equal(attempt({ deliveryMinimum: 1 }).leave.result, 'unknown')
        assert.equal(attempt({ deliveryMinimum: 2 }).leave.result, 'blocked')
        assert.equal(attempt({ deliveries: 1 }).leave.result, 'emptyReturn')
        assert.equal(!!attempt({ deliveries: 0 }), !site.minimumVessels)
        if (site.explore) assert.equal(attempt({ wraithExplored: which !== 0 }), undefined)
      }
    }
  }
})

test('野兽楼梯畅通后分别保留站立、装死、逃跑和闪避的真实操作', () => {
  const choices = exitsAt(244).flatMap((exit) => pointOperations(exit.option))
  for (const line of [859, 865, 875]) assert.ok(choices.includes('beast_1_encounter:' + line))
  const stairs = positionIndex('beast-stairs')
  const dodge = positionIndex('beast-dodge')
  assert.ok(exitsAt(stairs).every((exit) => exit.conditions.some((c) => c.status === 'unknown')))
  assert.deepEqual(
    exitsAt(stairs, { wildEncountered: false }).map((exit) => exit.destination),
    [241],
  )
  const next = exitsAt(stairs, { wildEncountered: true })
  assert.deepEqual(
    next.map((exit) => exit.option),
    [dodge],
  )
  assert.equal(next[0].outcome.denVoice, 'skeptic')
  assert.deepEqual(pointOperations(dodge), ['beast_1_encounter:1095'])
})

test('终局的直接解放、交锋后解放和进入小屋分别绑定当前菜单', () => {
  const choices = (point, from) =>
    branchOperations(vertices[point].id, vertices[from].id).flatMap((operation) => operation.options)
  assert.deepEqual(choices(534, 529), ['felina_start:232'])
  assert.deepEqual(choices(534, 825), [])
  assert.deepEqual(choices(825, 532), ['felina_fight_0_staging:377', 'felina_fight_0_staging:382'])
  assert.ok(choices(535, 532).includes('felina_fight_0_staging:403'))
  assert.deepEqual(choices(539, 538), ['felina_cabin_start:157', 'felina_cabin_strange:194'])
  const endings = chapterTrails().filter((trail) => trail.entry.includes('felina_start'))
  const throwBlade = endings.filter((trail) => trail.path.includes(1005))
  assert.ok(throwBlade.length)
  assert.ok(throwBlade.every((trail) => trail.path.filter((point) => point === 533).length === 4))
  assert.ok(endings.some((trail) => trail.end === 540 && trail.conditions.fightRound === 5))
})

test('交锋逐轮推进，普通间歇与最后一次暴力回应停在不同菜单', () => {
  assert.ok(!mapLinksFrom(532).some((link) => link.destination === 529))
  assert.ok(!chapterTrails().some((trail) => trail.cycle))
  for (const [firstMound, threshold] of [
    ['stranger', 4],
    ['beast', 5],
  ]) {
    for (const violence of [threshold - 1, threshold]) {
      const route = mapRoute('zfinale', '', 532)
      const index = route.nodes.lastIndexOf(532)
      const visits = route.visits.with(index, {
        ...route.visits[index],
        conditions: {
          firstMound,
          fightViolence: violence,
          fightRound: threshold,
        },
      })
      const ids = routeExits({ ...route, visits }, index, full).map((exit) => exit.destination)
      assert.equal(ids.includes(562), violence === threshold)
      assert.equal(ids.includes(535), violence < threshold)
    }
  }
})
