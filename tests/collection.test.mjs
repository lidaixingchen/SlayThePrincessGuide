import assert from 'node:assert/strict'
import test from 'node:test'
import { awards, memories, blankProgress } from '../src/domain/catalog.ts'
import { blankRun, record } from '../src/domain/planner.ts'
import { planCollection } from '../src/domain/collection.ts'
test('按入口整理记忆和成就，每个遗漏目标只出现一次', () => {
  const groups = planCollection(blankProgress(), blankRun())
  const all = groups.flatMap((g) => g.items.map((i) => i.id))
  assert.equal(all.length, memories.size + awards.length)
  assert.equal(new Set(all).size, all.length)
  assert.ok(groups.some((g) => g.key === 'stranger' && g.items.some((i) => i.id === 'zch1_14')))
  assert.ok(
    groups.some(
      (g) => g.key === 'thorn' && g.origin === 'witch' && g.items.some((i) => i.id === 'ACH_THORN_KISS'),
    ),
  )
  assert.deepEqual(
    planCollection(
      { images: [...memories.keys()], badges: awards.map((a) => a.id), vessels: [] },
      blankRun(),
    ),
    [],
  )
})
test('进度过滤及共享入口判断可以区分本轮、后续和终局目标', () => {
  const run = record(blankRun(), 'fury-slay_tower')
  const groups = planCollection({ images: ['zch1_1'], badges: ['ACH_THORN_KISS'], vessels: [] }, run)
  assert.ok(!groups.some((g) => g.items.some((i) => ['zch1_1', 'ACH_THORN_KISS'].includes(i.id))))
  assert.ok(groups.some((g) => g.key === 'fury' && g.origin === 'adversary' && g.stage === 'later'))
  assert.ok(groups.some((g) => g.key === 'needle' && g.stage === 'thisRun'))
  assert.ok(groups.some((g) => g.key === 'zfinale' && g.stage === 'atFinale'))
  const replay = groups.find((g) => g.items.some((i) => i.id === 'stranger_12'))
  assert.equal(replay.stage, 'atFinale')
})
