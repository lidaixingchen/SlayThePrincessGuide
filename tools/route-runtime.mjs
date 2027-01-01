import { readFileSync } from 'node:fs'
import { menuOperations } from '../src/domain/route-bindings.ts'
import {
  availableActions,
  chooseAction,
  continueRoute,
  nextActionContext,
  openingContext,
} from '../src/domain/route-operations.ts'

function sameSequence(actual, expected) {
  return actual.length === expected.length && actual.every((event, i) => expected[i] === event)
}

function compareTrace(at, expected, step) {
  if (!expected) return
  if (expected.stages && !sameSequence(step.stages, expected.stages))
    return { ...at, reason: '阶段顺序不符', expected: expected.stages, actual: step.stages }
  const actual = expected.stages ? step.through : step.events
  if (!sameSequence(actual, expected.grants))
    return { ...at, reason: '授予顺序不符', expected: expected.grants, actual }
}

function compareFacts(result, expected, at, reason) {
  for (const [name, value] of Object.entries(expected)) {
    const actual = result.chapterHistory?.[name] ?? result.after[name]
    if (actual !== value) return { ...at, reason, name, expected: value, actual }
  }
}

export function checkRun(row, shared = [], record, { opening, observe } = {}) {
  const script = [...row.previousRun, ...row.prefix, ...row.choices]
  const offset = row.previousRun.length + row.prefix.length
  if (row.prefixTrace && row.prefixTrace.length !== row.prefix.length)
    return { reason: '前缀菜单序列长度不符' }
  if (row.trace && row.trace.length !== row.choices.length) return { reason: '菜单序列长度不符' }
  let context = opening ?? shared[0]?.before ?? openingContext({ selfVoicing: false })
  for (const [index, ref] of script.entries()) {
    const final = index + 1 === script.length
    const at = { step: index + 1, menu: context.menu, option: ref }
    const expected =
      index < offset ? row.prefixTrace?.[index - row.previousRun.length] : row.trace?.[index - offset]
    const id = expected?.id ?? (final ? row.id : undefined)
    const operationId = expected?.operationId ?? (final ? row.operationId : undefined)
    if (expected && context.menu !== expected.menu)
      return { ...at, reason: '菜单顺序不符', expected: expected.menu }
    observe?.(context, index)
    // 相邻样例只复用完全相同的选择前缀，菜单和授予仍按每个样例的预期比较。
    const prior = shared[index]
    if (
      !final &&
      prior?.before === context &&
      prior.option === ref &&
      prior.id === id &&
      prior.operationId === operationId
    ) {
      const issue = compareTrace(at, expected, prior)
      if (issue) return issue
      context = prior.after
      continue
    }
    shared.length = index
    if (final && row.beforeChoice) {
      if (context.menu !== row.menu || ref !== row.choice)
        return { ...at, reason: '对白前的菜单不符', expected: row.menu }
      if (menuOperations(context.menu).some((item) => item.options.includes(ref)))
        return { ...at, reason: '对白已有网页操作绑定' }
      return compareFacts(
        { chapterHistory: context.chapterHistory, after: context.facts },
        row.values,
        at,
        '对白前的路线状态不符',
      )
    }
    if (final && row.disabled) {
      if (context.menu !== row.menu || ref !== row.choice)
        return { ...at, reason: '禁用选项的菜单不符', expected: row.menu }
      if (!menuOperations(context.menu).some((item) => item.options.includes(ref)))
        return { ...at, reason: '菜单缺少选项绑定' }
      const offered = availableActions(context).find((item) => item.option === ref)
      if (offered) return { ...at, reason: '预期禁用的选项仍可选或条件待定', actual: offered.visibility }
      return
    }
    const action = availableActions(context, id).find((item) => item.option === ref)
    if (!action || action.visibility !== 'visible') return { ...at, reason: '选项在同一来路不可用' }
    if (id !== undefined && (action.position !== id || action.operationId !== operationId))
      return {
        ...at,
        reason: '菜单或操作位置不符',
        expected: { id, operationId },
        position: action.position,
        operationId: action.operationId,
      }
    const results = chooseAction(context, action)
    if (final && row.external) {
      if (context.menu !== row.menu || ref !== row.choice)
        return { ...at, reason: '外部条件前的菜单不符', expected: row.menu }
      if (!results.length || results.some((result) => !result.preview))
        return { ...at, reason: '外部条件未确认时允许写入进度' }
      record?.(action)
      return
    }
    if (results.length !== 1 || results[0].preview) return { ...at, reason: '结果仍有待确认条件' }
    let result = results[0]
    const step = { events: result.events, stages: [], through: [...result.events] }
    if (final) {
      const issue = compareTrace(at, expected, step)
      if (issue) return issue
      if (
        context.menu !== row.menu ||
        ref !== row.choice ||
        (row.id && (action.position !== row.id || action.operationId !== row.operationId))
      )
        return { ...at, reason: '菜单或操作位置不符', position: action.position }
      if (result.stop.ref !== row.stop || result.stop.kind !== row.kind)
        return { ...at, reason: '首个停点不符', expected: row.stop, actual: result.stop }
      if (!sameSequence(result.events, row.grants))
        return { ...at, reason: '授予顺序不符', expected: row.grants, actual: result.events }
      const mismatch = compareFacts(result, row.values, at, '后置条件不符')
      if (mismatch) return mismatch
      if (row.arrival) {
        const next = continueRoute(context, result)
        if (next.length !== 1 || next[0].preview || next[0].stop.ref !== row.arrival.stop)
          return {
            ...at,
            reason: '进章首个停点不符',
            expected: row.arrival.stop,
            actual: next.map((r) => r.stop),
          }
        if (!sameSequence(next[0].events, row.arrival.grants))
          return { ...at, reason: '进章授予不符', expected: row.arrival.grants, actual: next[0].events }
        const arrival = compareFacts(next[0], row.arrival.values, at, '进章条件不符')
        if (arrival) return arrival
      }
      record?.(action)
      return
    }
    const visited = new Set()
    while (result.stop.kind !== 'menu') {
      const label = result.stop.ref
      if (visited.has(label)) return { ...at, reason: '重复经过阶段', label }
      visited.add(label)
      const next = continueRoute(context, result)
      if (next.length !== 1 || next[0].preview) return { ...at, reason: '阶段无法接续', label }
      step.stages.push(label)
      result = next[0]
      step.through.push(...result.events)
    }
    const issue = compareTrace(at, expected, step)
    if (issue) return issue
    const next = nextActionContext(context, result)
    shared.push({ before: context, option: ref, id, operationId, ...step, after: next })
    context = next
  }
  return { reason: '缺少重放序列' }
}

