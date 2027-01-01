import type { Pair } from '../domain/catalog.ts'
import type { EventRelation, EventStatus } from '../domain/map-events.ts'
import type { MapAction } from '../domain/map-actions.ts'

interface AlbumLabels {
  hint: Pair
  revealArt: Pair
  revealAnswer: Pair
  unlock: Pair
  alternativePaths: Pair
  associated: Pair
  fork: Pair
  returnToList: Pair
  goBack: Pair
  inspect: Pair
  follow: Pair
  switchTarget: Pair
  followGuide: Pair
  resumeGuide: Pair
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
  reviewGallery: Pair
  openGallery: Pair
  chooseCredits: Pair
  resumeCredits: Pair
  openReturns: Pair
}
export const albumLabels: AlbumLabels = {
  hint: ['看游戏提示', 'Read in-game hint'],
  revealArt: ['揭示画面', 'Reveal image'],
  revealAnswer: ['查看解法', 'Show unlock steps'],
  unlock: ['怎么解锁', 'How to unlock'],
  alternativePaths: ['查看其他走法', 'See other paths'],
  associated: ['关联收集', 'Related collection'],
  fork: ['选择分支', 'Choose an outcome'],
  returnToList: ['返回来源列表', 'Return to source list'],
  goBack: ['返回上层详情', 'Back to previous details'],
  inspect: ['在地图上查看', 'Show on map'],
  follow: ['地图追踪', 'Track on map'],
  switchTarget: ['切换追踪目标', 'Switch target'],
  followGuide: ['跟随攻略', 'Follow guide'],
  resumeGuide: ['继续攻略 · 第 {step} 步', 'Resume at step {step}'],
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
  reviewGallery: ['核对画廊', 'Review gallery'],
  openGallery: ['查看缺失记忆', 'View missing memories'],
  chooseCredits: ['选择片尾路线', 'Choose a credits route'],
  resumeCredits: ['回到所选路线', 'Return to selected route'],
  openReturns: ['查看空手返回', 'View empty-handed returns'],
}

export const relationLabels: Record<EventRelation, Pair> = {
  together: ['同次可得', 'Available together'],
  route: ['顺路可查', 'Along this route'],
  exclusive: ['需要读档改选', 'Reload to choose differently'],
  delivery: ['交付时核对', 'Check on delivery'],
  later: ['之后可收集', 'Available later'],
  clue: ['相关线索', 'Related clues'],
}

