import type { Pair } from '../domain/catalog.ts'
import type { EventRelation, EventStatus } from '../domain/map-events.ts'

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
  clue: ['待核对的线索', 'Leads to verify'],
}

export const eventStatusLabels: Record<Exclude<EventStatus, 'unknown'>, Pair> = {
  satisfied: ['已知条件满足', 'Known requirements met'],
  conflict: ['当前条件冲突', 'Current requirements conflict'],
}

export const replayText = {
  delivery: ['前置交付', 'Vessel delivery'],
  finale: ['终局回放', 'Final confrontation'],
  locate: ['定位终局回放', 'Locate the confrontation'],
  back: ['返回交付位置', 'Return to the delivery'],
  steps: ['终局回放走法示例', 'Example path through the confrontation'],
  order: [
    '本轮第 {order} 个交付，终局第 {round} 回合出场。',
    'Delivery {order} this run · Appears in round {round}.',
  ],
  skipped: [
    '本轮首位交付了陌生人，终局会跳过她的回放。换一轮先交付其他容器。',
    'The Stranger was first this run, so her replay is skipped. Deliver another vessel first on a new run.',
  ],
  other: [
    '本轮记录的是该章的另一种结局。请核对交付走法。',
    'Your record shows a different outcome for this chapter. Check the delivery path.',
  ],
  reverse: [
    '交付五个容器后，回放按交付倒序出场。',
    'After five deliveries, vessels appear in reverse order.',
  ],
  advance: [
    '轮到她之前，每回合可选 {choice} 推进。她的回放开始时自动解锁。',
    'Choose {choice} each round until she appears. The memory unlocks when her replay begins.',
  ],
  first: [
    '她会在第一回合出场，回放开始时自动解锁。',
    'She appears in the first round. The memory unlocks as her replay begins.',
  ],
} satisfies Record<string, Pair>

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
