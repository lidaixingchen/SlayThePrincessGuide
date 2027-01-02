import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  achievements,
  chapter,
  chapterKey,
  entryExample,
  memories,
  variants,
} from '../src/domain/catalog.ts'
import {
  alternativeActions,
  mapEvents,
  eventPoint,
  eventsFor,
  eventStatus,
  eventTarget,
  replayPoint,
  relatedEventItems,
} from '../src/domain/map-events.ts'
import { mapRoute, originAt, vertices } from '../src/domain/navigation.ts'
import { stablePosition, positionArrow, positionIndex } from '../src/domain/map-positions.ts'
import scenarios from './route-scenarios.json' with { type: 'json' }
import { indexChoices } from '../src/domain/choices.ts'
import { validateDrawing } from './map-positions.mjs'
import { writeForkReport } from './map-forks.mjs'
import { walkMenu } from '../src/domain/walk-menu.ts'
import choiceData from '../src/data/choices.json' with { type: 'json' }
import conditional from '../src/data/conditional-menus.json' with { type: 'json' }
import {
  mapPositionDestination,
  readShare,
  shareURL,
  sharedRoute,
  sharedSteps,
} from '../src/domain/sharing.ts'
import { walkSource } from '../src/domain/walk-progress.ts'
import catalog from '../src/data/map-events-catalog.json' with { type: 'json' }
import evidence from '../src/data/map-events-evidence.json' with { type: 'json' }

const folder = join('artifacts', '路线图验收', '事件')
const drawing = validateDrawing(JSON.parse(await readFile('public/guide.excalidraw', 'utf8')))
const tally = (rows) =>
  Object.fromEntries(
    Object.entries(Object.groupBy(rows, (item) => item)).map(([name, items]) => [name, items.length]),
  )
const routes = []
const choiceFor = indexChoices(choiceData)
function menus(key, origin, track, action) {
  const context = { key, origin, track }
  const reader = sharedRoute({ ...track, origin })
  assert.equal(reader?.key, key, track.id)
  assert.equal(reader.origin, origin, track.id)
  return sharedSteps({ ...reader, action }).flatMap((step, index) => {
    const source = walkSource(context, index)
    const offer = choiceFor(step, source.key, source.origin)
    if (!offer) return []
    if (conditional.gameNight.goals.includes(track.id) && step.id === 'goal-' + track.id) {
      return [{ step: step.id, kind: 'sequence', optional: [], options: offer.pickIds }]
    }
    const plan = walkMenu(offer, context)
    return plan.groups.flatMap((group) => {
      const options = group.options.filter((item) => !item.id.startsWith('event:'))
      if (!options.length) return []
      for (const { id } of options) assert.ok(choiceData.options[id], step.id + ' / ' + id)
      return [
        {
          step: step.id,
          kind: group.kind,
          blade: group.blade,
          alternative: group.alternative,
          optional: options.filter((item) => item.optional).map((item) => item.id),
          options: options.map((item) => item.id),
        },
      ]
    })
  })
}
const { counter } = scenarios
function actionPath(id, key, origin, site) {
  const point = eventPoint(site)
  const path = mapRoute(key, origin, point, id, { action: site.action.id })
  assert.equal(path.status, 'complete', site.id + '/' + origin)
  assert.equal(path.nodes.at(-1), point, site.id)
  assert.equal(path.action, site.id)
  return {
    site: site.id,
    checkpoint: site.action,
    entry: entryExample(key, origin, site.action),
    menus: menus(key, origin, { kind: 'memory', id }, site.action.id),
    point: stablePosition(point),
    operations: path.nodes.map(stablePosition),
    triggers: site.items.find((i) => i.id === id).sources.map((src) => src.script + ':' + src.line),
    actionBinding: false,
  }
}
const targets = [...memories.values(), ...achievements.values()]
for (const item of targets) {
  const key = item.target ?? item.key
  for (const { origin } of variants[key]) {
    if (item.origin && origin !== item.origin) continue
    const id = item.id
    const label = [key, origin, id].join('/')
    const event = eventTarget(id, origin)
    assert.ok(event, label)
    const route = mapRoute(key, origin, undefined, id)
    assert.equal(route.origin, origin, label)
    if (route.status !== 'collection') assert.equal(route.target, eventPoint(event), label)
    if (route.status === 'complete') {
      assert.ok(event.verified, label)
      assert.equal(route.nodes.at(-1), route.target, label)
      const path = route.visits.at(-1).conditions
      const query = { path, bladeHeld: path.blade }
      if (path.thornVoice) query.smitten = path.thornVoice === 'smitten'
      if (path.denVoice)
        query.facts = { denStubborn: path.denVoice === 'stubborn', denSkeptic: path.denVoice === 'skeptic' }
      assert.notEqual(eventStatus(event, query), 'conflict', label)
    }
    if (route.status === 'partial') assert.equal(route.issue, 'unknown', label)
    const alternateActions = alternativeActions(event).map((point) => {
      const name = stablePosition(point)
      const conditions = name === counter.granted ? { [counter.condition]: true } : {}
      const path = mapRoute(key, origin, point, id, { conditions })
      assert.equal(path.status, 'complete', label + '/' + name)
      assert.equal(path.nodes.at(-1), point, label + '/' + name)
      return { point: name, operations: path.nodes.map(stablePosition) }
    })
    routes.push({
      alternateActions,
      checkpoint: event.action,
      entry: event.action ? entryExample(key, origin, event.action) : undefined,
      aliases: event.action?.steps.filter(
        (group) =>
          group.length > 1 &&
          new Set(group.map((ref) => JSON.stringify(choiceData.options[ref].label))).size === 1,
      ),
      variants: eventsFor(id, { origin })
        .filter((site) => site.action && site.id !== event.id)
        .map((site) => actionPath(id, key, origin, site)),
      id,
      key,
      origin,
      site: event.id,
      verified: event.verified,
      kind: event.kind,
      status: route.status,
      issue: route.issue,
      triggers: event.items.find((i) => i.id === id).sources.map((src) => src.script + ':' + src.line),
      menus:
        event.kind === 'global'
          ? []
          : menus(key, origin, { kind: memories.has(id) ? 'memory' : 'achievement', id }),
      point: stablePosition(eventPoint(event)),
      operations: route.nodes.map(stablePosition),
      actionBinding:
        !event.action &&
        event.kind === 'action' &&
        event.verified &&
        Boolean(event.edge || event.edges?.length || positionArrow(eventPoint(event))),
      steps: route.steps.map(({ id, point }) => [id, stablePosition(point)]),
    })
  }
}

