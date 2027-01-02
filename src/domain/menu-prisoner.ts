import type { MapConditions } from './map-path.ts'
import type { Pair } from './catalog.ts'
import {
  menuKey,
  type MenuOption,
  type MenuPlan,
  type MenuGroupSpec,
  type MenuRule,
  type MenuQuery,
} from './menu-spec.ts'

const prisonerBlade: readonly string[] = ['prisoner_1_start:451', 'prisoner_1_start:464']
// 空手下楼会停在取刀菜单。两句回应都能回到囚徒身边，其中一条还要再下楼。
export const prisonerDescent: { downstairs: string; menus: readonly (readonly string[])[] } = {
  downstairs: prisonerBlade[1]!,
  menus: [['prisoner_1_start:494', 'prisoner_1_start:514'], ['prisoner_1_start:529']],
}
const prisonerSit: string = 'prisoner_1_encounter:71'
const prisonerSeats: readonly string[] = ['prisoner_1_encounter:92', 'prisoner_1_encounter:106']
const prisonerAttack: string = 'prisoner_1_encounter:113'
const prisonerDoor: string = 'prisoner_1_encounter:1542'
const prisonerReply: string = 'prisoner_1_encounter:1587'
const askSkeptic: string = 'prisoner_1_encounter:1614'
const acceptReward: string = 'prisoner_1_encounter:1622'
const askForAlternative: string = 'prisoner_1_encounter:1683'
const giveBladeToSkeptic: string = 'prisoner_1_encounter:1695'
const refuseSkeptic: string = 'prisoner_1_encounter:1704'
const useBladeOnSelf: string = 'prisoner_1_encounter:1701'

const cageProceed: string = 'cage:427'
const cageCabin: readonly string[] = [cageProceed, 'cage:490', 'cage:594']
const cageToss: readonly string[] = ['cage:153', 'cage:295', 'cage:317', 'cage:327']
const cageDisarm: readonly string[] = ['cage:733', 'cage:978', 'cage:1211', 'cage:1799', 'cage:1856']
const cageTakePrincess: string = 'cage:1981'
const cageHoldChain: string = 'cage:2041'
const cageQuestionFreedom: string = 'cage:2145'
const cageStepOutside: string = 'cage:2182'
const cageDropPrincess: string = 'cage:2279'
const cageForestSave: Pair = [
  '加入牢笼时需要崩坏或受骗之声。若遇到偏执，请读回怀疑之声打断虚假结局后的存档。',
  'Enter the Cage with the Broken or the Cheated. If you have the Paranoid, reload after the Skeptic interrupts the false ending.',
]
const cageUnarmedTargets: ReadonlySet<string> = new Set([
  'cage_11',
  'cage_12',
  'cage_13',
  'cage_14',
  'cage_15',
  'cage_18',
  'cage_19',
  'cage_20',
  'ACH_CAGE',
  'ACH_CAGE_FREE',
  'ACH_CAGE_DROP',
])

export const cageCutTargets: ReadonlySet<string> = new Set(['cage_16', 'cage_17', 'ACH_CAGE_RIDDLE'])
const cageArmedTargets: ReadonlySet<string> = new Set([
  'cage_1',
  'cage_2',
  'cage_3',
  'cage_4',
  'cage_5',
  'cage_6',
  'cage_7',
  'cage_8',
  'cage_9',
  'cage_10',
  ...cageCutTargets,
  'ACH_CAGE_TRAP',
])

const cageChainStart: readonly MenuOption[] = [
  {
    id: cageTakePrincess,
    when: ['在抱起她之前存档', 'Save before taking her from the cage'],
  },
  {
    id: cageHoldChain,
    when: ['等铁链出现后，在抓住前另存一份', 'When the chain appears, save again before taking hold'],
  },
]
const cageFinalSave: Pair = ['在门边决定之前存档', 'Save at the door before deciding']

