import assert from 'node:assert/strict'
import test from 'node:test'
import { auditForks, chapterTrails } from '../tools/map-forks.mjs'
import {
  edges,
  mapLinksFrom,
  mapRoute,
  originAt,
  routeExits,
  vertices,
  visible,
  voices,
  walkMapRoute,
} from '../src/domain/navigation.ts'
import rules from '../src/data/map-path-rules.json' with { type: 'json' }
import { positionIndex, stablePosition } from '../src/domain/map-positions.ts'
import { forkChoices, comparisonLocations, branchTrail } from '../src/map/inspector.ts'
import forks from '../src/data/map-forks.json' with { type: 'json' }
import links from '../tools/route-links.json' with { type: 'json' }
import suite from '../tools/route-runs.json' with { type: 'json' }

const full = 4

test('新游戏与两种重开分别进入章内枚举，实际已交付后才能回到奖励菜单', () => {
  const trails = chapterTrails()
  const opening = trails.filter((t) => t.entry.includes('start'))
  const encountered = new Set()
  assert.deepEqual(
    new Set(opening.map((t) => t.identity.history)),
    new Set(['opening', 'empty', 'delivery']),
  )
  for (const t of opening) {
    if (t.identity.history === 'opening') {
      assert.equal(t.initial.deliveries, 0)
      assert.ok(!t.path.includes(41))
    }
    const chapter = links.entrances[stablePosition(t.end)]
    if (chapter) {
      const field = chapter + 'Encountered'
      assert.equal(t.conditions[field], true, chapter)
      if (t.identity.history === 'opening') {
        assert.notEqual(t.initial[field], true, chapter)
        encountered.add(chapter)
      }
    }
    if (t.identity.history === 'delivery') {
      assert.equal(t.initial.deliveryMinimum, 1)
      assert.ok(!t.path.includes(42))
    }
  }
  assert.deepEqual(encountered, new Set(Object.values(links.entrances)))
  const beast = trails.filter((t) => t.entry.includes('beast_1_start') && t.path.includes(1075))
  assert.ok(beast.length)
  assert.ok(!beast.some((t) => t.identity.history === 'opening'))
})

test('章内路径保留进章条件、汇合前的来路和循环分支', () => {
  const trails = chapterTrails()
  const expected = auditForks().rows.flatMap((row) =>
    row.options.map((item) => JSON.stringify([row.point, item.point])),
  )
  const covered = trails.flatMap((trail) => trail.forks.map((pair) => JSON.stringify(pair)))
  assert.deepEqual(new Set(covered), new Set(expected))
  for (const trail of trails) {
    assert.equal(trail.path.at(-1), trail.end)
    if (trail.cycle) assert.ok([trail.start, ...trail.path.slice(0, -1)].includes(trail.end))
    if (trail.stop) assert.ok(trails.some((next) => next.start === trail.end))
  }
  assert.deepEqual(
    trails.filter((trail) => trail.cycle),
    [],
  )
  assert.ok(trails.some((trail) => trail.path.filter((point) => point === 532).length > 1))
  assert.ok(trails.some((trail) => Object.keys(trail.initial).length))

  for (const [stage, { positions, entry, event }] of Object.entries(suite.stagePaths)) {
    const path = positions.map(positionIndex)
    const matches = trails.filter(
      (trail) =>
        trail.entry.includes(entry) &&
        trail.start === path[0] &&
        (!trail.stop || trail.stop.includes(event)) &&
        trail.path.length === path.length - 1 &&
        trail.path.every((point, index) => point === path[index + 1]),
    )
    assert.ok(matches.length, stage)
  }

  // 针眼两种声音在同一处汇合，空手时只有各自对应的出口。
  const skeptic = positionIndex('9tvMqTF0HKKYGVlE09Alj')
  const hunted = positionIndex('fARJziNwDlMHydv6LXRNF')
  for (const [voice, expected] of Object.entries({ skeptic, hunted })) {
    const exits = trails
      .filter((trail) => trail.initial.needleVoice === voice)
      .flatMap((trail) => trail.path.filter((point) => point === skeptic || point === hunted))
    assert.deepEqual(new Set(exits), new Set([expected]), voice)
  }
})

