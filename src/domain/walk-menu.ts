import sequences from '../data/walk-menu.json' with { type: 'json' }
import type { MapConditions } from './map-path.ts'
import type { Pair } from './catalog.ts'
import type { Alternative, ChoiceSet } from './choices.ts'
import type { WalkContext } from './walk-progress.ts'

import {
  alreadyArmed,
  bladeGroups,
  descendUnarmed,
  takeBladeBeforeDescending,
  menuKey,
  menuOptionId,
  type MenuGroup,
  type MenuGroupSpec,
  type MenuItem,
  type MenuOption,
  type MenuRule,
  type MenuPlan,
  type MenuQuery,
} from './menu-spec.ts'
import { openingRules, razorMenu } from './menu-opening.ts'
import { spectreMenu, spectreRules } from './menu-spectre.ts'
import { prisonerMenu, prisonerRules } from './menu-prisoner.ts'
import { meetingMenu } from './menu-meeting.ts'
import { branchMenu } from './menu-branches.ts'
export type { BladeState, MenuGroup, MenuItem, MenuPlan } from './menu-spec.ts'

const towerAttacks: readonly string[] = ['tower_1_convo:643', 'tower_1_convo:735', 'tower_1_convo:901']
const denChase: readonly string[] = [
  'beast_1_encounter:755',
  'beast_1_encounter:591',
  'beast_1_encounter:665',
  'beast_1_encounter:811',
  'beast_1_encounter:674',
  'beast_1_encounter:898',
]
const beastWoods: readonly string[] = ['beast_1_start:207', 'beast_1_start:252']
const beastBlade: string = 'beast_1_start:416'
const beastBasement: string = 'beast_1_start:427'
const beastDodge: readonly string[] = [
  'beast_1_encounter:60',
  'beast_1_encounter:647',
  'beast_1_encounter:656',
]
const denCounter: string = 'beast_1_encounter:777'
const denWoods: readonly string[] = ['beast_2:186', 'beast_2:189']
const denBlade: string = 'beast_2:345'
const denMirror: string = 'beast_2:363'
const denWipe: string = 'beast_2:405'
const denEncounter: readonly string[] = ['beast_2:540', 'beast_2:543']
const lureOpening: readonly string[] = ['beast_2:189', 'beast_2:281']
const lureChase: readonly string[] = [denMirror, denWipe, 'beast_2:496', 'beast_2:543']

const needleFree: readonly string[] = [
  'adversary_1_shared:128',
  'adversary_1_shared:364',
  'adversary_1_shared:2709',
  'adversary_1_shared:2779',
]

const furyBlade: string = 'fury_start:509'
const furyMirrorPath: readonly string[] = ['fury_start:594', 'fury_start:659', 'fury_start:793']
const furyTowerCabin: readonly string[] = [...furyMirrorPath, 'fury_start:894']
const furyColdCabin: readonly string[] = [...furyMirrorPath, 'fury_start:998', 'fury_pristine:187']
const furyTowerArmedTargets: ReadonlySet<string> = new Set([
  'fury_12',
  'fury_13',
  'fury_14',
  'fury_18',
  'ACH_FURY_TOWER',
  'ACH_FURY',
])
const furyTowerHeartTargets: ReadonlySet<string> = new Set([
  'fury_8',
  'fury_9',
  'fury_15',
  'fury_19',
  'ACH_FURY_HEART',
])
const furyColdArmedTargets: ReadonlySet<string> = new Set(['fury_5', 'ACH_FURY_SAD_SLAY'])
const towerHelp: Pair = [
  '若看不到攻击选项，读回进塔楼地下室前的存档。拿刀下楼，握紧利刃并拒绝下跪。若游戏提示本轮已走过这条路，需读回本轮首次进入该后续章节前的存档。',
  'If the attack is missing, reload before descending in the Tower. Bring the blade, tighten your grip, and refuse to kneel. If the game says you already took this path, reload from before the first time you reached that next chapter in this playthrough.',
]

