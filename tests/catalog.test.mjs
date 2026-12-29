import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
function catalog(name) {
  return JSON.parse(readFileSync(new URL('../src/data/' + name + '.json', import.meta.url), 'utf8'))
}
function bilingual(pair, key) {
  assert.equal(pair.length, 2, key)
  assert.ok(
    pair.every((text) => text.trim().length),
    key,
  )
}
test('记忆与本机成就均可通过中英标题查阅，行列与游戏一致', () => {
  const groups = catalog('gallery')
  const achievements = catalog('achievements')
  const cells = groups.flatMap((g) => g.cells)
  assert.equal(groups.length, 25)
  assert.equal(cells.length, 439)
  assert.equal(achievements.length, 131)
  assert.equal(new Set(achievements.map((a) => a.id)).size, achievements.length)
  for (const group of groups) {
    bilingual(group.title, group.key)
    for (const [i, cell] of group.cells.entries()) {
      assert.equal(cell.id, group.key + '_' + (i + 1))
      assert.equal(cell.pos, 1 + Math.floor(i / 5) + '-' + (1 + (i % 5)))
      bilingual(cell.hint, cell.id)
      bilingual(cell.goal, cell.id)
      assert.ok(cell.grants.length, cell.id)
    }
  }
  for (const achievement of achievements) {
    bilingual(achievement.title, achievement.id)
    bilingual(achievement.hint, achievement.id)
    bilingual(achievement.goal, achievement.id)
    assert.ok(
      groups.some((group) => group.key === achievement.key),
      achievement.id,
    )
  }
})
test('每个攻略入口、分歧步骤与建议存档点均有中英文本和地图位置', () => {
  const gallery = catalog('gallery')
  const memories = new Set(gallery.flatMap((group) => group.cells.map((cell) => cell.id)))
  const standalone = new Set(
    catalog('achievements')
      .filter((a) => !a.cell)
      .map((a) => a.id),
  )
  const marks = new Set(catalog('chart').vertices.map((node) => node.n))
  const routes = catalog('routes')
  const stepIds = new Set()
  const sceneKeys = new Set(gallery.map((group) => group.key))
  const checkPosition = (step, id) => {
    bilingual(step.text, id)
    assert.ok(marks.has(step.anchor), id)
  }
  const checkStep = (step, key) => {
    checkPosition(step, key)
    assert.match(step.id, /^[a-z][a-z0-9]*(?:-[a-z0-9]+)+$/u)
    assert.ok(!stepIds.has(step.id), step.id)
    assert.ok(sceneKeys.has(step.scene), step.id)
    bilingual(step.title, step.id)
    if (step.saveBefore) bilingual(step.saveBefore, step.id)
    stepIds.add(step.id)
  }
  for (const group of gallery) {
    const variants = routes[group.key]
    assert.ok(variants?.length, group.key)
    for (const entry of variants) {
      checkPosition(entry.save, group.key)
      for (const step of entry.steps) checkStep(step, group.key)
      if (entry.companions) bilingual(entry.companions, group.key)
    }
  }
  const special = new Set()
  for (const approach of catalog('approaches')) {
    for (const id of approach.cells) {
      assert.ok(memories.has(id) || standalone.has(id), id)
      assert.ok(!special.has(id), id)
      special.add(id)
    }
    for (const step of approach.steps) checkStep(step, approach.cells.join(','))
  }
  for (const result of catalog('outcomes')) {
    bilingual(result.title, result.id)
    assert.ok(memories.has(result.cell), result.id)
  }
})
test('关键存档点属于动作所在步骤，跨章步骤标记实际场景', () => {
  const routes = catalog('routes')
  const step = (key, id, origin = '') =>
    routes[key].find((part) => part.origin === origin).steps.find((s) => s.id === id)

  assert.match(step('zch1', 'zch1-forest-path').saveBefore[0], /第一次选择/u)
  assert.match(step('zch1', 'zch1-cabin-blade').saveBefore[0], /拿刀或下楼前/u)
  assert.match(step('stranger', 'stranger-choose-staircase').saveBefore[0], /楼梯出现后，在选定前/u)
  assert.match(step('prisoner', 'prisoner-choose-seat').saveBefore[0], /坐多近前.*离开选项/u)
  assert.match(step('damsel', 'damsel-rescue-damsel').saveBefore[0], /解救前.*询问她想做什么前/u)
  assert.match(
    step('cage', 'cage-end-false-ending', 'prisoner').saveBefore[0],
    /怀疑之声打断.*决定怎么做之前/u,
  )
  assert.match(step('happy', 'happy-free-and-stay', 'damsel').saveBefore[0], /选择解救前/u)
  assert.match(step('happy', 'happy-suggest-staying', 'damsel').saveBefore[0], /解救后.*询问她想做什么/u)
  assert.match(step('grey', 'grey-sit-close-to-prisoner', 'prisoner').saveBefore[0], /坐多近前/u)
  assert.match(step('tower', 'tower-face-tower').saveBefore[0], /拿刀或下楼前/u)
  assert.match(step('thorn', 'thorn-offer-witch-blade', 'witch').saveBefore[0], /提出交刀前/u)
  assert.equal(step('witch', 'witch-gain-trust').scene, 'zch1')
  assert.equal(step('thorn', 'thorn-offer-witch-blade', 'witch').scene, 'witch')
  assert.equal(step('thorn', 'thorn-enter-thorn', 'witch').scene, 'thorn')
})

test('本地配图与全部大图和缩略图对应', { skip: !existsSync('public/game') }, () => {
  for (const group of catalog('gallery')) {
    assert.ok(existsSync('public/game/chapter/' + group.key + '.png'))
    for (const cell of group.cells) {
      assert.ok(existsSync('public/game/full/' + cell.id + '.jpg'))
      assert.ok(existsSync('public/game/thumb/' + cell.id + '.png'))
    }
  }
})
