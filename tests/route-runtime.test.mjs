import assert from 'node:assert/strict'
import test from 'node:test'
import { checkRun, sampleRuns } from '../tools/route-runtime.mjs'
import { applyEffect, checkGuard, underGuard } from '../src/domain/route-conditions.ts'
import {
  availableActions,
  chooseAction,
  menuContext,
  nextActionContext,
  openingContext,
} from '../src/domain/route-operations.ts'
import { readableActions } from '../src/domain/route-reading.ts'
import suite from '../tools/route-runs.json' with { type: 'json' }

const reachBasement = {
  prefix: ['script:1625'],
  previousRun: [],
  choices: ['script:2074', 'script:2125', 'script:2139'],
  trace: [
    { menu: 'script:2071', grants: ['zch1_3'] },
    { menu: 'script:2122', grants: [] },
    { menu: 'script:2122', grants: [] },
  ],
  choice: 'script:2139',
  menu: 'script:2122',
  id: '2avK7LHOf1b32iVviIgk7',
  operationId: '2avK7LHOf1b32iVviIgk7-pick-1',
  kind: 'menu',
  stop: 'basement_1_knife:35',
  grants: [],
  values: { blade: true },
}

test('游戏对白前的网页来路核对实际菜单和状态，复用前缀时逐条检查', () => {
  const choice = 'script:1502'
  const opening = openingContext({ selfVoicing: false })
  const row = {
    previousRun: [],
    prefix: [],
    choices: [choice],
    menu: opening.menu,
    choice,
    beforeChoice: true,
    values: { blade: false },
  }
  for (const mode of ['off', 'default', 'on']) {
    const { outcomes } = sampleRuns([row, { ...row, values: { blade: true } }, row], mode)
    assert.deepEqual(outcomes[0], { menu: opening.menu, steps: 0 })
    assert.match(outcomes[1].reason, /状态/)
    assert.deepEqual(outcomes[2], outcomes[0])
  }
  assert.match(checkRun({ ...row, menu: reachBasement.menu }).reason, /菜单/)
  assert.match(checkRun({ ...reachBasement, beforeChoice: true }).reason, /绑定/)
  assert.match(checkRun({ ...row, prefix: [reachBasement.choice] }).reason, /选项/)
})

test('离开选项的禁用样例核对实际菜单、操作绑定和可选性', () => {
  const row = {
    previousRun: [],
    prefix: ['script:1628', 'script:1745', 'script:1840', 'script:1862', 'script:1970'],
    choices: ['stranger_1_start:152'],
    menu: 'stranger_1_start:42',
    choice: 'stranger_1_start:152',
    disabled: true,
  }
  for (const mode of ['off', 'default', 'on']) {
    const { outcomes } = sampleRuns([row], mode)
    assert.deepEqual(outcomes, [{ disabled: true }])
  }
  assert.match(checkRun({ ...row, menu: reachBasement.menu }).reason, /菜单/)
  assert.match(
    checkRun({ ...row, choices: [reachBasement.choice], choice: reachBasement.choice }).reason,
    /绑定/,
  )
  assert.match(checkRun({ ...reachBasement, disabled: true }).reason, /可选/)
  assert.match(checkRun({ ...reachBasement, disabled: true, id: row.menu }).reason, /可选/)
})

test('溺亡灰公主的计时询问在两次回到菜单后仍可选', () => {
  const options = (context) => availableActions(context).filter((action) => action.visibility === 'visible')
  let context = menuContext('grey_start:1298', {
    greyDeathTimer: 0,
    greyPrisonerDrown: false,
    greyPrisonerBeg: false,
    greyPrisonerKillAsk: false,
    greyPrisonerSorry: false,
    greyPrisonerWhy: false,
    greyPrisonerWrong: false,
    greyPrisonerEven: false,
  })
  const shared = [1320, 1342, 1351, 1360, 1363]
  const compare = (expected) => {
    assert.deepEqual(
      options(context)
        .map(({ option }) => option)
        .sort(),
      [...expected, ...shared].map((line) => `grey_start:${line}`).sort(),
    )
  }
  assert.equal(context.menu, 'grey_start:1295')
  compare([1298, 1302])
  for (const [index, [ref, expected]] of [
    ['grey_start:1298', [1302, 1311]],
    ['grey_start:1302', [1311]],
  ].entries()) {
    const [result] = chooseAction(
      context,
      options(context).find(({ option }) => option === ref),
    )
    context = nextActionContext(context, result)
    assert.equal(context.menu, 'grey_start:1295')
    assert.equal(context.facts.greyDeathTimer, index + 1)
    compare(expected)
  }
})

