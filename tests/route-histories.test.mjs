import assert from 'node:assert/strict'
import test from 'node:test'
import arrivals from '../tools/route-arrivals.json' with { type: 'json' }
import histories from '../tools/route-histories.json' with { type: 'json' }
import suite from '../tools/route-runs.json' with { type: 'json' }
import { availableActions, chooseAction, continueRoute, nextActionContext } from '../src/domain/map-path.ts'
import { openingContext } from '../src/domain/route-operations.ts'

function run(choices, facts = {}, settle = false, through) {
  let context = openingContext({ ...facts, selfVoicing: true })
  assert.equal(context.facts.traitHero, true)
  const boundaries = []
  const events = []
  for (const [index, ref] of choices.entries()) {
    const action = availableActions(context).find((choice) => choice.option === ref)
    assert.ok(action, context.menu + ' → ' + ref)
    const results = chooseAction(context, action)
    assert.equal(results.length, 1, ref)
    let result = results[0]
    assert.equal(result.preview, false, ref)
    const final = index + 1 === choices.length
    const sinceChoice = new Set()
    for (;;) {
      if (through && index >= through.from) events.push(...result.events)
      if (final && !settle && (!through || result.stop.ref === through.stop))
        return { result, action, context, boundaries, events }
      if (result.stop.kind === 'menu') break
      const label = result.stop.ref
      boundaries.push(label)
      assert.ok(!sinceChoice.has(label), label)
      sinceChoice.add(label)
      if (settle && label === 'start') {
        assert.equal(index + 1, choices.length)
        return { result, action, context, boundaries }
      }
      const next = continueRoute(context, result)
      assert.equal(next.length, 1, label)
      result = next[0]
      assert.equal(result.preview, false, label)
    }
    context = nextActionContext(context, result)
  }
  assert.fail('实际操作未抵达预期停点')
}

function deliveries(plan) {
  return plan.deliveries.flatMap((key, index) => {
    const entry = suite.deliveries[key]
    const reply = index > 0 && index <= plan.cruel ? [suite.cruelReply] : []
    return [...entry.choices, ...reply, ...(entry.meeting ?? suite.meetings[index])]
  })
}

const factNames = {
  blade_held: 'blade',
  mirror_n_cruel_count: 'cruelMirrorReplies',
  felina_round: 'fightRound',
  felina_violence_counter: 'fightViolence',
  felina_fight_effective_resistance: 'fightResistance',
  stranger_felina_blade_thrown: 'cabinBladeThrown',
}

test('五次连续交付后从实际容器顺位、镜前历史和选择复现交锋、终局菜单及全部授予', () => {
  for (const plan of Object.values(suite.runs)) {
    const prefix = deliveries(plan)
    for (const name of plan.outcomes) {
      const expected = suite.outcomes[name]
      const { result, events, boundaries } = run([...prefix, ...expected.choices], {}, false, {
        from: prefix.length,
        stop: expected.stop,
      })
      assert.equal(boundaries.filter((label) => label === 'start').length, plan.deliveries.length - 1)
      assert.equal(result.after.deliveries, plan.deliveries.length)
      assert.equal(result.after.cruelMirrorReplies, plan.cruel)
      for (const [key, value] of Object.entries(expected.facts)) {
        const field = factNames[key] ?? key.replace(/_(\w)/g, (_, ch) => ch.toUpperCase())
        assert.equal(result.after[field], value, name + ' / ' + field)
      }
      assert.deepEqual(events, expected.grants, name)
    }
  }
})

test('镜前提问后才可在交锋间歇引用旁白对死亡的回答', () => {
  const plan = suite.runs['mirror-fates']
  const visits = deliveries(plan)
  const reply = suite.outcomes['fates-reply'].choices
  const intermission = reply.slice(0, -1)
  for (const ask of [false, true]) {
    const prefix = ask ? visits : visits.filter((choice) => choice !== 'mirror:276')
    const { result, context } = run([...prefix, ...intermission], {}, false, {
      from: prefix.length,
      stop: 'felina_fight_0_staging:356',
    })
    const menu = nextActionContext(context, result)
    const action = availableActions(menu).find((entry) => entry.option === reply.at(-1))
    assert.equal(action?.visibility === 'visible', ask)
  }
})

test('首次会面可从拒绝遗忘走到永久等待，存档条件未知时只能预览', () => {
  const prefix = deliveries({ deliveries: ['witch'] })
  const { context } = run(prefix)
  const refuse = 'quiet_1:537'
  const wait = 'quiet_1:573'
  const forever = 'quiet_1:583'
  assert.ok(!availableActions(context).some((item) => item.option === wait))
  const chosen = [...prefix.slice(0, -1), refuse, wait]
  const step = run(chosen)
  const menu = nextActionContext(step.context, step.result)
  const option = availableActions(menu).find((item) => item.option === forever)
  assert.equal(option.visibility, 'visible')
  const results = chooseAction(menu, option)
  assert.ok(results.every((item) => item.preview))
  assert.ok(results.some((item) => item.events.includes('ACH_MOUND_WAIT')))
  assert.ok(results.some((item) => !item.events.includes('ACH_MOUND_WAIT')))
})

