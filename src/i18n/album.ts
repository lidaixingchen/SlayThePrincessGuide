import type { Pair } from '../domain/catalog.ts'
import type { EventRelation, EventStatus } from '../domain/map-events.ts'
import type { MapAction } from '../domain/map-actions.ts'
import type { ReplayRequirement } from '../domain/map-replay.ts'

interface AlbumLabels {
  filters: Pair
  hint: Pair
  revealArt: Pair
  revealAnswer: Pair
  associated: Pair
  fork: Pair
  currentItem: Pair
  returnToList: Pair
  goBack: Pair
  inspect: Pair
  follow: Pair
  switchTarget: Pair
  followGuide: Pair
  resumeGuide: Pair
  triggerLocation: Pair
  operation: Pair
  alternative: Pair
  clue: Pair
  note: Pair
  sourceEntry: Pair
  chapterPath: Pair
  galleryChecklist: Pair
  galleryComplete: Pair
  missingInScopeDone: Pair
  endingsChecklist: Pair
  endingsUnavailable: Pair
  endingAvailable: Pair
  endingPossible: Pair
  endingLater: Pair
  undoCreditsConfirmation: Pair
  emptyReturns: Pair
  knownCount: Pair
  missingReturns: Pair
  nextThreshold: Pair
  undo: Pair
}
export const albumLabels: AlbumLabels = {
  filters: ['搜索与章节', 'Search & chapters'],
  hint: ['看游戏提示', 'Read in-game hint'],
  revealArt: ['揭示画面', 'Reveal image'],
  revealAnswer: ['显示解锁方法', 'Show unlock steps'],
  associated: ['关联收集', 'Related collection'],
  fork: ['同一路线，以下结果互斥', 'Same route, mutually exclusive outcomes'],
  currentItem: ['当前条目', 'Current item'],
  returnToList: ['返回来源列表', 'Return to source list'],
  goBack: ['返回上层详情', 'Back to previous details'],
  inspect: ['地图定位', 'Locate on map'],
  follow: ['开始追踪', 'Start tracking'],
  switchTarget: ['切换追踪', 'Switch tracking target'],
  followGuide: ['跟随攻略', 'Follow in walkthrough'],
  resumeGuide: ['继续攻略 · 第 {step} 步', 'Resume walkthrough · Step {step}'],
  triggerLocation: ['查看触发位置', 'View trigger location'],
  operation: ['触发位置', 'Trigger location'],
  alternative: ['另一种走法', 'Alternative action'],
  clue: ['附近场景', 'Nearby scene'],
  note: ['相关标注', 'Map note'],
  sourceEntry: ['从哪一章进入', 'Enter from'],
  chapterPath: ['从「{from}」进入「{to}」。', 'Reach {to} from {from}.'],
  galleryChecklist: ['记忆缺项清单', 'Missing memories checklist'],
  galleryComplete: [
    '记忆已经集齐，可在游戏中核对成就后单独标记。',
    'All memories are collected. Check the achievement in-game, then mark it separately.',
  ],
  missingInScopeDone: ['当前筛选范围内的缺项已收集。', 'All items in this scope are collected.'],
  endingsChecklist: ['能播放正常片尾的结局', 'Endings with normal credits'],
  endingsUnavailable: [
    '当前剧透范围内没有可显示的结局。',
    'No endings are visible within the current spoiler range.',
  ],
  endingAvailable: ['这次游戏可达', 'Reachable this playthrough'],
  endingPossible: ['可能达成', 'May be reachable'],
  endingLater: ['以后周目', 'Future run'],
  undoCreditsConfirmation: ['撤回片尾确认', 'Undo credits confirmation'],
  emptyReturns: ['累计空手返回', 'Empty-handed returns'],
  knownCount: ['这次游戏', 'This playthrough'],
  missingReturns: [
    '存档没有记录空手返回的次数。',
    'This save does not show how often you returned empty-handed.',
  ],
  nextThreshold: ['下一门槛', 'Next milestone'],
  undo: ['本次收集变更', 'Recent collection changes'],
}

export const relationLabels: Record<EventRelation, Pair> = {
  together: ['同一次触发', 'Same trigger'],
  route: ['另有条件', 'Separate requirements'],
  exclusive: ['互斥走法', 'Mutually exclusive routes'],
  delivery: ['交付时触发', 'Triggered on delivery'],
  later: ['之后可收集', 'Available later'],
  clue: ['待核对的线索', 'Leads to verify'],
}

export const eventStatusLabels: Record<Exclude<EventStatus, 'unknown'>, Pair> = {
  satisfied: ['已知条件满足', 'Known requirements met'],
  conflict: ['当前条件冲突', 'Current requirements conflict'],
}

