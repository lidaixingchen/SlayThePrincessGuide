import type { Pair } from '../domain/catalog.ts'

export const guideStartText = {
  start: ['攻略起点', 'Walkthrough start'],
  heading: ['从哪里开始？', 'Where to start'],
  newGame: ['新游戏', 'New game'],
  forest: ['从林间小路开始', 'Start on the path in the woods'],
  tracked: ['查看追踪目标', 'View tracked goal'],
  findChapter: ['按章节查攻略', 'Browse by chapter'],
  pickMemory: ['选一格记忆', 'Choose a memory'],
  pickAchievement: ['选一项成就', 'Choose an achievement'],
  continueForest: ['继续攻略 · 第 {step} 步', 'Continue walkthrough · Step {step}'],
  readFromStart: ['从头查看', 'Read from the beginning'],
  chapterQuery: ['查找章节', 'Find a chapter'],
  chapterQueryTip: ['章号、中英文名或别名', 'Chapter number, name or alias'],
  closeChapterSearch: ['退出章节查找', 'Exit chapter search'],
  previewing: ['正在预览', 'Previewing'],
} satisfies Record<string, Pair>
