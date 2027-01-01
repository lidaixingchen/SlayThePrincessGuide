import assert from 'node:assert/strict'
import test from 'node:test'
import { auditWalkRoute, buildWalkReport } from '../tools/walk-report.mjs'
import { createWalkRoute } from '../src/domain/walk-actions.ts'
import { indexChoices } from '../src/domain/choices.ts'
import { sharedRoute, sharedSteps } from '../src/domain/sharing.ts'
import choices from '../src/data/choices.json' with { type: 'json' }

test('镜前来路相同，表明目标与继续倾听的事实分别走到末步', () => {
  const track = { kind: 'memory', id: 'zfinale_2' }
  const reader = sharedRoute({ ...track, origin: '' })
  const lookup = indexChoices(choices)
  const route = createWalkRoute(
    { key: reader.key, origin: reader.origin, track },
    sharedSteps(reader),
    () => lookup,
  )
  const audit = auditWalkRoute(route)
  const mirrors = audit.operations.filter(({ option }) => option === 'mirror:395')
  const responses = audit.operations.filter(({ menu }) => menu === 'felina_start:169')
  assert.deepEqual(
    responses.map(({ option }) => option),
    ['felina_start:169', 'felina_start:214'],
  )
  assert.equal(audit.terminals, mirrors.length * responses.length)
})

test('验收报告记录丢失的原文与不存在的操作路径', () => {
  const route = createWalkRoute({ key: 'zch1', origin: '', track: null }, [{ id: 'demo' }], () => () => ({
    pickIds: ['missing:1'],
    picks: [undefined],
    others: [],
  }))
  const report = auditWalkRoute(route)
  assert.ok(report.issues.some(({ code }) => code === 'missing-label'))
  assert.deepEqual(
    report.operations.map(({ option }) => option),
    ['missing:1'],
  )
  const unavailable = auditWalkRoute(createWalkRoute(route.context, route.steps, () => undefined))
  assert.ok(unavailable.issues.some(({ code }) => code === 'no-action'))
})

test('全量报告包含目录目标、正式地图来路与实际操作记录', () => {
  const { summary, routes, special } = buildWalkReport()
  assert.equal(summary.targets, 570)
  assert.equal(summary.origins, 609)
  assert.equal(summary.specialTargets, 9)
  assert.equal(summary.ordinaryTargets, 561)
  assert.equal(summary.ordinaryOrigins, 600)
  assert.equal(summary.checkedRoutes, summary.ordinaryOrigins + summary.alternateActions)
  assert.equal(summary.completedRoutes, summary.checkedRoutes)
  assert.equal(summary.nonCompletingStates, 0)
  assert.ok(summary.checks > 0)
  assert.ok(summary.diversions > 0)
  assert.ok(
    routes.some((route) =>
      route.diversions?.some(
        ({ selection, blocked }) =>
          selection.option === 'script:1840' &&
          selection.observed === 'caught_start' &&
          blocked.includes('script:1862'),
      ),
    ),
  )
  assert.equal(summary.locationTotals.complete, 573)
  assert.equal(summary.locationTotals.note, 30)
  assert.equal(summary.locationTotals.partial, 4)
  assert.equal(summary.locationTotals.collection, 2)
  assert.equal(summary.missingEvents, 0)
  assert.equal(summary.search.issues, 0)
  assert.ok(summary.search.options > 0)
  assert.ok(summary.search.locations >= summary.search.options)
  for (const language of ['zh', 'en']) {
    assert.equal(summary.search[language].matched, summary.search.locations)
    assert.ok(summary.search[language].queries > 0)
  }
  assert.equal(summary.routesWithIssues, 0)
  assert.ok(summary.transitions > summary.origins)
  assert.ok(summary.mergedStates > 0)
  assert.equal(summary.truncated, 0)
  const night = routes.find(({ id }) => id === 'ACH_HAPPY_GAMES')
  assert.ok(night.operations.some(({ option }) => option === 'happily_ever_after:880'))
  assert.ok(night.operations.some(({ option }) => option === 'event:ACH_HAPPY_GAMES'))
  assert.equal(summary.returnEntries, 21)
  assert.equal(summary.specialIssues, 0)
  assert.deepEqual(special.phases, ['awaitingChoice', 'awaitingChoice', 'dissolved', 'completed'])
  assert.equal(special.credits.length, 7)
  assert.equal(special.gallery.cells, 439)
})
