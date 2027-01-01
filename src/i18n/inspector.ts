import type { Pair } from '../domain/catalog.ts'
import type { EventStatus } from '../domain/map-events.ts'
import type { MapExit } from '../domain/navigation.ts'
import type { ReplayRequirement } from '../domain/map-replay.ts'

export type ReplayPhase = 'delivery' | 'finale'

const phaseText: Readonly<Record<ReplayPhase, { unknown: Pair; order: Pair }>> = {
  delivery: {
    unknown: ['交付顺位未知。', 'Delivery order unknown.'],
    order: ['本轮第 {place} 个交付。', 'Delivery {place} this run.'],
  },
  finale: {
    unknown: ['出场回合未知。', 'Finale round unknown.'],
    order: ['终局第 {place} 回合出场。', 'Appears in round {place} of the finale.'],
  },
}

export function replayStageText(phase: ReplayPhase, requirement?: ReplayRequirement): Pair | undefined {
  if (!requirement || requirement.kind === 'guide' || requirement.kind === 'checkOrder')
    return phaseText[phase].unknown
  if (requirement.kind !== 'round' && requirement.kind !== 'checkOutcome') return
  const position: number | undefined =
    phase === 'delivery' ? requirement.order : requirement.kind === 'round' ? requirement.round : undefined
  if (position === undefined) return phaseText[phase].unknown
  const place: string = String(position)
  const [zh, en]: Pair = phaseText[phase].order
  return [zh.replace('{place}', place), en.replace('{place}', place)]
}

