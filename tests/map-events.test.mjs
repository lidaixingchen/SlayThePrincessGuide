import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  actionRequirements,
  alternativeActions,
  creditEndings,
  eventCounter,
  eventNotesAt,
  eventPoint,
  eventSitesAt,
  eventStarVisible,
  eventStatus,
  eventTarget,
  eventsAt,
  eventsFor,
  eventsForExit,
  globalEvents,
  mapEvents,
  relatedEventItems,
  replayPoint,
} from '../src/domain/map-events.ts'
import { awards, blankProgress, memories } from '../src/domain/catalog.ts'
import { edges, vertices } from '../src/domain/navigation.ts'
import catalog from '../src/data/map-events-catalog.json' with { type: 'json' }
import evidence from '../src/data/map-events-evidence.json' with { type: 'json' }
import authored from '../src/data/map-events.json' with { type: 'json' }
import rules from '../src/data/map-path-rules.json' with { type: 'json' }
import positions from '../src/data/map-positions.json' with { type: 'json' }
import { positionIndex } from '../src/domain/map-positions.ts'

const kiss = 'ACH_THORN_KISS'
const kissItems = ['ACH_THORN_KISS', 'thorn_15', 'thorn_16']

test('棘刺的节点、星标和三项目标指向同一事件，解救与交付分别查询', () => {
  const event = eventTarget(kiss, 'witch')
  assert.equal(event.node, 934)
  assert.deepEqual(event.marks, [683])
  assert.deepEqual(event.items.map((item) => item.id).sort(), kissItems)
  for (const id of kissItems) {
    assert.equal(eventTarget(id, 'witch').id, event.id)
    assert.deepEqual(
      relatedEventItems(id, { origin: 'witch', level: 4 })
        .map((entry) => entry.item.id)
        .sort(),
      kissItems.filter((entry) => entry !== id),
    )
  }
  for (const node of [934, 683]) {
    const entries = eventsAt(node, {
      origin: 'witch',
      level: 4,
      progress: { ...blankProgress(), images: ['thorn_15'] },
    })
    assert.deepEqual(entries.map((entry) => entry.item.id).sort(), kissItems)
    assert.deepEqual(
      entries.filter((entry) => entry.collected).map((entry) => entry.item.id),
      ['thorn_15'],
    )
  }
  assert.equal(
    eventsAt(512, { level: 4 }).some((entry) => entry.item.id === kiss),
    false,
  )
  assert.equal(eventsAt(683, { level: 2 }).length, 0)
  assert.equal(eventTarget('ACH_THORN', 'witch').kind, 'delivery')
})

test('中点和终局显示分支条件，残酷回应次数未知时保留两项', () => {
  const midpoint = relatedEventItems('ztlq_8', { level: 4 })
  assert.equal(midpoint.filter((entry) => entry.relation === 'exclusive').length, 0)
  for (const [memory, first, second] of [
    ['ztlq_7', 'ACH_MIRROR_BREAK', 'ACH_MIRRORQUEST'],
    ['ztlq_8', 'ACH_MIRROR_BREAK', 'ACH_MIRRORQUEST'],
    ['zfinale_15', 'ACH_END_SLAY', 'ACH_END_SLAY_ALT'],
  ]) {
    for (const award of [first, second]) {
      assert.equal(relatedEventItems(memory).find((x) => x.item.id === award).relation, 'route')
      assert.equal(relatedEventItems(award).find((x) => x.item.id === memory).relation, 'route')
    }
    assert.equal(relatedEventItems(first).find((x) => x.item.id === second).relation, 'exclusive')
  }
  for (const count of [1, 2, undefined]) {
    const entries = relatedEventItems('zfinale_15', { level: 4, cruelReplies: count })
    assert.equal(
      entries.find((entry) => entry.item.id === 'ACH_END_SLAY').status,
      count === undefined ? 'unknown' : count < 2 ? 'satisfied' : 'conflict',
    )
    assert.equal(
      entries.find((entry) => entry.item.id === 'ACH_END_SLAY_ALT').status,
      count === undefined ? 'unknown' : count >= 2 ? 'satisfied' : 'conflict',
    )
  }
})