export const detailText = {
  protected: [
    '解法超出当前剧透范围。可在阅读设置中调整章节上限。',
    'This solution is outside your spoiler limit. Change the chapter limit in Reading settings to view it.',
  ],
  goodEnding: [
    '首次交付前，在小屋拿刀，下楼后立即杀死公主。确信她已死，接受旁白的奖励。',
    'Before your first vessel delivery, take the blade in the cabin and slay the Princess immediately after going downstairs. Stay certain she is dead and accept the Narrator’s reward.',
  ],
  goodEndingConflict: [
    '这次接受奖励会获得「无路可退」。要拿「好结局」，请读取首次交付前的存档。',
    'Accepting the reward now earns “Past the Point of No Return”. Load a save from before your first delivery to get “The Good Ending”.',
  ],
  earlierSave: [
    '本轮已交付过容器。要拿「好结局」，请读取首次交付前的存档。',
    'You have already delivered a vessel this run. Load a save from before your first delivery to get “The Good Ending”.',
  ],
  rewardRejected: [
    '至少交付一个容器后回到第一章。在小屋拿刀，下楼后立即杀死公主。确信她已死，尝试接受旁白的奖励。',
    'After delivering at least one vessel, return to Chapter I. Take the blade in the cabin and slay the Princess immediately after going downstairs. Stay certain she is dead and try to accept the Narrator’s reward.',
  ],
  thornFreedom: [
    '从女巫进入棘刺。正面回应过去的背叛，赢得她的信任，拿刀割开荆棘。离开前选择「迈向自由」。',
    'Reach the Thorn from the Witch. Acknowledge the betrayal, earn her trust and use the blade to cut through the thorns. Choose to step into freedom before leaving together.',
  ],
  thornSave: [
    '女巫问你为何交刀时存档。进入棘刺地下室后，在第一次回答前再存一份。',
    'Save when the Witch asks why you gave her the blade. Save again before your first reply in the Thorn’s basement.',
  ],
  thornKissEntry: [
    '要亲吻棘刺，在女巫问你为何交刀时，选择能带来坠入情网之声的回答。',
    'To kiss the Thorn, choose a reply that brings the Smitten when the Witch asks why you gave her the blade.',
  ],
  mirrorSave: [
    '想拿两项，在第五面镜子前问完「你是我吗？」后、第一次追问前存档。',
    'To collect both achievements, save at the fifth mirror after asking “Are you me?” and before the first follow-up question.',
  ],
  gameScene: [
    '和少女上楼后坚持留下，让投机者的声音同行。吃饭或拒绝款待后，问她接下来做什么，你会自动赢得游戏。',
    'Insist on staying with the Damsel upstairs to bring the Opportunist. Eat or refuse her hospitality, then ask what to do next. You automatically win the game.',
  ],
  gameMemory: [
    '赢下游戏后继续看完这段剧情，再核对记忆。',
    'After winning the game, continue to the end of the scene, then check for the memory.',
  ],
  gameAward: ['赢下游戏时就可核对成就。', 'You can check for the achievement as soon as you win.'],
  earlier: ['稍早可核对', 'Check earlier'],
  variant: ['按走法核对', 'Check by path'],
  beforeDelivery: ['首次交付前', 'Before your first delivery'],
  afterDelivery: ['首次交付后', 'After your first delivery'],
  relatedCount: [' · {count} 项', ' · {count} items'],
  gameCheck: ['现在核对', 'Check now'],
  galleryProgress: [
    '攻略累计 {confirmed} / {total}，当前范围还差 {missing} 格。',
    'Guide total: {confirmed} / {total}. Missing in this scope: {missing}.',
  ],
  galleryFile: [
    '这份画廊记录明确缺少 {missing} 格。',
    'This gallery record shows {missing} missing memories.',
  ],
  galleryRoutes: [
    '两种灰公主和首位交付的陌生人需要安排不同流程。',
    'Plan separate runs for the two Greys and for delivering the Stranger first.',
  ],
  creditsGoal: [
    '观看符合条件的结局片尾，直到出现这项成就。第一章「好结局」的片尾不计入。',
    'Watch the credits of a qualifying ending until the achievement appears. The Good Ending from Chapter I is excluded.',
  ],
  returnsGoal: [
    '交付第二个容器前，从不同章节空手离开。不确定次数时，可导入周目、手动核对或查看示例。',
    'Leave different chapters empty-handed before delivering your second vessel. If the count is unknown, import a playthrough, check it manually, or see an example.',
  ],
  returnReached: [
    '已达到这一项的返回次数，可在游戏中核对。',
    'You have reached this return count. Check the result in-game.',
  ],
  returnNext: ['下一次可核对：{targets}。', 'After the next return, check for {targets}.'],
  returnFinal: [
    '第六次返回后的循环选项不增加次数。选择「意识消散」后，再分别核对记忆与成就。',
    'Repeating the choice after the sixth return does not increase the count. Let yourself fade, then check the memory and achievement separately.',
  ],
  returnBlocked: [
    '本轮已不能空手返回，可从较早的存档或新游戏查看走法。',
    'You can no longer return empty-handed this run. Review an earlier save or a new game.',
  ],
  returnRequired: ['这一项需要 {count} 次空手返回。', 'This item requires {count} empty-handed returns.'],
} satisfies Record<string, Pair>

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
  steps: ['查看终局对话选项', 'View dialogue choices for the finale'],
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