const pairs = []
for (const [memory, options] of Object.entries(catalog.candidates)) {
  const links = relatedEventItems(memory)
  for (const [achievement, source, block] of options) {
    const link = links.find((entry) => entry.item.id === achievement)
    const inverse = relatedEventItems(achievement).find((entry) => entry.item.id === memory)
    assert.ok(link && inverse, memory + ' / ' + achievement)
    assert.equal(link.relation, inverse.relation, memory + ' / ' + achievement)
    pairs.push({
      memory,
      achievement,
      source,
      block,
      relation: link.relation,
      simultaneous: link.simultaneous,
    })
  }
}
const positionLinks = []
for (const point of vertices.keys()) {
  const destination = mapPositionDestination(point, originAt(point), 'zh')
  assert.equal(destination?.point, point, stablePosition(point))
  const { hash } = new URL(shareURL(destination))
  assert.deepEqual(readShare(hash), destination)
  positionLinks.push(hash)
}
await writeForkReport(positionLinks)
const mirrorCounts = [...Array.from({ length: scenarios.cruelReplies + 1 }, (_, n) => n), null]
const mirrorOutcomes = mirrorCounts.map((count) => ({
  count,
  outcomes: Object.fromEntries(
    ['ACH_END_SLAY', 'ACH_END_SLAY_ALT'].map((id) => [
      id,
      eventStatus(eventTarget(id), { cruelReplies: count ?? undefined }),
    ]),
  ),
}))
const counterOutcomes = [true, false, null].map((seen) => ({
  seen,
  outcomes: Object.fromEntries(
    [counter.granted, counter.captured].map((name) => {
      const point = positionIndex(name)
      assert.notEqual(point, undefined, name)
      const conditions = { [counter.condition]: seen ?? undefined }
      const path = mapRoute(counter.key, '', point, '', { conditions })
      return [name, path.issue ?? path.status]
    }),
  ),
}))
function actionTable(routes) {
  const entries = routes.filter((route) => route.checkpoint)
  const targets = new Set(entries.map((r) => r.id))
  const replays = new Set(entries.filter((r) => r.kind === 'replay').map((r) => r.id))
  const output = [
    '# 路线图操作定位',
    '',
    `共 ${targets.size} 格记忆，${targets.size - replays.size} 格在场景内解锁，${replays.size} 格在终局回放时解锁。相同格位可有多种入口或走法。点击走法名称打开[本地网页版](../../../web-dist/index.html)，在详情中展开双语游戏选项。切换语言可查看另一种原文。`,
    '',
    '从画廊选择走法，或在地图选中节点后按格位选择操作。单独浏览时可取消路线选择，追踪目标后可结束追踪。两种操作都保留已记的收集进度。',
    '',
    '回放记忆先定位到本章交付，再定位到终局。交付五个容器后，回放按交付倒序出场。若首位交付陌生人，终局会跳过她的回放。脚本依据只用于说明触发条件，实际记录由玩家确认。',
    '',
    '[脚本对照](脚本对照.md) · [入口与菜单](事件核对.json) · [交付顺位及授予记录](脚本对照.json)',
  ]
  const byChapter = Map.groupBy(entries, (row) => row.key)
  const extra = routes.filter((row) => !row.checkpoint && row.variants.length)
  if (extra.length) byChapter.set('', extra)
  for (const [key, rows] of byChapter) {
    output.push(
      '',
      '## ' + (key ? chapter(key).title[0] : '其他格位的补充走法'),
      '',
      '| 记忆 | 入口 | 地图定位 | 触发条件 | 脚本依据 |',
      '| --- | --- | --- | --- | --- |',
    )
    for (const row of rows) {
      const { id, origin } = row
      const item = memories.get(id)
      const source = chapter(origin || row.key).title[0]
      for (const path of [row, ...row.variants]) {
        if (!path.checkpoint) continue
        const { id: action, title, detail } = path.checkpoint
        const site = eventTarget(id, origin, undefined, action)
        const position = (name, point) => {
          const link = { kind: 'memory', id, origin, action, point, lang: 'zh', page: 'map' }
          const { hash } = new URL(shareURL(link))
          assert.deepEqual(readShare(hash), link)
          return `[${name}](../../../web-dist/index.html${hash})`
        }
        const primary = position(title[0], eventPoint(site))
        const replay = replayPoint(site, 4)
        const location = replay === undefined ? primary : primary + ' · ' + position('终局回放', replay)
        const refs = path.triggers.map((ref) => '`' + ref.replace(':', '.rpy:') + '`').join('、')
        const cell = chapter(chapterKey(id)).title[0] + ' ' + item.pos
        output.push(`| ${cell} | ${source} | ${location} | ${detail[0]} | ${refs} |`)
      }
    }
  }
  return output.join('\n') + '\n'
}

