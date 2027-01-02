import assert from 'node:assert/strict'
import test from 'node:test'
import choices from '../src/data/choices.json' with { type: 'json' }
import { detailSteps, variants } from '../src/domain/catalog.ts'
import { indexChoices } from '../src/domain/choices.ts'
import { runMapConditions, startRun } from '../src/domain/planner.ts'
import { openingContext } from '../src/domain/route-operations.ts'
import { readShare, shareURL } from '../src/domain/sharing.ts'
import {
  createWalkRoute,
  currentWalkActions,
  locateWalkMenu,
  menuForWalkStep,
  walkMenuStart,
} from '../src/domain/walk-actions.ts'
import { validateBackupWalk } from '../src/domain/walk-backup.ts'
import {
  parseWalkNotes,
  previousWalkNote,
  readWalkProgress,
  startWalkAt,
  walkContextKey,
} from '../src/domain/walk-progress.ts'
import {
  sectionStart,
  sectionWindow,
  advanceComparison,
  stepChapter,
  walkPosition,
} from '../src/domain/walk-section.ts'
import { walkState } from '../src/domain/walk-transitions.ts'

const lookup = indexChoices(choices)

test('预览与跟随共享步骤位置，跨章节查阅使用该场景的来路', () => {
  const route = { key: 'dragon', origin: 'spectre' }
  const steps = detailSteps(route.key, route.origin)
  const last = steps.length - 1
  const progress = readWalkProgress(startWalkAt(undefined, steps, last), steps)
  for (const [index, step] of steps.entries()) {
    const shown = walkPosition(steps, progress, step.id)
    assert.deepEqual(shown, { index, preview: true })
    const chapter = stepChapter(route, steps[shown.index])
    assert.equal(chapter.key, step.scene)
    assert.equal(chapter.origin, step.scene === route.key ? route.origin : '')
  }
  assert.deepEqual(walkPosition(steps, progress), { index: last, preview: false })
  assert.deepEqual(walkPosition(steps, progress, 'moved'), { index: last, preview: false })
  assert.equal(progress.index, last)
})

test('同一目标不同来路的末步保留原入口，目录和横幅取同一章', () => {
  for (const [key, entries] of Object.entries(variants)) {
    for (const { origin } of entries) {
      const route = { key, origin }
      const steps = detailSteps(key, origin)
      for (const step of steps) {
        const scene = stepChapter(route, step)
        assert.equal(scene.key, step.scene ?? key)
        const ordinary = detailSteps(scene.key, scene.origin)
        assert.ok(sectionStart(scene.key, ordinary, 'chapter'), step.id)
      }
      assert.deepEqual(stepChapter(route, steps.at(-1)), route)
      assert.deepEqual(stepChapter(route), route)
    }
  }
})

test('逐章分享游戏菜单，中英文链接和个人备份都能回到同一菜单', async (t) => {
  const counts = { routes: 0, steps: 0, menus: 0, links: 0, backups: 0 }
  for (const [key, entries] of Object.entries(variants)) {
    for (const { origin } of entries) {
      const steps = detailSteps(key, origin)
      const route = createWalkRoute({ key, origin, track: null }, steps, () => lookup)
      const noteId = walkContextKey(route.context)
      counts.routes++
      for (const [at, step] of steps.entries()) {
        counts.steps++
        const menus = new Set()
        for (const group of menuForWalkStep(route, at)?.groups ?? []) {
          if (group.kind === 'reference') continue
          for (const item of group.options) {
            if (!item.id.startsWith('event:')) menus.add(walkMenuStart(group, item).menu)
          }
        }
        for (const menu of menus) {
          counts.menus++
          const label = [key, origin, step.id, menu].join('/')
          const section = step.scene === key ? 'chapter' : 'entry'
          const anchor = locateWalkMenu(route, at, menu)
          assert.equal(anchor?.menu, menu, label)
          const note = startWalkAt(undefined, steps, at, anchor)
          assert.ok(
            currentWalkActions(route, note).some((action) => action.menu === menu),
            label,
          )
          assert.deepEqual(note.history, [], label)
          const backup = parseWalkNotes(JSON.parse(JSON.stringify({ [noteId]: note })))
          assert.deepEqual(await validateBackupWalk(noteId, backup[noteId], () => lookup), note, label)
          counts.backups++
          for (const lang of ['zh', 'en']) {
            const url = shareURL({
              kind: 'route',
              id: key,
              origin,
              lang,
              page: 'guide',
              stepId: step.id,
              section,
              menu,
            })
            assert.ok(url, label)
            const read = readShare(new URL(url).hash)
            assert.deepEqual(
              [read?.id, read?.origin, read?.stepId, read?.section, read?.menu, read?.lang],
              [key, origin, step.id, section, menu, lang],
              label,
            )
            counts.links++
          }
        }
      }
    }
  }
  assert.ok(counts.menus > 0)
  t.diagnostic(
    `${counts.routes} 条来路，${counts.steps} 步，${counts.menus} 个菜单，${counts.links} 条双语链接，${counts.backups} 份备份。`,
  )
})

test('两条走法共用菜单时，分享仍能定位到操作，持刀状态由读者自己的记录决定', () => {
  for (const [key, origin, stepId, menu] of [
    ['fury', 'tower', 'fury-enter-from-tower', 'fury_start:659'],
    ['zch1', '', 'zch1-cabin-blade', 'script:2125'],
  ]) {
    const steps = detailSteps(key, origin)
    const at = steps.findIndex((step) => step.id === stepId)
    const route = createWalkRoute({ key, origin, track: null }, steps, () => lookup)
    const anchor = locateWalkMenu(route, at, menu)
    assert.equal(anchor?.menu, menu, key)
    assert.equal(anchor.conditions.blade, undefined)
    const note = startWalkAt(undefined, steps, at, anchor)
    const actions = currentWalkActions(route, note)
    assert.ok(actions.some((action) => action.menu === menu))
    if (key === 'zch1')
      assert.deepEqual(
        actions.map((action) => action.option),
        ['script:2125', 'script:2139'],
      )
  }
})

