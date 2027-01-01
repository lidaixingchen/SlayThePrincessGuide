import test from 'node:test'
import assert from 'node:assert/strict'
import {
  mapLegend,
  mapNote,
  mapNoteLinks,
  mapNoteSearchText,
  visibleMapNote,
} from '../src/domain/map-notes.ts'
import { positionIndex, stablePosition } from '../src/domain/map-positions.ts'
import { mapPositionDestination, unlockTier } from '../src/domain/sharing.ts'

test('六段图例各有稳定位置，规则与例子分开排版', () => {
  assert.deepEqual(
    mapLegend.map((note) => note.id),
    [915, 916, 917, 918, 919, 920].map(stablePosition),
  )
  for (const note of mapLegend) {
    assert.equal(mapNote(positionIndex(note.id)), note)
    assert.ok(note.title.every(Boolean))
  }
  const [locking, , , , , voices] = mapLegend
  assert.equal(locking.groups[0].rules.length, 3)
  assert.match(locking.groups[0].rules[0].example[0], /野兽/)
  assert.match(locking.groups[0].rules[1].example[1], /Apotheosis/)
  const glossary = voices.groups[0].voices
  assert.equal(glossary.length, 11)
  assert.deepEqual(glossary.find(({ alias }) => alias[1] === 'Smitten').title, [
    '坠入情网的声音',
    'Voice of the Smitten',
  ])
  assert.equal(mapNote(-1), undefined)
  assert.equal(mapNote(216), undefined)
})

test('附身说明分开对待方式与动手地点，并定位到实际选项', () => {
  const note = mapNote(914)
  assert.deepEqual(note.title, ['附身前的选择', 'Choices before possession'])
  assert.deepEqual(
    note.groups.map((group) => mapNoteLinks(group, 4).map(({ point }) => point)),
    [
      [179, 461],
      [184, 186],
    ],
  )
  assert.match(note.groups[1].lead[1], /starting location/)
  assert.ok(note.groups.every((group) => mapNoteLinks(group, 1).length === 0))
})

test('剧透上限和本次揭示均参与说明显示', () => {
  for (const note of mapLegend.slice(0, 4)) {
    const point = positionIndex(note.id)
    assert.equal(visibleMapNote(point, 3, 'full'), undefined)
    assert.equal(visibleMapNote(point, 3, 'collect', true), undefined)
    assert.equal(visibleMapNote(point, 4, 'first'), undefined)
    assert.equal(visibleMapNote(point, 4, 'collect'), undefined)
    assert.equal(visibleMapNote(point, 4, 'collect', true), note)
    assert.equal(visibleMapNote(point, 4, 'full'), note)
  }
  assert.equal(visibleMapNote(914, 2, 'full'), undefined)
  assert.equal(visibleMapNote(914, 3, 'first', true), mapNote(914))
  assert.equal(visibleMapNote(919, 1, 'full').groups.length, 1)
  assert.equal(visibleMapNote(919, 3, 'collect', true).groups.length, 1)
  assert.equal(visibleMapNote(919, 4, 'collect', true).groups.length, 2)
  assert.equal(visibleMapNote(920, 1, 'full'), undefined)
  assert.equal(visibleMapNote(920, 2, 'full'), mapNote(920))
  assert.equal(visibleMapNote(406, 2, 'full').groups.length, 1)
})

test('本次阅览塔楼的声音位置只显示该章允许的说明', () => {
  const towerVoice = positionIndex('yAge70BMrPjmioGPCQegG')
  const destination = mapPositionDestination(towerVoice, '', 'zh')
  const level = unlockTier(destination)
  assert.equal(level, 2)
  const note = visibleMapNote(destination.point, level, 'first', true)
  assert.deepEqual(note.title, ['获得偏执之声', 'Gain Paranoid'])
  assert.equal(note.groups.length, 1)
  assert.deepEqual(note.groups[0].voices[0].title, ['偏执的声音', 'Voice of the Paranoid'])

  const companion = positionIndex('OYYRw0c9FCiK9CRKSHFGN')
  const apotheosis = mapPositionDestination(companion, 'tower', 'en')
  const later = visibleMapNote(apotheosis.point, unlockTier(apotheosis), 'first', true)
  assert.match(later.groups[1].lead[0], /塔楼章拿过刀.*成神/)
  assert.match(later.groups[1].lead[1], /Taking the blade in the Tower.*Apotheosis/)
})

test('场景说明保留长句及声音变化的原文依据', () => {
  assert.equal(mapNote(188).groups[0].lead[0].split('这是你应得的').length - 1, 8)
  assert.equal(mapNote(103).kind, 'voice')
  assert.match(mapNote(103).groups[0].voices[0].title[1], /Smitten/)
  const condition = mapNote(935)
  assert.match(condition.groups[0].lead[0], /你好美/)
  assert.deepEqual(
    mapNoteLinks(condition.groups[0], 3).map(({ point }) => point),
    [405, 934],
  )
  const delivery = mapNote(560)
  assert.match(delivery.groups[0].lead[1], /opens the finale/)
  assert.match(mapNote(262).groups[0].lead[0], /重置持刀状态/)
  assert.equal(mapNoteLinks(mapNote(390).groups[0], 2)[0].point, 256)
})

test('搜索按语言与当前阅读权限提供图例标题和声音别名', () => {
  assert.match(mapNoteSearchText(915, 4, 'full', 'zh'), /路线锁定机制/)
  assert.match(mapNoteSearchText(920, 2, 'full', 'en'), /Smitten Voice of the Smitten/)
  assert.equal(mapNoteSearchText(915, 3, 'full', 'zh'), '')
  assert.equal(mapNoteSearchText(915, 4, 'collect', 'zh'), '')
})
