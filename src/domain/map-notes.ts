import facts from '../data/facts.json' with { type: 'json' }
import { asPair, chapter, chapterTier, FINALE, START } from './catalog.ts'
import type { Language, Pair, Tier } from './catalog.ts'
import { caption, visible, voices } from './navigation.ts'
import type { Voice } from './navigation.ts'
import { positionBinding, positionIndex, stablePosition } from './map-positions.ts'
import type { PositionId } from './map-positions.ts'
import type { ReadingMode } from './reading.ts'
import {
  bladeConditions,
  finaleMemory,
  galleryOverview,
  lockingRules,
  noteText,
  returnRules,
  voiceAliases,
  voiceConditions,
  voiceIntro,
} from '../i18n/map-notes.ts'
import type { NoteRule } from '../i18n/map-notes.ts'
import { searchText } from '../i18n/search.ts'

type NoteKind = 'legend' | 'detail' | 'state' | 'voice'
type NoteLink = PositionId | { id: PositionId; label: Pair }
type NoteVoice = { alias: Pair; title: Pair; context?: Pair }
export interface MapNoteSection {
  minLevel?: Tier
  title?: Pair
  lead?: Pair
  rules?: readonly NoteRule[]
  voices?: readonly NoteVoice[]
  links?: readonly NoteLink[]
}
export interface MapNote {
  id: PositionId
  kind: NoteKind
  title: Pair
  groups: readonly MapNoteSection[]
}
interface MapNoteLink {
  point: number
  label: Pair
}

const DRAGON_POSSESSION: PositionId = '3gwXEJ0j0FTOv_4xXGXmb'
const DRAGON_OPENING: PositionId = 'EMeLUMUaGjaZ_Plngs3-J'
const LONG_QUIET: PositionId = '_3sScMbejjIfV6lMGLoD9'
const EMPTY_RETURNS: PositionId = 'a_wx47hYiJlu33-hXyWn4'
const SPECIAL_ACHIEVEMENTS: PositionId = 'yJ3B-jzr1ug2YaEFa1cYD'
const ACHIEVEMENT_INDEX: PositionId = 'K_M5XoBQQiFa4tTvdXAs0'
const MEMORY_GALLERY: PositionId = 'tHz2mRuSydzOr5kG4fTno'
const VOICE_GLOSSARY: PositionId = 'fdT5T-xLWjnPel5ihpy8B'

const THORN_VOICE: PositionId = 'z_MzwbrWrEHFZUhDUHjNI'
const THORN_SMITTEN: PositionId = '3O0IrevJQPyWU1rJaRQG7'
const THORN_CHEATED: PositionId = 'yoz255oJf0jV05H3HVyV5'
const THORN_RESCUE: PositionId = '6Fk6DZZukReBjumuYtBLw'
const CAGE_DROP_BLADE: PositionId = 'SnEDEeXISJ7uJO9akpNY8'
const DAMSEL_STAY: PositionId = 'gw6TAkxjr_Un8ZuBkEcUv'
const APOTHEOSIS: PositionId = '4u0r5rgH6hLVzoRQxqgIT'
const DELIVERY_COUNT: PositionId = 'JCOOOM5MpB4fwle71TYif'
const DEN_TAKE_BLADE: PositionId = 'moMVmpsNTNeo7HGIfr0LT'
const WITCH_OFFER_BLADE: PositionId = 'rb6TJHyGI-NtX_zecPLoD'

function captionPair(id: PositionId): Pair {
  const anchor: number = positionBinding(positionIndex(id)!)!.caption
  return [caption(anchor, 'zh'), caption(anchor, 'en')]
}

function formatPair(text: Pair, format: (text: string, language: Language) => string): Pair {
  return [format(text[0], 'zh'), format(text[1], 'en')]
}

function prose(text: string, language: Language): string {
  return text
    .split('\n')
    .map((line: string): string => line.trim())
    .join(language === 'zh' ? '' : ' ')
}

function titleOf(id: PositionId): Pair {
  return formatPair(captionPair(id), (text: string): string => text.split('\n')[0]!)
}

function captionBody(id: PositionId): Pair {
  return formatPair(captionPair(id), prose)
}

function groupBody(id: PositionId, paragraph: number): Pair {
  return formatPair(captionPair(id), (text: string, language: Language): string =>
    prose(text.split('\n\n')[paragraph]!, language),
  )
}

function bulletBody(id: PositionId): Pair {
  return formatPair(captionBody(id), (text: string): string => text.replace(/^[-·•]\s*/u, ''))
}

function voiceRow(voice: Voice, legend: boolean = false): NoteVoice {
  return {
    alias: voiceAliases[voice.key]!,
    title: voice.title,
    context: legend ? (voice.key === START ? noteText.nearbyHero : chapter(voice.key).title) : undefined,
  }
}

function voiceRows(...keys: string[]): NoteVoice[] {
  return voices
    .filter((voice: Voice): boolean => keys.includes(voice.key))
    .map((voice: Voice): NoteVoice => voiceRow(voice))
}

