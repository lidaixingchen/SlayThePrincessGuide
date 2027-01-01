import test from 'node:test'
import assert from 'node:assert/strict'
import {
  mapPositionDestination,
  readShare,
  routeStepPoint,
  shareURL,
  sharedRoute,
  sharedSteps,
  unlockTier,
} from '../src/domain/sharing.ts'
import { chapters, variants, memories, awards, detailSteps, atTier } from '../src/domain/catalog.ts'
import { caption, focusAt, fromGroup, originAt, vertices, visible } from '../src/domain/navigation.ts'
import { stablePosition } from '../src/domain/map-positions.ts'
import site from '../src/data/site.json' with { type: 'json' }

test('第一章转身的原文可以独立分享，其他章节仍核对步骤归属', () => {
  const link = {
    kind: 'route',
    id: 'zch1',
    origin: '',
    lang: 'zh',
    page: 'guide',
    stepId: 'zch1-turn-away',
  }
  assert.equal(unlockTier(link), 1)
  assert.deepEqual(readShare(new URL(shareURL(link, 1)).hash), link)
  assert.equal(shareURL({ ...link, id: 'tower' }), '')
  assert.equal(shareURL({ ...link, kind: 'memory', id: 'zch1_1' }), '')
})

test('路线、画廊与成就分享指向同一目标，只保留语言、入口与位置', () => {
  const all = []
  for (const [id] of chapters)
    for (const v of variants[id]) {
      all.push({ kind: 'route', id, origin: v.origin, lang: 'en', page: 'guide' })
      all.push({
        kind: 'route',
        id,
        origin: v.origin,
        lang: 'zh',
        page: 'map',
        point: fromGroup(id, v.origin),
      })
    }
  for (const [id, cell] of memories)
    all.push({ kind: 'memory', id, origin: cell.origin, lang: 'zh', page: 'preview' })
  for (const a of awards)
    all.push({ kind: 'achievement', id: a.id, origin: a.origin, lang: 'en', page: 'preview' })
  for (const input of all) {
    const url = new URL(
      shareURL({
        ...input,
        run: 'draft',
        query: 'private',
        progress: 'personal',
        filename: 'my-slot.save',
      }),
    )
    assert.ok(url.href.startsWith(site.homepage))
    assert.doesNotMatch(url.href, /draft|private|personal|\.save/)
    assert.deepEqual(readShare(url.hash), input, JSON.stringify(input))
  }
})
test('分享保护接收者剧透范围，识别两个灰公主入口和非法链接', () => {
  assert.equal(unlockTier(readShare('#memory=thorn_15&lang=zh')), 3)
  assert.equal(unlockTier(readShare('#achievement=ACH_GOOD2&lang=en')), 4)
  assert.equal(readShare('#route=grey&via=prisoner&lang=en').origin, 'prisoner')
  assert.equal(readShare('#route=grey&via=damsel&lang=en').origin, 'damsel')
  assert.equal(readShare('#memory=does_not_exist'), null)
  assert.equal(readShare('#route=thorn&via=tower'), null)
  assert.equal(readShare('#route=__proto__'), null)
  assert.equal(readShare('#memory=thorn_3&achievement=ACH_GOOD'), null)
})

test('带目标的地图分享准确定位跨章节前置，拒绝无关节点和错误入口', () => {
  const point = fromGroup('witch')
  const destination = { kind: 'memory', id: 'thorn_3', origin: 'witch', lang: 'zh', page: 'map', point }
  assert.deepEqual(readShare(new URL(shareURL(destination)).hash), destination)
  assert.equal(unlockTier(destination), 3)
  assert.equal(shareURL(destination, 2), '')
  const invalid = { ...destination, point: fromGroup('tower') }
  assert.equal(shareURL(invalid), '')
  const badPoint = new URL(shareURL(destination))
  const badParams = new URLSearchParams(badPoint.hash.slice(1))
  badParams.set('point', stablePosition(invalid.point))
  assert.equal(readShare(badParams.toString()), null)
})

