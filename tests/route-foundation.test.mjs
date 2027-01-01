import assert from 'node:assert/strict'
import test from 'node:test'
import { mapRoute, mapLinksFrom, routeExits, vertices } from '../src/domain/navigation.ts'
import { positionIndex, stablePosition } from '../src/domain/map-positions.ts'
import { pointOperations } from '../src/domain/walk-map.ts'
import { chapterTrails } from '../tools/map-forks.mjs'
import { leaveSites } from '../src/domain/leave.ts'
import { branchOperations, optionOperations } from '../src/domain/route-bindings.ts'

const full = 4
const damselRefuseDelivery = 'UHJHEvcR57HK2PtMLtnEY'
const damselStopDisassembly = 'dRim6RoU3-Gn4aOOfjs7d'
const damselAcceptDelivery = 'WHYIJm-QXmReagY-1Y2L9'
const witnessVessels = 'OhCoyDHRPTBPnoK5UmIru'
const openingFinaleChoice = '7bhNoANP094NW21ACyOUL'
const unravel = '9U0SO-t0Rq1v5m6FuV_3H'
const destroyOrReach = '-FjSaC1CgD1Q0HYUsgpZb'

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
    const positions = route.nodes.map(stablePosition)
    assert.ok(positions.indexOf(damselRefuseDelivery) >= 0, goal)
    assert.ok(positions.indexOf(damselStopDisassembly) > positions.indexOf(damselRefuseDelivery), goal)
    assert.ok(!positions.includes(damselAcceptDelivery), goal)
  }
  const tower = mapRoute('tower', '', undefined, 'tower_13')
  const kneel = 'sq6SFZaJKH8vGpi_6S9_p'
  const refuse = 's3JwNQUVpcKkCSApM3T42'
  const positions = tower.nodes.map(stablePosition)
  assert.ok(positions.includes(kneel) && !positions.includes(refuse))
})

function exitsAt(position, conditions = {}) {
  const point = positionIndex(position)
  const route = mapRoute(vertices[point].key, '', point, '', { conditions })
  const index = route.nodes.lastIndexOf(point)
  assert.ok(index >= 0, point)
  return routeExits(route, index, full)
}

test('第一章好结局依据成功交付分流，空手返回次数独立', () => {
  const deliveredQuestion = 'l8r9cr-ljF6-qmqSAWhoo'
  const delivered = 'gwWPD1YBWbM-E1oT_C5gZ'
  const undelivered = 'UfnSL8E4lUeB8OV2kugnj'
  const areYouHappy = 'qgaJBnf4fFo7KmvkDd_fQ'
  const credits = 'hiVuict6fAmGxjGRuOAUW'
  for (const deliveries of [0, 1]) {
    for (const emptyReturns of [0, 1]) {
      const exits = exitsAt(deliveredQuestion, { deliveries, emptyReturns })
      assert.deepEqual(
        exits.map((choice) => stablePosition(choice.option)),
        [deliveries ? delivered : undelivered],
      )
      assert.equal(stablePosition(exits[0].destination), deliveries ? areYouHappy : credits)
    }
  }
  assert.deepEqual(
    exitsAt(deliveredQuestion, { deliveryMinimum: 1 }).map((exit) => stablePosition(exit.option)),
    [delivered],
  )
  assert.deepEqual(
    new Set(exitsAt(deliveredQuestion).map((exit) => stablePosition(exit.option))),
    new Set([delivered, undelivered]),
  )
})

test('离开卡按来源和本章尝试标记回到实际菜单，保留各说法的可见前提', () => {
  for (const site of leaveSites) {
    for (const [which, option] of site.leave.entries()) {
      for (const action of optionOperations(option)) {
        const point = positionIndex(action.from)
        const base = { canAttemptFlee: true, wraithExplored: which === 0, emptyReturns: 1 }
        function attempt(extra) {
          const route = mapRoute(site.chapter, action.origin, point, '', {
            conditions: { ...base, ...extra },
          })
          assert.equal(route.status, 'complete', option)
          const index = route.visits.findLastIndex((visit) => visit.point === point)
          assert.ok(index > 0, option)
          return routeExits(route, index, full).find((exit) => exit.leave?.options.includes(option))
        }
        const blocked = attempt({ deliveries: 2 })
        assert.equal(blocked?.destination, point, option)
        assert.equal(blocked.leave.menu, site.blockedMenu ?? site.menu)
        assert.equal(blocked.outcome.canAttemptFlee, false)
        assert.equal(blocked.outcome.emptyReturns, 1)
        assert.equal(blocked.recommended, false)
        assert.equal(blocked.returnsToTarget, 'unknown')
        assert.equal(attempt(blocked.outcome), undefined)
        assert.equal(attempt({ deliveryMinimum: 1 }).leave.result, 'unknown')
        assert.equal(attempt({ deliveryMinimum: 2 }).leave.result, 'blocked')
        const empty = attempt({ deliveries: 1 })
        assert.equal(empty.leave.result, 'emptyReturn')
        assert.equal(empty.recommended, false)
        assert.equal(empty.returnsToTarget, 'no')
        assert.equal(!!attempt({ deliveries: 0 }), !site.minimumVessels)
        if (site.explore) assert.equal(attempt({ wraithExplored: which !== 0 }), undefined)
      }
    }
  }
})