test('全目录逐项可查询，全局成就保留各自目的地', () => {
  for (const item of [...memories.values(), ...awards]) {
    const events = eventsFor(item.id, { level: 4 })
    assert.ok(events.length, item.id)
    assert.ok(
      events.some((event) =>
        event.items.some((candidate) => candidate.id === item.id && candidate.sources.length > 0),
      ),
      item.id,
    )
  }
  const events = globalEvents({ level: 4 })
  assert.equal(
    events.find((event) => event.items.some((item) => item.id === 'ACH_GALLERY_FIXED')).destination,
    'gallery',
  )
  assert.equal(
    events.find((event) => event.items.some((item) => item.id === 'ACH_CREDITS')).destination,
    'endings',
  )
  assert.equal(
    events.find((event) => event.items.some((item) => item.id === 'ACH_VOID5')).kind,
    'cumulative',
  )
})

test('按具体出口核对收集，普通解救跳过亲吻且不替代交付', () => {
  assert.equal(
    eventsForExit([511, 513, 595]).some((entry) => entry.item.id === kiss),
    false,
  )
  assert.deepEqual(
    eventsForExit([511, 934, 1257], { smitten: true })
      .filter((entry) => entry.status === 'satisfied')
      .map((entry) => entry.item.id)
      .sort(),
    kissItems,
  )
  assert.ok(eventsAt(934, { smitten: false }).every((entry) => entry.status === 'conflict'))
  assert.equal(eventTarget(kiss, 'beast'), undefined)
  const delivery = eventTarget('ACH_THORN', 'witch')
  assert.equal(eventStatus(delivery), 'unknown')
  assert.equal(eventStatus(delivery, { delivered: true }), 'satisfied')
})

test('同一互斥分岔分别保留条件、选项和存档位置', () => {
  const midpoint = relatedEventItems('ztlq_8', { level: 4 })
  assert.deepEqual(
    midpoint
      .filter((entry) => entry.relation === 'route' && entry.event.exclusiveGroup === 'mirror-questions')
      .map((entry) => [entry.item.id, entry.event.node, entry.event.saveAt]),
    [
      ['ACH_MIRROR_BREAK', 555, 525],
      ['ACH_MIRRORQUEST', 672, 525],
    ],
  )
  assert.equal(
    relatedEventItems('ACH_MIRROR_BREAK', { mirrorApproach: 'break' }).find(
      (entry) => entry.item.id === 'ACH_MIRRORQUEST',
    ).status,
    'conflict',
  )
  assert.equal(creditEndings().length, 7)
  assert.equal(
    creditEndings(2).some((event) => event.result === 'slay'),
    false,
  )
  const gallery = eventTarget('ACH_GALLERY_FIXED')
  assert.deepEqual(
    [438, 439, 438].map((galleryCollected) => eventCounter(gallery, { galleryCollected }).remaining),
    [1, 0, 1],
  )
  const fifth = eventTarget('ACH_VOID5')
  assert.deepEqual(eventCounter(fifth, { emptyReturns: 4 }), { current: 4, required: 5, remaining: 1 })
})