test('直接点开每个有后续箭头的地点，都能根据实际入口查看下一步', () => {
  const missing = []
  for (const [point, vertex] of vertices.entries()) {
    if (!mapLinksFrom(point).length) continue
    const route = mapRoute(vertex.key, originAt(point), point)
    const index = route.nodes.lastIndexOf(point)
    if (index < 0 || !routeExits(route, index, full).length) missing.push(point)
  }
  assert.deepEqual(missing, [])
})

test('遍历全图分岔条件、双语选项和各剧透范围，确保每条出路可区分并单独高亮', () => {
  const report = auditForks()
  const labels = edges.flatMap(([from, to, arrow, ...tags]) =>
    arrow < 0 ? [] : tags.filter((point) => point !== from && point !== to),
  )
  assert.equal(report.stats.选项图元, new Set(labels).size)
  assert.deepEqual(
    report.rows.map((row) => row.point),
    vertices.flatMap((_, p) => (mapLinksFrom(p).length > 1 ? [p] : [])),
  )
  assert.deepEqual(report.issues, [])
  const actionsToCage = (point) =>
    report.rows.find((row) => row.point === point).options.find((option) => option.point === 889).script
  assert.deepEqual(actionsToCage(1044), ['prisoner_1_encounter:1701'])
  assert.deepEqual(actionsToCage(1046), ['prisoner_1_encounter:1701', 'prisoner_1_encounter:1727'])
  const origins = (point) => report.rows.find((row) => row.point === point).entries
  assert.deepEqual(origins(0), ['start'])
  assert.deepEqual(origins(185), ['spectre_pristine_start'])
  assert.deepEqual(origins(473), ['spectre_pristine_start'])
  assert.deepEqual(origins(538), ['felina_start'])
  assert.deepEqual(origins(524), ['mirror_start', 'caught_start'])
  assert.deepEqual(
    report.rows.flatMap((row) => row.options.filter((item) => !item.reached)),
    [],
  )
  for (const row of report.rows) {
    for (const option of row.options) {
      assert.ok(option.script.length || option.rules.length || option.scene.length, option.id)
      assert.ok(
        option.title.every((line) => line.trim()),
        option.id,
      )
    }
  }
  const transfers = report.rows.flatMap((row) => row.options.filter((item) => item.chapterEntry))
  const route = (id) => transfers.find((item) => item.point === id)?.chapterEntry
  assert.equal(route(379), 'fury_start')
  assert.equal(route(630), 'adversary_2_start')
  assert.equal(route(positionIndex('beast-heart-blade')), 'wild_start')
})

test('走法对照与操作说明绑定可见图元，原图改动后仍能找到两种语言的内容', () => {
  const linked = new Set()
  for (const group of forks.comparisons) {
    const locations = group.map(positionIndex)
    for (const point of locations) {
      assert.ok(!linked.has(point))
      linked.add(point)
      const rows = comparisonLocations(point, full)
      assert.deepEqual(
        rows.map((row) => row.point),
        locations,
      )
      assert.equal(new Set(rows.map((row) => vertices[row.point].key)).size, 1)
      assert.equal(new Set(rows.map((row) => vertices[row.destination].n)).size, group.length)
    }
  }
  const options = new Set(vertices.flatMap((_, p) => mapLinksFrom(p).map(({ option }) => option)))
  for (const [id, info] of Object.entries(forks.choices)) {
    assert.ok(options.has(positionIndex(id)), id)
    if (info.title) assert.ok(info.title.length === 2 && info.title.every((line) => line.trim()))
  }
  const byVoice = forks.voices.byName
  for (const [id, rule] of Object.entries(rules.points)) {
    for (const [name, value] of Object.entries(rule.set ?? {})) {
      if (!name.endsWith('Voice') || value === 'none') continue
      assert.ok(options.has(positionIndex(id)), id)
      assert.ok(
        voices.some(({ key }) => key === byVoice[value]),
        value,
      )
      assert.ok(vertices[positionIndex(forks.voices.byCondition[name])], name)
    }
  }
})

