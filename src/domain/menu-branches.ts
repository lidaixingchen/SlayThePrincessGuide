import { menuKey, type MenuQuery, type MenuGroupSpec, type MenuPlan } from './menu-spec.ts'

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

export function branchMenu({ context, picksKey, labels, resolve }: MenuQuery): MenuPlan | undefined {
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
