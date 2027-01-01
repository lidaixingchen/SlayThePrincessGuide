import type { Pair } from '../domain/catalog.ts'

export const guideStartText = {
  start: ['攻略起点', 'Walkthrough start'],
  heading: ['从哪里开始？', 'Where would you like to start?'],
  newGame: ['新游戏', 'New game'],
  forest: ['从林间小路开始', 'Start on the path in the woods'],
  tracked: ['查看追踪目标', 'View tracked goal'],
  alreadyPlaying: ['已在游戏中？', 'Already playing?'],
  findChapter: ['按章节查攻略', 'Find a walkthrough by chapter'],
  collecting: ['想补收集？', 'Looking to complete your collection?'],
  pickMemory: ['选一格记忆', 'Choose a memory'],
  pickAchievement: ['选一项成就', 'Choose an achievement'],
  continueForest: ['继续攻略 · 第 {step} 步', 'Continue walkthrough · Step {step}'],
  readFromStart: ['从头查看', 'Read from the beginning'],
  chapterQuery: ['查找章节', 'Find a chapter'],
  chapterQueryTip: ['章号、中英文名或别名', 'Chapter number, name or alias'],
  closeChapterSearch: ['退出章节查找', 'Exit chapter search'],
  previewing: ['正在预览', 'Previewing'],
} satisfies Record<string, Pair>
