import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { walkReportPath } from './walk-report.mjs'
import { sharedRoute, sharedSteps } from '../src/domain/sharing.ts'
import { indexChoices } from '../src/domain/choices.ts'
import { confirmWalkAction, createWalkRoute, walkStepState } from '../src/domain/walk-actions.ts'
import { walkGuidance } from '../src/domain/walk-guidance.ts'
import { previousWalkNote, startWalkAt } from '../src/domain/walk-progress.ts'
import choices from '../src/data/choices.json' with { type: 'json' }
import examples from '../src/data/walk-examples.json' with { type: 'json' }

const input = process.argv[2] ?? walkReportPath
const report = JSON.parse(await readFile(input, 'utf8'))
const lookup = indexChoices(choices)
const coverage = examples.map(({ previous, current }) => ({ previous, current, seen: 0, shown: 0 }))
const summary = { entries: 0, operations: 0, help: 0, examples: coverage.length, used: 0 }

function verify(row, scope) {
  const { key, origin, kind, id, action, deliveries } = row
  const track = id ? { kind, id, action } : null
  const reader = sharedRoute({ ...(track ?? { kind: 'route', id: key }), origin })
  const steps = sharedSteps(reader)
  const facts = deliveries === undefined ? {} : { deliveries }
  const route = createWalkRoute({ key, origin, track }, steps, () => lookup, facts)
  let note = scope === 'resumed' ? startWalkAt(undefined, steps, row.first) : undefined
  const label = [id ?? key, origin, action, deliveries, scope].filter((value) => value != null).join(' / ')
  for (const expected of row[scope].example) {
    const at = [label, expected.stepId, expected.option].join(' / ')
    // IndexedDB 读回的手记拥有新的对象身份，不能依赖上一次页面保留的缓存。
    const restored = structuredClone(note)
    const state = walkStepState(route, restored)
    assert.deepEqual(state.actions, walkStepState(route, note).actions, at)
    const choice = state.actions.find(
      (item) =>
        item.stepId === expected.stepId && item.menu === expected.menu && item.option === expected.option,
    )
    assert.ok(choice, at)
    assert.equal(choice.transition?.menu, expected.scriptMenu, at)
    assert.equal(choice.transition?.operationId, expected.operation, at)
    assert.deepEqual(choice.transition?.stop, expected.stop, at)
    assert.deepEqual(choice.transition?.events, expected.events, at)
    const index = steps.findIndex((step) => step.id === choice.stepId)
    const guide = walkGuidance(route, restored, index, state)
    assert.equal(guide.recovery, undefined, at)
    if (guide.intermediate) summary.help++
    const previous = restored?.history.findLast((item) => item.transition)?.option
    const sample = coverage.find((item) => item.previous === previous && item.current === choice.option)
    if (sample) {
      sample.seen++
      if (guide.intermediate) sample.shown++
    }
    const next = confirmWalkAction(route, restored, choice)
    assert.equal(next?.history.length, (note?.history.length ?? 0) + 1, at)
    assert.deepEqual(previousWalkNote(next)?.history ?? [], note?.history ?? [], at)
    note = next
    summary.operations++
  }
  assert.equal(note?.cursor, null, label)
  summary.entries++
}

for (const row of report.routes) if (row.category === 'ordinary') verify(row, 'follow')
for (const row of report.chapters) {
  verify(row, 'full')
  verify(row, 'resumed')
}
for (const row of report.meetings) verify(row, 'full')
summary.used = coverage.filter((sample) => sample.shown).length
const output = join(dirname(input), '逐次接续.json')
await writeFile(output, JSON.stringify({ summary, coverage }, null, 2) + '\n')
console.log(summary, output)