test('独立星标分别定位实际操作与独立说明，同时遵守成就剧透范围', () => {
  for (const [id, mark, node] of [
    ['ACH_WITCH_BETRAY', 618, 400],
    ['ACH_WITCH_ATTACK', 686, 685],
    ['ACH_SPECTRE_EXORCIST', 697, 188],
    ['ACH_EXORCIST_III', 990, 500],
    ['ACH_TOWER_SLAY', 706, 943],
    ['ACH_DRAGON_LOOP', 558, undefined],
    ['ACH_APOTH_BATTLE', 986, 787],
  ]) {
    const site = eventTarget(id)
    assert.equal(site.node, node, id)
    assert.ok(site.marks.includes(mark), id)
    assert.ok(eventsAt(mark).some((entry) => entry.item.id === id))
  }
  assert.deepEqual(
    eventsAt(400).map((entry) => entry.item.id),
    ['witch_11', 'ACH_WITCH_BETRAY'],
  )
  assert.deepEqual(
    eventsAt(685).map((entry) => entry.item.id),
    ['witch_4', 'witch_5', 'witch_6', 'witch_7', 'ACH_WITCH_ATTACK'],
  )
  assert.equal(eventsAt(697, { level: 2 }).length, 0)
  assert.equal(eventsAt(706, { level: 2 }).length, 0)
  assert.equal(eventsAt(990, { level: 2 }).length, 0)
  assert.equal(eventSitesAt(558)[0].owner, 765)
  assert.deepEqual(
    eventNotesAt(765).flatMap((event) => event.marks),
    [558],
  )
  assert.equal(eventNotesAt(765, { level: 2 }).length, 0)
})

test('事件覆盖每个入口、脚本引用和目录候选，双向查询共享分类', () => {
  assert.equal(Object.keys(catalog.positions).length, 570)
  assert.equal(Object.values(catalog.positions).flat().length, 609)
  assert.deepEqual(eventsFor('fury_9', { origin: 'adversary' }), [])
  assert.equal(eventTarget('fury_9', 'tower').node, 602)
  assert.equal(Object.values(evidence.sources).flat().length, 740)
  const allPairs = [...memories.keys()].flatMap((id) =>
    relatedEventItems(id)
      .filter((entry) => entry.item.kind === 'achievement')
      .map((entry) => [id, entry.item.id].join('/')),
  )
  assert.equal(allPairs.length, 234)
  assert.deepEqual(
    new Set(
      Object.entries(catalog.candidates).flatMap(([id, items]) =>
        items.map(([target]) => [id, target].join('/')),
      ),
    ),
    new Set(allPairs),
  )
  assert.equal(new Set(mapEvents.map((event) => event.id)).size, mapEvents.length)
  for (const event of mapEvents) {
    for (const point of [event.node, event.owner, ...event.marks]) {
      if (point !== undefined) assert.ok(vertices[point], event.id)
    }
    for (const [from, to, arrow] of event.edges ?? (event.edge ? [event.edge] : [])) {
      assert.ok(
        edges.some(([start, end, graphic]) => from === start && to === end && arrow === graphic),
        event.id,
      )
    }
  }
  for (const [id, positions] of Object.entries(catalog.positions)) {
    const sites = eventsFor(id)
    for (const [origin] of positions) assert.ok(eventsFor(id, { origin }).length, [id, origin].join('/'))
    for (const [script, line] of evidence.sources[id]) {
      if (authored.blockedGrants[id]?.source === script + ':' + line) {
        assert.ok(
          sites.every((site) =>
            site.items.every((item) =>
              item.sources.every((ref) => ref.script !== script || ref.line !== line),
            ),
          ),
        )
        continue
      }
      assert.ok(
        sites.some((event) =>
          event.items.some(
            (item) =>
              item.id === id &&
              item.sources.some((source) => source.script === script && source.line === line),
          ),
        ),
        id,
      )
    }
  }
  for (const [memory, alternatives] of Object.entries(catalog.candidates)) {
    for (const [badge] of alternatives) {
      const forward = relatedEventItems(memory).find((entry) => entry.item.id === badge)
      const reverse = relatedEventItems(badge).find((entry) => entry.item.id === memory)
      assert.equal(forward?.relation, reverse?.relation, [memory, badge].join('/'))
      assert.ok(forward && forward.relation !== 'clue', [memory, badge].join('/'))
    }
  }
})

