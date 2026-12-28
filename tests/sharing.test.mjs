import test from 'node:test'
import assert from 'node:assert/strict'
import { shareURL, readShare, unlockTier } from '../src/domain/sharing.ts'
import { chapters, variants, memories, awards } from '../src/domain/catalog.ts'
import { fromGroup } from '../src/domain/navigation.ts'
import site from '../src/data/site.json' with { type: 'json' }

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
