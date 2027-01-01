import type { Pair } from '../domain/catalog.ts'
import type { GoalRunCondition } from '../domain/collection.ts'
import { deliveryKnowledge } from '../domain/planner.ts'
import type { ActiveRoute, DeliveryKnowledge, EntryReason, Run, RunStatus } from '../domain/planner.ts'
import { messages } from './messages.ts'

export const plannerStatus: Record<RunStatus, Pair> = {
  unrecorded: ['游戏进度', 'Game progress'],
  started: ['手动记录的游戏进度', 'Manually recorded progress'],
  imported: ['已导入游戏存档', 'Imported game save'],
}

export const runControls = {
  deliveryRoute: ['选择交付走法', 'Choose a delivery route'],
  manage: ['管理当前周目', 'Manage current run'],
  forecast: ['红字与结局推演', 'Red replies and ending forecast'],
  forecastNote: [
    '根据已记录的交付和镜前回应推演结局。',
    'The forecast uses your recorded deliveries and mirror replies.',
  ],
  recordReplies: ['记录镜前回应', 'Record mirror replies'],
  recordRepliesNote: [
    '记录这次游戏中已经选过的残酷回应次数。',
    'Record the number of cruel replies made in this run.',
  ],
  startScope: [
    '从「新游戏」建立一轮空记录。攻略累计和跟随记录继续保留。',
    'Start an empty run from New Game. Guide collection and walkthrough records carry over.',
  ],
  newScope: [
    '替换当前周目的交付、空手返回、镜前回应和在途记录。攻略累计和跟随记录继续保留。',
    'Replace this run’s deliveries, empty returns, mirror replies and in-progress actions. Guide collection and walkthrough records carry over.',
  ],
  clearScope: [
    '清除当前周目的交付、空手返回、镜前回应和在途记录。攻略累计和跟随记录继续保留。',
    'Clear this run’s deliveries, empty returns, mirror replies and in-progress actions. Guide collection and walkthrough records carry over.',
  ],
} satisfies Record<string, Pair>

const unknownReasons: Record<'originUnknown' | 'runIncomplete' | 'openingChoice', Pair> = {
  openingChoice: ['请核对第一章选项', 'Check the Chapter I choices'],
  originUnknown: ['存档未注明来路', 'Origin missing from save'],
  runIncomplete: ['缺少章节记录', 'Chapter history incomplete'],
}
export function entryReasonText(reason: Exclude<EntryReason, 'unrecorded'>): Pair {
  if (reason === 'originUnknown' || reason === 'runIncomplete' || reason === 'openingChoice')
    return unknownReasons[reason]
  return messages[reason]
}

export function activeRouteLabel(route: ActiveRoute): Pair {
  return route.entryPending ? ['第一章当前走向', 'Current path in Chapter I'] : messages.activeRoute
}

export const chapterAdvice = {
  openingChoice: [
    '如果还能选择怀疑公主另有后手，可以检查脉搏，转入「{chapter}」。',
    'If you can still suspect a trick, check her pulse to reach {chapter}.',
  ],
  pending: [
    '存档仍在第一章，当前走向「{chapter}」。',
    'Your save is in Chapter I, on the path to {chapter}.',
  ],
  active: ['存档正在走「{chapter}」路线。', 'Your save is on the {chapter} route.'],
  open: ['这次游戏可以进入「{chapter}」。', 'You can enter {chapter} this run.'],
  used: [
    '这次游戏已经进入过「{chapter}」。要重走这条路，请加载进入这一章之前的存档。',
    'You have already entered {chapter} this run. Load a save from before that chapter to take this route again.',
  ],
  shared: [
    '这次游戏已经进入过「{chapter}」，换一条来路也无法再次进入。',
    'You have already entered {chapter} this run. You cannot revisit it from another chapter.',
  ],
  originUnknown: ['存档没有说明你从哪一章来到这里。', 'Your save does not show which chapter led here.'],
  runIncomplete: [
    '现有记录无法确定你是否进入过「{chapter}」。',
    'Your records do not show whether you entered {chapter}.',
  ],
  full: ['容器都已带回，接下来是终局。', 'All vessels are back. The finale is next.'],
  oblivion: ['这次游戏已走向「意识消散」。', 'This run leads to Oblivion.'],
} satisfies Record<string, Pair>

