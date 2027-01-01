import conditional from '../data/conditional-menus.json' with { type: 'json' }
import { walkLabels } from '../i18n/walk.ts'
import { menuKey, type MenuQuery, type MenuGroupSpec, type MenuOption, type MenuPlan } from './menu-spec.ts'

const gameNight = conditional.gameNight
const offerFood: string = 'happily_ever_after:880'
const refuseFood: string = 'happily_ever_after:854'
const ateQuestion: string = 'happily_ever_after:1038'
const refusedQuestion: string = 'happily_ever_after:1225'
const gameNightAward: string = 'ACH_HAPPY_GAMES'
const gameNightMemory: string = 'happy_5'
const gameResult: string = 'event:' + gameNightAward

function gameNightMenu({ choices, context, labels, resolve }: MenuQuery): MenuPlan | undefined {
  const goal: string = context.track?.id ?? ''
  if (
    context.key !== gameNight.chapter ||
    context.origin !== gameNight.origin ||
    !gameNight.goals.includes(goal)
  )
    return
  const firstDinner: number = choices.pickIds.findIndex((ref: string): boolean =>
    gameNight.dinner.includes(ref),
  )
  if (firstDinner < 0) return
  const hospitality: MenuOption[] = [
    { id: refuseFood, menu: gameNight.hospitality },
    { id: offerFood, menu: gameNight.hospitality },
  ]
  const afterDinner: MenuOption[] = [
    { id: ateQuestion, hospitalityBefore: 'ate', menu: gameNight.parlor },
    { id: refusedQuestion, hospitalityBefore: 'refused', menu: gameNight.parlor },
  ]
  if (![...hospitality, ...afterDinner].every((item: MenuOption): boolean => labels.has(item.id))) return
  const talkTorch = (id: string): MenuOption => ({
    id,
    menu: gameNight.parlor,
    once: true,
    hospitalityBefore: 'decided',
    ...(id === gameNight.torches.at(-1) && { requiresOption: gameNight.shadowPreparation.at(-1) }),
    when:
      id === gameNight.torches.at(-1)
        ? [
            '刚熄灭一支火炬，且已经知道影子的存在',
            'A torch has just gone out and you know about the shadow',
          ]
        : ['当一支火炬刚熄灭并出现此句时', 'When a torch has just gone out and this line appears'],
  })
  const torches: MenuOption[] = gameNight.torches
    .filter((id: string): boolean => labels.has(id))
    .map(talkTorch)
  // 正常开场的第一支火炬在款待后熄灭，接入存档时按眼前的菜单与款待状态分流。
  const beforeDinnerTorches: MenuOption[] = torches.map(
    (item: MenuOption): MenuOption => ({
      ...item,
      hospitalityBefore: 'pending',
      resumeOnly: true,
      when: item.requiresOption ? walkLabels.torchBeforeDinnerWithShadow : walkLabels.torchBeforeDinner,
    }),
  )
  const dinner: MenuOption[] = gameNight.dinner
    .filter((id: string): boolean => labels.has(id))
    .map((id: string): MenuOption => ({ id, menu: gameNight.parlor }))
  const shadowPreparation: MenuOption[] = gameNight.shadowPreparation
    .filter((id: string): boolean => labels.has(id))
    .map((id: string): MenuOption => ({ id, menu: gameNight.parlor }))
  const shadowDinner: MenuOption | undefined = dinner.find(
    (item: MenuOption): boolean => item.id === gameNight.dinner.at(-1),
  )
  const groups: MenuGroupSpec[] = [
    { kind: 'sequence', options: choices.pickIds.slice(0, firstDinner) },
    { kind: 'choose', alternative: true, options: dinner },
    { kind: 'choose', alternative: true, options: beforeDinnerTorches },
  ]
  if (shadowDinner && shadowPreparation.length === gameNight.shadowPreparation.length)
    groups.push({
      kind: 'sequence',
      alternative: true,
      title: ['先探究影子的存在，再主动提起晚餐', 'Investigate the shadow, then ask about dinner'],
      options: [...shadowPreparation, shadowDinner],
    })
  groups.push(
    { kind: 'choose', options: hospitality },
    { kind: 'choose', options: [...torches, ...afterDinner] },
    {
      kind: 'choose',
      options: [
        {
          id: 'verify:happy-opportunist',
          menu: gameResult,
          label: walkLabels.confirmOpportunist,
          voiceUnknown: true,
          voiceAfter: 'opportunist',
          stayInMenu: true,
        },
        {
          id: 'verify:happy-skeptic',
          menu: gameResult,
          label: walkLabels.confirmSkeptic,
          voiceUnknown: true,
          voiceAfter: 'skeptic',
          stayInMenu: true,
        },
        {
          id: gameResult,
          label: ['看完棋局并继续', 'Finish watching the game and continue'],
          voiceBefore: 'opportunist',
          when: ['投机者同行，看到自己获胜后', 'After you win with the Opportunist'],
        },
      ],
    },
  )
  if (goal === gameNightMemory)
    groups.push({
      kind: 'single',
      options: [
        {
          id: 'event:' + gameNightMemory,
          label: ['继续看完这段剧情', 'Continue watching the scene'],
          voiceBefore: 'opportunist',
          checkpoint: gameNightAward,
        },
      ],
    })
  return resolve(
    groups,
    [
      '棋局的成就和记忆需要投机者同行。若已经开始棋局，请从棋局结果接续。',
      'The game award and memory require the Opportunist. If the game has started, resume from its result.',
    ],
    [...shadowPreparation, ...dinner, ...hospitality, ...afterDinner, ...torches].map(
      (item: MenuOption): string => item.id,
    ),
  )
}

