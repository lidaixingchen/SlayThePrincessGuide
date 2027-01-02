import assert from 'node:assert/strict'
import test from 'node:test'
import choices from '../src/data/choices.json' with { type: 'json' }
import evidence from '../src/data/map-events-evidence.json' with { type: 'json' }
import { indexChoices } from '../src/domain/choices.ts'
import { isStory, variants } from '../src/domain/catalog.ts'
import { chapterDirections, directionFor } from '../src/domain/chapter-directions.ts'
import { confirmWalkAction, createWalkRoute, currentWalkActions } from '../src/domain/walk-actions.ts'
import { previousWalkNote, startWalkAt, walkContextKey, walkSource } from '../src/domain/walk-progress.ts'
import { validateBackupWalk } from '../src/domain/walk-backup.ts'
import { readShare, sharedRoute, sharedSteps, shareURL, unlockTier } from '../src/domain/sharing.ts'
import { chapterChoices } from '../tools/sections.mjs'
import { findChoices, groupChoices, nextChoices } from '../src/domain/direction-choices.ts'

const contextFor = (key, origin, direction) => ({ key, origin, direction, track: null })

test('按当前选项查找合并共同步骤，保留拿刀后与空手下楼的不同去向', () => {
  const list = chapterDirections('adversary', '', 4)
  const lookup = indexChoices(chapterChoices(choices, 'adversary'))
  const find = (location, query = '') => findChoices(list, lookup, location, query)
  const [blade, stairs] = groupChoices(find('cabin'))
  assert.deepEqual(
    blade.paths.map((it) => it.path.id),
    ['needle', 'adversary-fight'],
  )
  assert.equal(stairs.paths[0].path.id, 'fury')
  const [downstairs] = groupChoices(nextChoices(blade, lookup))
  assert.deepEqual(downstairs.label, stairs.label)
  const meet = nextChoices(downstairs, lookup)
  assert.deepEqual(
    meet.map((it) => it.index),
    [2, 2],
  )
  assert.ok(meet.every((it) => it.start === 0))
  assert.ok(find('armed').every((it) => it.start === 2))
  assert.deepEqual(
    find('unarmed').map((it) => it.path.id),
    ['fury'],
  )
  assert.deepEqual(
    find('cabin', '其实我是来放你自由的').map((it) => it.index),
    [2],
  )
  assert.deepEqual(
    find('cabin', 'ATTACK HER UNARMED').map((it) => it.index),
    [1],
  )
  assert.deepEqual(
    find('cabin', '站起来').map((it) => it.index),
    [2, 4],
  )
})

test('章节去向可以分享整条走法或中途一步，分享沿用章节的剧透范围', () => {
  const [needle, fury] = chapterDirections('adversary', '', 4)
  const link = {
    kind: 'route',
    id: 'adversary',
    origin: '',
    page: 'guide',
    lang: 'zh',
    direction: needle.id,
  }
  for (const request of [link, { ...link, stepId: needle.steps[2].id, section: 'chapter' }]) {
    const parsed = readShare(new URL(shareURL(request)).hash)
    assert.deepEqual(parsed, request)
    assert.deepEqual(sharedSteps(sharedRoute(parsed)), needle.steps)
    assert.ok(unlockTier(parsed) >= 3)
    assert.equal(shareURL(request, 2), '')
  }
  assert.equal(shareURL({ ...link, stepId: fury.steps[2].id }), '')
  assert.equal(shareURL({ ...link, direction: 'happy' }), '')
  assert.equal(shareURL({ ...link, page: 'map' }), '')
  assert.equal(shareURL({ ...link, kind: 'memory', id: 'adversary_1' }), '')
})