const summary = {
  对齐点位: drawing.alignedPositions,
  对齐笔画: drawing.alignedStrokes,
  路线箭头: drawing.routeArrows,
  说明箭头: drawing.noteArrows,
  图稿遮线: drawing.masks,
  图外连接: drawing.connectors,
  绑定端点: drawing.boundEnds,
  自由端点: drawing.openEnds,
  目标: targets.length,
  入口组合: routes.length,
  位置链接: vertices.length,
  脚本引用: Object.values(evidence.sources).flat().length,
  事件: mapEvents.length,
  已核实事件: mapEvents.filter((e) => e.verified).length,
  已核实目标: targets.filter((item) => eventTarget(item.id)?.verified).length,
  场景操作: Object.keys(catalog.actionPoints).length,
  操作走法: routes.reduce((sum, row) => sum + Number(!!row.checkpoint) + row.variants.length, 0),
  路线状态: tally(routes.map((r) => r.status)),
  候选来源: tally(pairs.map((p) => p.source)),
  关联分类: tally(pairs.map((p) => p.relation)),
  线索: targets.filter((item) => !eventTarget(item.id)?.verified).map((item) => item.id),
}
await mkdir(folder, { recursive: true })
await writeFile(
  join(folder, '事件核对.json'),
  JSON.stringify({ summary, routes, pairs, mirrorOutcomes, counterOutcomes }, null, 2) + '\n',
)
await writeFile(join(folder, '操作定位.md'), actionTable(routes))
console.log(summary)
assert.deepEqual(summary.线索, [], '每项目标都需要具体位置或清单')
