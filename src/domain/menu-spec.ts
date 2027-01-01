import type { Pair } from './catalog.ts'
import type { Alternative, ChoiceSet } from './choices.ts'
import type { WalkContext } from './walk-progress.ts'

export interface MenuItem {
  id: string
  label: Pair
  when?: Pair
  optional?: boolean
  menu?: string
  repeat?: number
  bladeAfter?: BladeState
  bladeBefore?: BladeState
  hospitalityAfter?: 'ate' | 'refused'
  hospitalityBefore?: 'ate' | 'refused' | 'pending' | 'decided'
  voiceAfter?: 'opportunist' | 'skeptic'
  voiceBefore?: 'opportunist' | 'skeptic'
  voiceUnknown?: boolean
  requiresOption?: string
  resumeOnly?: boolean
  once?: boolean
  stayInMenu?: boolean
  checkpoint?: string
  outcome?: Alternative
}

export type BladeState = 'armed' | 'unarmed'

export interface MenuGroup {
  kind: 'sequence' | 'choose' | 'single' | 'reference'
  blade?: BladeState
  alternative?: boolean
  after?: string
  title?: Pair
  options: MenuItem[]
}

export interface MenuPlan {
  groups: MenuGroup[]
  others: Alternative[]
  help?: Pair
}

export interface MenuOption {
  id: string
  when?: Pair
  optional?: boolean
  menu?: string
  repeat?: number
  bladeAfter?: BladeState
  bladeBefore?: BladeState
  hospitalityAfter?: 'ate' | 'refused'
  hospitalityBefore?: MenuItem['hospitalityBefore']
  voiceAfter?: 'opportunist' | 'skeptic'
  voiceBefore?: MenuItem['voiceBefore']
  voiceUnknown?: boolean
  requiresOption?: string
  resumeOnly?: boolean
  once?: boolean
  stayInMenu?: boolean
  checkpoint?: string
  label?: Pair
  showOutcome?: boolean
}

export interface MenuGroupSpec {
  kind: MenuGroup['kind']
  blade?: BladeState
  alternative?: boolean
  after?: string
  title?: Pair
  options: readonly (string | MenuOption)[]
}

const pickUpThenDescend: Pair = ['拿刀后回到这个菜单', 'After taking the blade, the same menu returns']
export const takeBladeBeforeDescending: Pair = ['持刀下楼', 'Go downstairs with the blade']
export const descendUnarmed: Pair = ['空手下楼', 'Go downstairs unarmed']
export const alreadyArmed: Pair = [
  '若已拿刀，请读回拿刀前的存档。',
  'If you already took the blade, reload your save from before picking it up.',
]

export function bladeGroups(blade: string, basement: string): [MenuGroupSpec, MenuGroupSpec] {
  return [
    {
      kind: 'sequence',
      blade: 'armed',
      title: takeBladeBeforeDescending,
      options: [
        {
          id: blade,
          menu: blade,
          bladeAfter: 'armed',
          when: ['桌上还有刀时', 'If the blade is still on the table'],
        },
        { id: basement, menu: blade, bladeAfter: 'armed', when: pickUpThenDescend, showOutcome: false },
      ],
    },
    {
      kind: 'single',
      blade: 'unarmed',
      title: descendUnarmed,
      options: [{ id: basement, menu: blade, bladeAfter: 'unarmed' }],
    },
  ]
}

export function menuKey(ids: readonly string[]): string {
  return JSON.stringify([...ids].sort())
}

export interface MenuRule {
  picks: readonly string[]
  required?: readonly string[]
  groups: readonly MenuGroupSpec[]
  help?: Pair
}

export function menuOptionId(item: string | MenuOption): string {
  return typeof item === 'string' ? item : item.id
}

export interface MenuQuery {
  choices: ChoiceSet
  labels: ReadonlyMap<string, Pair>
  alternatives: ReadonlyMap<string, Alternative>
  context: WalkContext
  picksKey: string
  resolve: (specs: readonly MenuGroupSpec[], help?: Pair, handled?: readonly string[]) => MenuPlan
}
