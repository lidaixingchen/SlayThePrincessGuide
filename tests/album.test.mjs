import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  albumEventCopy,
  albumNeighbor,
  albumPreviewEvents,
  albumRelationDetails,
  albumScopeCounts,
  canReadAlbumEntry,
} from '../src/domain/album.ts'
import { achievements, memories, variants } from '../src/domain/catalog.ts'
import { eventPoint, eventsFor, mapEvents, relatedEventItems } from '../src/domain/map-events.ts'
import eventData from '../src/data/map-events.json' with { type: 'json' }
import { emptyReturnSummary } from '../src/domain/return-guide.ts'
import { blankRun, startRun } from '../src/domain/planner.ts'
import { readShare, shareURL, sharedRoute, sharedSteps, unlockTier } from '../src/domain/sharing.ts'
import { solutionInScope, vertices, visible } from '../src/domain/navigation.ts'

function checkRelationPath(id, query, path) {
  const { origin, level } = query
  const context = [id, origin, level, path[0].id].join(' / ')
  const groups = albumRelationDetails(id, query, path, ({ item, event }) =>
    solutionInScope(
      item.id,
      level,
      event.origins.includes(origin) ? origin : event.origins[0],
      event.action?.id,
    ),
  )
  const targets = groups.flatMap(({ events }) =>
    events.flatMap(({ items }) => items.map(({ item }) => item.id)),
  )
  assert.equal(new Set(targets).size, targets.length, context)
  if (level === 4) {
    const expected = relatedEventItems(id, query).map(({ item }) => item.id)
    assert.deepEqual(targets.sort(), expected.sort(), context)
  }
  for (const group of groups) {
    if (group.point !== undefined) assert.ok(visible(group.point, level), context)
    for (const { event, items, points } of group.events) {
      assert.ok(
        points.every((point) => visible(point, level)),
        context,
      )
      if (group.relation !== 'together') continue
      assert.ok(event.verified && event.kind !== 'note', context)
      for (const { item } of items) {
        assert.ok(
          path.every((site) => site.items.some((reward) => reward.id === item.id)),
          context,
        )
      }
    }
  }
}

test('逐条来路和走法核对关联目标、剧透范围与同次可得条件', () => {
  for (const item of [...memories.values(), ...achievements.values()]) {
    const { id } = item
    const origins = item.origin
      ? [item.origin]
      : variants[item.target ?? item.key].map(({ origin }) => origin)
    for (const origin of origins) {
      for (const level of [1, 2, 3, 4]) {
        const query = { level, origin }
        const { sites, primary } = albumPreviewEvents(id, query)
        if (!primary) continue
        const paths = sites.some((site) => site.action) ? sites.map((site) => [site]) : [sites]
        for (const path of paths) {
          checkRelationPath(id, query, path)
        }
      }
    }
  }
})

test('第一章的 4-3 只公开当前范围内的授予事件及关联成就', () => {
  const query = { level: 1, origin: '', deliveries: 1 }
  const { sites, primary } = albumPreviewEvents('zch1_18', query)
  assert.deepEqual(
    sites.map(({ id }) => id),
    ['opening-good-ending'],
  )
  assert.equal(primary.id, 'opening-good-ending')
  const rows = albumRelationDetails('zch1_18', query, sites, () => true).flatMap(({ events }) =>
    events.flatMap(({ items }) => items.map(({ item }) => item.id)),
  )
  assert.deepEqual(rows, ['ACH_GOOD'])
})

test('完整攻略用已知交付选择 4-3 的核对点，两种走法均保留', () => {
  const options = { level: 4, origin: '' }
  const routes = ['opening-good-ending', 'opening-eternity-rejected']
  for (const knowledge of [{ deliveries: 1 }, { deliveryMinimum: 1 }]) {
    const { sites, primary } = albumPreviewEvents('zch1_18', { ...options, ...knowledge })
    assert.deepEqual(
      sites.map(({ id }) => id),
      routes.toReversed(),
    )
    assert.equal(primary.id, 'opening-eternity-rejected')
    assert.equal(eventPoint(primary), eventPoint(eventsFor('ACH_GOOD2', options)[0]))
    const link = {
      kind: 'memory',
      id: 'zch1_18',
      origin: '',
      page: 'map',
      lang: 'zh',
      point: eventPoint(primary),
    }
    const route = sharedRoute(link)
    const [step] = sharedSteps(route, options.level, primary)
    assert.equal(step.id, 'goal-zch1_18')
    assert.equal(step.anchor, vertices[link.point].n)
    assert.deepEqual(step.text, albumEventCopy(primary, link.id).goal)
    assert.match(sharedSteps(route)[0].text[0], /首次交付前/)
    const shared = readShare(new URL(shareURL(link)).hash)
    assert.equal(shared?.point, link.point)
    assert.equal(unlockTier(shared), 4)
  }
  for (const knowledge of [{ deliveries: 0 }, {}]) {
    const { sites, primary } = albumPreviewEvents('zch1_18', { ...options, ...knowledge })
    assert.deepEqual(
      sites.map(({ id }) => id),
      routes,
    )
    assert.equal(primary.id, 'opening-good-ending')
  }
  const achievement = albumPreviewEvents('ACH_GOOD', { ...options, deliveries: 1 })
  assert.equal(achievement.primary.id, 'opening-good-ending')
})