function at(key, origin, point, goal = '') {
  const route = mapRoute(key, origin, goal ? undefined : point, goal)
  const index = route.nodes.lastIndexOf(point)
  assert.ok(index >= 0, key + ' / ' + point)
  return forkChoices(routeExits(route, index, full), full).choices
}

test('囚徒关门后按交谈阶段区分返回位置，牢笼空手时区分谈及刀与继续探索', () => {
  for (const [point, lock, title] of [
    [326, 457, '初遇公主时'],
    [330, 459, '与公主交谈时'],
  ]) {
    const locked = follow(mapRoute('prisoner', '', point), lock)
    const exits = routeExits(locked, locked.nodes.length - 1, full)
    assert.deepEqual(
      exits.map((exit) => exit.destination),
      [point],
    )
    assert.deepEqual(
      forkChoices(exits, full).choices.map((choice) => choice.title[0]),
      [title],
    )
  }
  const cage = at('cage', 'prisoner', 447, 'cage_11')
  assert.ok(cage.some((item) => item.title[0].includes('没有带刀')))
  assert.ok(cage.some((item) => item.title[0].includes('探究')))
})

test('虚假结局亲自动手带偏执进入牢笼，亲手杀死公主仍去灰公主', () => {
  const trails = chapterTrails()
  for (const source of [1044, 1046]) {
    const paths = trails.filter(({ path }) => path.includes(source) && path.includes(889))
    assert.ok(paths.length)
    for (const { end, conditions } of paths) {
      assert.equal(end, 344)
      assert.equal(conditions.cageVoice, 'paranoid')
      assert.equal(conditions.cageTossAllowed, false)
    }
  }
  assert.ok(trails.some(({ path, end }) => path.includes(414) && end === 415))
})

test('少女上楼按小屋拿刀经历显示选项，巢穴回头拿刀只在接近之前', () => {
  const trails = chapterTrails()
  for (const taken of [true, false]) {
    const paths = trails.filter(({ path }) => path.includes(86) && path.includes(195) === taken)
    assert.deepEqual(
      new Set(paths.map(({ path }) => path[path.indexOf(86) + 1])),
      new Set(taken ? [88] : [811, 947]),
    )
  }
  for (const { path } of trails.filter(({ path }) => path.includes(281)))
    assert.deepEqual(path.slice(path.indexOf(271), path.indexOf(285) + 1), [271, 281, 285])
  for (const option of [276, 278, 695, positionIndex('den-turn-and-leave')])
    assert.ok(trails.some(({ path }) => path.includes(271) && path.includes(option)))
})

test('对手拔刀与解救两种来路在针眼保留各自同行者', () => {
  const trails = chapterTrails()
  for (const [choice, voice] of [
    [942, 'hunted'],
    [941, 'skeptic'],
  ]) {
    const paths = trails.filter(({ path }) => path.includes(choice))
    assert.ok(paths.length)
    for (const { end, conditions } of paths) {
      assert.equal(end, 381)
      assert.equal(conditions.needleVoice, voice)
    }
  }
})

test('牢笼首次挣脱和二次切割对应不同菜单，切割进度只随操作推进', () => {
  const paths = chapterTrails().filter(({ path }) => path.includes(976))
  assert.ok(paths.some(({ path }) => path.includes(979)))
  assert.ok(paths.some(({ path }) => path.includes(734)))
  for (const { path, conditions, cycle } of paths) {
    assert.equal(cycle, false)
    assert.equal(path.includes(978), conditions.cageVoice === 'paranoid')
    assert.equal(path.includes(979), conditions.cageVoice !== 'paranoid')
    if (path.includes(979)) assert.ok(!path.includes(733))
    if (path.includes(733)) assert.ok(path.includes(731))
    if (path.includes(734)) {
      assert.ok(path.includes(733))
      assert.equal(conditions.cageCutTwice, true)
    }
  }
})