export const prisonerRules: readonly MenuRule[] = [
  {
    picks: [...prisonerBlade, prisonerSit],
    required: [...prisonerSeats, prisonerAttack],
    groups: [
      { kind: 'sequence', options: [...prisonerBlade, prisonerSit] },
      {
        kind: 'choose',
        title: ['和她坐在一起后，决定距离', 'After choosing to sit with her, decide how close'],
        options: prisonerSeats,
      },
    ],
    help: [
      '选择距离前存档。若把刀交给她，等到出现离开地下室的选择，再另存一份。',
      'Save before choosing where to sit. If you give her the blade, save again when you can choose whether to leave the basement.',
    ],
  },
  {
    picks: [
      ...prisonerBlade,
      prisonerSit,
      'prisoner_1_encounter:92',
      'prisoner_1_encounter:405',
      'prisoner_1_encounter:574',
      'prisoner_1_encounter:1054',
    ],
    required: ['prisoner_1_encounter:1013'],
    groups: [
      {
        kind: 'sequence',
        options: [
          ...prisonerBlade,
          prisonerSit,
          'prisoner_1_encounter:92',
          'prisoner_1_encounter:405',
          'prisoner_1_encounter:574',
        ],
      },
      {
        kind: 'choose',
        title: ['把刀交给她后，任选一项', 'After giving her the blade, choose either response'],
        options: ['prisoner_1_encounter:1054', 'prisoner_1_encounter:1013'],
      },
    ],
  },
  {
    picks: [prisonerDoor, prisonerReply, askSkeptic, 'prisoner_1_encounter:1727'],
    required: [acceptReward, useBladeOnSelf],
    groups: [
      { kind: 'sequence', options: [prisonerDoor, prisonerReply, askSkeptic] },
      {
        kind: 'single',
        alternative: true,
        title: ['直接听从怀疑之声', 'Follow the Skeptic’s advice immediately'],
        options: ['prisoner_1_encounter:1727'],
      },
      {
        kind: 'sequence',
        alternative: true,
        title: ['或先接受奖励', 'Or accept the reward first'],
        options: [
          acceptReward,
          {
            id: useBladeOnSelf,
            when: ['等怀疑之声打断虚假结局', 'Wait for the Skeptic to interrupt the false ending'],
          },
        ],
      },
    ],
  },
  {
    picks: [cageTakePrincess, cageHoldChain],
    groups: [{ kind: 'sequence', options: cageChainStart }],
  },
  {
    picks: [cageTakePrincess, cageHoldChain, cageStepOutside],
    groups: [
      { kind: 'sequence', options: [...cageChainStart, { id: cageStepOutside, when: cageFinalSave }] },
    ],
  },
  {
    picks: [cageTakePrincess, cageHoldChain, cageQuestionFreedom, cageDropPrincess],
    groups: [
      {
        kind: 'sequence',
        options: [
          ...cageChainStart,
          {
            id: cageQuestionFreedom,
            when: [
              '先探究自由意志，解锁抛下她的选择',
              'First explore free will to unlock the option to drop her',
            ],
          },
          { id: cageDropPrincess, when: cageFinalSave },
        ],
      },
    ],
  },
]