test('有独立证据的目标定位与对应的路线操作共用稳定位置', () => {
  for (const route of rules.goals) {
    if (!route.point) continue
    for (const id of route.ids) {
      assert.equal(eventTarget(id).node, positionIndex(route.point), id)
      assert.equal(eventTarget(id).position, route.point, id)
    }
  }
  assert.ok(eventsAt(706).some((entry) => entry.item.id === 'ACH_TOWER_SLAY'))
  assert.equal(eventTarget('ACH_TOWER_SLAY').node, 943)
})

test('每颗成就星均可双向查询，图例星保留说明用途', () => {
  const legend = 917
  for (const id of Object.keys(positions.stars)) {
    const point = positionIndex(id)
    const entries = eventsAt(point)
    if (point === legend) {
      assert.equal(entries.length, 0)
      assert.equal(eventStarVisible(point), false)
    } else {
      assert.ok(
        entries.some((entry) => entry.item.kind === 'achievement'),
        id,
      )
      assert.equal(eventStarVisible(point), true)
      for (const [badge, event] of authored.stars[id]) {
        assert.ok(
          eventSitesAt(point).some(
            (site) => site.id === event && site.items.some((item) => item.id === badge),
          ),
          id,
        )
      }
    }
  }
  const samples = new Map([
    [690, 'ACH_GOOD'],
    [692, 'ACH_ADV_UNARMED'],
    [823, 'ACH_ADV_BAIT'],
    [872, 'ACH_ADV_PACIFISM'],
    [982, 'ACH_END_FREE1'],
    [983, 'ACH_END_CABIN'],
  ])
  for (const [point, badge] of samples) {
    assert.deepEqual(
      eventsAt(point)
        .filter((entry) => entry.item.kind === 'achievement')
        .map((entry) => entry.item.id),
      [badge],
    )
  }
})

test('愤怒的两个击杀操作分别检查前提，交付与镜前阶段各自判断', () => {
  const proof = { 'fury-unarmed-perseverance': true, 'fury-slay-after-deconstruction': false }
  const outcomes = eventsAt(599, { origin: 'adversary', siteFacts: proof })
  assert.equal(outcomes.find((entry) => entry.item.id === 'ACH_FURY_UNARMED').status, 'satisfied')
  assert.equal(
    outcomes.some((entry) => entry.item.id === 'ACH_FURY_SAD_SLAY'),
    false,
  )
  const exhausted = eventsAt(887, { origin: 'adversary', siteFacts: proof })
  assert.equal(exhausted.find((entry) => entry.item.id === 'ACH_FURY_SAD_SLAY').status, 'conflict')
  assert.equal(eventTarget('fury_5', 'adversary').node, 887)
  assert.equal(eventTarget('ACH_ADV_UNARMED').node, 376)
  assert.ok(eventNotesAt(943).some((event) => event.marks.includes(706)))
  assert.ok(!eventsAt(551).some((entry) => entry.item.id.startsWith('ACH_MIRROR')))
  assert.deepEqual(
    eventNotesAt(551).map((event) => event.deliveryStage),
    [1, 2, 3, 4],
  )
  for (const badge of awards)
    assert.ok(
      eventsFor(badge.id).some((site) => site.verified),
      badge.id,
    )
})

test('收集事件按存档证据判断首次交付与镜前阶段', () => {
  const before = eventsFor('ACH_GOOD')[0]
  const after = eventsFor('ACH_GOOD2')[0]
  assert.equal(eventStatus(before, {}), 'unknown')
  assert.equal(eventStatus(after, {}), 'unknown')
  assert.equal(eventStatus(before, { deliveries: 0 }), 'satisfied')
  assert.equal(eventStatus(after, { deliveries: 0 }), 'conflict')
  const partial = { deliveryMinimum: 2 }
  assert.equal(eventStatus(before, partial), 'conflict')
  assert.equal(eventStatus(after, partial), 'satisfied')
  const mirrors = eventNotesAt(551)
  assert.deepEqual(
    mirrors.map((site) => eventStatus(site, partial)),
    ['conflict', 'conflict', 'unknown', 'unknown'],
  )
})