test('第一章的害怕和告知使命是两个事实，解救后的操作保留告知记录', () => {
  const paths = chapterTrails().filter(
    (t) => t.entry.includes('start') && t.stop?.includes('tower_1_start'),
  )
  for (const ending of [62, 963, 966]) {
    const rescues = paths.filter((t) => t.path.includes(853) && t.path.includes(ending))
    assert.ok(rescues.length)
    for (const t of rescues) assert.equal(t.conditions.basementSharedTask, true)
  }
  const undisclosed = paths.filter((row) => row.path.includes(969))
  assert.ok(undisclosed.length > 0)
  for (const trail of undisclosed) assert.equal(trail.conditions.basementSharedTask, false)
  for (const [point, fear] of [
    [1001, true],
    [1002, false],
  ]) {
    const condition = rules.points[stablePosition(point)].requires
    assert.ok(condition.some((row) => row.name === 'basement1NervesFear' && row.value === fear))
  }
})

test('坐近、袭击和坐远保留各自位置，幽灵与女巫进章时已放下刀', () => {
  const trails = chapterTrails()
  for (const [point, name, value] of [
    [327, 'prisonerPosition', 'tooclose'],
    [456, 'prisonerPosition', 'attack'],
    [329, 'prisonerPosition', 'close'],
    [185, 'blade', false],
    [995, 'blade', false],
    [178, 'spectreHostile', false],
    [463, 'spectreHostile', true],
  ]) {
    const matching = trails.filter((t) => t.stop && t.path.includes(point))
    assert.ok(matching.length, String(point))
    for (const t of matching) assert.equal(t.conditions[name], value, String(point))
  }
})

test('野兽登场时楼梯尚可通行，第一次闪避之后才被挡住', () => {
  const paths = chapterTrails().filter((t) => t.entry.includes('beast_1_start') && t.path.includes(239))
  assert.ok(paths.length)
  for (const path of paths) assert.notEqual(path.initial.stairsGuarded, true)
  assert.equal(rules.points[stablePosition(239)].set.stairsGuarded, true)
})

test('塔楼先回应跪下命令，再按第一章是否告知任务读取对话', () => {
  const paths = chapterTrails().filter(({ path }) => path.includes(650) && path.includes(664))
  for (const task of [true, false]) {
    for (const blade of [858, 899]) {
      for (const response of [652, 908]) {
        const matched = paths.filter(
          ({ path, initial }) =>
            initial.basementSharedTask === task && path.includes(blade) && path.includes(response),
        )
        assert.ok(matched.length, [task, blade, response].join('/'))
        for (const { path } of matched) {
          assert.deepEqual(path.slice(path.indexOf(650), path.indexOf(664) + 2), [
            650,
            blade,
            651,
            response,
            664,
            task ? 665 : 900,
          ])
        }
      }
    }
  }
})

test('剃刀空手下楼后逆反会扔掉刀，第四章两种结局遵循持刀状态', () => {
  const path = mapRoute('razor', '', 150)
  assert.ok(path.nodes.includes(148))
  const options = at('razor', '', 150)
  assert.deepEqual(
    options.map((row) => row.exit.destination),
    [152],
  )
  assert.deepEqual(
    at('razor', '', 156).map((row) => row.exit.destination),
    [157],
  )
})

test('持刀与空手在汇合后仍会影响幽灵、野兽和对手的下一项操作', () => {
  const { rows } = auditForks()
  for (const [point, armed, unarmed] of [
    [462, 828, 464],
    [261, 300, 1012],
    [861, 871, 864],
  ]) {
    const { contexts } = rows.find((row) => row.point === point)
    for (const blade of [true, false]) {
      const matching = contexts.filter((state) => state.conditions.blade === blade)
      assert.ok(matching.length, point + ' / ' + blade)
      for (const { options } of matching) {
        assert.equal(options.includes(armed), blade, '持刀 / ' + point)
        assert.equal(options.includes(unarmed), !blade, '空手 / ' + point)
      }
    }
  }
})

