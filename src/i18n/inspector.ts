import type { Pair } from '../domain/catalog.ts'
import type { EventStatus } from '../domain/map-events.ts'
import type { MapExit } from '../domain/navigation.ts'

export const inspectorText = {
  details: ['地点详情', 'Location details'],
  voice: ['声音说明', 'Voice notes'],
  voiceChange: ['查看声音变化', 'View the voice change'],
  viewing: ['正在查看', 'Viewing'],
  currentFork: ['当前分岔', 'Current fork'],
  recommended: ['推荐选项', 'Recommended choice'],
  otherExits: ['其他出口', 'Other exits'],
  previewExit: ['预览此出口', 'Preview this exit'],
  backToFork: ['回看这个分岔', 'Review this fork'],
  saveBefore: ['存档时机', 'Save point'],
  previewGuide: ['在分步攻略中预览', 'Preview in the guide'],
  stepTitle: ['第 {number} 步 · {title}', 'Step {number} · {title}'],
  pickStep: ['此处对应多个步骤，请选择要查看的一步。', 'Choose a step at this location.'],
  returnToRoute: ['返回原路线', 'Return to your route'],
  here: ['此处可核对', 'Check at this location'],
  currentTarget: ['当前目标', 'Tracked item'],
  clues: ['相关线索', 'Related clues'],
  exitItems: ['此出口可核对', 'Check on this branch'],
  laterDelivery: ['交付时核对', 'Check on delivery'],
  currentChoice: ['当前操作', 'Current action'],
  readoutExpected: ['路线推演', 'Route inference'],
  readoutRecorded: ['已记录周目', 'Recorded run'],
  currentRun: ['本轮入口', 'Entrances this run'],
  seeEntries: ['查看可用入口', 'View available entrances'],
  previewParent: ['回看入口章节', 'Preview the previous chapter'],
  generalRoute: [
    '如需按此路线达成目标，请读取较早的存档或在另一周目尝试。',
    'Reload an earlier save or try another run to reach the goal by this route.',
  ],
  openPlanner: ['在周目规划中查看', 'Open in run planner'],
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
  no: ['此出口会绕过目标', 'This exit bypasses the goal'],
  unknown: ['是否能回到目标待核对', 'Return to the goal is unverified'],
}
