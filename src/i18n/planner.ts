import type { Pair } from '../domain/catalog.ts'
import type { GoalRunCondition } from '../domain/collection.ts'
import type { EntryReason, RunStatus } from '../domain/planner.ts'
import { messages } from './messages.ts'

export const plannerStatus: Record<RunStatus, Pair> = {
  unrecorded: ['尚未记录本轮', 'Current run unrecorded'],
  started: ['已明确开启本轮', 'New run started'],
  imported: ['已导入本轮', 'Current run imported'],
}

const unknownReasons: Record<'unrecorded' | 'originUnknown' | 'runIncomplete', Pair> = {
  unrecorded: ['本轮尚未记录，入口待核对', 'Run unrecorded, entrance to verify'],
  originUnknown: ['存档未确定入口来源', 'The save does not establish the entrance'],
  runIncomplete: ['本轮资料不足，入口待核对', 'Run details incomplete, entrance to verify'],
}
export function entryReasonText(reason: EntryReason): Pair {
  if (reason === 'unrecorded' || reason === 'originUnknown' || reason === 'runIncomplete')
    return unknownReasons[reason]
  return messages[reason]
}

type PlannerLabel =
  | 'currentNote'
  | 'startToRecord'
  | 'verifyEntries'
  | 'unknownCount'
  | 'possibleEndings'
  | 'pickOrigin'
  | 'track'
  | 'lookupDelivery'
  | 'selectDelivery'
  | 'unknownOrigin'
  | 'collectionSummary'
  | 'scopeDone'
  | 'nextEmptyThreshold'
  | 'unresolvedDeliveries'
  | 'unresolvedDelivery'

export const plannerLabels: Record<PlannerLabel, Pair> = {
  startToRecord: [
    '开始新周目或导入存档后可记录本轮。',
    'Start a new run or import a save to record this run.',
  ],
  currentNote: [
    '本轮交付与容器、记忆和成就的长期收集分别记录。',
    'This run’s deliveries and long-term collections are recorded separately.',
  ],
  verifyEntries: ['入口待核对', 'Entrances to verify'],
  unknownCount: ['未知', 'Unknown'],
  possibleEndings: ['条件待核对的结局', 'Endings with conditions to verify'],
  pickOrigin: ['选择来源', 'Choose entrance'],
  track: ['在地图追踪', 'Track on map'],
  lookupDelivery: ['查看计划交付', 'View planned delivery'],
  selectDelivery: ['选择此交付结果', 'Select this delivery outcome'],
  unknownOrigin: ['来源未知', 'Entrance unknown'],
  collectionSummary: [
    '展开章节查看缺项，再选择来源和留档点。遇到互斥选项时，读取较早的存档。',
    'Expand a chapter to see missing items, then choose an entrance and save point. Reload an earlier save for mutually exclusive choices.',
  ],
  scopeDone: ['可见范围内的记忆与成就已经收集。', 'All visible memories and achievements are collected.'],
  nextEmptyThreshold: ['下一个空手返回门槛为 {count} 次。', 'The next empty-return milestone is {count}.'],
  unresolvedDeliveries: [
    '存档中还有 {count} 次交付，形态与位置待核对。',
    'The save contains {count} more deliveries with forms and positions to verify.',
  ],
  unresolvedDelivery: ['交付详情待核对', 'Delivery details to verify'],
}

const countRules: Record<GoalRunCondition['kind'], Pair> = {
  beforeFirstDelivery: [
    '在首次交付前接受旁白的奖励。',
    'Accept the Narrator’s reward before your first delivery.',
  ],
  afterFirstDelivery: ['须先交付至少一个容器。', 'Deliver at least one vessel first.'],
  emptyReturns: ['需要累计空手返回 {required} 次。', 'Requires {required} empty returns.'],
  cruelBelow: [
    '镜前残酷回应须少于 {required} 次。',
    'Requires fewer than {required} cruel mirror replies.',
  ],
  cruelAtLeast: [
    '镜前残酷回应须至少 {required} 次。',
    'Requires at least {required} cruel mirror replies.',
  ],
}
const knownCount: Pair = ['本轮已知次数为 {count}。', 'Known count this run is {count}.']
const unknownCount: Pair = ['本轮次数未知。', 'The count for this run is unknown.']

export function runConditionText(condition: GoalRunCondition): Pair {
  const rule: Pair = countRules[condition.kind]
  const count: Pair = condition.count === null ? unknownCount : knownCount
  return [
    rule[0].replace('{required}', String(condition.required)) +
      count[0].replace('{count}', String(condition.count)),
    rule[1].replace('{required}', String(condition.required)) +
      ' ' +
      count[1].replace('{count}', String(condition.count)),
  ]
}