test('地图的全部图元使用稳定标识，按点位的实际归属和范围往返', () => {
  const levels = [1, 2, 3, 4]
  const covered = new Set()
  for (const [point, vertex] of vertices.entries()) {
    const { key: id } = vertex
    for (const origin of new Set(variants[id].map((entry) => originAt(point, entry.origin)))) {
      const destination = mapPositionDestination(point, origin, 'zh')
      assert.deepEqual(destination, { kind: 'route', id, origin, lang: 'zh', page: 'map', point })
      const tier = levels.find((level) => atTier(id, level) && visible(point, level))
      assert.equal(unlockTier(destination), tier, vertex.id)
      const href = shareURL(destination, tier)
      assert.ok(href, `${id}/${origin}/${vertex.id}`)
      const url = new URL(href)
      const query = new URLSearchParams(url.hash.slice(1))
      assert.equal(query.get('point'), stablePosition(point))
      assert.ok(query.has('v'))
      assert.deepEqual(readShare(url.hash), destination)
      for (const hidden of levels.filter((level) => level < tier))
        assert.equal(shareURL(destination, hidden), '')
      covered.add(point)
    }
  }
  assert.equal(covered.size, vertices.length)
})

test('地图位置拒绝裸数字、未知图元、错章和灰公主的错误入口', () => {
  const point = fromGroup('grey', 'damsel')
  const destination = { kind: 'route', id: 'grey', origin: 'damsel', lang: 'zh', page: 'map', point }
  const url = new URL(shareURL(destination))
  const params = new URLSearchParams(url.hash.slice(1))
  params.set('via', 'prisoner')
  assert.equal(readShare(params.toString()), null)
  params.set('route', 'tower')
  params.delete('via')
  assert.equal(readShare(params.toString()), null)
  params.set('route', 'grey')
  params.set('via', 'damsel')
  params.set('point', 'unknown-element')
  assert.equal(readShare(params.toString()), null)
  params.set('point', String(point))
  assert.equal(readShare(params.toString()), null)
  params.set('point', stablePosition(point))
  params.delete('v')
  assert.equal(readShare(params.toString()), null)
})

test('同名节点共享各自图元，独立说明保留全文对应的位置', () => {
  const sameName = vertices.flatMap((vertex, point) =>
    vertex.key === 'grey' && caption(vertex.n, 'zh') === '离开' ? [point] : [],
  )
  assert.equal(sameName.length, 2)
  const where = sameName.map((point) => ({
    kind: 'route',
    id: 'grey',
    origin: originAt(point),
    lang: 'zh',
    page: 'map',
    point,
  }))
  const urls = where.map((destination) => new URL(shareURL(destination)))
  assert.notEqual(urls[0].hash, urls[1].hash)
  assert.deepEqual(
    urls.map((url) => readShare(url.hash)),
    where,
  )

  const point = vertices.findIndex((vertex) => caption(vertex.n, 'zh').includes('路线锁定机制'))
  const destination = { kind: 'route', id: 'ztlq', origin: '', lang: 'zh', page: 'map', point }
  assert.deepEqual(readShare(new URL(shareURL(destination)).hash), destination)
})

test('普通攻略步骤全部可分享，前置步骤只属于可达路线', () => {
  for (const [id] of chapters) {
    for (const { origin } of variants[id]) {
      for (const step of detailSteps(id, origin)) {
        assert.ok(step.id, `${id}/${origin} 地图标记 ${step.anchor}`)
        const destination = { kind: 'route', id, origin, page: 'guide', lang: 'en', stepId: step.id }
        assert.deepEqual(readShare(new URL(shareURL(destination)).hash), destination)
      }
    }
  }
  const { id: stepId } = detailSteps('thorn', 'witch')[0]
  const link = readShare(`#route=thorn&via=witch&step=${stepId}`)
  assert.equal(link.stepId, stepId)
  assert.equal(unlockTier(link), 3)
  assert.equal(readShare(`#route=tower&step=${stepId}`), null)
})

