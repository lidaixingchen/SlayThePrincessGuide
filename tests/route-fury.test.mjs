import assert from 'node:assert/strict'
import test from 'node:test'
import data from '../src/data/choices.json' with { type: 'json' }
import { detailSteps } from '../src/domain/catalog.ts'
import { indexChoices } from '../src/domain/choices.ts'
import { walkMenu } from '../src/domain/walk-menu.ts'

const choiceFor = indexChoices(data)
const blade = 'fury_start:509'
const mirrorPath = ['fury_start:594', 'fury_start:659', 'fury_start:793']
const towerCabin = [...mirrorPath, 'fury_start:894']
const amberMemory = [1944, 2228, 2273, 2315].map(pristine)
const towerBattle = [...amberMemory, pristine(2356), pristine(2432)]
const heartDelivery = [1240, 1393, 1403].map(pristine)
const towerCabinId = 'fury-enter-from-tower'
const adversaryCabinId = 'fury-enter-from-adversary'

function pristine(line) {
  return `fury_pristine:${line}`
}

function plan(origin, step, track = null) {
  const choices = choiceFor({ id: step }, 'fury', origin)
  assert.ok(choices, step)
  return walkMenu(choices, { key: 'fury', origin, track })
}

function labels(ids) {
  return ids.map((id) => data.options[id].label)
}

function expectSequence(menu, picks) {
  assert.equal(menu.groups.length, 1)
  const [group] = menu.groups
  assert.equal(group.kind, 'sequence')
  assert.deepEqual(
    group.options.map((option) => option.label),
    labels(picks),
  )
}

test('塔楼弑神路线在愤怒桌边重新拿刀，再依序选择舍弃躯壳与重来', () => {
  for (const [kind, id, battle] of [
    ['memory', 'fury_12', amberMemory],
    ['memory', 'fury_13', towerBattle],
    ['achievement', 'ACH_FURY_TOWER', towerBattle],
  ]) {
    const track = { kind, id }
    const steps = detailSteps('fury', 'tower', id)
    const cabin = steps.find((step) => step.id === towerCabinId)
    assert.match(cabin.saveBefore[0], /拿刀前/)
    expectSequence(plan('tower', cabin.id, track), [blade, ...towerCabin])
    expectSequence(plan('tower', `goal-${id}`, track), battle)
  }
})

test('塔楼来源选心脏时空手下楼，直接进入解构', () => {
  for (const [kind, id] of [
    ['memory', 'fury_8'],
    ['memory', 'fury_9'],
    ['memory', 'fury_19'],
    ['achievement', 'ACH_FURY_HEART'],
  ]) {
    const track = { kind, id }
    const cabin = plan('tower', towerCabinId, track)
    expectSequence(cabin, towerCabin)
    assert.match(cabin.help[0], /拿刀前/)
    assert.deepEqual(cabin.others, [])
    expectSequence(plan('tower', `goal-${id}`, track), heartDelivery)
  }
})

test('塔楼普通攻略提供两种准备，深层交谈记忆使用持刀准备', () => {
  const ordinary = plan('tower', towerCabinId)
  assert.deepEqual(
    ordinary.groups.map((group) => [group.blade, group.options.map((option) => option.label)]),
    [
      ['armed', labels([blade, ...towerCabin])],
      ['unarmed', labels(towerCabin)],
    ],
  )
  const track = { kind: 'memory', id: 'fury_14' }
  expectSequence(plan('tower', towerCabinId, track), [blade, ...towerCabin])
  expectSequence(plan('tower', 'goal-fury_14', track), [
    'fury_start:301',
    'fury_start:371',
    blade,
    ...towerCabin,
    ...[1888, 2020].map(pristine),
  ])
})

test('对手徒手路线与拒战路线从桌边继续，各自进入对应菜单', () => {
  expectSequence(plan('adversary', adversaryCabinId), [...mirrorPath, 'fury_start:977'])
  expectSequence(plan('adversary', 'fury-refuse-adversary-fight'), [
    'adversary_1_start:469',
    ...[256, 431, 351, 911, 1549].map((line) => `adversary_1_shared:${line}`),
  ])
  expectSequence(plan('adversary', 'fury-stay-silent-adversary'), [
    'adversary_1_shared:1798',
    'adversary_1_shared:1903',
  ])
  const coldPath = [...mirrorPath, 'fury_start:998', pristine(187)]
  const track = { kind: 'achievement', id: 'ACH_FURY_SAD_SLAY' }
  expectSequence(plan('adversary', 'fury-endure-fury', track), [blade, ...coldPath])
  expectSequence(plan('adversary', 'fury-face-fury-ordeal'), coldPath)
  expectSequence(plan('adversary', 'goal-ACH_FURY_HEART'), [pristine(1447), ...heartDelivery])
})