type PlannerLabel =
  | 'startToRecord'
  | 'newGame'
  | 'confirmStart'
  | 'importGame'
  | 'localOnly'
  | 'viewProgress'
  | 'backToGuide'
  | 'verifyEntries'
  | 'byChapter'
  | 'unknownCount'
  | 'unknownOrder'
  | 'unknownDelivery'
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
    '记录章节和交付情况，查看本周目仍可走的路线。',
    'Record chapters and deliveries to see which routes are still open in this run.',
  ],
  newGame: ['从「新游戏」开始记录', 'Record from New Game'],
  confirmStart: ['确认开始记录', 'Confirm and start recording'],
  importGame: ['导入游戏存档', 'Import a game save'],
  localOnly: [
    '攻略只在本机保存记录，不会改动游戏存档。',
    'The guide stores your progress locally and leaves your game saves untouched.',
  ],
  viewProgress: ['查看游戏进度', 'View game progress'],
  backToGuide: ['返回攻略', 'Back to the guide'],
  verifyEntries: ['存档中无法确认的章节', 'Chapters the save cannot confirm'],
  byChapter: ['按章节查找', 'By chapter'],
  unknownCount: ['未知', 'Unknown'],
  unknownOrder: ['存档未注明容器的交付顺序。', 'The save does not specify the delivery order.'],
  unknownDelivery: ['交付情况未知', 'Delivery status unknown'],
  possibleEndings: ['可能达成的其他结局', 'Other possible endings'],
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
    '已带回的容器中，有 {count} 个在存档里未注明形态。',
    'Delivered vessels with no form specified in the save: {count}.',
  ],
  unresolvedDelivery: ['存档未注明容器形态', 'Vessel form missing from save'],
}

export function deliveryCountText(run: Run): Pair {
  const { deliveries, deliveryMinimum }: DeliveryKnowledge = deliveryKnowledge(run)
  if (deliveries !== undefined) return [String(deliveries), String(deliveries)]
  if (deliveryMinimum !== undefined) return ['至少 ' + deliveryMinimum, 'At least ' + deliveryMinimum]
  return plannerLabels.unknownCount
}

const countRules: Record<GoalRunCondition['kind'], Pair> = {
  beforeFirstDelivery: [
    '在带回第一个容器前接受旁白的奖励。',
    'Accept the Narrator’s reward before your first delivery.',
  ],
  afterFirstDelivery: [
    '先带回一个容器，再回到第一章尝试接受旁白的奖励。',
    'Bring back a vessel, then return to Chapter I and try to accept the Narrator’s reward.',
  ],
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
const vesselCount: Pair = ['这次游戏已带回 {count} 个容器。', 'Vessels brought back this run: {count}.']
const minimumVessels: Pair = [
  '这次游戏已带回至少 {count} 个容器。',
  'Vessels brought back this run: at least {count}.',
]
const cruelCount: Pair = ['这次游戏已作出 {count} 次残酷回应。', 'Cruel replies this run: {count}.']
const progressCounts: Record<GoalRunCondition['kind'], Pair> = {
  beforeFirstDelivery: vesselCount,
  afterFirstDelivery: vesselCount,
  emptyReturns: ['这次游戏已空手返回 {count} 次。', 'Empty returns this run: {count}.'],
  cruelBelow: cruelCount,
  cruelAtLeast: cruelCount,
}

export function runConditionText(condition: GoalRunCondition, hasProgress: boolean): Pair {
  const { kind, count, required, minimum }: GoalRunCondition = condition
  const rule: Pair = countRules[kind]
  const requirement: Pair = [
    rule[0].replace('{required}', String(required)),
    rule[1].replace('{required}', String(required)),
  ]
  const value: number | undefined = count ?? minimum
  if (!hasProgress || value === undefined) return requirement
  const current: Pair = count === null ? minimumVessels : progressCounts[kind]
  return [
    requirement[0] + current[0].replace('{count}', String(value)),
    requirement[1] + ' ' + current[1].replace('{count}', String(value)),
  ]
}