const rules: readonly MenuRule[] = [
  ...openingRules,
  ...spectreRules,
  ...prisonerRules,
  ...[
    ['adversary_1_start:469', 'adversary_1_shared:334'],
    ['adversary_1_start:469', 'adversary_1_shared:334', 'adversary_1_shared:2223'],
  ].map(
    (options: string[]): MenuRule => ({
      picks: options,
      groups: [{ kind: 'sequence', title: descendUnarmed, options }],
    }),
  ),

  {
    picks: towerAttacks,
    groups: [
      {
        kind: 'sequence',
        options: [
          {
            id: 'tower_1_convo:643',
            when: ['选择结束这一切后，且未屈服', 'After choosing to end this, if you have never yielded'],
          },
          {
            id: 'tower_1_convo:735',
            when: ['向前挪动后，且未屈服', 'After moving closer, if you have never yielded'],
          },
          {
            id: 'tower_1_convo:901',
            when: ['到达最后的菜单，若仍可攻击', 'At the final menu, if the attack is still available'],
          },
        ],
      },
    ],
    help: towerHelp,
  },

  {
    picks: [...beastWoods, beastBasement, ...beastDodge],
    required: [beastBlade],
    groups: [
      { kind: 'sequence', options: beastWoods },
      ...bladeGroups(beastBlade, beastBasement),
      { kind: 'sequence', options: beastDodge },
    ],
  },
  {
    picks: denChase,
    required: [denCounter],
    groups: [
      {
        kind: 'single',
        alternative: true,
        title: ['持刀且未受伤时反击', 'Counterattack while armed and unhurt'],
        options: [denCounter],
      },
      { kind: 'sequence', alternative: true, title: ['继续闪避', 'Keep dodging'], options: denChase },
    ],
  },
  {
    picks: denWoods,
    groups: [{ kind: 'choose', options: denWoods }],
  },
  {
    picks: [denBlade, denMirror, denWipe],
    groups: [...bladeGroups(denBlade, denMirror), { kind: 'single', options: [denWipe] }],
  },
  {
    picks: denEncounter,
    groups: [{ kind: 'choose', options: denEncounter }],
  },

  {
    picks: ['adversary_1_start:458', 'adversary_1_start:469', ...needleFree],
    groups: [
      bladeGroups('adversary_1_start:458', 'adversary_1_start:469')[0],
      {
        kind: 'sequence',
        title: ['地下室', 'The basement'],
        options: [
          'adversary_1_shared:128',
          { id: 'adversary_1_shared:364', when: ['回到交谈菜单后', 'Back in the conversation menu'] },
          'adversary_1_shared:2709',
          {
            id: 'adversary_1_shared:2779',
            when: ['旁白反复劝你动手时', 'When the Narrator repeatedly urges you to attack'],
          },
        ],
      },
    ],
  },
  {
    picks: [
      'witch_1_start:459',
      'witch_1_start:474',
      'witch_1_start:527',
      'witch_1_encounter:625',
      'witch_1_encounter:1032',
    ],
    required: ['witch_1_encounter:565', 'witch_1_encounter:1981'],
    groups: [
      {
        kind: 'sequence',
        blade: 'armed',
        title: ['持刀交手', 'Fight with the blade'],
        options: [
          { id: 'witch_1_start:459', when: ['刀仍在桌上时', 'If the blade is still on the table'] },
          'witch_1_start:474',
          'witch_1_start:527',
          'witch_1_encounter:625',
          'witch_1_encounter:1032',
        ],
      },
      {
        kind: 'sequence',
        blade: 'unarmed',
        title: ['空手下楼，随后逃离', 'Go downstairs unarmed, then flee'],
        options: [
          'witch_1_start:474',
          'witch_1_start:527',
          'witch_1_encounter:565',
          'witch_1_encounter:1981',
        ],
      },
    ],
  },
  {
    picks: ['den_pristine:481', 'den_pristine:606', 'den_pristine:967'],
    groups: [
      {
        kind: 'sequence',
        options: [
          { id: 'den_pristine:481', when: ['空手时', 'If unarmed'] },
          { id: 'den_pristine:967', when: ['靠近后直接选择', 'Choose this as soon as you approach'] },
        ],
      },
    ],
  },
  {
    picks: [
      'witch_2_start:651',
      'witch_2_start:670',
      'witch_2_start:779',
      'witch_2_start:876',
      'witch_2_start:1080',
    ],
    groups: [
      {
        kind: 'sequence',
        options: [
          'witch_2_start:651',
          'witch_2_start:670',
          'witch_2_start:779',
          'witch_2_start:876',
          { id: 'witch_2_start:1080', when: ['坠入情网之声同行时', 'With the Voice of the Smitten'] },
        ],
      },
    ],
    help: [
      '若没有亲吻选项，读回女巫问你为何交刀时的存档。称赞她漂亮，或说你们都害怕、都受伤，让坠入情网之声同行。',
      'If the kiss option is missing, reload when the Witch asks why you gave her the blade. Tell her she is beautiful or that you are both hurt and afraid to bring the Smitten.',
    ],
  },
]

