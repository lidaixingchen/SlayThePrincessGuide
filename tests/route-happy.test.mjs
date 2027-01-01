import assert from 'node:assert/strict'
import test from 'node:test'
import choiceData from '../src/data/choices.json' with { type: 'json' }
import { entrySteps, variant } from '../src/domain/catalog.ts'
import { indexChoices } from '../src/domain/choices.ts'
import { walkMenu } from '../src/domain/walk-menu.ts'

const choiceFor = indexChoices(choiceData)
const damsel = (line) => `damsel_1_encounter:${line}`
const table = (line) => `damsel_1_start:${line}`
const rescue = [table(463), damsel(213)]
const leaveBasement = [damsel(1060), damsel(1233), damsel(1315)]
const stayUpstairs = [damsel(1344), damsel(1389)]
const questionWishes = [damsel(481), damsel(620), damsel(651), damsel(682)]

function expectMenu(step, context, ids) {
  const { key, origin } = context
  const choices = choiceFor(step, key, origin)
  assert.ok(choices, step.id)
  const plan = walkMenu(choices, context)
  assert.deepEqual(
    plan.groups.map((group) => [group.kind, group.options.map((option) => option.label)]),
    [[ids.length === 1 ? 'single' : 'sequence', ids.map((id) => choiceData.options[id].label)]],
    step.id,
  )
  return plan
}

test('通用幸福生活路线从桌边解救少女，再开门、上楼并坚持留下', () => {
  const context = { key: 'happy', origin: 'damsel', track: null }
  const [free, stay] = variant(context.key, context.origin).steps
  expectMenu(free, context, rescue)
  const plan = expectMenu(stay, context, [...leaveBasement, ...stayUpstairs])
  assert.ok(plan.others.some(({ option, key }) => option === damsel(1281) && key === 'grey'))
  assert.match(free.saveBefore[0], /选择解救前存档/u)
  assert.match(stay.saveBefore[0], /解救后.*询问她想做什么.*另存/u)
})

test('怀疑之声从解救后的愿望选项开始，在三次简化后于地下室提议留下', () => {
  const track = { kind: 'memory', id: 'happy_3' }
  const context = { key: 'happy', origin: 'damsel', track }
  const [free, stay] = entrySteps(context.key, context.origin, track.id)
  expectMenu(free, context, [...rescue, questionWishes[0]])
  expectMenu(stay, context, [...questionWishes.slice(1), damsel(556)])
  assert.match(free.saveBefore[0], /选择解救前存档.*解救后.*询问她想做什么.*另存/u)
})

test('投机者的声音使用解救菜单的离开选项，先打开地下室的门再到楼上提议留下', () => {
  const track = { kind: 'memory', id: 'happy_5' }
  const context = { key: 'happy', origin: 'damsel', track }
  const [free, stay] = entrySteps(context.key, context.origin, track.id)
  expectMenu(free, context, [...rescue, leaveBasement[0]])
  expectMenu(stay, context, [...leaveBasement.slice(1), ...stayUpstairs])
  assert.match(free.saveBefore[0], /选择解救前存档.*解救后.*询问她想做什么.*另存/u)
})

test('游戏之夜和对应记忆共用开场、款待与入局菜单，到达各自的确认时点', () => {
  const happy = (line) => `happily_ever_after:${line}`
  for (const [kind, id] of [
    ['memory', 'happy_5'],
    ['achievement', 'ACH_HAPPY_GAMES'],
  ]) {
    const context = { key: 'happy', origin: 'damsel', track: { kind, id } }
    const choice = choiceFor({ id: 'goal-' + id }, context.key, context.origin)
    assert.deepEqual(choice.pickIds, [181, 251, 387, 787, 854, 1225].map(happy))
    const plan = walkMenu(choice, context)
    assert.deepEqual(
      plan.groups.map((group) => [group.kind, group.options.map((option) => option.id)]),
      [
        ['sequence', [181, 251, 387].map(happy)],
        ['choose', [787, 793].map(happy)],
        ['choose', [615, 664].map(happy)],
        ['sequence', [1306, 1280, 736, 553, 793].map(happy)],
        ['choose', [854, 880].map(happy)],
        ['choose', [615, 664, 1038, 1225].map(happy)],
        ['choose', ['verify:happy-opportunist', 'verify:happy-skeptic', 'event:ACH_HAPPY_GAMES']],
        ...(kind === 'memory' ? [['single', ['event:happy_5']]] : []),
      ],
    )
    const torch = plan.groups.flatMap(({ options }) => options).filter(({ id }) => id === happy(615))
    assert.deepEqual(
      torch.map(({ resumeOnly, hospitalityBefore }) => [!!resumeOnly, hospitalityBefore]),
      [
        [true, 'pending'],
        [false, 'decided'],
      ],
    )
  }
})

test('烧焦的灰公主从少女桌边拿刀下楼，杀死少女后才回应坠入情网之声', () => {
  const context = { key: 'grey', origin: 'damsel', track: null }
  const [attack, respond] = variant(context.key, context.origin).steps
  const plan = expectMenu(attack, context, [table(442), table(463), damsel(216)])
  assert.ok(plan.others.some(({ option, key }) => option === damsel(213) && key === 'happy'))
  expectMenu(respond, context, [damsel(336)])
})

test('少女的交付和完全解构目标均从桌边开始，保留各自的最后一次选择', () => {
  const context = { key: 'damsel', origin: '', track: null }
  for (const id of ['damsel_5', 'damsel_6', 'damsel_7', 'ACH_DAMSEL_FREE']) {
    expectMenu({ id: `goal-${id}` }, context, [...rescue, ...leaveBasement, damsel(1515)])
  }
  for (const id of ['damsel_11', 'ACH_DAMSEL_DEREALIZE']) {
    expectMenu({ id: `goal-${id}` }, context, [...rescue, ...questionWishes, damsel(706)])
  }
})