export const mapLegend: readonly MapNote[] = [
  {
    id: LONG_QUIET,
    kind: 'legend',
    title: titleOf(LONG_QUIET),
    groups: [{ rules: lockingRules }],
  },
  {
    id: EMPTY_RETURNS,
    kind: 'legend',
    title: titleOf(EMPTY_RETURNS),
    groups: [{ rules: returnRules }],
  },
  {
    id: SPECIAL_ACHIEVEMENTS,
    kind: 'legend',
    title: noteText.achievements,
    groups: [{ lead: captionBody(SPECIAL_ACHIEVEMENTS) }],
  },
  {
    id: ACHIEVEMENT_INDEX,
    kind: 'legend',
    title: noteText.achievementIndex,
    groups: [{ rules: [{ text: bulletBody(ACHIEVEMENT_INDEX) }] }],
  },
  {
    id: MEMORY_GALLERY,
    kind: 'legend',
    title: noteText.gallery,
    groups: [{ lead: galleryOverview }, { minLevel: chapterTier(FINALE), lead: finaleMemory }],
  },
  {
    id: VOICE_GLOSSARY,
    kind: 'legend',
    title: titleOf(VOICE_GLOSSARY),
    groups: [
      {
        lead: voiceIntro,
        voices: voices.map((voice: Voice): NoteVoice => voiceRow(voice, true)),
      },
    ],
  },
]

const notes: Map<PositionId, MapNote> = new Map(
  mapLegend.map((note: MapNote): [PositionId, MapNote] => [note.id, note]),
)
function addNote(
  id: PositionId,
  kind: NoteKind,
  groups: readonly MapNoteSection[],
  title: Pair = captionBody(id),
): void {
  notes.set(id, { id, kind, title, groups })
}

addNote(
  DRAGON_POSSESSION,
  'detail',
  [
    {
      title: noteText.beforePossession,
      lead: groupBody(DRAGON_POSSESSION, 1),
      links: ['eiixXotltGMj1OOEa6hrX', 'GiSjdWry2XWaChz4aCpsZ'],
    },
    {
      title: noteText.afterPossession,
      lead: noteText.possessionLocation,
      links: [
        { id: 'EZt4RVWM7twBOgg3pPrkq', label: noteText.downstairs },
        { id: 'aJr1DMJoVx3iUTSfZr4Z3', label: noteText.upstairs },
      ],
    },
  ],
  titleOf(DRAGON_POSSESSION),
)
addNote(DRAGON_OPENING, 'detail', [{ lead: captionPair(DRAGON_OPENING) }], noteText.repetition)
addNote(DELIVERY_COUNT, 'state', [{ lead: captionPair(DELIVERY_COUNT) }], noteText.delivery)
addNote(DEN_TAKE_BLADE, 'state', [{ lead: bladeConditions.den }], noteText.denBlade)
addNote(
  WITCH_OFFER_BLADE,
  'state',
  [{ lead: bladeConditions.witch, links: ['DN9xZ5iI0wj0MOTE9U2yA'] }],
  noteText.witchBlade,
)

const captionNotes: Readonly<Record<PositionId, NoteKind>> = {
  'fD8vEYnEM-XHCI3Da-7fm': 'state', // 空手返回
  '3HqsdMqTOvtHPJRXRuuQ_': 'state', // 最终小屋的首位容器
  NVXVEgQSjuOAjLevZil4k: 'voice', // 剃刀的声音顺序
  YRSPfotY304g4KQBb5zs7: 'voice', // 荒野的声音变体
}
for (const [id, kind] of Object.entries(captionNotes)) {
  addNote(id, kind, [{ lead: captionPair(id) }], titleOf(id))
}

const thorn: MapNoteSection = {
  lead: voiceConditions.thorn,
  links: ['4kD7FY-Cc4pnElbS7CH4N', 's_Znwq_NqWIQ2rQNTEEXG'],
  voices: voiceRows('damsel', 'razor'),
}
for (const id of [THORN_VOICE, THORN_RESCUE]) {
  addNote(id, 'voice', [thorn])
}
addNote(THORN_SMITTEN, 'voice', [
  { voices: voiceRows('damsel') },
  { ...thorn, minLevel: chapterTier('thorn'), voices: undefined },
])
addNote(THORN_CHEATED, 'voice', [
  { voices: voiceRows('razor') },
  { ...thorn, minLevel: chapterTier('thorn'), voices: undefined },
])

const cageRule: (typeof facts)[number] = facts.find(
  (entry: (typeof facts)[number]): boolean =>
    entry.key === 'cage' && entry.anchor === positionBinding(positionIndex(CAGE_DROP_BLADE)!)!.caption,
)!
addNote(
  CAGE_DROP_BLADE,
  'state',
  [
    {
      lead: [cageRule.body[0]!, cageRule.body[1]!],
      voices: voiceRows('tower', 'razor', 'nightmare'),
      links: ['flt4CujLip7CsTPRRtesP', 'v_-YE4beKTqiTNDVYQz0'],
    },
  ],
  [cageRule.title[0]!, cageRule.title[1]!],
)