const rulesByPicks: Map<string, MenuRule> = new Map(
  rules.map((rule: MenuRule): [string, MenuRule] => [menuKey(rule.picks), rule]),
)
const sequencesByPicks: Map<string, string[]> = new Map(
  sequences.map((options: string[]): [string, string[]] => [menuKey(options), options]),
)

const introductoryMenus: readonly MenuGroupSpec[] = [
  {
    kind: 'choose',
    options: [
      { id: 'adversary_1_shared:334', when: ['空手时', 'If unarmed'] },
      { id: 'adversary_1_shared:344', when: ['刀还在楼上时', 'If the blade is still upstairs'] },
      'adversary_1_shared:128',
    ],
  },
  { kind: 'choose', options: ['tower_1_start:636', 'tower_1_start:665'] },
  {
    kind: 'choose',
    options: [
      'nightmare_encounter:504',
      { id: 'nightmare_encounter:528', when: ['持刀时', 'If armed'] },
      'nightmare_encounter:510',
    ],
  },
  { kind: 'choose', options: ['beast_1_encounter:60', 'beast_1_encounter:63'] },
  {
    kind: 'choose',
    options: [
      { id: 'witch_1_encounter:319', when: ['持刀时', 'If armed'] },
      { id: 'witch_1_encounter:625', when: ['持刀时', 'If armed'] },
      'witch_1_encounter:565',
    ],
  },
  {
    kind: 'choose',
    options: ['damsel_1_encounter:213', { id: 'damsel_1_encounter:216', when: ['持刀时', 'If armed'] }],
  },
]

function alternativeKey(groups: readonly MenuGroupSpec[]): string {
  return menuKey(groups.flatMap((group: MenuGroupSpec): string[] => group.options.map(menuOptionId)))
}

const rulesByAlternatives: Map<string, readonly MenuGroupSpec[]> = new Map(
  introductoryMenus
    .map((group: MenuGroupSpec): MenuGroupSpec[] => [group])
    .map((groups: readonly MenuGroupSpec[]): [string, readonly MenuGroupSpec[]] => [
      alternativeKey(groups),
      groups,
    ]),
)
const referencePicksTitle: Pair = ['可对照的原文', 'Game dialogue for reference']

