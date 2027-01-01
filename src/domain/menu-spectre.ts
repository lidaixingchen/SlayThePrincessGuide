import type { Pair } from './catalog.ts'
import {
  bladeGroups,
  menuKey,
  type MenuOption,
  type MenuPlan,
  type MenuGroupSpec,
  type MenuRule,
  type MenuQuery,
} from './menu-spec.ts'

const possessedUpstairs: readonly string[] = [
  'spectre_encounter:1287',
  'spectre_encounter:1533',
  'spectre_encounter:1542',
]
const possessedDownstairs: string = 'spectre_encounter:1284'
const possessedBladeGroups: readonly MenuGroupSpec[] = [
  {
    kind: 'single',
    blade: 'armed',
    title: ['楼下已经持刀', 'Armed downstairs'],
    options: [possessedDownstairs],
  },
  {
    kind: 'sequence',
    blade: 'unarmed',
    title: ['楼下仍然空手', 'Unarmed downstairs'],
    options: possessedUpstairs,
  },
]
const spectreApproach: readonly string[] = ['spectre_1_start:221', 'spectre_1_start:258']
const spectreBlade: string = 'spectre_1_start:422'
const spectreBasement: string = 'spectre_1_start:433'
const spectreWait: string = 'spectre_encounter:113'
const spectreGrab: string = 'spectre_encounter:75'
const spectreStrike: string = 'spectre_encounter:45'
const hostileRequest: string = 'spectre_hostile:90'
const hostileRefusal: string = 'spectre_hostile:199'
const friendlyPossession: readonly string[] = ['spectre_encounter:431', 'spectre_encounter:569']
const spectreMeetAtCabin: readonly string[] = [...spectreApproach, spectreBasement]
const hostileMeeting: readonly string[] = [
  spectreBlade,
  spectreBasement,
  spectreStrike,
  spectreGrab,
  hostileRequest,
]
const spectreLastSilence: string = 'spectre_encounter:1910'
const spectreHeart: readonly string[] = ['spectre_encounter:1776', 'spectre_encounter:1821']
const heartChoice: MenuGroupSpec = {
  kind: 'choose',
  title: ['仍持刀时，在她捏碎心脏前选择', 'If armed, choose before she crushes your heart'],
  options: spectreHeart.map((id: string): MenuOption => ({ id, bladeBefore: 'armed', optional: true })),
}
const spectreFriendlyGoals: ReadonlySet<string> = new Set([
  'spectre_6',
  'spectre_7',
  'spectre_8',
  'spectre_13',
  'spectre_15',
  'spectre_16',
  'spectre_17',
  'ACH_SPECTRE',
  'ACH_SPECTRE_EXORCIST',
  'ACH_SPECTRE_HITCH',
])
const spectreHostileGoals: ReadonlySet<string> = new Set(['spectre_9', 'spectre_10', 'ACH_SPECTRE_HEART'])
const dragonIntro: readonly string[] = [
  'dragon:192',
  'dragon:240',
  'dragon:608',
  'dragon:854',
  'dragon:834',
  'dragon:794',
  'dragon:980',
]
const tellIdentity: string = 'dragon:1067'
const hideIdentity: string = 'dragon:1076'
const deferIdentity: string = 'dragon:1084'

const spectreCabin: [MenuGroupSpec, MenuGroupSpec] = bladeGroups(spectreBlade, spectreBasement)
const spectreWalkToCabin: MenuGroupSpec = {
  kind: 'sequence',
  title: ['前往小屋', 'Go to the cabin'],
  options: spectreApproach,
}
const spectreConfrontation: readonly [MenuGroupSpec, MenuGroupSpec] = [
  { ...spectreCabin[0], options: [...spectreCabin[0].options, spectreStrike] },
  { ...spectreCabin[1], kind: 'sequence', options: [...spectreCabin[1].options, spectreGrab] },
]
const dragonOpening: MenuGroupSpec = {
  kind: 'sequence',
  title: ['等待来人', 'Wait for the visitor'],
  options: [
    { id: 'dragon:192', when: ['刚醒来时', 'When you first wake up'] },
    'dragon:240',
    'dragon:608',
    'dragon:854',
    { id: 'dragon:834', when: ['她问以前的标题时', 'When she asks about the earlier titles'] },
    { id: 'dragon:794', when: ['她说出新标题后', 'After she gives the new title'] },
    { id: 'dragon:980', when: ['听见门响后', 'After you hear the door'] },
  ],
}
const dragonIdentityTitle: Pair = ['来人走到面前时', 'When the visitor reaches you']
const repeatedIdentityQuestion: number = 5

