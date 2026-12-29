import assert from 'node:assert/strict'
import test from 'node:test'
import approaches from '../src/data/approaches.json' with { type: 'json' }
import data from '../src/data/choices.json' with { type: 'json' }
import {
  achievements,
  branches,
  chapter,
  chapters,
  detailSteps,
  memories,
  variant,
  variants,
} from '../src/domain/catalog.ts'
import { facts } from '../src/domain/navigation.ts'
import { indexChoices } from '../src/domain/choices.ts'
import { chapterChoices } from '../tools/sections.mjs'
import { walkSource } from '../src/domain/walk-progress.ts'

const choiceFor = indexChoices(data)
test('剃刀的拿刀选择在第三章上限才揭示两条后果', () => {
  const key = 'razor'
  const branch = choiceFor(routeStep(key, '', chapter(key).anchor), key, '')
  assert.deepEqual(
    branch.others.map((item) => item.tier),
    [3, 3],
  )
})
test('按章载入的推荐选项覆盖本章、前置章节与全部分支记录', () => {
  const byChapter = new Map(
    [...chapters.keys()].map((key) => [key, indexChoices(chapterChoices(data, key))]),
  )
  for (const [key, parts] of Object.entries(variants)) {
    for (const { origin } of parts) {
      for (const [index, step] of detailSteps(key, origin).entries()) {
        const source = walkSource({ key, origin, track: null }, index)
        assert.deepEqual(
          byChapter.get(source.key)(step, source.key, source.origin),
          choiceFor(step, key, origin),
          key + ' ' + index,
        )
      }
    }
  }
  for (const row of data.routes) {
    const step = { id: row.step, anchor: 0, text: ['', ''] }
    assert.deepEqual(
      byChapter.get(row.chapter)(step, row.chapter, row.origin),
      choiceFor(step, row.chapter, row.origin),
    )
  }
})

function goalStep(item) {
  return { id: 'goal-' + item.id, anchor: item.anchor, text: item.goal }
}

function routeStep(key, origin, anchor) {
  return variant(key, origin).steps.find((step) => step.anchor === anchor)
}

function assertPair(pair) {
  assert.equal(pair.length, 2)
  assert.ok(pair.every((value) => value.trim()))
}

test('第一章同一搏斗的结局取决于所选操作', () => {
  const fight = routeStep('beast', '', 182)
  const finish = routeStep('witch', '', 183)
  const beast = choiceFor(fight, 'beast', '')
  const witch = choiceFor(finish, 'witch', '')
  assert.deepEqual(beast.picks.at(-1), data.options['basement_1_empty:1322'].label)
  assert.equal(beast.picks.at(-1)[1], '[Give up.]')
  assert.equal(beast.others[0].label[1], '[Finish the job.]')
  assert.equal(beast.others[0].key, 'witch')
  assert.equal(witch.picks.at(-1)[1], '[Finish the job.]')
  assert.equal(witch.others[0].key, 'beast')
  assert.equal(choiceFor(fight, 'witch', ''), undefined)
})

test('支线的继承步骤和同一地图锚点的原文按来路和步骤区分', () => {
  const [parent] = detailSteps('dragon', 'spectre')
  assert.deepEqual(choiceFor(parent, 'dragon', 'spectre'), choiceFor(parent, 'spectre', ''))
  assert.equal(choiceFor(parent, 'dragon', 'tower'), undefined)

  const primary = routeStep('apotheosis', 'tower', 365)
  const unarmed = detailSteps('apotheosis', 'tower', 'apotheosis_4').find((step) => step.anchor === 365)
  const takingOrders = choiceFor(primary, 'apotheosis', 'tower')
  const resisting = choiceFor(unarmed, 'apotheosis', 'tower')
  assert.ok(takingOrders.picks.some((pair) => pair[1] === '[Pick up the blade.]'))
  assert.ok(resisting.picks.some((pair) => pair[1] === '[Enter the basement.]'))
  assert.ok(!resisting.picks.some((pair) => pair[1] === '[Pick up the blade.]'))
})