test('空返六次只增加空返，继续存在后仍可选消散，结局仅在确认消散后授予', () => {
  for (const count of [0, 1]) {
    const prefix = deliveries({ deliveries: suite.runs.ordinary.deliveries.slice(0, count) })
    const choices = suite.leaves.flatMap((entry, i) => [
      ...entry.choices,
      ...(i === 0 && count === 0 ? suite.firstFlee : []),
    ])
    const route = [...prefix, ...choices, ...suite.lastFlee]
    const before = run(route.slice(0, -1)).result
    assert.equal(before.after.emptyReturns, suite.leaves.length)
    assert.equal(before.after.deliveries, count)
    assert.equal(before.after.finalEnding, '')
    assert.ok(!before.events.includes('ACH_END_VOID'))
    const { result, boundaries } = run(route)
    assert.equal(boundaries.filter((label) => label === 'caught_start').length, suite.leaves.length)
    assert.equal(result.after.deliveries, count)
    assert.equal(result.after.emptyReturns, suite.leaves.length)
    assert.equal(result.after.finalEnding, 'oblivion')
    assert.ok(result.events.includes('ACH_END_VOID'))
  }
})

function priorStates() {
  const states = new Map()
  for (const [chapter, sources] of Object.entries(histories.deliveries)) {
    for (const [origin, delivery] of Object.entries(sources)) {
      const { result, boundaries } = run(delivery.choices, {}, true)
      const after = result.after
      assert.ok(boundaries.includes(origin + '_1_start'))
      assert.ok(boundaries.includes(chapter + '_start'))
      assert.ok(boundaries.indexOf('mirror_start') < boundaries.indexOf('restart_start'))
      assert.equal(result.stop.ref, 'start')
      assert.equal(after.firstMound, delivery.vessel)
      assert.equal(after.deliveries, 1)
      assert.equal(after.emptyReturns, 0)
      assert.equal(after[chapter + 'Encountered'], true)
      assert.equal(after[origin + 'Encountered'], true)
      states.set(chapter + '/' + origin, after)
    }
  }
  assert.equal(states.size, 8)
  return states
}

test('四个共享章节按相反来源完成前一轮交付，重开同一前缀后在首个真实停点分流', () => {
  const historiesByOrigin = priorStates()
  assert.equal(new Set(histories.samples.map((sample) => sample.position)).size, 25)
  assert.equal(histories.samples.length, 30)
  for (const sample of histories.samples) {
    const { chapter, origin, choices, freshStop, changedStop } = sample
    const other = Object.keys(histories.deliveries[chapter]).find((name) => origin !== name)
    const prior = historiesByOrigin.get(chapter + '/' + other)
    assert.equal(prior[origin + 'Encountered'], false)
    const fresh = run(choices)
    const changed = run(choices, prior)
    assert.equal(fresh.action.position, sample.position)
    assert.equal(changed.action.position, sample.position)
    assert.equal(fresh.result.stop.ref, freshStop, choices.at(-1))
    assert.equal(changed.result.stop.ref, changedStop, choices.at(-1))
    assert.notEqual(freshStop, changedStop)
  }
})

test('进章原序列逐项执行，校验本次授予、同行声音、关键事实和进入下一章的菜单', () => {
  const states = priorStates()
  for (const sample of arrivals) {
    const facts = sample.delivery ? states.get(sample.delivery.join('/')) : {}
    const { result, context, action } = run([...sample.prefix, sample.option], facts)
    assert.equal(context.menu, sample.menu)
    assert.equal(action.position, sample.position, sample.option)
    assert.equal(result.stop.kind, 'chapter')
    assert.equal(result.stop.ref, sample.arrival)
    assert.deepEqual(result.events, sample.events, sample.option)
    for (const [name, value] of Object.entries(sample.state)) {
      const field = name.replace(/_(\w)/g, (_, ch) => ch.toUpperCase())
      assert.equal(result.after[field], value, sample.option + ' → ' + field)
    }
    const next = continueRoute(context, result)
    assert.equal(next.length, 1, sample.option)
    assert.equal(next[0].stop.kind, 'menu')
    const voices = Object.entries(next[0].after)
      .filter(([key, value]) => key.startsWith('trait') && key !== 'traitHero' && value)
      .map(([key]) => key.slice('trait'.length).toLowerCase())
      .sort()
    assert.deepEqual(voices, sample.voices, sample.option)
  }
})