test('共用章节锚点分别对应开场、下楼和独立段落', () => {
  assert.equal(eventTarget('zch1_5').node, 127)
  assert.equal(eventTarget('zch1_5').verified, true)
  assert.equal(eventTarget('fury_1', 'tower').node, 442)
  const unwind = eventTarget('fury_3', 'adversary')
  assert.equal(unwind.kind, 'note')
  assert.notEqual(unwind.id, eventTarget('fury_1', 'adversary').id)
  assert.equal(eventTarget('fury_3', 'tower'), undefined)
  for (const origin of ['beast', 'witch']) {
    assert.equal(eventTarget('wild_1', origin).node, 299)
    assert.equal(eventTarget('wild_1', origin).verified, true)
    assert.ok(!eventsAt(299, { origin }).some((entry) => entry.item.id === 'ACH_WILD_FREE'))
  }
})

test('灰公主两个结局各自提供同次收集，章节图题保留独立阶段', () => {
  const samples = [
    ['damsel', 322, 'ACH_GRAY_BURN', ['grey_7', 'grey_9', 'grey_11', 'grey_13', 'grey_14']],
    ['prisoner', 422, 'ACH_GRAY_DROWN', ['grey_8', 'grey_10', 'grey_12']],
  ]
  for (const [origin, node, badge, required] of samples) {
    const entries = eventsAt(node, { origin })
    assert.deepEqual(
      entries
        .filter((entry) => entry.status === 'satisfied')
        .map((entry) => entry.item.id)
        .sort(),
      [badge, ...required].sort(),
    )
    assert.ok(entries.every((entry) => entry.simultaneous))
    assert.ok(relatedEventItems(badge, { origin }).some((entry) => entry.relation === 'together'))
  }
  assert.equal(eventTarget('grey_1', 'prisoner').node, 419)
  assert.equal(eventTarget('grey_2', 'damsel').node, 819)
})

test('巢穴两个险遇分别对应原脚本，空手与持刀条件按所在事件判断', () => {
  const fight = eventTarget('den_3', 'beast')
  const lure = eventsFor('den_3', { origin: 'beast' }).find((event) => event.node === 297)
  assert.deepEqual(
    fight.items[0].sources.map((source) => source.line),
    [619],
  )
  assert.deepEqual(
    lure.items[0].sources.map((source) => source.line),
    [702],
  )
  assert.equal(eventStatus(fight, { bladeHeld: false, facts: { denStubborn: true } }), 'satisfied')
  assert.equal(eventStatus(fight, { bladeHeld: true, facts: { denStubborn: true } }), 'conflict')
  const strike = eventTarget('ACH_DEN_STRIKE')
  assert.equal(eventStatus(strike, { bladeHeld: false }), 'conflict')
  assert.equal(eventStatus(strike, { bladeHeld: true, facts: { denStubborn: true } }), 'satisfied')
})

test('终局同一小屋位置分别核对首个容器、刀和残酷回应', () => {
  const strange = eventTarget('zfinale_14')
  const regular = eventTarget('zfinale_8')
  assert.equal(strange.node, 545)
  assert.equal(regular.node, 545)
  assert.equal(eventStatus(strange, { firstVessel: 'stranger', bladeHeld: true }), 'satisfied')
  assert.equal(eventStatus(regular, { firstVessel: 'stranger', bladeHeld: true }), 'conflict')
  assert.equal(eventStatus(regular, { firstVessel: 'thorn', bladeHeld: false }), 'conflict')
  assert.equal(eventStatus(eventTarget('ACH_END_SLAY'), { cruelReplies: 1 }), 'satisfied')
  assert.equal(eventStatus(eventTarget('ACH_END_SLAY_ALT'), { cruelReplies: 1 }), 'conflict')
})