test('改写步骤标题、正文和地图位置后仍识别游戏原文', () => {
  const key = 'zch1'
  const [step] = variant(key).steps
  const revised = { ...step, anchor: -1, title: ['新标题', 'New title'], text: ['新正文', 'New text'] }
  const actual = choiceFor(revised, key, '')
  assert.deepEqual(actual, choiceFor(step, key, ''))
  assert.deepEqual(actual.pickIds, ['script:1625'])
  assert.equal(actual.others[0].option, 'script:1628')
  assert.equal(choiceFor({ ...step, id: undefined }, key, ''), undefined)
})

test('交付和成就追踪的最后一步解析出实际选项', () => {
  const goal = memories.get('happy_12')
  const award = achievements.get('ACH_HAPPY_DANCE')
  for (const item of [goal, award]) {
    const step = goalStep(item)
    const result = choiceFor(step, 'happy', 'damsel')
    assert.deepEqual(result.picks, [['[向她伸出你的手。]', '[Offer her your hand.]']])
    assert.equal(result.others[0].label[1], '[Leave.]')
  }
})

test('所有容器结果的追踪目标都有可用选项', () => {
  for (const branch of branches) {
    const item = memories.get(branch.cell)
    const step = goalStep(item)
    const origins = branch.origins.length ? branch.origins : variants[branch.key].map((part) => part.origin)
    for (const origin of origins) assert.ok(choiceFor(step, branch.key, origin), branch.id)
  }
})

test('每条双语选项记录有效且能对应攻略或追踪步骤', () => {
  const knownSteps = new Map()
  function register(key, origin, steps) {
    const context = JSON.stringify([key, origin])
    const entries = knownSteps.get(context) ?? new Set()
    for (const step of steps) entries.add(step.id)
    knownSteps.set(context, entries)
  }
  for (const [key, parts] of Object.entries(variants)) {
    for (const part of parts) register(key, part.origin, part.steps)
  }
  for (const approach of approaches) {
    for (const id of approach.cells) {
      const memory = memories.get(id)
      const key = memory?.target ?? achievements.get(id).key
      for (const part of variants[key]) register(key, part.origin, approach.steps)
    }
  }
  const notes = facts.map((note, index) => ({ ...note, id: String(index), goal: note.body }))
  for (const item of [...memories.values(), ...achievements.values(), ...notes]) {
    const key = item.target ?? item.key
    for (const part of variants[key]) {
      const step = goalStep(item)
      register(key, part.origin, [step])
      if (part.origin) register(part.origin, '', [step])
    }
  }
  const selectors = new Set()
  const visited = new Set()
  const options = new Set()
  for (const row of data.routes) {
    const scope = JSON.stringify([row.chapter, row.origin])
    const step = row.step
    assert.ok(knownSteps.get(scope)?.has(step), row.step)
    const selector = JSON.stringify([scope, step])
    assert.ok(!selectors.has(selector), row.step)
    assert.ok(row.picks.length || row.others.length, row.step)
    selectors.add(selector)
    visited.add(chapter(row.chapter).key)
    for (const id of row.picks) options.add(id)
    for (const { option, result, key } of row.others) {
      options.add(option)
      assertPair(result)
      if (key) assert.ok(chapters.has(key), key)
    }
  }
  assert.deepEqual(visited, new Set(chapters.keys()))
  assert.deepEqual(options, new Set(Object.keys(data.options)))
  for (const option of Object.values(data.options)) {
    assertPair(option.label)
    for (const [path, line] of [option.source, option.translation]) {
      assert.match(path, /^(tl\/chinese_simplified\/)?scripts\/.+\.rpy$/)
      assert.ok(Number.isInteger(line) && line > 0)
    }
  }
})