test('本章、进入方法及步内菜单只分享公开位置，按场景核对查看范围', () => {
  const link = {
    kind: 'route',
    id: 'den',
    origin: 'beast',
    page: 'guide',
    lang: 'zh',
    section: 'chapter',
    stepId: 'den-cabin-blade',
    menu: 'beast_2:405',
  }
  const url = new URL(shareURL({ ...link, blade: 'armed', history: ['beast_2:345'] }))
  assert.deepEqual(readShare(url.hash), link)
  assert.doesNotMatch(url.href, /armed|history|345/)
  assert.equal(readShare(url.hash.replace('chapter', 'entry')), null)
  assert.equal(readShare(url.hash.replace('chapter', 'elsewhere')), null)
  assert.equal(readShare('#route=den&via=beast&menu=beast_2%3A405'), null)
  assert.equal(shareURL({ ...link, stepId: undefined }), '')
  assert.equal(shareURL({ ...link, page: 'map' }), '')
  const entry = { ...link, stepId: detailSteps('den', 'beast')[0].id, section: 'entry' }
  delete entry.menu
  assert.deepEqual(readShare(new URL(shareURL(entry)).hash), entry)
  assert.equal(shareURL({ ...entry, section: 'chapter' }), '')
})

test('步骤分享保留稳定标识，校验步骤所属路线、目标及页面', () => {
  const destination = {
    kind: 'memory',
    id: 'thorn_3',
    origin: 'witch',
    lang: 'en',
    page: 'guide',
    stepId: 'goal-thorn_3',
  }
  assert.deepEqual(readShare(new URL(shareURL(destination)).hash), destination)
  assert.equal(shareURL({ ...destination, stepId: 'goal-thorn_4' }), '')
  assert.equal(readShare('#memory=thorn_3&step=goal-thorn_4&view=guide'), null)
  assert.equal(readShare('#memory=thorn_3&step=goal-thorn_3&view=map'), null)
  assert.equal(readShare('#route=thorn&step=goal-thorn_3&view=guide'), null)
})

test('目标路线采用该成就的特殊步骤，普通路线和互斥目标不接收此步骤', () => {
  const id = 'ACH_DRAGON_ABANDON'
  const incompatible = 'ACH_DRAGON_FUSE'
  const key = 'dragon'
  const origin = 'spectre'
  const normal = new Set(detailSteps(key, origin).map((step) => step.id))
  const excluded = new Set(detailSteps(key, origin, incompatible).map((step) => step.id))
  const stepId = detailSteps(key, origin, id).find(
    (step) => !normal.has(step.id) && !excluded.has(step.id),
  )?.id
  assert.ok(stepId)
  const destination = { kind: 'achievement', id, origin, lang: 'en', page: 'guide', stepId }
  assert.deepEqual(readShare(new URL(shareURL(destination)).hash), destination)
  assert.equal(readShare(`#route=${key}&via=${origin}&step=${stepId}`), null)
  assert.equal(readShare(`#achievement=${incompatible}&view=guide&step=${stepId}`), null)
})

test('地图步骤使用其实际场景，棘刺之吻落在操作而非关联标注', () => {
  const link = readShare('#achievement=ACH_THORN_KISS&view=guide&lang=zh')
  const route = sharedRoute(link)
  const steps = sharedSteps(route)
  const locate = (step, index) => routeStepPoint(route.key, route.origin, route.targetId, step, index)
  const openingStep = steps.findIndex((step) => step.id === 'witch-gain-trust')
  assert.equal(vertices[locate(steps[openingStep], openingStep)].key, 'zch1')
  const final = steps.at(-1)
  const point = locate(final, steps.lastIndexOf(final))
  assert.equal(caption(vertices[point].n, 'zh'), '亲吻她')
  assert.notEqual(point, focusAt(route.key, route.origin, final.anchor))
})
