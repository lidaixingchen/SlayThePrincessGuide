import type { Pair } from '../domain/catalog.ts'

export const checklistLabels: Readonly<
  Record<
    | 'returnToChecklist'
    | 'cumulative'
    | 'file'
    | 'checkingCumulative'
    | 'checkingFile'
    | 'noFile'
    | 'unknownFile'
    | 'closedGroup'
    | 'closedMenu'
    | 'unknownMenu'
    | 'openMenu'
    | 'completeFile'
    | 'scopeComplete'
    | 'fileScopeComplete'
    | 'selectChapter'
    | 'otherChapters'
    | 'nextMissing'
    | 'showMissing'
    | 'hideMissing'
    | 'followReturn'
    | 'followEnding'
    | 'chooseEnding'
    | 'changeEnding'
    | 'currentCredits'
    | 'checkCredits'
    | 'goodEnding'
    | 'goodEndingHint'
    | 'creditsIntro'
    | 'endingReady'
    | 'endingPending'
    | 'endingUnknown'
    | 'obtained',
    Pair
  >
> = {
  returnToChecklist: ['返回收集清单', 'Back to checklist'],
  cumulative: ['攻略累计记忆', 'Memories collected across records'],
  file: ['当前游戏记录', 'Current game record'],
  checkingCumulative: ['查看累计清单', 'View cumulative checklist'],
  checkingFile: ['查看当前记录缺项', 'View gaps in this record'],
  noFile: [
    '可在游戏的记忆画廊核对。应用一份游戏记录后，这里会单独列出该文件的缺项。',
    'Check the in-game Memories gallery. Apply a game record to see what that file is missing.',
  ],
  unknownFile: [
    '部分分组或格位信息未知，请在游戏的记忆画廊核对，或重新导入记录。',
    'Some groups or cells are unknown. Check the in-game Memories gallery or import the record again.',
  ],
  closedGroup: ['尚未开放的分组', 'Groups still locked'],
  closedMenu: ['这份记录的主菜单画廊未开放。', 'The main menu gallery is locked in this record.'],
  unknownMenu: ['这份记录的主菜单画廊状态未知。', 'Main menu gallery access is unknown in this record.'],
  openMenu: ['这份记录的主菜单画廊已开放。', 'The main menu gallery is open in this record.'],
  completeFile: [
    '这份记录的分组和格位已经集齐。打开游戏的记忆画廊，核对成就是否已获得。',
    'Every group and cell is unlocked in this record. Open the in-game Memories gallery to check the achievement.',
  ],
  scopeComplete: ['当前范围已经集齐。', 'All memories in this scope are collected.'],
  fileScopeComplete: ['当前范围没有明确缺失的格位。', 'This scope has no confirmed missing cells.'],
  selectChapter: ['缺项所属章节', 'Chapter of missing memories'],
  otherChapters: ['查看其他章节', 'View other chapters'],
  nextMissing: ['查看下一格', 'View next missing memory'],
  showMissing: ['查看全部缺项', 'View all missing memories'],
  hideMissing: ['收起缺项列表', 'Collapse missing memories'],
  followReturn: ['继续空手返回攻略', 'Continue the empty-handed return guide'],
  followEnding: ['继续攻略', 'Continue walkthrough'],
  chooseEnding: ['选择一个结局', 'Choose an ending'],
  changeEnding: ['换一个结局', 'Change ending'],
  currentCredits: ['我已进入片尾', 'The credits are already playing'],
  checkCredits: [
    '继续观看正常片尾字幕，出现「我们的歌」时核对成就。',
    'Keep watching the full credits. Check the achievement when “Our Song” appears.',
  ],
  goodEnding: ['第一章「好结局」', 'The Good Ending from Chapter I'],
  goodEndingHint: [
    '第一章「好结局」的片尾不满足「我们的歌」的条件。',
    'The Good Ending credits do not qualify for “Our Song.”',
  ],
  creditsIntro: [
    '看完一次符合条件的片尾字幕即可。周目提示基于已记录的条件。',
    'Watch the full credits of one qualifying ending. Availability reflects your recorded playthrough.',
  ],
  endingReady: ['已知条件满足', 'Known requirements met'],
  endingPending: ['需要前置步骤', 'Prerequisites remain'],
  endingUnknown: ['需要核对条件', 'Check requirements'],
  obtained: ['我已获得', 'I earned it'],
}
