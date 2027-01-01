import assert from 'node:assert/strict'
import test from 'node:test'
import { facts, search, visibleFact } from '../src/domain/navigation.ts'
import { readShare, sharedRoute, sharedSteps, shareURL, unlockTier } from '../src/domain/sharing.ts'

test('三个路线要点分组保留出处与中英文标题，分享和搜索指向同一条要点', () => {
  assert.deepEqual(
    Object.values(Object.groupBy(facts, (note) => note.section)).map((group) => group.length),
    [8, 13, 13],
  )
  for (const [index, note] of facts.entries()) {
    const id = String(index)
    assert.ok(note.ref, note.title[0])
    assert.ok(visibleFact(note, 4), note.title[0])
    for (const [languageIndex, lang] of ['zh', 'en'].entries()) {
      const destination = { kind: 'fact', id, origin: '', page: 'preview', lang }
      assert.deepEqual(readShare(new URL(shareURL(destination)).hash), destination)
      assert.equal(sharedRoute(destination).target, note)
      const found = search(note.title[languageIndex], 4).find((hit) => hit.kind === 'fact' && hit.id === id)
      assert.equal(found?.label, note.title)
      assert.equal(found?.anchor, note.anchor)
    }
  }
})

test('路线要点分享索引止于跨章分支，声音全称和简称仍可检索', () => {
  const editionNotes = [34, 35, 36, 37, 38, 39, 40]
  for (const index of editionNotes) assert.equal(readShare(`#fact=${index}&lang=zh`), null)
  for (const query of [
    '梦魇的口令',
    'The Paranoid’s mantra',
    '声音的全名与图中简称',
    'Voices and aliases',
  ]) {
    assert.ok(!search(query, 4).some((hit) => hit.kind === 'fact'), query)
  }
  for (const query of ['坠入情网的声音', '痴情', 'Voice of the Smitten', 'Smitten']) {
    assert.ok(
      search(query, 4).some((hit) => hit.kind === 'voice' && hit.id === 'damsel'),
      query,
    )
  }
})

test('路线要点列表、搜索和分享按正文涉及的章节与终局统一解锁', () => {
  const chapterThree = [21, 22, 23, 24, 25, 26, 27, 28, 30, 31, 32]
  for (const [index, note] of facts.entries()) {
    const id = String(index)
    const expected = chapterThree.includes(index) ? 3 : 4
    for (const [languageIndex, lang] of ['zh', 'en'].entries()) {
      const destination = { kind: 'fact', id, origin: '', page: 'preview', lang }
      const title = note.title[languageIndex]
      assert.equal(unlockTier(destination), expected, title)
      for (const level of [1, 2, 3, 4]) {
        const readable = level >= expected
        assert.equal(visibleFact(note, level), readable, title)
        assert.equal(
          search(title, level).some((hit) => hit.kind === 'fact' && hit.id === id),
          readable,
          title,
        )
        assert.equal(Boolean(shareURL(destination, level)), readable, title)
        assert.equal(
          sharedSteps(sharedRoute(destination), level).some((step) => step.id === 'goal-' + id),
          readable,
          title,
        )
      }
    }
  }
})

test('终局条件与红字说明使用玩家可辨认的成就和动作', () => {
  const departure = facts.find((note) => note.anchor === 584)
  const goodEnding = facts.find((note) => note.anchor === 30)
  const flame = facts.find((note) => note.section === 1 && note.key === 'happy')
  assert.match(departure.body[0], /没有结局.*第 2 轮.*历经冲突/)
  assert.match(departure.body[1], /There are no endings.*round two.*Through Conflict/)
  assert.match(goodEnding.body[0], /无路可退.*回到选择处/)
  assert.match(goodEnding.body[1], /Past the Point of No Return.*back to the choice/)
  assert.match(flame.body[0], /火炬熄灭.*守住最后的火焰无法触发/)
  for (const note of facts) {
    assert.doesNotMatch(note.body.join(' '), /\bACH_[A-Z\d_]+\b|\btend\b/)
  }
})