test('女巫与野兽的分歧会显示对应的同行声音，并遵守下一章的剧透范围', () => {
  for (const [key, fork, picks] of [
    [
      'witch',
      391,
      [
        [405, '坠入情网的声音'],
        [407, '受骗者的声音'],
      ],
    ],
    ['beast', 246, [[247, '怀疑的声音']]],
  ]) {
    const route = mapRoute(key, '', fork)
    const exits = routeExits(route, route.nodes.lastIndexOf(fork), full)
    for (const [point, expected] of picks) {
      const exit = exits.find((item) => item.option === point)
      assert.ok(exit, String(point))
      assert.equal(forkChoices([exit], full).choices[0].voice?.[0], expected)
      assert.ok(visible(point, 2))
      assert.equal(forkChoices([exit], 2).choices[0].voice, undefined)
    }
  }
})

test('野兽找到心脏后可走向荒野，对手延迟交战时按动作通往愤怒或针眼', () => {
  const beast = at('beast', '', 301)
  const blade = beast.find(({ exit }) => exit.destination === 298)
  assert.equal(blade?.title[0], '杀死自己')
  assert.ok(mapLinksFrom(blade.exit.destination).some((link) => link.destination === 299))
  const delayed = at('adversary', '', 576)
  assert.equal(delayed.find(({ exit }) => exit.destination === 371)?.title[0], '逃跑')
  const lethal = delayed.filter(({ exit }) => [371, 377].includes(exit.destination))
  assert.deepEqual(
    lethal.map((choice) => choice.leadsTo?.[0]),
    ['愤怒', '针眼'],
  )
  assert.ok(
    forkChoices(
      lethal.map((choice) => choice.exit),
      2,
    ).choices.every((choice) => !choice.leadsTo),
  )
  assert.deepEqual(
    delayed.filter(({ exit }) => exit.destination === 377).map(({ exit }) => exit.option),
    [630],
  )
  const flee = at('adversary', '', 571)
  assert.ok(flee.every(({ exit }) => ![570, 575].includes(exit.option)))
  assert.deepEqual(
    flee
      .filter(({ exit }) =>
        [positionIndex('adversary-upstairs-take'), positionIndex('adversary-upstairs-leave')].includes(
          exit.option,
        ),
      )
      .map(({ exit }) => exit.destination),
    [377, 371],
  )
})

test('箭头上的行动文字与结果地点分别呈现', () => {
  for (const [source, option, destination] of [
    [317, 808, 50],
    [317, 945, 228],
    [177, 946, 465],
    [58, 957, 48],
    [109, 110, 111],
  ]) {
    assert.ok(
      mapLinksFrom(source).some((link) => link.option === option && link.destination === destination),
      String(option),
    )
  }
})

test('第一章救她之后反悔与当场动手进入不同的后续菜单', () => {
  const opening = at('zch1', '', 73)
  assert.equal(opening.find(({ exit }) => exit.option === 906)?.exit.destination, 317)
  const rescue = at('zch1', '', 77)
  const change = rescue.find(({ exit }) => exit.option === 316)
  assert.equal(change?.exit.destination, 220)
  assert.equal(change.leadsTo[0], '女巫')
  const report = auditForks()
  const links = report.rows.find((row) => row.point === 73).options
  assert.equal(links.find((item) => item.point === 906).nextFork, 317)
  assert.deepEqual(links.find((item) => item.point === 906).nextOptions, [318, 808, 945])
  const cage = report.rows.find((row) => row.point === 729)
  assert.deepEqual(cage.options.find((item) => item.point === 742).nextOptions, [741])
})