test('空手返回摘要区分未知、零次和交付上限', () => {
  assert.deepEqual(emptyReturnSummary(blankRun()), { count: null, blocked: false, next: [] })
  assert.deepEqual(emptyReturnSummary(startRun()), { count: 0, blocked: false, next: ['ACH_VOID1'] })
  for (const run of [
    { ...startRun(), unresolvedSlots: 2 },
    { ...blankRun(), source: 'imported', unresolvedSlots: 2 },
    { ...startRun(), canAttemptFlee: false },
  ]) {
    assert.deepEqual(emptyReturnSummary(run), { count: run.empty, blocked: true, next: [] })
  }
})

test('目录按画廊归属和当前可见范围分别计算两类收集', () => {
  const progress = { images: ['zch1_13'], badges: [], vessels: [] }
  const all = albumScopeCounts(4, progress)
  assert.deepEqual(all.total.memories, { confirmed: 1, total: 439 })
  assert.deepEqual(all.total.achievements, { confirmed: 0, total: 131 })
  assert.deepEqual(all.chapters.get('adversary').memories, { confirmed: 0, total: 20 })
  assert.deepEqual(all.chapters.get('adversary').achievements, { confirmed: 0, total: 5 })
  assert.equal(all.chapters.get('zch1').memories.confirmed, 1)
  const limited = albumScopeCounts(1, progress)
  assert.equal(limited.chapters.has('adversary'), false)
  assert.equal(limited.total.memories.confirmed, 0)
  assert.ok(limited.total.memories.total < all.total.memories.total)
  assert.ok(limited.total.achievements.total < all.total.achievements.total)
})

test('详情按打开时的结果顺序浏览，标记变化后保留当前格位', () => {
  const entries = ['zch1_1', 'zch1_3', 'zch1_4', 'thorn_1']
  const marked = new Set(['zch1_1', 'zch1_4'])
  const missing = (id) => !marked.has(id)
  assert.equal(albumNeighbor(entries, 'zch1_1', 1, missing), 'zch1_3')
  assert.equal(albumNeighbor(entries, 'zch1_3', 1, missing), 'thorn_1')
  assert.equal(albumNeighbor(entries, 'thorn_1', -1, missing), 'zch1_3')
  assert.equal(albumNeighbor(entries, 'zch1_3', -1, missing), undefined)
  assert.equal(albumNeighbor(entries, 'thorn_1', 1, missing), undefined)
  assert.equal(albumNeighbor(entries, 'zch1_2', 1, missing), undefined)
})

test('初见与查漏需收集或主动揭示，完整攻略直接展示', () => {
  for (const mode of ['first', 'collect']) {
    assert.equal(canReadAlbumEntry(mode, false), false)
    assert.equal(canReadAlbumEntry(mode, true), true)
    assert.equal(canReadAlbumEntry(mode, false, true), true)
  }
  assert.equal(canReadAlbumEntry('full', false), true)
})

function visibleRelations(id, query) {
  return albumRelationDetails(id, query, eventsFor(id, query), () => true)
}

test('少女和「公主与龙」的共用格位按交付形态列出每次能拿到的另一格和成就', () => {
  for (const [id, origin, pairs] of [
    [
      'damsel_17',
      '',
      [
        ['damsel_18', 'ACH_DAMSEL'],
        ['damsel_19', 'ACH_DAMSEL_DEREAL'],
      ],
    ],
    [
      'dragon_17',
      'spectre',
      [
        ['dragon_18', 'ACH_DRAGON'],
        ['dragon_19', 'ACH_DRAGON_FUSE_HEART'],
      ],
    ],
  ]) {
    const query = { level: 4, origin }
    const { sites } = albumPreviewEvents(id, query)
    assert.equal(new Set(sites.map(eventPoint)).size, pairs.length, id)
    const groups = visibleRelations(id, query)
    assert.deepEqual(
      groups.map(({ relation }) => relation),
      ['variant'],
      id,
    )
    const blocks = groups[0].events
    assert.equal(blocks.length, pairs.length)
    for (const [memory, award] of pairs) {
      const block = blocks.find(({ items }) => items.some(({ item }) => item.id === memory))
      assert.deepEqual(block.items.map(({ item }) => item.id).sort(), [award, memory])
      assert.deepEqual(block.points, [eventPoint(eventsFor(award, query)[0])])
      assert.deepEqual(albumEventCopy(block.event, id).goal, memories.get(memory).goal)
      for (const { item } of block.items) {
        const together = visibleRelations(item.id, query).find(({ relation }) => relation === 'together')
        assert.ok(together.events.some(({ items }) => items.some(({ item }) => item.id === id)))
      }
    }
  }
})