export const spectreRules: readonly MenuRule[] = [
  {
    picks: [spectreBasement, spectreWait, ...friendlyPossession],
    required: [spectreBlade],
    groups: [...spectreCabin, { kind: 'sequence', options: [spectreWait, ...friendlyPossession] }],
  },
  {
    picks: ['dragon:192', 'dragon:240', 'dragon:608', 'dragon:360'],
    groups: [
      {
        kind: 'sequence',
        options: [
          'dragon:192',
          'dragon:240',
          'dragon:608',
          {
            id: 'dragon:360',
            repeat: repeatedIdentityQuestion,
            when: ['连续选这句话五次', 'Choose this line five times in a row'],
          },
        ],
      },
    ],
  },
  {
    picks: possessedUpstairs,
    required: [possessedDownstairs],
    groups: possessedBladeGroups,
  },
  {
    picks: [...friendlyPossession, ...possessedUpstairs],
    required: [possessedDownstairs],
    groups: [
      { kind: 'sequence', title: ['与幽灵交谈', 'Talk to the Spectre'], options: friendlyPossession },
      ...possessedBladeGroups,
    ],
  },

  {
    picks: spectreMeetAtCabin,
    required: [spectreBlade, spectreWait, spectreGrab, spectreStrike],
    groups: [
      spectreWalkToCabin,
      ...spectreCabin,
      {
        kind: 'choose',
        title: ['初见幽灵', 'Meeting the Spectre'],
        options: [
          spectreWait,
          { id: spectreGrab, when: ['空手时', 'If unarmed'] },
          { id: spectreStrike, when: ['持刀时', 'If armed'] },
        ],
      },
    ],
  },
  {
    picks: hostileMeeting,
    groups: [
      ...spectreConfrontation,
      { kind: 'single', title: ['她回应后', 'After her response'], options: [hostileRequest] },
    ],
  },
  {
    picks: [...hostileMeeting, hostileRefusal],
    groups: [
      ...spectreConfrontation,
      {
        kind: 'sequence',
        title: ['她回应后', 'After her response'],
        options: [hostileRequest, hostileRefusal],
      },
    ],
  },
  {
    picks: [spectreLastSilence, ...spectreHeart],
    groups: [{ kind: 'single', options: [spectreLastSilence] }, heartChoice],
  },
  {
    picks: [hostileRequest, hostileRefusal, spectreLastSilence, ...spectreHeart],
    groups: [
      { kind: 'sequence', options: [hostileRequest, hostileRefusal, spectreLastSilence] },
      heartChoice,
    ],
  },
  ...(
    [
      [tellIdentity, 'dragon:1259'],
      [hideIdentity, 'dragon:1417'],
    ] as const
  ).map(
    ([identity, lastResponse]: readonly [string, string]): MenuRule => ({
      picks: [...dragonIntro, identity, 'dragon:1167', lastResponse],
      groups: [
        dragonOpening,
        {
          kind: 'sequence',
          title: dragonIdentityTitle,
          options: [
            identity,
            { id: 'dragon:1167', when: ['来人沉默时', 'When the visitor falls silent'] },
            { id: lastResponse, when: ['他们商议时', 'While they talk among themselves'] },
          ],
        },
      ],
    }),
  ),
]
export function spectreMenu({
  context,
  picksKey,
  alternatives,
  labels,
  resolve,
}: MenuQuery): MenuPlan | undefined {
  if (
    picksKey === menuKey([...dragonIntro, hideIdentity]) &&
    alternatives.has(tellIdentity) &&
    alternatives.has(deferIdentity)
  ) {
    const identity: string | undefined =
      context.track?.id === 'dragon_5'
        ? tellIdentity
        : context.track?.id === 'dragon_6'
          ? hideIdentity
          : undefined
    return resolve(
      [
        dragonOpening,
        identity
          ? { kind: 'single', title: dragonIdentityTitle, options: [{ id: identity, showOutcome: false }] }
          : {
              kind: 'choose',
              title: dragonIdentityTitle,
              options: [tellIdentity, hideIdentity, deferIdentity],
            },
      ],
      undefined,
      [tellIdentity, hideIdentity, deferIdentity],
    )
  }

  if (
    picksKey === menuKey(spectreMeetAtCabin) &&
    [spectreBlade, spectreWait, spectreGrab, spectreStrike].every((id: string): boolean =>
      labels.has(id),
    ) &&
    context.key === 'spectre' &&
    context.track
  ) {
    const goal: string = context.track.id
    if (spectreFriendlyGoals.has(goal)) {
      return resolve([
        spectreWalkToCabin,
        ...spectreCabin,
        { kind: 'single', options: [{ id: spectreWait, showOutcome: false }] },
      ])
    }
    if (spectreHostileGoals.has(goal)) return resolve([spectreWalkToCabin, ...spectreConfrontation])
    if (goal === 'spectre_14') return resolve([spectreWalkToCabin, spectreConfrontation[0]])
  }
}
