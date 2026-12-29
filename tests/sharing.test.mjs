import test from 'node:test'
import assert from 'node:assert/strict'
import { shareURL, readShare, unlockTier } from '../src/domain/sharing.ts'
import { chapters, variants, memories, awards, detailSteps } from '../src/domain/catalog.ts'
import { fromGroup } from '../src/domain/navigation.ts'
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
  assert.equal(readShare('#route=grey&point=1000000'), null)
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
  assert.equal(readShare(`#memory=thorn_3&via=witch&view=map&point=${invalid.point}`), null)
  assert.equal(readShare(`#route=grey&via=prisoner&view=map&point=${fromGroup('grey', 'damsel')}`), null)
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