test('一组关联项共用的触发和存档位置只显示一次，筛选后的一项仍有位置', () => {
  const query = { level: 4, origin: '' }
  const mirror = visibleRelations('ACH_MIRROR5', query).find(({ relation }) => relation === 'route')
  const point = eventPoint(eventsFor('ztlq_7', query)[0])
  assert.equal(mirror.point, point)
  assert.ok(mirror.events.every(({ points }) => !points.length))
  const [single] = albumRelationDetails(
    'ACH_MIRROR5',
    query,
    eventsFor('ACH_MIRROR5', query),
    ({ item }) => item.id === 'ztlq_7',
  )
  assert.deepEqual(single.events[0].points, [point])
  const reset = visibleRelations('ACH_END_LOOP', query).find(
    ({ fork }) => fork === 'finale-first-vessel-reset',
  )
  assert.equal(reset.saveAt, eventsFor('zfinale_7', query)[0].saveAt)
  assert.ok(reset.events.every(({ saveAt }) => saveAt === undefined))
  assert.equal(new Set(reset.events.map(({ conditions }) => conditions[0][0])).size, 2)
})

test('刺杀、静候和抢刀各自说明棘刺 2-1 的取得方式', () => {
  const sites = eventsFor('thorn_6', { level: 4, origin: 'witch' })
  const goal = (id) =>
    albumEventCopy(
      sites.find((site) => site.id === id),
      'thorn_6',
    ).goal
  assert.match(goal('thorn-stab')[0], /刺杀/)
  assert.match(goal('thorn-walk-away-wait')[0], /什么都不做/)
  assert.match(goal('thorn-walk-away-wait')[1], /do nothing/i)
  assert.match(goal('thorn-fight-after-rush')[0], /冲向刀/)
  assert.match(goal('thorn-fight-after-rush')[1], /rush for the blade/i)
})

test('镜前询问、走到门前和开门后的格位分别交代解锁时机', () => {
  const mirror = albumEventCopy(eventsFor('ztlq_8')[0], 'ztlq_8')
  assert.match(mirror.goal[0], /你是我吗/)
  assert.match(mirror.goal[1], /Are you me/)
  assert.deepEqual(mirror.conditions, [])
  assert.match(memories.get('zfinale_9').goal[0], /门前/)
  const after = memories.get('zfinale_10').goal
  assert.match(after[0], /开门|打开门/)
  assert.match(after[1], /open the door/i)
  assert.doesNotMatch(after.join(' '), /首位交付普通容器|start with a regular vessel/i)
  assert.deepEqual(after, achievements.get('ACH_END_CABIN').goal)
})

test('棘刺亲吻的三个目标共享同次触发，交付成就归入另一个时点', () => {
  const items = ['thorn_15', 'thorn_16', 'ACH_THORN_KISS']
  for (const id of items) {
    const groups = visibleRelations(id, { level: 4, origin: 'witch', smitten: true })
    const together = groups.find(({ relation }) => relation === 'together')
    assert.deepEqual(
      together.events.flatMap(({ items }) => items.map(({ item }) => item.id)).sort(),
      items.filter((other) => other !== id).sort(),
    )
    const related = groups.flatMap(({ events }) => events.flatMap(({ items }) => items))
    assert.ok(!related.some(({ item }) => item.id === 'ACH_THORN'))
    assert.deepEqual(visibleRelations(id, { level: 2 }), [])
  }
  const delivery = visibleRelations('ACH_THORN', { level: 4, origin: 'witch' }).find(
    ({ relation }) => relation === 'together',
  )
  assert.ok(delivery.events.every(({ event }) => event.kind === 'delivery'))
  assert.deepEqual(
    delivery.events.flatMap(({ items }) => items.map(({ item }) => item.id)),
    ['thorn_17', 'thorn_18'],
  )
})