export const replayText = {
  delivery: ['前置交付', 'Vessel delivery'],
  checkNow: ['交付时核对', 'Check on delivery'],
  unlockAtFinale: ['终局时解锁', 'Unlocks in the finale'],
  requirements: ['查看终局解锁条件', 'View finale unlock requirements'],
  close: ['收起解锁条件', 'Close unlock requirements'],
  deliveryLocation: ['查看交付位置', 'Show delivery location on map'],
  recordedPath: ['本轮交付', 'Delivered this run'],
  reveal: ['查看本轮走法', 'View the path played this run'],
  related: ['查看本轮解锁的记忆', 'View the memory this run unlocks'],
  seenReplay: ['我已在终局看到这段回放', 'I saw this replay in the final confrontation'],
  checkDelivery: ['在周目规划中核对交付', 'Review deliveries in the planner'],
  deliver: ['先完成这条走法的交付。', 'Complete the delivery for this path first.'],
  checkOrder: [
    '在周目规划中核对交付顺序，即可确定出场回合。',
    'Review the delivery order in the planner to determine when she appears.',
  ],
  checkDeliveredOrder: [
    '已交付{chapter}。核对她是第几个交付的容器，即可确定出场回合。',
    'The vessel for {chapter} was delivered. Review its delivery order to determine the round.',
  ],
  checkOutcome: [
    '本轮已交付。请核对实际结局：{choices}。',
    'The vessel was delivered this run. Check which outcome you played: {choices}.',
  ],
  blocked: [
    '本轮已交付的容器或已走过的路线限制了这条走法。',
    'The vessels or routes already played this run limit access to this path.',
  ],
  full: [
    '本轮已交付全部容器。可在下一轮安排这条走法。',
    'All vessels have been delivered this run. Plan this path for another run.',
  ],
  remaining: [
    '已交付 {count} 个容器，还需交付 {remaining} 个。',
    'You have delivered {count} vessels. Deliver {remaining} more.',
  ],
  minimumDelivered: [
    '已交付至少 {count} 个容器，存档未注明交付总数。',
    'Vessels delivered: at least {count}. The save does not specify the total.',
  ],
  finale: ['终局解锁', 'Finale unlock'],
  locate: ['前往终局解锁位置', 'Show finale unlock location on map'],
  back: ['返回交付位置', 'Return to delivery location'],
  steps: ['查看终局对话选项', 'View dialogue choices for the finale'],
  order: [
    '本轮第 {order} 个交付，终局第 {round} 回合出场。',
    'Delivery {order} this run. Appears in round {round} of the final confrontation.',
  ],
  skipped: [
    '本轮首位交付了陌生人，终局会跳过她。另一次流程中先交付其他容器，再交付陌生人。',
    'The Stranger was first this run, so she is skipped. Deliver another vessel before her on a new run.',
  ],
  other: [
    '本轮的走法是「{path}」，对应另一格记忆。',
    'This run followed “{path}”, which unlocks a different memory.',
  ],
  sameMemory: [
    '本轮的走法是「{path}」，也能解锁这格记忆。',
    'This run followed “{path}”, which also unlocks this memory.',
  ],
  reverse: [
    '交付 {count} 个容器后，回放按交付倒序出场。',
    'After {count} deliveries, vessels appear in reverse order.',
  ],
  advance: [
    '轮到她之前，每回合可选 {choice} 推进。她的回放开始时自动解锁。',
    'Choose {choice} each round until she appears. The memory unlocks when her replay begins.',
  ],
  advanceRounds: [
    '前 {count} 回合可选择 {choice} 继续。目标场景开始时自动解锁。',
    'Choose {choice} to continue through the first {count} rounds. The memory unlocks when its scene begins.',
  ],
  first: [
    '她会在第一回合出场，回放开始时自动解锁。',
    'She appears in the first round. The memory unlocks as her replay begins.',
  ],
} satisfies Record<string, Pair>

export function replayOrderText(result: Extract<ReplayRequirement, { kind: 'round' }>): Pair {
  const format = (text: string): string =>
    text.replace('{order}', String(result.order)).replace('{round}', String(result.round))
  return [format(replayText.order[0]), format(replayText.order[1])]
}

export function replaySceneText(action: MapAction): Pair {
  if (!action.scene) return sceneText.replay
  return action.scene[0].startsWith('见到')
    ? [
        `终局中${action.scene[0].slice('见到'.length)}出场时解锁。`,
        `Unlocks when ${action.scene[1]} appears in the final confrontation.`,
      ]
    : [
        `终局中${action.scene[0]}时解锁。`,
        `Unlocks when you see ${action.scene[1]} in the final confrontation.`,
      ]
}

export function replayConfirmationText(action: MapAction): Pair {
  return action.scene
    ? [`我已在终局${action.scene[0]}`, `I saw ${action.scene[1]} in the final confrontation`]
    : replayText.seenReplay
}

export const sceneText = {
  choice: ['关键选择', 'Key choice'],
  auto: ['剧情自动解锁', 'Story trigger'],
  replay: ['终局回放时解锁', 'Unlocks in the final confrontation'],
  menu: ['游戏选项', 'In-game choices'],
  deliveryMenu: ['本章的交付走法示例', 'Example delivery path for this chapter'],
  entryMenu: ['从第一章到本章的走法示例', 'Example path from Chapter I'],
  or: ['或', 'or'],
  choose: ['选择走法', 'Choose a path'],
  track: ['追踪此走法', 'Track this path'],
  switch: ['切换到此走法', 'Switch to this path'],
  preview: ['查看操作', 'View action'],
  count: ['{count} 步', '{count} steps'],
  single: ['1 步', '1 step'],
} satisfies Record<string, Pair>