export const inspectorText = {
  details: ['地点详情', 'Location details'],
  closeDetails: ['关闭地点详情', 'Close location details'],
  reopenDetails: ['展开地点详情', 'Open location details'],
  switchOrigin: ['切换来路', 'Switch approach'],
  voice: ['声音说明', 'Voice notes'],
  voiceChange: ['查看声音变化', 'View the voice change'],
  viewing: ['正在查看', 'Viewing'],
  compareRoutes: ['对照走法', 'Compare paths'],
  currentFork: ['接下来怎么做？', 'What will you do?'],
  nextStep: ['下一步', 'Next step'],
  nextChoices: ['查看接下来的选择', 'View the next choices'],
  nextVoice: ['下一章同行', 'Next chapter'],
  leaveBlocked: [
    '会被拦下，回到本章菜单。本章不能再次尝试。',
    'You will be stopped and returned to this menu. You cannot try again this chapter.',
  ],
  leaveStopped: [
    '已回到选择处，空返次数不变。',
    'Back at the menu. The empty return count stays the same.',
  ],
  returnsHere: [
    '本轮已经历过对应章节，会回到这里重新选择。',
    'You have visited the shared chapter this run. Choose again here.',
  ],
  toMirror: [
    '本轮已经历过对应章节，会直接前往镜子。',
    'You have visited the shared chapter this run. You go straight to the mirror.',
  ],
  checkHistory: [
    '先核对本轮经历。点选可预览首次进入的走法。',
    'Check your history this run. Select to preview a first visit.',
  ],
  checkVisit: [
    '请核对本轮是否到过「{chapter}」。点选可预览首次进入的走法。',
    'Have you visited {chapter} this run? Select to preview a first visit.',
  ],
  revisitMenu: [
    '已回到选择处，按这次操作后的条件继续预览。',
    'Back at the menu. The preview uses the result of that choice.',
  ],
  revisitStage: ['已抵达镜子，可继续查看会面过程。', 'At the mirror. Continue to the meeting.'],
  leaveUnknown: [
    '先核对能否离开。交付满两个容器会被拦下，点击可预览成功的走法。',
    'Check whether you can leave. Two deliveries block the attempt. Select to preview a successful return.',
  ],
  targetPath: ['目标路线', 'Path to goal'],
  hoverChoice: ['悬浮预览，点击前进', 'Hover to preview, click to continue'],
  tapChoice: ['轻触前进', 'Tap to continue'],
  keyboardChoice: ['聚焦预览，回车前进', 'Focus to preview, Enter to continue'],
  backToFork: ['返回分岔', 'Back to choices'],
  backOneStep: ['返回上一步', 'Back one step'],
  saveBefore: ['存档时机', 'Save point'],
  previewGuide: ['在分步攻略中预览', 'Preview in the guide'],
  stepTitle: ['第 {number} 步 · {title}', 'Step {number} · {title}'],
  pickStep: ['此处对应多个步骤，请选择要查看的一步。', 'Choose a step at this location.'],
  returnToRoute: ['返回原路线', 'Return to your route'],
  here: ['此处可核对', 'Check at this location'],
  currentTarget: ['当前目标', 'Tracked item'],
  clues: ['相关线索', 'Related clues'],
  exitItems: ['相关收集', 'Related collectibles'],
  laterDelivery: ['交付时核对', 'Check on delivery'],
  currentChoice: ['当前操作', 'Current action'],
  readoutExpected: ['路线推演', 'Route inference'],
  readoutRecorded: ['游戏进度', 'Game progress'],
  seeEntries: ['查看可用入口', 'View available entrances'],
  previewParent: ['回看入口章节', 'Preview the previous chapter'],
  requiresOrigin: ['该目标需要从{chapter}进入。', 'This goal requires the {chapter} entrance.'],
  skippedKiss: ['直接和她一起离开小屋，跳过「亲吻她」。', 'Leave the cabin together, skipping “Kiss her.”'],
  kissPath: [
    '坠入情网之声同行 → 亲吻她 → 和她一起离开小屋',
    'With the Voice of the Smitten → Kiss her → Leave the cabin together',
  ],
  missingKiss: [
    '没有出现「亲吻她」时，回看女巫问为什么交刀的选项。称赞她漂亮，或说双方都受伤、都害怕。',
    'If “Kiss her” is missing, review why you gave the Witch the blade. Say she is beautiful, or say you are both hurt and afraid.',
  ],
  reviewWitch: ['回看女巫章「回应女巫」', 'Review “Answer the Witch” in the Witch chapter'],
  routeNote: ['仅能定位到说明', 'This goal leads to a note'],
  unverifiedTarget: [
    '图中仅标出附近场景。请在解锁步骤中查看具体操作。',
    'The map shows the nearby scene. See the unlock steps for the exact action.',
  ],
  routeUnknown: ['前方还有待核对条件。', 'Conditions ahead still need checking.'],
  routeRange: [
    '解锁操作超出当前剧透范围，路线显示到最后一个可见位置。',
    'The unlock is beyond your spoiler setting. The route stops at the last visible location.',
  ],
  routeConflict: ['已记录周目与路线条件冲突。', 'The recorded run conflicts with this route.'],
  routeDisconnected: ['路线止于目前可核实的位置。', 'The route ends at the last verified location.'],
  reviewCondition: ['回看条件发生的位置', 'Review where the condition applies'],
} satisfies Record<string, Pair>

export const conditionText: Record<EventStatus, Pair> = {
  satisfied: ['已满足', 'Met'],
  conflict: ['条件冲突', 'Conflict'],
  unknown: ['条件待核对', 'Conditions to verify'],
}

export const exitReturns: Record<MapExit['returnsToTarget'], Pair> = {
  yes: ['仍可到达目标', 'This route can still reach the goal'],
  no: ['会错过目标', 'This choice skips the goal'],
  unknown: ['是否能回到目标待核对', 'Return to the goal is unverified'],
}

export function branchItemsText(memories: number, achievements: number, clues: number): Pair {
  const zh: string[] = []
  const en: string[] = []
  if (memories) {
    zh.push(`${memories} 格记忆`)
    en.push(`${memories} ${memories === 1 ? 'memory' : 'memories'}`)
  }
  if (achievements) {
    zh.push(`${achievements} 项成就`)
    en.push(`${achievements} ${achievements === 1 ? 'achievement' : 'achievements'}`)
  }
  if (clues) {
    zh.push(`${clues} 条线索`)
    en.push(`${clues} ${clues === 1 ? 'clue' : 'clues'}`)
  }
  return [zh.join(' · '), en.join(' · ')]
}