test('中点及终局分别保留互斥条件与存档位置', () => {
  const middle = visibleRelations('ztlq_7', { level: 4 }).find(({ fork }) => fork === 'mirror-questions')
  assert.equal(middle?.relation, 'route')
  assert.deepEqual(
    middle.events.flatMap(({ items }) => items.map(({ item }) => item.id)),
    ['ACH_MIRROR_BREAK', 'ACH_MIRRORQUEST'],
  )
  assert.ok(middle.events.every(({ event }) => event.saveAt !== undefined))
  for (const id of ['zfinale_15', 'ACH_END_SLAY', 'ACH_END_SLAY_ALT']) {
    const sites = eventsFor(id, { level: 4 })
    assert.match(albumEventCopy(sites[0], id).saveNote[0], /回应声音前/)
    const details = albumRelationDetails(id, { level: 4 }, sites, () => true)
    assert.ok(details.flatMap(({ events }) => events).every((event) => !event.saveNote))
  }
  for (const [cruelReplies, expected] of [
    [undefined, 'unknown'],
    [1, 'conflict'],
    [2, 'satisfied'],
  ]) {
    const ending = visibleRelations('ACH_END_SLAY', { level: 4, cruelReplies })
      .find(({ relation }) => relation === 'exclusive')
      ?.events.find(({ items }) => items.some(({ item }) => item.id === 'ACH_END_SLAY_ALT'))
    assert.equal(ending?.status, expected)
    assert.ok(ending?.conditions.length && ending.items[0].detail)
  }
})

test('棘刺同行与好结局按本次实际事件共用解法', () => {
  for (const [id, origin, related, condition] of [
    [
      'thorn_8',
      'witch',
      ['thorn_9', 'thorn_10', 'thorn_11', 'thorn_12', 'thorn_13', 'thorn_14', 'ACH_THORN_LEAF'],
      /迈向自由/,
    ],
    ['ACH_GOOD', '', ['zch1_18'], /立即杀死/],
  ]) {
    const query = { level: 4, origin }
    const sites = eventsFor(id, query)
    const copy = albumEventCopy(sites[0], id)
    assert.match(copy.goal[0], condition)
    assert.deepEqual(copy.conditions, [])
    const group = albumRelationDetails(id, query, sites, () => true).find(
      ({ relation }) => relation === 'together',
    )
    assert.deepEqual(
      group.events.flatMap(({ items }) => items.map(({ item }) => item.id)),
      related,
    )
    assert.ok(
      group.events.every(
        ({ conditions, items }) => conditions.length === 0 && items.every(({ detail }) => !detail),
      ),
    )
  }
})

test('相同地点的游戏之夜与记忆按赢棋和看完剧情分别核对', () => {
  const query = { level: 4, origin: 'damsel' }
  const game = albumRelationDetails(
    'ACH_HAPPY_GAMES',
    query,
    eventsFor('ACH_HAPPY_GAMES', query),
    () => true,
  )
  const later = game.find(({ relation }) => relation === 'later').events[0]
  assert.deepEqual(
    later.items.map(({ item }) => item.id),
    ['happy_5'],
  )
  assert.match(later.items[0].detail[0], /看完/)
  const memory = albumRelationDetails('happy_5', query, eventsFor('happy_5', query), () => true)
  assert.equal(
    memory.find(({ relation }) => relation === 'earlier').events[0].items[0].item.id,
    'ACH_HAPPY_GAMES',
  )
})

test('顺路可查只复用已核对的共同操作，保留落点与互斥选择各自的条件', () => {
  const block = (id, origin, relation) => {
    const query = { level: 4, origin }
    return albumRelationDetails(id, query, eventsFor(id, query), () => true).find(
      (group) => group.relation === relation,
    ).events[0]
  }
  for (const [id, origin, related] of [
    ['den_4', 'beast', 'ACH_DEN_STRIKE'],
    ['fury_6', 'adversary', 'ACH_FURY_FREE'],
    ['ztlq_3', '', 'ACH_MIRROR1'],
  ]) {
    const next = block(id, origin, 'route')
    assert.equal(next.items[0].item.id, related)
    assert.equal(next.items[0].detail, undefined)
    assert.deepEqual(next.conditions, [])
  }
  assert.deepEqual(block('den_4', 'beast', 'route').points, [eventPoint(eventsFor('ACH_DEN_STRIKE')[0])])
  assert.ok(block('apotheosis_7', 'tower', 'route').items[0].detail)
  assert.equal(block('zfinale_7', '', 'exclusive').conditions.length, 2)
  assert.match(albumEventCopy(eventsFor('thorn_8')[0], 'thorn_8').saveNote[0], /为何交刀/)
})