test('野兽楼梯畅通后分别保留站立、装死、逃跑和闪避的真实操作', () => {
  const choices = exitsAt('FYJRMA2SJaBWxTf9uu7Li').flatMap((exit) => pointOperations(exit.option))
  for (const line of [859, 865, 875]) assert.ok(choices.includes('beast_1_encounter:' + line))
  const stairs = 'beast-stairs'
  const dodge = positionIndex('beast-dodge')
  assert.ok(exitsAt(stairs).every((exit) => exit.conditions.some((c) => c.status === 'unknown')))
  assert.deepEqual(
    exitsAt(stairs, { wildEncountered: false }).map((exit) => stablePosition(exit.destination)),
    ['0rWxUyZFy0u1CvXLu7VD4'],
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
  const leaveTogether = 'IJ2cpk5HXroXHIAxYBnVB'
  const leaveAfterFight = 'LN3I0jK83jjIv6c0BUII3'
  const chooseBlade = 'ZebSwvkdmnzdvNdo_AULR'
  const declineBlade = 'i11LwhLvt4YmZw2Axw4rh'
  const choices = (point, from) => branchOperations(point, from).flatMap((operation) => operation.options)
  assert.deepEqual(choices(leaveTogether, openingFinaleChoice), ['felina_start:232'])
  assert.deepEqual(choices(leaveTogether, leaveAfterFight), [])
  assert.deepEqual(choices(leaveAfterFight, witnessVessels), [
    'felina_fight_0_staging:377',
    'felina_fight_0_staging:382',
  ])
  assert.ok(choices(unravel, witnessVessels).includes('felina_fight_0_staging:403'))
  assert.deepEqual(choices(declineBlade, chooseBlade), [
    'felina_cabin_start:157',
    'felina_cabin_strange:194',
  ])
  const endings = chapterTrails().filter((trail) => trail.entry.includes('felina_start'))
  const bladeThroughWindow = positionIndex('ptzbYgdETG1bIZPReDeRa')
  const fightLoop = positionIndex('MW6vOujcGFqYQ3cgKUBSg')
  const leaveCabin = positionIndex('TJczV7jPvPzRe_I3U3Aqg')
  const throwBlade = endings.filter((trail) => trail.path.includes(bladeThroughWindow))
  assert.ok(throwBlade.length)
  assert.ok(throwBlade.every((trail) => trail.path.filter((point) => point === fightLoop).length === 4))
  assert.ok(endings.some((trail) => trail.end === leaveCabin && trail.conditions.fightRound === 5))
})

test('交锋逐轮推进，普通间歇与最后一次暴力回应停在不同菜单', () => {
  const fight = positionIndex(witnessVessels)
  assert.ok(!mapLinksFrom(fight).some((link) => stablePosition(link.destination) === openingFinaleChoice))
  assert.ok(!chapterTrails().some((trail) => trail.cycle))
  for (const [firstMound, threshold] of [
    ['stranger', 4],
    ['beast', 5],
  ]) {
    for (const violence of [threshold - 1, threshold]) {
      const route = mapRoute('zfinale', '', fight)
      const index = route.nodes.lastIndexOf(fight)
      const visits = route.visits.with(index, {
        ...route.visits[index],
        conditions: {
          firstMound,
          fightViolence: violence,
          fightRound: threshold,
        },
      })
      const ids = routeExits({ ...route, visits }, index, full).map((exit) =>
        stablePosition(exit.destination),
      )
      assert.equal(ids.includes(destroyOrReach), violence === threshold)
      assert.equal(ids.includes(unravel), violence < threshold)
    }
  }
})