const recall: readonly string[] = ['wild_start:489', 'wild_start:506']
const stay: readonly string[] = ['wild_start:574', 'wild_start:593']
const fear: string = 'wild_start:556'
const hatred: string = 'wild_start:565'
const joined: ReadonlySet<string> = new Set([
  'wild_2',
  'wild_7',
  'wild_8',
  'wild_11',
  'ACH_WILD_FREE',
  'ACH_WILD_NERVES',
])
const separated: ReadonlySet<string> = new Set([
  'wild_3',
  'wild_4',
  'wild_5',
  'wild_6',
  'wild_9',
  'wild_10',
  'wild_12',
  'ACH_WILD_RIFT',
  'ACH_WILD_WOUND',
])

const firstQuestion: string = 'felina_start:95'
const accept: readonly string[] = [
  'felina_start:232',
  'felina_start:252',
  'felina_start:316',
  'felina_start:368',
]
const confront: readonly string[] = ['felina_start:169', 'felina_start:214']
const acceptImmediately: ReadonlySet<string> = new Set(['zfinale_3', 'zfinale_4', 'ACH_END_FREE1'])
const debate: ReadonlySet<string> = new Set([
  'zfinale_2',
  'zfinale_5',
  'zfinale_6',
  'zfinale_7',
  'zfinale_8',
  'zfinale_9',
  'zfinale_10',
  'zfinale_11',
  'zfinale_12',
  'zfinale_13',
  'zfinale_14',
  'zfinale_15',
  'zfinale_16',
  'zfinale_17',
  'zfinale_18',
  'zfinale_19',
  'zfinale_20',
  'ACH_END_FREE2',
  'ACH_STRANGE_END',
  'ACH_END_LOOP',
  'ACH_END_SLAY',
  'ACH_END_SLAY_ALT',
  'ACH_END_CABIN',
  'ACH_ALONE',
])
const mirror: readonly string[] = [
  'wraith_start:305',
  'wraith_start:410',
  'wraith_start:513',
  'wraith_start:551',
]
const struggle: string = 'wraith_start:851'
const exits: readonly string[] = ['wraith_start:1060', 'wraith_start:1063']
const resistPossession: MenuGroupSpec = {
  kind: 'single',
  title: ['选择挣扎，才能决定身体的去向', 'Struggle to choose where your body goes'],
  options: [struggle],
}
const wraithExit: MenuGroupSpec = {
  kind: 'choose',
  title: ['被附身后，决定去向', 'Once possessed, decide where to go'],
  options: exits,
}

export function branchMenu(query: MenuQuery): MenuPlan | undefined {
  const { context, picksKey, labels, resolve }: MenuQuery = query
  const chess: MenuPlan | undefined = gameNightMenu(query)
  if (chess) return chess
  const goal: string = context.track?.id ?? ''
  if (picksKey === menuKey([...recall, ...stay]) && (labels.has(fear) || labels.has(hatred))) {
    const beast: boolean = labels.has(fear)
    const pain: string = beast ? fear : hatred
    const memory: MenuGroupSpec = {
      kind: 'sequence',
      title: ['回想此前的遭遇', 'Recall what happened'],
      options: recall,
    }
    const together: MenuGroupSpec = {
      kind: 'sequence',
      title: ['保持连接', 'Stay connected'],
      options: stay,
    }
    const apart: MenuGroupSpec = {
      kind: 'single',
      title: beast
        ? ['直面恐惧，彼此分离', 'Face your fear and separate']
        : ['直面仇恨，彼此分离', 'Face your hatred and separate'],
      options: [{ id: pain, showOutcome: false }],
    }
    if (joined.has(goal)) return resolve([memory, together], undefined, [pain])
    if (separated.has(goal)) return resolve([memory, apart])
    return resolve([memory, together, apart])
  }
  if (
    picksKey === menuKey([firstQuestion, ...accept]) &&
    confront.every((id: string): boolean => labels.has(id))
  ) {
    const ask: MenuGroupSpec = { kind: 'single', options: [firstQuestion] }
    const acceptInvitation: MenuGroupSpec = {
      kind: 'sequence',
      title: ['接受邀请，一同离开', 'Accept her invitation and leave together'],
      options: accept,
    }
    const enterDebate: MenuGroupSpec = {
      kind: 'choose',
      title: ['进入交锋，任选一句', 'Begin the confrontation with either reply'],
      options: confront,
    }
    if (acceptImmediately.has(goal)) return resolve([ask], undefined, confront)
    if (debate.has(goal)) return resolve([ask, enterDebate])
    return resolve([ask, acceptInvitation, enterDebate])
  }
  const possession: readonly string[] = [struggle, ...exits]
  if (picksKey === menuKey(mirror) && possession.every((id: string): boolean => labels.has(id))) {
    const arrive: MenuGroupSpec = { kind: 'sequence', options: mirror }
    return resolve(goal ? [arrive] : [arrive, resistPossession, wraithExit], undefined, possession)
  }
  if (picksKey === menuKey(possession)) return resolve([resistPossession, wraithExit])
}
