import assert from 'node:assert/strict'
import test from 'node:test'
import data from '../src/data/choices.json' with { type: 'json' }
import { detailSteps } from '../src/domain/catalog.ts'
import { indexChoices } from '../src/domain/choices.ts'
import { walkMenu } from '../src/domain/walk-menu.ts'
import { walkSource } from '../src/domain/walk-progress.ts'

const key = 'thorn'
const origin = 'witch'
const choiceFor = indexChoices(data)
const codes = (script, ...lines) => lines.map((line) => `${script}:${line}`)
const thorn = (...lines) => codes('witch_2_start', ...lines)
const witch = (...lines) => codes('witch_1_encounter', ...lines)
const goDown = codes('witch_1_start', 474, 527)
const takeBlade = codes('witch_1_start', 459)
const earnTrust = thorn(651, 670, 779)
const labels = (ids) => ids.map((id) => data.options[id].label)

function menuAt(step, context, index) {
  const source = walkSource(context, index)
  const choices = choiceFor(step, source.key, source.origin)
  assert.ok(choices, step.id)
  return walkMenu(choices, context)
}

function goalMenu(id) {
  const track = { kind: id.startsWith('ACH_') ? 'achievement' : 'memory', id }
  const steps = detailSteps(key, origin, id)
  return menuAt({ id: `goal-${id}` }, { key, origin, track }, steps.length)
}

function expectSequences(menu, ...sequences) {
  assert.deepEqual(
    menu.groups.map(({ kind, options }) => [kind, options.map(({ label }) => label)]),
    sequences.map((ids) => ['sequence', labels(ids)]),
  )
}

test('棘刺第 5 步从女巫桌边开始，经过女巫楼梯上的问候再交刀', () => {
  const context = { key, origin, track: null }
  const steps = detailSteps(key, origin)
  const offerIndex = 4
  const answerIndex = offerIndex + 1
  const arrivalIndex = answerIndex + 1
  assert.equal(steps[offerIndex].id, 'thorn-offer-witch-blade')
  expectSequences(menuAt(steps[offerIndex], context, offerIndex), [
    ...takeBlade,
    ...goDown,
    ...witch(319, 342),
  ])
  const answer = menuAt(steps[answerIndex], context, answerIndex)
  assert.deepEqual(
    answer.groups[0].options.map(({ label }) => label),
    labels(witch(444)),
  )
  assert.match(answer.others.find(({ option }) => option === witch(430)[0]).result[1], /Smitten/)
  assert.match(answer.others.find(({ option }) => option === witch(482)[0]).result[1], /Cheated/)
  assert.ok(steps[answerIndex].saveBefore)
  assert.ok(steps[arrivalIndex].saveBefore)
  expectSequences(menuAt(steps[arrivalIndex], context, arrivalIndex), thorn(245, 306, 393, 431, 456, 520))
})

test('刺杀记忆与同困成就先建立信任并取刀', () => {
  for (const id of ['thorn_5', 'thorn_6', 'ACH_THORN_TRAP']) {
    expectSequences(goalMenu(id), [...earnTrust, ...thorn(879)])
  }
})

test('共同离开记忆与成就经过获释后的对话菜单', () => {
  const memories = ['thorn_8', 'thorn_9', 'thorn_10', 'thorn_11', 'thorn_12', 'thorn_13', 'thorn_14']
  for (const id of [...memories, 'ACH_THORN_LEAF']) {
    expectSequences(goalMenu(id), [...earnTrust, ...thorn(876, 1063, 1189, 1245)])
  }
})

test('亲吻记忆与成就先取刀松绑，再按声音条件亲吻', () => {
  for (const id of ['thorn_15', 'thorn_16', 'ACH_THORN_KISS']) {
    const menu = goalMenu(id)
    expectSequences(menu, [...earnTrust, ...thorn(876, 1080)])
    assert.match(menu.groups[0].options.at(-1).when[1], /Smitten/)
    assert.match(menu.help[1], /reload when the Witch asks why/)
  }
})

test('抛下记忆与成就空手转身，在荆棘封路后让她吞下刀', () => {
  for (const id of ['thorn_7', 'ACH_THORN_ABANDON']) {
    expectSequences(goalMenu(id), thorn(870, 1586))
  }
})

test('女巫的荒野入口按两条路径展示各自完整的操作', () => {
  const context = { key: 'wild', origin, track: null }
  const steps = detailSteps(context.key, origin)
  const index = steps.findIndex(({ id }) => id === 'wild-fight-or-abandon-witch')
  assert.ok(index >= 0)
  expectSequences(
    menuAt(steps[index], context, index),
    [...takeBlade, ...goDown, ...witch(625, 1032)],
    [...goDown, ...witch(565, 1981)],
  )
})