test('同图示位置的先后奖励与可替代事件分别判断', () => {
  const witch = eventsAt(397, { siteFacts: { 'witch-accept-being-locked-in': false } })
  assert.equal(witch.find((entry) => entry.item.id === 'ACH_WITCH_FOOL').status, 'satisfied')
  assert.equal(witch.find((entry) => entry.item.id === 'witch_12').status, 'conflict')
  assert.equal(
    relatedEventItems('witch_12').find((entry) => entry.item.id === 'ACH_WITCH_FOOL').simultaneous,
    false,
  )
  assert.equal(
    relatedEventItems('witch_16').find((entry) => entry.item.id === 'ACH_WITCH_ABANDON').relation,
    'exclusive',
  )

  const stranger = eventsAt(16)
  assert.ok(stranger.some((entry) => entry.item.id === 'stranger_6'))
  assert.ok(!stranger.some((entry) => entry.item.id === 'ACH_STRANGER_FINISH'))
  assert.ok(eventsAt(674).some((entry) => entry.item.id === 'ACH_STRANGER_FINISH'))
  assert.equal(
    relatedEventItems('stranger_6').find((entry) => entry.item.id === 'ACH_STRANGER_FINISH').relation,
    'route',
  )

  const starvation = eventsAt(699, { facts: { denAwaitStarvation: false } })
  assert.equal(starvation.find((entry) => entry.item.id === 'ACH_DEN_STARVE').status, 'unknown')
  assert.equal(starvation.find((entry) => entry.item.id === 'den_11').status, 'conflict')
})

test('路线事实区分同一出口的两种公主、门口追逐和拒绝附身', () => {
  const status = (id, path) => eventStatus(eventTarget(id), { path })
  assert.equal(status('dragon_14', {}), 'unknown')
  for (const hostile of [true, false]) {
    const path = { spectreHostile: hostile }
    assert.equal(status('dragon_14', path), hostile ? 'satisfied' : 'conflict')
    assert.equal(status('dragon_15', path), hostile ? 'conflict' : 'satisfied')
    assert.equal(status('dragon_10', path), hostile ? 'satisfied' : 'conflict')
    assert.equal(status('dragon_12', path), hostile ? 'conflict' : 'satisfied')
  }
  assert.equal(status('wraith_8', { wraithConsent: true }), 'conflict')
  assert.equal(status('wraith_8', { wraithConsent: false }), 'satisfied')
  assert.equal(status('ACH_ADV_AGILE', { needleVoice: 'skeptic', blade: true }), 'conflict')
  assert.equal(status('ACH_ADV_AGILE', { needleVoice: 'hunted', blade: false }), 'conflict')
  assert.equal(status('ACH_ADV_AGILE', { needleVoice: 'hunted', blade: true }), 'satisfied')
  for (const [point, voice] of [
    [636, 'skeptic'],
    [722, 'skeptic'],
    [829, 'hunted'],
  ]) {
    const event = eventsFor('needle_15').find((site) => site.node === point)
    assert.equal(eventStatus(event, { path: { needleVoice: voice } }), 'satisfied')
  }
})
test('衔接前后事件时按脚本区分装死、持刀离开与交付', () => {
  assert.equal(eventPoint(eventTarget('beast_9')), 249)
  assert.deepEqual(eventsFor('ACH_BEAST_DUSTIN').map(eventPoint), [249, 250, 251])
  assert.ok(eventsAt(1015).every((entry) => entry.item.id !== 'beast_9'))
  assert.deepEqual(eventsFor('ACH_THORN_ABANDON').map(eventPoint), [519, 517])
  assert.equal(eventPoint(eventTarget('den_16')), 288)
  for (const [id, other, relation] of [
    ['thorn_17', 'ACH_THORN', 'delivery'],
    ['tower_7', 'ACH_TOWER_OBEDIENT', 'together'],
    ['fury_13', 'ACH_FURY_TOWER', 'together'],
    ['dragon_8', 'ACH_DRAGON_FUSE', 'together'],
    ['apotheosis_14', 'ACH_APOTH_GRACE', 'together'],
  ]) {
    for (const [left, right] of [
      [id, other],
      [other, id],
    ]) {
      const entry = relatedEventItems(left).find((item) => item.item.id === right)
      assert.equal(entry.relation, relation, left)
      assert.equal(entry.simultaneous, true, left)
    }
  }
})