test('野兽的吞食计数等于零时才出现反击选项', () => {
  const ref = 'beast_1_encounter:332'
  for (const count of [2, 1, 0]) {
    const context = menuContext(ref, { beastDevouredHp: count })
    const shown = availableActions(context).filter(({ visibility }) => visibility === 'visible')
    assert.equal(
      shown.some(({ option }) => option === ref),
      count === 0,
    )
  }
})

test('巢穴的计划标记只有真假两态，沉默前往小屋始终抵达门前菜单', () => {
  const option = 'beast_2:189'
  for (const facts of [{}, { beast2Plan: false }, { beast2Plan: true }]) {
    const context = menuContext(option, facts)
    const action = availableActions(context).find((entry) => entry.option === option)
    const results = chooseAction(context, action)
    assert.deepEqual([...new Set(results.map((result) => result.stop.ref))], ['beast_2:278'])
  }
})

test('计数已知为真值但尚未确定具体值时，可以不等于一', () => {
  const truth = { name: 'count', truthy: true }
  const [nonzero] = underGuard({ facts: {} }, truth, true)
  const [different] = underGuard(nonzero, { name: 'count', value: true }, false)
  assert.equal(checkGuard(different, truth), 'satisfied')
  assert.equal(checkGuard(different, { name: 'count', value: 1 }), 'conflict')
  assert.equal(checkGuard(different, { name: 'count', value: 2 }), 'unknown')
})

test('未知计数加一后保留真值前提和布尔比较的约束', () => {
  const name = 'greyDeathTimer'
  const truth = { name, truthy: true }
  const add = (state) => applyEffect(state, { name, add: 1 }, 'grey_start:1311')
  const [zero] = underGuard({ facts: {} }, truth, false)
  const [nonzero] = underGuard({ facts: {} }, truth, true)
  assert.deepEqual(underGuard(nonzero, { name, min: 0, max: 0 }, true), [])
  assert.deepEqual(underGuard(zero, { name, min: 1 }, true), [])
  assert.equal(checkGuard(add(zero), { name, value: true }), 'satisfied')
  assert.equal(checkGuard(add(zero), { name, min: 2 }), 'conflict')
  assert.equal(checkGuard(add(nonzero), { name, value: true }), 'conflict')
  assert.deepEqual(underGuard(add(nonzero), { name, min: 1, max: 1 }, true), [])
  assert.equal(checkGuard(applyEffect(add(nonzero), { name, add: -1 }, 'counter'), truth), 'satisfied')
  const [different] = underGuard(nonzero, { name, value: true }, false)
  assert.equal(checkGuard(add(different), { name, value: 2 }), 'conflict')
  for (const count of [0, 1, 2]) {
    assert.equal(checkGuard(add({ facts: { [name]: count } }), { name, value: count + 1 }), 'satisfied')
  }
  const ref = 'grey_start:1311'
  const context = menuContext(ref, { ...openingContext().facts, [name]: undefined })
  const action = availableActions(context).find(({ option }) => option === ref)
  const remaining = chooseAction(context, action).filter(({ stop }) => stop.kind === 'menu')
  assert.ok(remaining.length > 0)
  for (const outcome of remaining) {
    assert.equal(
      checkGuard({ facts: outcome.after, constraints: outcome.constraints }, { name, value: 1 }),
      'conflict',
    )
  }
})

