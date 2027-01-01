import assert from 'node:assert/strict'
import test from 'node:test'
import { ALL, CHAPTERS, memories, totals } from '../src/domain/catalog.ts'
import {
  checklistFocus,
  creditChoice,
  creditOptions,
  galleryAudit,
  voidCredits,
} from '../src/domain/checklist.ts'
import { blankRun, LAST_EMPTY, startRun } from '../src/domain/planner.ts'

const completeFile = () => ({
  menu: 'open',
  groups: Object.fromEntries(CHAPTERS.map(({ key }) => [key, 'open'])),
  cells: Object.fromEntries([...memories.keys()].map((id) => [id, 'open'])),
})

test('累计收集和单份画廊记录各自列出缺项', () => {
  const imported = completeFile()
  imported.cells.zch1_13 = 'closed'
  const result = galleryAudit([...memories.keys()], imported, 4, ALL)
  assert.equal(result.cumulative.confirmed, totals.images)
  assert.equal(result.file.confirmed, totals.images - 1)
  assert.deepEqual(
    result.file.missing.map(({ id }) => id),
    ['zch1_13'],
  )
  assert.equal(result.verified, false)
})

test('格位、分组和主菜单分别核对，未知证据不计为缺失', () => {
  const imported = completeFile()
  imported.menu = 'closed'
  assert.equal(galleryAudit([], imported, 4, ALL).verified, true)
  imported.groups.zch1 = 'closed'
  imported.groups.ztlq = 'unknown'
  delete imported.cells.ztlq_9
  const result = galleryAudit([], imported, 4, ALL)
  assert.equal(result.verified, false)
  assert.equal(result.file.menu, 'closed')
  assert.deepEqual(
    result.file.closedGroups.map(({ key }) => key),
    ['zch1'],
  )
  assert.equal(result.file.unknown, true)
  assert.deepEqual(result.file.missing, [])
})

test('只统计可见且筛选后的格位，局部集齐保留全局判断', () => {
  const startingChapter = CHAPTERS.find(({ key }) => key === 'zch1')
  const firstChapter = galleryAudit(
    startingChapter.cells.map(({ id }) => id),
    undefined,
    1,
    ALL,
  )
  assert.equal(firstChapter.cumulative.total, 8)
  assert.deepEqual(firstChapter.cumulative.missing, [])
  assert.equal(firstChapter.complete, false)
  assert.equal(firstChapter.file, undefined)
  const result = galleryAudit([], completeFile(), 4, 'ztlq')
  assert.ok(result.cumulative.missing.every(({ id }) => id.startsWith('ztlq_')))
  assert.ok(result.file.confirmed < totals.images)
})

test('父清单优先恢复原条目，其次下一缺项，再退至上一缺项', () => {
  const entries = ['a', 'b', 'c', 'd']
  assert.equal(checklistFocus(entries, 'b', ['a', 'b', 'c']), 'b')
  assert.equal(checklistFocus(entries, 'b', ['a', 'c', 'd']), 'c')
  assert.equal(checklistFocus(entries, 'b', ['a']), 'a')
  assert.equal(checklistFocus(entries, 'b', []), undefined)
})

test('正常片尾有七个可选结局，好结局除外', () => {
  const endings = creditOptions(blankRun(), 4)
  assert.equal(endings.length, 7)
  assert.equal(creditChoice(endings, 'ACH_GOOD'), undefined)
  assert.equal(creditChoice(endings, 'ACH_END_VOID')?.result, 'oblivion')
  assert.equal(creditOptions(blankRun(), 1).length, 0)
})

test('意识消散后可接续片尾，确认看到结果后才可核对片尾成就', () => {
  const run = { ...startRun(), empty: LAST_EMPTY }
  const choice = () => creditChoice(creditOptions(run, 4), 'ACH_END_VOID')
  assert.equal(choice().readiness, 'unknown')
  assert.equal(voidCredits(run), false)
  run.returnHistory = { reported: LAST_EMPTY, pending: [], phase: 'awaitingChoice' }
  assert.equal(choice().readiness, 'pending')
  assert.equal(voidCredits(run), false)
  run.returnHistory.phase = 'dissolved'
  assert.equal(choice().readiness, 'ready')
  assert.equal(voidCredits(run), false)
  run.returnHistory.phase = 'completed'
  assert.equal(choice().readiness, 'ready')
  assert.equal(voidCredits(run), true)
})