test('交付成就区分同时触发的记忆和随后解锁的终局记忆', () => {
  const entries = relatedEventItems('ACH_NEEDLE', { origin: 'adversary' })
  assert.deepEqual(
    entries
      .filter((entry) => entry.relation === 'delivery')
      .map((entry) => [entry.item.id, entry.simultaneous]),
    [
      ['needle_18', true],
      ['needle_19', true],
    ],
  )
  assert.deepEqual(
    entries
      .filter((entry) => entry.relation === 'later')
      .map((entry) => [entry.item.id, entry.simultaneous]),
    [['needle_20', false]],
  )
  assert.ok(!relatedEventItems('ACH_NEEDLE', { level: 2 }).some((entry) => entry.relation === 'later'))
})

test('镜前存档区分交付期间的回应和第五面镜子的提问', () => {
  for (const id of ['ztlq_8', 'ACH_MIRROR_BREAK', 'ACH_MIRRORQUEST']) {
    const event = eventTarget(id)
    assert.match(event.saveNote[0], /第五面镜子/)
    assert.match(event.saveNote[1], /fifth mirror/)
  }
  for (const id of ['zfinale_15', 'ACH_END_SLAY', 'ACH_END_SLAY_ALT']) {
    const event = eventTarget(id)
    assert.equal(event.saveAt, undefined)
    assert.match(event.saveNote[0], /回应声音前/)
    assert.match(event.saveNote[1], /voices/)
  }
})

test('公主与龙共同离开时，通用奖励与互斥记忆分别核对', () => {
  for (const [hostile, same, other] of [
    [true, 'dragon_14', 'dragon_15'],
    [false, 'dragon_15', 'dragon_14'],
  ]) {
    const query = { path: { spectreHostile: hostile } }
    const events = eventsAt(477, query)
    assert.deepEqual(
      events
        .filter((item) => item.status === 'satisfied')
        .map((x) => x.item.id)
        .sort(),
      ['ACH_DRAGON_FREE', same, 'dragon_16'],
    )
    const links = relatedEventItems(same, query)
    assert.equal(links.find((x) => x.item.id === other).relation, 'exclusive')
    assert.equal(links.find((x) => x.item.id === 'dragon_16').simultaneous, true)
    assert.equal(links.find((x) => x.item.id === 'ACH_DRAGON_FREE').simultaneous, true)
    const reverse = relatedEventItems('ACH_DRAGON_FREE', query)
    assert.equal(reverse.find((x) => x.item.id === same).simultaneous, true)
    assert.equal(reverse.find((x) => x.item.id === other).simultaneous, false)
  }
})

test('重置后回到林间再选一次，和普通或陌生人小屋的记忆分步核对', () => {
  const finish = eventTarget('ACH_END_LOOP')
  assert.equal(eventPoint(finish), 544)
  assert.match(finish.items[0].goal[0], /任选/)
  for (const id of ['zfinale_7', 'zfinale_12']) {
    assert.equal(eventPoint(eventTarget(id)), 543)
    const relation = relatedEventItems(id).find((row) => row.item.id === 'ACH_END_LOOP')
    assert.equal(relation.relation, 'route')
    assert.equal(relation.simultaneous, false)
  }
})

test('等待成就标出电脑版重新打开游戏的时机', () => {
  const [item] = eventTarget('ACH_MOUND_WAIT').items
  assert.match(item.goal[0], /重新打开游戏/)
  assert.match(item.goal[1], /reopen/i)
})

