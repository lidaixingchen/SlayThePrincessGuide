import type { WalkContext } from './walk-progress.ts'
import {
  bladeGroups,
  descendUnarmed,
  alreadyArmed,
  menuOptionId,
  type MenuPlan,
  type MenuGroupSpec,
  type MenuRule,
  type MenuQuery,
  type BladeState,
} from './menu-spec.ts'

export const woodsCabin: string = 'script:1625'
export const woodsLeave: string = 'script:1628'
export const chapterOneBlade: string = 'script:2125'
export const chapterOneBasement: string = 'script:2139'
const armedConversation = 'basement_1_knife:147'
const firstMeeting: readonly MenuGroupSpec[] = [
  {
    kind: 'single',
    blade: 'armed',
    title: ['持刀走下楼梯', 'With the blade on the stairs'],
    options: [{ id: 'basement_1_knife:55', bladeAfter: 'armed' }],
  },
  {
    kind: 'choose',
    blade: 'armed',
    title: ['公主质问时，选一种回应', 'When she confronts you, choose one'],
    options: [armedConversation, 'basement_1_knife:159'],
  },
  {
    kind: 'choose',
    blade: 'armed',
    after: armedConversation,
    title: ['若选择交谈，再决定是否放下刀', 'If you choose to talk, decide whether to drop the blade'],
    options: [{ id: 'basement_1_knife:172', bladeAfter: 'unarmed' }, 'basement_1_knife:187'],
  },
  {
    kind: 'single',
    blade: 'unarmed',
    title: ['空手走下楼梯', 'Empty-handed on the stairs'],
    options: [{ id: 'basement_1_empty:64', bladeAfter: 'unarmed' }],
  },
  {
    kind: 'choose',
    blade: 'unarmed',
    title: ['交谈或直接检查铁链', 'Talk first or examine the chains'],
    options: ['basement_1_empty:119', 'basement_1_empty:605'],
  },
]
const lockBasement: readonly string[] = [
  'basement_1_empty:119',
  'basement_1_empty:535',
  'basement_1_empty:489',
  'basement_1_empty:520',
  'basement_1_empty:1604',
]
const razorBlade: string = 'razor_1_start:440'
const razorBasement: string = 'razor_1_start:453'
const leaveWoods: readonly string[] = [
  woodsLeave,
  'script:1745',
  'script:1840',
  'script:1862',
  'script:1970',
]
const strangerCabin: readonly string[] = ['stranger_1_start:231', 'stranger_1_cabin:248']
const strangerStairs: readonly string[] = [
  'stranger_1_cabin:309',
  'stranger_1_cabin:338',
  'stranger_1_cabin:368',
]

function razorPath({ track }: WalkContext): BladeState | undefined {
  if (track?.kind === 'achievement') {
    if (track.id === 'ACH_RAZOR_FINAL' || track.id === 'ACH_RAZOR') return 'armed'
    if (track.id === 'ACH_RAZOR_PACIFISM' || track.id === 'ACH_RAZORHEART') return 'unarmed'
  }
  if (track?.kind === 'memory') {
    if (['razor_3', 'razor_13', 'razor_16', 'razor_17'].includes(track.id)) return 'armed'
    if (['razor_9', 'razor_14', 'razor_15', 'razor_18', 'razor_19'].includes(track.id)) return 'unarmed'
  }
  return undefined
}

export const openingRules: readonly MenuRule[] = [
  {
    picks: [woodsCabin],
    required: [woodsLeave],
    groups: [{ kind: 'choose', options: [woodsCabin, woodsLeave] }],
  },
  {
    picks: [chapterOneBasement],
    required: [chapterOneBlade],
    groups: bladeGroups(chapterOneBlade, chapterOneBasement),
    help: [
      '已经拿刀、又想空手下楼时，请读回拿刀前的存档。',
      'If you have the blade and want to go downstairs unarmed, reload from before picking it up.',
    ],
  },
  {
    picks: leaveWoods,
    groups: [
      {
        kind: 'sequence',
        title: ['一路离开，直到高墙前拒绝旁白', 'Keep walking away, then refuse at the wall'],
        options: leaveWoods,
      },
    ],
  },
  {
    picks: strangerCabin,
    required: strangerStairs,
    groups: [
      {
        kind: 'sequence',
        title: ['前往小屋并下楼', 'Enter the cabin and go downstairs'],
        options: strangerCabin,
      },
      { kind: 'choose', title: ['选择一道楼梯', 'Choose a staircase'], options: strangerStairs },
    ],
  },
  {
    picks: [chapterOneBasement, 'basement_1_empty:64'],
    groups: [
      {
        kind: 'sequence',
        title: descendUnarmed,
        options: [bladeGroups(chapterOneBlade, chapterOneBasement)[1].options[0]!, 'basement_1_empty:64'],
      },
    ],
  },
  ...[
    ['basement_1_knife:55', 'basement_1_knife:147'],
    ['basement_1_knife:55', 'basement_1_knife:147', 'basement_1_knife:187'],
    ['basement_1_knife:55', 'basement_1_knife:159', 'basement_1_knife:370'],
  ].map(
    (options: string[]): MenuRule => ({
      picks: [chapterOneBlade, chapterOneBasement, ...options],
      groups: [
        bladeGroups(chapterOneBlade, chapterOneBasement)[0],
        { kind: 'sequence', title: ['地下室', 'The basement'], options },
      ],
    }),
  ),
  {
    picks: firstMeeting.flatMap((group: MenuGroupSpec): string[] => group.options.map(menuOptionId)),
    groups: firstMeeting,
    help: [
      '同一周目走过的路线可能被锁定。想改成另一种持刀状态，请读回桌边的存档。',
      'Paths you already took this run may be locked. To change whether you have the blade, reload at the table.',
    ],
  },
  {
    picks: lockBasement,
    groups: [{ kind: 'sequence', options: lockBasement }],
  },
  {
    picks: [
      'basement_1_knife:172',
      'basement_1_knife:1676',
      'basement_1_knife:1824',
      'basement_1_knife:1875',
      'basement_1_knife:1918',
    ],
    groups: [
      {
        kind: 'sequence',
        options: [
          { id: 'basement_1_knife:172', when: ['还握着刀时', 'If you are still holding the blade'] },
          'basement_1_knife:1676',
          'basement_1_knife:1824',
          'basement_1_knife:1875',
          'basement_1_knife:1918',
        ],
      },
    ],
  },
]
export function razorMenu({ context, alternatives, resolve }: MenuQuery): MenuPlan | undefined {
  const razorCabinOptions: readonly string[] = [razorBlade, razorBasement]
  if (razorCabinOptions.every((id: string): boolean => alternatives.has(id))) {
    const [armed, unarmed]: [MenuGroupSpec, MenuGroupSpec] = bladeGroups(razorBlade, razorBasement)
    switch (razorPath(context)) {
      case 'armed':
        return resolve([armed], undefined, razorCabinOptions)
      case 'unarmed':
        return resolve([unarmed], alreadyArmed, razorCabinOptions)
      default:
        return resolve([armed, unarmed])
    }
  }
}