function visibleMenu(context, actions = availableActions(context)) {
  const options = (visibility) =>
    [
      ...new Set(
        actions.filter((action) => action.visibility === visibility).map((action) => action.option),
      ),
    ].sort()
  return [context.menu, options('visible'), options('unknown'), context.position]
}

function extendMenu(context, actions) {
  const visible = new Map(
    actions.filter((action) => action.visibility === 'visible').map((action) => [action.option, action]),
  )
  return Array.from(visible, ([ref, action]) => {
    const results = chooseAction(context, action)
    if (!results.length) return [ref, { kind: 'unavailable' }]
    if (results.length !== 1 || results[0].preview) return [ref, null]
    const [result] = results
    const next = nextActionContext(context, result)
    return next ? [ref, result.stop, visibleMenu(next)] : [ref, result.stop]
  })
}

export function sampleRuns(rows, mode, aliases = {}) {
  const outcomes = []
  const menus = []
  const shared = []
  const observed = new WeakSet()
  const seen = new Set()
  const opening = mode === 'default' ? openingContext() : openingContext({ selfVoicing: mode === 'on' })
  const primary = (ref) => (Object.hasOwn(aliases, ref) ? aliases[ref] : ref)
  for (const [rowIndex, input] of rows.entries()) {
    const row =
      mode === 'off'
        ? input
        : {
            ...input,
            previousRun: input.previousRun.map(primary),
            prefix: input.prefix.map(primary),
            choices: input.choices.map(primary),
            choice: primary(input.choice),
          }
    const sequence = [...row.previousRun, ...row.prefix, ...row.choices]
    let match
    const failure = checkRun(
      row,
      shared,
      (action) => {
        match = { id: action.position, operationId: action.operationId }
      },
      {
        opening,
        observe(context, index) {
          if (row.beforeChoice && index === sequence.length - 1)
            match = { menu: context.menu, steps: index }
          if (observed.has(context)) return
          observed.add(context)
          // 同一脚本前缀的网页位置和事实也会影响菜单。
          const key = JSON.stringify([sequence.slice(0, index), context])
          if (seen.has(key)) return
          seen.add(key)
          const actions = availableActions(context)
          const sample = [rowIndex, index, ...visibleMenu(context, actions)]
          if (mode === 'off') sample.push(extendMenu(context, actions))
          menus.push(sample)
        },
      },
    )
    outcomes.push(failure ?? (row.disabled ? { disabled: true } : match))
  }
  return { outcomes, menus }
}

if (import.meta.main) {
  const { rows, aliases } = JSON.parse(readFileSync(0, 'utf8'))
  const baseline = sampleRuns(rows, 'off')
  const modes = Object.fromEntries(['default', 'on'].map((mode) => [mode, sampleRuns(rows, mode, aliases)]))
  process.stdout.write(JSON.stringify({ baseline, modes }))
}