test('同一少女脚本前缀按实际图线分别采样，重复来路合并', () => {
  const choices = suite.deliveries.dereal.choices.slice(0, -1)
  const menu = 'damsel_1_encounter:553'
  const choice = choices.at(-1)
  const row = (id) => ({
    prefix: choices.slice(0, -2),
    previousRun: [],
    choices: choices.slice(-2),
    trace: [
      { menu, grants: ['damsel_9'], id, operationId: `${id}-pick-1` },
      { menu, grants: ['damsel_10'] },
    ],
    choice,
    menu,
    kind: 'menu',
    stop: menu,
    grants: ['damsel_10'],
    values: {},
  })
  const first = row('WOHqJw1sd-8NGrd_Q5Tae')
  const second = row('CV6s8oVLMWfxV5B_dPjRY')
  const { outcomes, menus } = sampleRuns([first, second, first], 'off')
  assert.ok(outcomes.every((outcome) => outcome.operationId))
  assert.deepEqual(
    menus
      .filter(([, index]) => index === choices.length - 1)
      .map(([request, , , , , position]) => [request, position]),
    [
      [0, 'DPwNKhOyEcotqNv9MUHXj'],
      [1, 'CV6s8oVLMWfxV5B_dPjRY'],
    ],
  )
  assert.equal(menus.filter(([, index]) => index === 0).length, 1)
})

test('默认朗读事实待核，关闭才显示脚本变体，页面始终显示同一个主项', () => {
  const primary = 'basement_1_empty:1045'
  const variant = 'basement_1_empty:1066'
  for (const [opening, status] of [
    [openingContext(), 'unknown'],
    [openingContext({ selfVoicing: false }), 'visible'],
    [openingContext({ selfVoicing: true }), undefined],
  ]) {
    const context = menuContext(primary, opening.facts)
    const actions = availableActions(context)
    const original = actions.find(({ option }) => option === primary)
    assert.equal(actions.find(({ option }) => option === variant)?.visibility, status)
    assert.deepEqual(
      readableActions(context, 4)
        .filter(({ operationId }) => operationId === original.operationId)
        .map(({ option, visibility }) => [option, visibility]),
      [[primary, 'visible']],
    )
  }
})

test('网页差分采集重放最后一步所在菜单和选中后的首个停点', () => {
  const { outcomes, menus } = sampleRuns([reachBasement], 'off')
  assert.equal(outcomes[0].operationId, reachBasement.operationId)
  const [row, index, menu, visible, , , extensions] = menus.at(-1)
  assert.equal(row, 0)
  assert.equal(index, reachBasement.prefix.length + reachBasement.choices.length - 1)
  assert.equal(menu, reachBasement.menu)
  assert.ok(visible.includes(reachBasement.choice))
  const [, stop, [next]] = extensions.find(([option]) => option === reachBasement.choice)
  assert.deepEqual(stop, { kind: 'menu', ref: reachBasement.stop })
  assert.equal(next, reachBasement.stop)
})

test('网页验收按真实前缀和出现次序比较每次菜单与授予，指出第一处分歧', () => {
  const confirmed = []
  assert.equal(
    checkRun(reachBasement, [], (action) => confirmed.push(action)),
    undefined,
  )
  assert.deepEqual(
    confirmed.map((action) => action.operationId),
    [reachBasement.operationId],
  )
  for (const [key, value, reason] of [
    ['menu', 'script:1498', '菜单顺序不符'],
    ['grants', ['zch1_3', 'zch1_3'], '授予顺序不符'],
  ]) {
    const changed = structuredClone(reachBasement)
    changed.trace[0][key] = value
    const issue = checkRun(changed)
    assert.equal(issue.step, 2)
    assert.equal(issue.reason, reason)
  }
})