export function walkMenu(choices: ChoiceSet, context: WalkContext, facts: MapConditions = {}): MenuPlan {
  const alternatives: Map<string, Alternative> = new Map(
    choices.others.map((item: Alternative): [string, Alternative] => [item.option, item]),
  )
  const labels: Map<string, Pair> = new Map(choices.labels)
  choices.pickIds.forEach((id: string, index: number): void => {
    labels.set(id, choices.picks[index]!)
  })
  for (const item of choices.others) labels.set(item.option, item.label)

  function resolve(
    specs: readonly MenuGroupSpec[],
    help?: Pair,
    handled: readonly string[] = [],
  ): MenuPlan {
    const promoted: Set<string> = new Set(handled)
    const groups: MenuGroup[] = specs.map(
      (spec: MenuGroupSpec): MenuGroup => ({
        kind: spec.kind,
        blade: spec.blade,
        alternative: spec.alternative,
        after: spec.after,
        title: spec.title,
        options: spec.options.map((entry: string | MenuOption): MenuItem => {
          const item: MenuOption = typeof entry === 'string' ? { id: entry } : entry
          promoted.add(item.id)
          return {
            id: item.id,
            label: item.label ?? labels.get(item.id)!,
            when: item.when,
            optional: item.optional,
            menu: item.menu,
            repeat: item.repeat,
            bladeAfter: item.bladeAfter,
            bladeBefore: item.bladeBefore,
            hospitalityBefore: item.hospitalityBefore,
            voiceAfter: item.voiceAfter,
            voiceBefore: item.voiceBefore,
            voiceUnknown: item.voiceUnknown,
            requiresOption: item.requiresOption,
            once: item.once,
            stayInMenu: item.stayInMenu,
            checkpoint: item.checkpoint,
            outcome: item.showOutcome === false ? undefined : alternatives.get(item.id),
          }
        }),
      }),
    )
    return {
      groups,
      others: choices.others.filter((item: Alternative): boolean => !promoted.has(item.option)),
      help,
    }
  }

  if (choices.groups) {
    const groups: MenuGroupSpec[] = []
    let sequence: string[] = []
    function flush(): void {
      if (sequence.length)
        groups.push({ kind: sequence.length === 1 ? 'single' : 'sequence', options: sequence })
      sequence = []
    }
    for (const group of choices.groups) {
      if (group.length === 1) sequence.push(group[0]!)
      else {
        flush()
        groups.push({ kind: 'choose', options: group })
      }
    }
    flush()
    return resolve(groups)
  }
  const picksKey: string = menuKey(choices.pickIds)

  const query: MenuQuery = { context, choices, picksKey, labels, alternatives, resolve }
  if (picksKey === menuKey([...lureOpening, ...lureChase]) && labels.has(denBlade)) {
    const armed: boolean = context.track?.id === 'den_8' || context.track?.id === 'ACH_DEN_COUP'
    const table: string[] = armed ? [denBlade, ...lureChase] : [...lureChase]
    const when: Pair = armed
      ? [
          '本例持刀下楼。桌边的两种选择见「本章攻略」。',
          'Take the blade in this example. See “This chapter” for both choices at the table.',
        ]
      : [
          '本例空手下楼。桌边的两种选择见「本章攻略」。',
          'Go downstairs unarmed in this example. See “This chapter” for both choices at the table.',
        ]
    return resolve(
      [{ kind: 'sequence', options: [...lureOpening, { id: table[0]!, when }, ...table.slice(1)] }],
      undefined,
      [denBlade],
    )
  }
  const path: MenuPlan | undefined =
    razorMenu(query) ??
    prisonerMenu(query, facts) ??
    spectreMenu(query) ??
    meetingMenu(query, facts) ??
    branchMenu(query)
  if (path) return path

  if (alternatives.has(furyBlade)) {
    const tower: boolean = picksKey === menuKey(furyTowerCabin)
    if (tower || picksKey === menuKey(furyColdCabin)) {
      const path: readonly string[] = tower ? furyTowerCabin : furyColdCabin
      const armed: MenuGroupSpec = {
        kind: 'sequence',
        blade: 'armed',
        title: takeBladeBeforeDescending,
        options: [{ id: furyBlade, showOutcome: false }, ...path],
      }
      const unarmed: MenuGroupSpec = {
        kind: 'sequence',
        blade: 'unarmed',
        title: descendUnarmed,
        options: path,
      }
      const target: string | undefined = context.track?.id
      const armedTargets: ReadonlySet<string> = tower ? furyTowerArmedTargets : furyColdArmedTargets
      if (target && armedTargets.has(target)) return resolve([armed])
      if (target && (!tower || furyTowerHeartTargets.has(target))) {
        return resolve([unarmed], alreadyArmed, [furyBlade])
      }
      return resolve([armed, unarmed])
    }
  }

  const rule: MenuRule | undefined = rulesByPicks.get(picksKey)
  if (rule && rule.required?.every((id: string): boolean => labels.has(id)) !== false) {
    return resolve(rule.groups, rule.help)
  }

  const sequence: string[] | undefined = sequencesByPicks.get(picksKey)
  if (sequence) return resolve([{ kind: 'sequence', options: sequence }])

  const alternativeGroup: readonly MenuGroupSpec[] | undefined = rulesByAlternatives.get(
    menuKey([...alternatives.keys()]),
  )
  if (!choices.pickIds.length && alternativeGroup)
    return context.track ? resolve([]) : resolve(alternativeGroup)
  if (choices.pickIds.length === 1) return resolve([{ kind: 'single', options: choices.pickIds }])
  const reference: readonly string[] = choices.pickIds.length
    ? choices.pickIds
    : choices.others.map((item: Alternative): string => item.option)
  return resolve(
    reference.length ? [{ kind: 'reference', title: referencePicksTitle, options: reference }] : [],
  )
}