test('画廊和成就的默认解法与地图首选触发事件一致', () => {
  for (const item of [...memories.values(), ...awards]) {
    const preferred = eventTarget(item.id, item.origin || undefined)
    const detail = preferred.action && eventsFor(item.id).length > 1 ? preferred.action.detail : item.goal
    assert.deepEqual(preferred.items.find((entry) => entry.id === item.id).goal, detail, item.id)
  }
})

test('终局回放位置只向已开放相应记忆的读者提供，和交付事件分开', () => {
  const replay = [...memories.values()].filter((item) => item.replay)
  assert.equal(replay.length, 26)
  for (const { id } of replay) {
    for (const event of eventsFor(id)) {
      assert.equal(replayPoint(event, 4), 532, id)
      assert.equal(replayPoint(event, 3), undefined, id)
      assert.notEqual(eventPoint(event), 532, id)
      assert.equal(event.verified, true, id)
      assert.equal(event.kind, 'replay')
      assert.ok(event.action.cue && event.action.delivery)
      assert.ok(
        mapEvents.some((other) => other.kind === 'delivery' && eventPoint(other) === eventPoint(event)),
        id,
      )
    }
  }
  assert.equal(replayPoint(eventTarget('thorn_17'), 4), undefined)
})

test('野兽前两次持刀反击都关联记忆和成就，受伤后的反击另有去向', () => {
  const expected = ['ACH_BEAST_FIGHT', 'beast_13']
  const again = positionIndex('beast-counter-again')
  for (const point of [253, again]) {
    const options = { bladeHeld: true }
    const [from, to, line] = edges.find((edge) => edge[3] === point)
    for (const entries of [eventsAt(point, options), eventsForExit([from, to, line], options)]) {
      assert.deepEqual(entries.map((e) => e.item.id).sort(), expected)
      assert.ok(entries.every((e) => e.status === 'satisfied'))
    }
    assert.ok(eventsAt(point, { bladeHeld: false }).every((e) => e.status === 'conflict'))
  }
  assert.ok(!eventsAt(252, { bladeHeld: true }).some((e) => expected.includes(e.item.id)))
})

test('受伤后反击只在本轮已进入荒野时获得固执之声的收集项', () => {
  const point = positionIndex('beast-counter-after-wild')
  const arrow = edges.find((edge) => edge[3] === point).slice(0, 3)
  assert.deepEqual(eventsAt(point, { level: 2 }), [])
  assert.deepEqual(eventsForExit(arrow, { level: 2 }), [])
  for (const [wildEncountered, status] of [
    [true, 'satisfied'],
    [false, 'conflict'],
    [undefined, 'unknown'],
  ]) {
    const options = { bladeHeld: true, path: { wildEncountered } }
    const [from, to, line] = edges.find((edge) => edge[3] === point)
    for (const rows of [eventsAt(point, options), eventsForExit([from, to, line], options)]) {
      assert.equal(rows.length, 2)
      assert.ok(rows.every((item) => item.status === status))
    }
  }
})

test('收集详情按剧透范围列出同一奖励的其他动作和各自的额外条件', () => {
  const later = positionIndex('beast-counter-again')
  const wounded = positionIndex('beast-counter-after-wild')
  for (const id of ['beast_13', 'ACH_BEAST_FIGHT']) {
    const early = eventTarget(id, '', 2)
    const full = eventTarget(id, '', 4)
    assert.deepEqual(alternativeActions(early), [later])
    assert.deepEqual(alternativeActions(full), [later, wounded])
    assert.deepEqual(actionRequirements(early, wounded), [])
    assert.deepEqual(actionRequirements(full, later), [])
    assert.deepEqual(
      actionRequirements(full, wounded).map((req) => req.name),
      ['wildEncountered'],
    )
  }
})