const staying: MapNoteSection = {
  minLevel: chapterTier('happy'),
  lead: voiceConditions.happy,
  links: [DAMSEL_STAY, 'gGVS_6ebeEwAGPZxsCBj-'],
}
addNote('DAlnbX1DlNYoS4pr7bCO3', 'voice', [{ voices: voiceRows('prisoner') }, staying])
addNote('6x8vM1LShs9DL4PeLZnfY', 'voice', [{ voices: voiceRows('witch') }, staying])

const companions: MapNoteSection = {
  minLevel: chapterTier('apotheosis'),
  lead: voiceConditions.apotheosis,
  links: [APOTHEOSIS],
}
for (const id of ['yAge70BMrPjmioGPCQegG', 'OYYRw0c9FCiK9CRKSHFGN']) {
  addNote(id, 'voice', [{ voices: voiceRows('nightmare') }, companions])
}
for (const id of ['ueNB9LqRypWq3YfEC8c8Q', 'jlO-Wu2mg4Em0MzrJSmTG']) {
  addNote(id, 'voice', [{ voices: voiceRows('stranger') }, companions])
}

const compoundVoices: Readonly<Record<PositionId, readonly string[]>> = {
  WnTCHBscHm1Rw3pCfT1I9: voices.map((voice: Voice): string => voice.key),
  _Nz_vLfH6s4EhIuAtBcjh: ['stranger', 'tower', 'nightmare'],
  'u22BTzF8G1wE7QckFru-s': ['beast', 'adversary', 'tower', 'nightmare'],
  osbdrKnO580PBOrV5hAhn: ['damsel', 'razor', 'spectre'],
  'XZg98r-VXDB0Tg1l4DbNW': ['damsel'],
  qZoo89xOspmDiXnFuI2VP: ['nightmare'],
  oev6Vjhv7XWyvMKoJSxP4: ['razor'],
  AK6NIduMmf0zn62jqzTU4: ['razor'],
}
for (const [id, keys] of Object.entries(compoundVoices)) {
  addNote(id, 'voice', [{ voices: voiceRows(...keys) }])
}

const voiceAnchors: ReadonlyMap<number, Voice> = new Map(
  voices
    .filter((voice: Voice): boolean => voice.key !== START)
    .map((voice: Voice): [number, Voice] => [voice.anchor, voice]),
)

export function mapNote(point: number): MapNote | undefined {
  const id: PositionId | undefined = stablePosition(point)
  if (id === undefined) return undefined
  const explicit: MapNote | undefined = notes.get(id)
  if (explicit !== undefined) return explicit
  const voice: Voice | undefined = voiceAnchors.get(positionBinding(point)!.caption)
  if (voice === undefined) return undefined
  return { id, kind: 'voice', title: captionBody(id), groups: [{ voices: [voiceRow(voice)] }] }
}

export function visibleMapNote(
  point: number,
  level: Tier,
  mode: ReadingMode,
  revealed: boolean = false,
): MapNote | undefined {
  if (!visible(point, level) || (mode !== 'full' && !revealed)) return undefined
  const note: MapNote | undefined = mapNote(point)
  if (note === undefined) return undefined
  const groups: MapNoteSection[] = note.groups.filter(
    (group: MapNoteSection): boolean => group.minLevel === undefined || group.minLevel <= level,
  )
  return groups.length === note.groups.length ? note : { ...note, groups }
}

export function mapNoteLinks(group: MapNoteSection, level: Tier): MapNoteLink[] {
  return (group.links ?? []).flatMap((link: NoteLink): MapNoteLink[] => {
    const id: PositionId = typeof link === 'string' ? link : link.id
    const point: number | undefined = positionIndex(id)
    if (point === undefined || !visible(point, level)) return []
    return [{ point, label: typeof link === 'string' ? captionBody(id) : link.label }]
  })
}

export function mapNoteSearchText(
  point: number,
  level: Tier,
  mode: ReadingMode,
  language: Language,
): string {
  const note: MapNote | undefined = visibleMapNote(point, level, mode)
  if (note === undefined) return ''
  const terms: Pair[] = [note.title]
  if (note.id === LONG_QUIET) terms.push(searchText.routeLocking)
  for (const group of note.groups) {
    if (group.title) terms.push(group.title)
    if (group.lead) terms.push(group.lead)
    for (const rule of group.rules ?? []) {
      terms.push(rule.text)
      if (rule.example) terms.push(rule.example)
    }
    for (const voice of group.voices ?? []) {
      const definition: Voice | undefined = voices.find(
        (item: Voice): boolean => item.title === voice.title,
      )
      if (definition && chapterTier(definition.key) <= level) terms.push(voice.alias, voice.title)
    }
  }
  return terms.map((term: Pair): string => asPair(term, language)).join(' ')
}