const sitBack: ReadonlySet<string> = new Set([
  'prisoner_3',
  'prisoner_4',
  'prisoner_5',
  'prisoner_6',
  'prisoner_7',
  'prisoner_8',
  'prisoner_11',
  'ACH_PRISONER_SLAY',
  'prisoner_13',
  'prisoner_14',
  'prisoner_15',
  'prisoner_16',
  'prisoner_17',
  'ACH_PRISONER_FULL',
  'ACH_PRISONER_HEAD',
  'ACH_PRISONER_FREE',
  'ACH_PRISONER_STUCK',
])
const sitClose: ReadonlySet<string> = new Set(['prisoner_9', 'prisoner_10', 'ACH_PRISONER_RESTLESS'])
const downstairs: ReadonlySet<string> = new Set(['prisoner_1', 'prisoner_2'])
export function prisonerMenu(
  { context, choices, labels, picksKey, resolve }: MenuQuery,
  facts: MapConditions,
): MenuPlan | undefined {
  const target: string = context.track?.id ?? ''
  if (
    picksKey === menuKey([...prisonerBlade, prisonerSit]) &&
    prisonerSeats.every((id: string): boolean => labels.has(id))
  ) {
    const taken: readonly string[] = [...prisonerSeats, prisonerAttack]
    if (downstairs.has(target))
      return resolve([{ kind: 'sequence', options: prisonerBlade }], undefined, taken)
    if (sitClose.has(target) || sitBack.has(target)) {
      const seat: string = sitClose.has(target) ? prisonerSeats[1]! : prisonerSeats[0]!
      return resolve(
        [{ kind: 'sequence', options: [...prisonerBlade, prisonerSit, { id: seat, showOutcome: false }] }],
        undefined,
        taken,
      )
    }
  }

  const cageTarget: string =
    context.key === 'cage' && context.origin === 'prisoner' ? (context.track?.id ?? '') : ''
  const wantsCageEscape: boolean = cageUnarmedTargets.has(cageTarget)
  if (
    choices.pickIds.includes(giveBladeToSkeptic) &&
    labels.has(refuseSkeptic) &&
    labels.has(useBladeOnSelf)
  ) {
    if (cageCutTargets.has(cageTarget)) {
      return resolve(
        [
          {
            kind: 'sequence',
            options: [prisonerDoor, prisonerReply, askSkeptic, acceptReward, useBladeOnSelf],
          },
        ],
        [
          '带偏执之声进入牢笼。先开口打招呼，才能按他的提示开始割断束缚。',
          'Bring the Paranoid into the Cage. Say hello first to follow his advice and start cutting.',
        ],
        [giveBladeToSkeptic, refuseSkeptic, askForAlternative],
      )
    }
    const voiceChoices: MenuOption[] = [
      { id: giveBladeToSkeptic, when: ['带崩坏之声', 'Bring the Broken'] },
      {
        id: refuseSkeptic,
        when: ['带受骗之声；可直接选这项', 'Bring the Cheated; you can select this immediately'],
      },
    ]
    if (!wantsCageEscape)
      voiceChoices.push({ id: useBladeOnSelf, when: ['带偏执之声', 'Bring the Paranoid'] })
    return resolve(
      [
        { kind: 'sequence', options: [prisonerDoor, prisonerReply, askSkeptic, acceptReward] },
        {
          kind: 'single',
          title: [
            '若想把刀交给怀疑之声，先问还有没有别的办法',
            'To give the blade to the Skeptic, first ask if there is another way',
          ],
          options: [askForAlternative],
        },
        {
          kind: 'choose',
          title: wantsCageEscape
            ? ['选择一种允许在林中丢刀的走法', 'Choose a path that lets you discard the blade in the woods']
            : ['决定如何离开虚假结局', 'Decide how to leave the false ending'],
          options: voiceChoices,
        },
      ],
      wantsCageEscape ? cageForestSave : undefined,
      wantsCageEscape ? [useBladeOnSelf] : [],
    )
  }

  if (choices.pickIds.includes(cageProceed) && cageToss.every((id: string): boolean => labels.has(id))) {
    const depart: MenuGroupSpec = {
      kind: 'sequence',
      title: ['前往小屋并接近镜子', 'Go to the cabin and approach the mirror'],
      options: cageCabin,
    }
    const tossBlade: MenuGroupSpec = {
      kind: 'sequence',
      title: [
        '走空手路线时，带崩坏或受骗之声，在林中丢刀',
        'For the unarmed path, discard the blade in the woods with the Broken or the Cheated',
      ],
      options: cageToss.map((id: string): MenuOption => ({ id, showOutcome: false })),
    }
    const talkUnarmed: MenuGroupSpec = {
      kind: 'sequence',
      title: ['空手下楼后，按顺序回应', 'After going downstairs unarmed, reply in order'],
      options: cageDisarm.map((id: string): MenuOption => ({ id, showOutcome: false })),
    }
    if (cageArmedTargets.has(cageTarget)) return resolve([depart], undefined, [...cageToss, ...cageDisarm])
    if (wantsCageEscape) return resolve([tossBlade, depart, talkUnarmed], cageForestSave)
    if (facts.traitParanoid) return resolve([depart], undefined, [...cageToss, ...cageDisarm])
    return resolve(
      [
        {
          ...tossBlade,
          alternative: true,
          options: [...tossBlade.options, ...depart.options, ...talkUnarmed.options],
        },
        { ...depart, alternative: true, title: ['带着利刃前往小屋', 'Take the blade to the cabin'] },
      ],
      cageForestSave,
    )
  }
}
