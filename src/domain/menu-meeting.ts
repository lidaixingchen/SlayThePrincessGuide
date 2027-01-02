import passages from '../data/walk-passages.json' with { type: 'json' }
import type { MapConditions } from './map-path.ts'
import type { Pair } from './catalog.ts'
import { menuKey } from './menu-spec.ts'
import type { MenuGroupSpec, MenuOption, MenuPlan, MenuQuery } from './menu-spec.ts'
import { optionLabel } from './route-reading.ts'

const { look, dialogue, stages }: typeof passages.meetings = passages.meetings
const first: (typeof stages)[number] = stages[0]!
const last: (typeof stages)[number] = stages.at(-1)!
const middle: typeof stages = stages.slice(1, -1)
const approach: string[] = first.after.slice(0, -dialogue.length)
const gaze: string = look.at(-1)!
const mirrorKey: string = menuKey(look)
const meetingKey: string = menuKey(dialogue)
export const repeatedFarewell: string = 'meeting:farewell'
export const farewellOptions: readonly string[] = middle.map(
  (stage: (typeof stages)[number]): string => stage.after.at(-1)!,
)

function sequence(options: readonly string[], alternative: boolean = false, when?: Pair): MenuGroupSpec {
  return {
    kind: 'sequence',
    alternative,
    options: options.map(
      (id: string, index: number): MenuOption => ({
        id,
        label: optionLabel(id),
        when: index === 0 ? when : undefined,
      }),
    ),
  }
}

// 交付次数决定实际脚本菜单。同一句告别出现在数次交付里，次数未知时只记录告别本身。
export function meetingMenu({ picksKey, resolve }: MenuQuery, facts: MapConditions): MenuPlan | undefined {
  const mirror: boolean = picksKey === mirrorKey
  if (!mirror && picksKey !== meetingKey) return
  const exact: number | undefined = typeof facts.deliveries === 'number' ? facts.deliveries : undefined
  const minimum: number = exact ?? (typeof facts.deliveryMinimum === 'number' ? facts.deliveryMinimum : 0)
  const stage: typeof first | undefined =
    minimum >= stages.length - 1 ? last : exact === undefined ? undefined : stages[exact]
  if (stage) return resolve([sequence(mirror ? stage.mirror : stage.after)])
  if (mirror) {
    if (minimum > 0) return resolve([sequence(look)])
    return resolve([
      sequence([gaze], false, [
        '靠近镜子。若出现「不理他」，先选这句。',
        'Approach the mirror. If you see “Ignore him”, choose it first.',
      ]),
    ])
  }
  const repeat: MenuGroupSpec = sequence(approach, true)
  const ready: MenuOption = { id: repeatedFarewell, label: optionLabel(farewellOptions[0]!) }
  return resolve([
    ...(minimum === 0 ? [sequence(first.after, true)] : []),
    { ...repeat, options: [...repeat.options, ready] },
    sequence(last.after, true),
  ])
}