test('逐章核对本章首项、进入步骤范围、目录序号和实际操作，不把前置算成完成', () => {
  const first = {
    ...runMapConditions(startRun(), 'beforeActive'),
    currentLoop: openingContext().facts.currentLoop,
  }
  for (const [key, entries] of Object.entries(variants)) {
    for (const { origin } of entries) {
      const steps = detailSteps(key, origin)
      const title = key + '/' + origin
      const at = steps.findIndex(({ scene }) => scene === key)
      const chapter = sectionStart(key, steps, 'chapter')
      assert.equal(chapter.previewId, steps[at].id, title)
      const progress = readWalkProgress(startWalkAt(undefined, steps, at), steps)
      const local = sectionWindow(key, steps, progress, chapter.section)
      assert.equal(local.offset, at, title)
      assert.equal(local.progress.index, 0)
      assert.deepEqual(local.progress.complete, [])
      assert.ok(
        local.steps.every(({ scene }) => scene === key),
        title,
      )
      const entry = sectionStart(key, steps, 'entry')
      if (!at) {
        assert.deepEqual(entry, chapter, title)
        continue
      }
      const prior = sectionWindow(key, steps, progress, entry.section)
      assert.deepEqual(prior.steps.concat(local.steps), steps)
      assert.equal(prior.steps.at(-1).id, steps[at - 1].id)
      assert.equal(entry.previewId, steps[0].id)
      const route = createWalkRoute({ key, origin, track: null }, steps, () => lookup, first)
      let reading = { ...entry, comparison: startWalkAt(undefined, steps, 0) }
      const visited = new Set()
      const played = new Set()
      while (reading.comparison.cursor !== chapter.previewId) {
        const choice = currentWalkActions(route, reading.comparison)[0]
        const action = choice?.outcomes?.[0] ?? choice
        assert.ok(action, title + ' ' + reading.previewId)
        assert.equal(action.stepId, reading.previewId)
        const signature = JSON.stringify([
          reading.comparison.cursor,
          action.menu,
          action.option,
          action.observed,
          action.before,
          walkState(route, reading.comparison),
        ])
        const location = [title, action.stepId, action.menu, action.option].join(' · ')
        assert.ok(!played.has(signature), '重复进入同一操作 ' + location)
        played.add(signature)
        const next = advanceComparison(route, reading, action)
        assert.notEqual(reading, next, location)
        visited.add(action.stepId)
        reading = next
      }
      assert.deepEqual(
        [...visited],
        prior.steps.map((step) => step.id),
        title,
      )
      assert.equal(reading.previewId, prior.steps.at(-1).id)
      assert.equal(
        advanceComparison(route, reading, currentWalkActions(route, reading.comparison)[0]),
        reading,
      )
      assert.deepEqual(progress.complete, [])
    }
  }
})

test('对照亡灵入口时能撤回已确认的分流结果，保留之前的菜单和起点', () => {
  const key = 'wraith'
  const origin = 'spectre'
  const steps = detailSteps(key, origin)
  const route = createWalkRoute({ key, origin, track: null }, steps, () => lookup)
  let reading = { ...sectionStart(key, steps, 'entry'), comparison: startWalkAt(undefined, steps, 0) }
  assert.equal(previousWalkNote(reading.comparison), reading.comparison)
  const seen = new Set()
  while (true) {
    const [choice] = currentWalkActions(route, reading.comparison)
    assert.ok(choice && !seen.has(choice.option), choice?.option)
    seen.add(choice.option)
    if (choice.option === 'spectre_hostile:199') {
      const before = structuredClone(reading.comparison)
      const back = choice.outcomes.find((item) => item.observed === 'spectre_hostile:126')
      const detour = advanceComparison(route, reading, back)
      assert.deepEqual(currentWalkActions(route, detour.comparison), [])
      const restored = previousWalkNote(detour.comparison)
      assert.deepEqual(restored, before)
      assert.deepEqual(reading.comparison, before)
      const onward = choice.outcomes.find((item) => item.observed === 'spectre_encounter:1747')
      const next = advanceComparison(route, { ...reading, comparison: restored }, onward)
      assert.equal(currentWalkActions(route, next.comparison)[0].option, 'spectre_encounter:1910')
      break
    }
    const accept = choice.outcomes?.find((item) => item.observed === 'basement_1_knife:1203') ?? choice
    reading = advanceComparison(route, reading, accept)
  }
})

test('亡灵分别经梦魇和幽灵进入，查阅与跟随使用同一个稳定步骤标识', () => {
  for (const [origin, count, title] of [
    ['nightmare', 5, '空手下楼'],
    ['spectre', 6, '直接动手'],
  ]) {
    const steps = detailSteps('wraith', origin)
    const progress = { index: count, complete: [0, count], finished: true }
    const entry = sectionWindow('wraith', steps, progress, 'entry')
    assert.equal(entry.steps.length, count)
    assert.equal(entry.steps[0].title[0], title)
    assert.deepEqual(entry.progress.complete, [0])
    const chapter = sectionWindow('wraith', steps, progress, 'chapter')
    assert.equal(chapter.steps.length, 1)
    assert.equal(chapter.steps[0].title[0], '走向镜子')
    assert.deepEqual(chapter.progress.complete, [0])
    assert.equal(sectionWindow('wraith', steps, progress).steps, steps)
  }
})