test('重开后仍用存档中的末次站位核对已结束章节，当前章初值不能取代历史', () => {
  const row = {
    previousRun: [...suite.deliveries.prisonerhead.choices, ...suite.meetings[0]],
    prefix: [],
    choices: ['script:1625'],
    choice: 'script:1625',
    menu: 'script:1498',
    kind: 'menu',
    stop: 'script:2071',
    grants: ['zch1_2'],
    values: { prisonerPosition: 'attack', deliveries: 1 },
  }
  assert.equal(checkRun(row), undefined)
  const failed = checkRun({ ...row, values: { prisonerPosition: 'start' } })
  assert.equal(failed.name, 'prisonerPosition')
  assert.equal(failed.actual, 'attack')
})

test('交锋按次核对自动经过的阶段和到下一菜单前的授予，复用前缀时同样核对', () => {
  const previousRun = suite.runs.ordinary.deliveries.flatMap((key, index) => {
    const visit = suite.deliveries[key]
    return [...visit.choices, ...(visit.meeting ?? suite.meetings[index])]
  })
  const row = {
    previousRun,
    prefix: [],
    choices: ['felina_start:95', 'felina_start:163', 'felina_fight_1:3327'],
    trace: [
      { menu: 'felina_start:52', grants: [] },
      { menu: 'felina_start:116', stages: ['felina_fight_staging'], grants: ['tower_13'] },
      { menu: 'felina_fight_1:3315', grants: [] },
    ],
    menu: 'felina_fight_1:3315',
    choice: 'felina_fight_1:3327',
    kind: 'menu',
    stop: 'felina_fight_1:3328',
    grants: [],
    values: { fightRound: 1 },
  }
  const shared = []
  assert.equal(checkRun(row, shared), undefined)
  for (const [field, reason] of [
    ['stages', '阶段顺序不符'],
    ['grants', '授予顺序不符'],
  ]) {
    const broken = structuredClone(row)
    broken.trace[1][field] = []
    for (const cache of [[], shared]) assert.equal(checkRun(broken, cache).reason, reason)
  }
})

test('网页验收同时限制图元、操作与首个停点', () => {
  for (const [key, value, reason] of [
    ['id', 'other', '菜单或操作位置不符'],
    ['operationId', 'other', '菜单或操作位置不符'],
    ['stop', 'script:2122', '首个停点不符'],
    ['kind', 'stage', '首个停点不符'],
  ]) {
    const issue = checkRun({ ...reachBasement, [key]: value })
    assert.equal(issue.step, reachBasement.choices.length + reachBasement.prefix.length)
    assert.equal(issue.reason, reason)
  }
})

test('同一菜单、选项与首个停点下，网页验收报告实际发生变化的后置事实', () => {
  const cached = []
  assert.equal(checkRun(reachBasement, cached), undefined)
  const changed = { ...reachBasement, values: { blade: false } }
  for (const steps of [[], cached]) {
    assert.deepEqual(checkRun(changed, steps), {
      step: reachBasement.choices.length + reachBasement.prefix.length,
      menu: 'script:2122',
      option: 'script:2139',
      reason: '后置条件不符',
      name: 'blade',
      expected: false,
      actual: true,
    })
  }
})

test('共用前缀仍按每次经过的图元和操作验收，首章与中间选择均不能借用别处的成功', () => {
  const row = structuredClone(reachBasement)
  row.prefixTrace = [
    {
      menu: 'script:1498',
      grants: ['zch1_2'],
      id: 'wBUDTLM3OW_rYDpBtfdDN',
      operationId: 'wBUDTLM3OW_rYDpBtfdDN-pick-1',
    },
  ]
  Object.assign(row.trace[0], { id: '1Rep0-WGCtJ8B2XJtGJjM', operationId: '1Rep0-WGCtJ8B2XJtGJjM-pick-1' })
  const shared = []
  for (const [key, step] of [
    ['prefixTrace', 1],
    ['trace', 2],
  ]) {
    for (const field of ['id', 'operationId']) {
      assert.equal(checkRun(row, shared), undefined)
      const broken = structuredClone(row)
      broken[key][0][field] = 'other'
      const issue = checkRun(broken, shared)
      assert.equal(issue.step, step)
      assert.equal(issue.reason, '菜单或操作位置不符')
    }
  }
})
