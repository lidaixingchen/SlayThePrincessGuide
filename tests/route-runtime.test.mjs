import assert from 'node:assert/strict'
import test from 'node:test'
import { checkRun } from '../tools/route-runtime.mjs'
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
    changed.values.blade = false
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

test('网页验收同时限制图元、操作、首个停点和后置事实', () => {
  for (const [key, value, reason] of [
    ['id', 'other', '菜单或操作位置不符'],
    ['operationId', 'other', '菜单或操作位置不符'],
    ['stop', 'script:2122', '首个停点不符'],
    ['kind', 'stage', '首个停点不符'],
    ['values', { blade: false }, '后置条件不符'],
  ]) {
    const issue = checkRun({ ...reachBasement, [key]: value })
    assert.equal(issue.step, reachBasement.choices.length + reachBasement.prefix.length)
    assert.equal(issue.reason, reason)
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