test('每个共用解法的事件与跨事件组合都保留两种语言的完整指引', () => {
  for (const event of mapEvents) {
    if (!event.verified || event.items.length < 2) continue
    const shared = event.items.filter(({ id }) => !event.individualGoals?.includes(id))
    const goals = shared.map(({ id }) => albumEventCopy(event, id).goal)
    for (const goal of goals) assert.deepEqual(goal, goals[0], event.id)
    for (const id of event.individualGoals ?? []) {
      assert.ok(
        event.items.some((item) => item.id === id),
        event.id + ' ' + id,
      )
    }
  }
  for (const [achievement, ids] of Object.entries(eventData.sameRouteGoals)) {
    const achievementSite = eventsFor(achievement)[0]
    const goal = albumEventCopy(achievementSite, achievement).goal
    for (const id of ids) {
      const sites = eventsFor(id).filter((site) =>
        site.origins.some((origin) => achievementSite.origins.includes(origin)),
      )
      assert.ok(sites.length, id)
      for (const site of sites) assert.deepEqual(albumEventCopy(site, id).goal, goal, site.id)
    }
  }
})

test('镜子分岔按可见结果分组，分岔前记忆不属于互斥结果', () => {
  const query = { level: 4 }
  const from = (id, readable = () => true) =>
    albumRelationDetails(id, query, eventsFor(id, query), readable)
  const mirror = from('ztlq_7').find(({ fork }) => fork === 'mirror-questions')
  assert.deepEqual(
    mirror.events.flatMap(({ items }) => items.map(({ item }) => item.id)),
    ['ACH_MIRROR_BREAK', 'ACH_MIRRORQUEST'],
  )
  assert.ok(mirror.events.every(({ saveAt }) => saveAt === undefined))
  assert.ok(!from('ztlq_7', ({ item }) => item.id !== 'ACH_MIRROR_BREAK').some(({ fork }) => fork))
  assert.deepEqual(
    from('ACH_MIRRORQUEST')
      .find(({ relation }) => relation === 'exclusive')
      .events.flatMap(({ items }) => items.map(({ item }) => item.id)),
    ['ACH_MIRROR_BREAK'],
  )
})

test('同次触发只写一份共同条件，保留牢笼不同格位的独有条件', () => {
  const finale = albumRelationDetails('ztlq_9', { level: 4 }, eventsFor('ztlq_9'), () => true)
  const ending = finale.find(({ relation }) => relation === 'together').events[0]
  assert.equal(ending.items[0].item.id, 'ACH_END_VOID')
  assert.equal(ending.items[0].detail, undefined)
  assert.equal(ending.shared, undefined)
  const query = { level: 4, origin: 'prisoner' }
  const related = albumRelationDetails('cage_7', query, eventsFor('cage_7', query), () => true)
  const separate = related
    .flatMap(({ events }) => events.flatMap(({ items }) => items))
    .find(({ item }) => item.id === 'cage_6')
  assert.ok(separate?.detail)
  const other = albumRelationDetails('cage_6', query, eventsFor('cage_6', query), () => true)
  const together = other.find(({ relation }) => relation === 'together').events[0]
  assert.match(together.shared[0], /斩首循环/)
  assert.equal(
    together.items.every(({ detail }) => !detail),
    true,
  )
})

test('一格对应多条走法时，逐条标明各自的奖励，保留所有走法都能获得的关联项', () => {
  const options = { level: 4, origin: '' }
  const good = albumRelationDetails('zch1_18', options, eventsFor('zch1_18', options), () => true)
  assert.equal(
    good.some(({ relation }) => relation === 'together'),
    false,
  )
  const paths = good.find(({ relation }) => relation === 'variant')
  assert.deepEqual(
    paths.events.map(({ items }) => items[0].item.id),
    ['ACH_GOOD', 'ACH_GOOD2'],
  )
  assert.match(paths.events[0].conditions[0][0], /交付.*前|尚未交付/)
  assert.match(paths.events[1].conditions[0][0], /交付/)
  const thorn = { level: 4, origin: 'witch' }
  const trap = albumRelationDetails('ACH_THORN_TRAP', thorn, eventsFor('ACH_THORN_TRAP', thorn), () => true)
  const rewards = (kind) =>
    trap
      .find(({ relation }) => relation === kind)
      .events.flatMap(({ items }) => items.map(({ item }) => item.id))
  assert.deepEqual(rewards('together'), ['thorn_6'])
  assert.deepEqual(rewards('variant'), ['thorn_5'])
})