test('成神沿用塔楼下楼时的持刀状态，并按是否挑战她显示下一组选择', () => {
  const choices = (goal, point) => at('apotheosis', 'tower', point, goal).map(({ exit }) => exit.option)
  assert.deepEqual(choices('apotheosis_9', 781), [788, 792])
  assert.deepEqual(choices('apotheosis_7', 781), [783, 792])
  assert.deepEqual(choices('apotheosis_7', 710), [794, 793])
  assert.deepEqual(choices('apotheosis_14', 710), [711, 794])
  assert.deepEqual(choices('apotheosis_7', 707), [781])
})

test('囚徒试图空手下楼并争辩后，怀疑强制拿刀并直接进入地下室', () => {
  const route = mapRoute('prisoner', '', 345)
  assert.deepEqual(
    routeExits(route, route.nodes.length - 1, full).map((exit) => exit.destination),
    [326],
  )
  const path = walkMapRoute(mapRoute('prisoner', '', 326), [...route.nodes, 888, 326].map(stablePosition))
  assert.deepEqual(path.nodes.slice(-4), [325, 345, 888, 326])
})

function follow(route, option) {
  const index = route.nodes.length - 1
  const exit = routeExits(route, index, full).find((choice) => choice.option === option)
  assert.ok(exit, `${route.nodes.at(-1)} → ${option}`)
  return walkMapRoute(
    mapRoute(route.key, route.origin, exit.destination),
    branchTrail(route, index, exit).nodes.map(stablePosition),
  )
}

test('回去拿刀时可先向楼下喊话，关门后检查手臂只走对应的出口', () => {
  const call = positionIndex('call-downstairs')
  const ambush = positionIndex('arm-after-calling')
  const options = (route) => routeExits(route, route.nodes.length - 1, full).map((exit) => exit.option)
  const start = follow(mapRoute('zch1', '', 71), 214)
  assert.ok(options(start).includes(call))
  const after = follow(start, call)
  assert.ok(!options(after).includes(call))
  for (const [source, check, blocked, stop] of [
    [start, 922, ambush, 921],
    [after, ambush, 922, 228],
  ]) {
    const arm = follow(follow(source, 926), 216)
    assert.ok(options(arm).includes(check))
    assert.ok(!options(arm).includes(blocked))
    assert.equal(follow(arm, check).nodes.at(-1), stop)
    assert.equal(follow(arm, 948).visits.at(-1).conditions.basement1EmptyKnifeHesitate, true)
  }
})

test('少女在地下室第三次简化后留下，两种走法都带怀疑的声音，上楼坚持留下带投机者的声音', () => {
  const wishes = mapRoute('damsel', '', 95)
  const upstairs = follow(mapRoute('damsel', '', 88), 944)
  const direct = follow(wishes, 100)
  const detailed = follow(follow(follow(wishes, 96), 868), 812)
  for (const route of [direct, detailed]) {
    assert.equal(route.nodes.at(-1), upstairs.nodes.at(-1))
    assert.equal(route.visits.at(-1).conditions.damselQuestions, 3)
    assert.equal(route.visits.at(-1).conditions.happyVoice, 'skeptic')
  }
  assert.equal(upstairs.visits.at(-1).conditions.happyVoice, 'opportunist')
})

test('连续预览经过汇合点仍保留所选走法，旁白锁门后再回到交谈不会重复锁门', () => {
  const chosen = follow(mapRoute('razor', '', 135), 143)
  assert.equal(chosen.visits.at(-1).conditions.razorVoice, 'paranoid')
  assert.equal(follow(chosen, 144).visits.at(-1).conditions.razorVoice, 'paranoid')
  const initial = mapRoute('prisoner', '', 330)
  const back = follow(follow(initial, 459), 330)
  assert.ok(routeExits(initial, initial.nodes.length - 1, full).some((e) => e.option === 459))
  assert.ok(!routeExits(back, back.nodes.length - 1, full).some((e) => e.option === 459))
  assert.deepEqual(back.nodes.slice(-4), [330, 459, 458, 330])
})