test('对手按去向分为针眼、愤怒和交付，直接给出对应的游戏原文', () => {
  const list = chapterDirections('adversary', '', 4)
  assert.deepEqual(
    list.map((d) => d.next ?? d.outcome?.id),
    ['needle', 'fury', 'adversary-fight'],
  )
  const [needle, fury, delivery] = list
  assert.equal(needle.steps.length, 7)
  assert.equal(needle.steps[0].choice, 'adversary_1_start:458')
  assert.equal(needle.steps[1].choice, fury.steps[0].choice)
  assert.equal(needle.steps[2].choice, 'adversary_1_shared:128')
  assert.equal(fury.steps[1].choice, 'adversary_1_shared:334')
  assert.equal(delivery.steps[0].choice, needle.steps[0].choice)
  assert.deepEqual(needle.steps[0].items, ['adversary_1'])
  assert.deepEqual(needle.downstairs, { index: 2, armed: true })
  assert.deepEqual(fury.downstairs, { index: 1, armed: false })
  for (const path of [
    ...chapterDirections('stranger', '', 4),
    ...chapterDirections('thorn', 'witch', 4),
    ...chapterDirections('grey', 'damsel', 4),
  ])
    assert.equal(path.downstairs, undefined, path.id)
  assert.match(needle.steps[0].text[0], /桌上/)
  assert.match(fury.steps[0].text[0], /留在桌上/)
  assert.deepEqual(fury.steps.at(-1).resultItems, ['ACH_ADV_UNARMED'])
  assert.deepEqual(fury.delivery, [])
  assert.deepEqual(delivery.delivery, ['ACH_ADVERSARY', 'adversary_18', 'adversary_19'])
  assert.notEqual(fury.steps[2].title[0], fury.steps[4].title[0])
  assert.ok(!chapterDirections('adversary', '', 2).some((d) => d.next))
  assert.deepEqual(chapterDirections('adversary', '', 1), [])
})

test('章节攻略按入口展示可达去向，保留每种入口并隔离进度', () => {
  for (const [key, sources] of Object.entries(variants)) {
    if (isStory(key)) continue
    for (const { origin } of sources) {
      const list = chapterDirections(key, origin, 4)
      assert.ok(
        list.some((d) => d.outcome),
        key + origin,
      )
      if (origin)
        assert.ok(
          chapterDirections(origin, '', 4).some((d) => d.next === key),
          key,
        )
      const keys = new Set()
      for (const language of [0, 1]) {
        const tips = list.map((path) => path.hint[language])
        assert.equal(new Set(tips).size, tips.length, key + origin)
      }
      for (const d of list) {
        const context = contextFor(key, origin, d.id)
        assert.equal(directionFor(context, 4)?.id, d.id)
        assert.deepEqual(walkSource(context, 0), { key, origin })
        assert.ok(d.hint.every(Boolean))
        assert.ok(d.steps.length)
        assert.ok(d.steps.every((s) => s.scene === key && choices.options[s.choice]))
        assert.equal(new Set(d.steps.map((s) => s.id)).size, d.steps.length)
        assert.ok(!d.outcome || d.outcome.origins.includes(origin || key))
        if (d.outcome) {
          const block = evidence.together.find((group) =>
            group.some(([id, file]) => id === d.outcome.achievement && file === 'mirror'),
          )
          assert.deepEqual(new Set(d.delivery), new Set(block.map(([id]) => id)), d.id)
          const beforeDelivery = d.steps.flatMap((step) => [...step.items, ...step.resultItems])
          assert.ok(
            d.delivery.every((id) => !beforeDelivery.includes(id)),
            d.id,
          )
        }
        keys.add(walkContextKey(context))
      }
      assert.equal(keys.size, list.length)
      assert.ok(!keys.has(walkContextKey(contextFor(key, origin))))
    }
  }
})

test('去向的完整步骤与中途接续均能确认、撤回和还原', async () => {
  for (const [key, sources] of Object.entries(variants)) {
    const lookup = indexChoices(chapterChoices(choices, key))
    for (const { origin } of sources) {
      for (const { id, steps } of chapterDirections(key, origin, 4)) {
        const context = contextFor(key, origin, id)
        const route = createWalkRoute(context, steps, () => lookup)
        let note = startWalkAt(undefined, steps, 0)
        for (const [i, step] of steps.entries()) {
          const tag = [key, origin, id, i, step.choice].join(' / ')
          const actions = currentWalkActions(route, note)
          assert.deepEqual(
            actions.map((a) => a.option),
            [step.choice],
            tag,
          )
          assert.deepEqual(actions[0].item.label, choices.options[step.choice].label)
          const resume = startWalkAt(undefined, steps, i)
          assert.deepEqual(
            currentWalkActions(route, resume).map((a) => a.option),
            [step.choice],
            tag,
          )
          note = confirmWalkAction(route, note, actions[0])
          assert.equal(previousWalkNote(note).cursor, step.id, tag)
        }
        assert.equal(note.cursor, null, id)
        assert.deepEqual(await validateBackupWalk(walkContextKey(context), note, () => lookup), note)
      }
    }
  }
})
