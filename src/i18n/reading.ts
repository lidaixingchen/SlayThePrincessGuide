import type { Language, Pair, Tier } from '../domain/catalog.ts'
import type { ReadingMode } from '../domain/reading.ts'

export const mobileLanguage: Record<Language, { current: string; target: string; label: string }> = {
  zh: { current: '中', target: 'EN', label: '当前使用中文，切换到英文' },
  en: { current: 'EN', target: '中', label: 'Current language is English. Switch to Chinese.' },
}

export const shortReadingModes: Record<ReadingMode, Pair> = {
  first: ['初次', 'First'],
  collect: ['收集', 'Collect'],
  full: ['完整', 'Full'],
}

export const shortChapterLimits: Record<Tier, Pair> = {
  1: ['一章', 'I'],
  2: ['二章', 'II'],
  3: ['三章+', 'III+'],
  4: ['全部', 'All'],
}
export const readText = {
  reading: ['阅读设置', 'Reading settings'],
  welcome: ['欢迎页', 'Welcome'],
  returnGuide: ['返回攻略', 'Back to guide'],
  choose: ['选择阅读方式', 'Choose how to read'],
  intro: ['你想知道多少？', 'How much do you want to know?'],
  heading: ['再见公主', 'Slay the Princess'],
  edition: ['手绘攻略', 'Illustrated guide'],
  first: ['初次游玩', 'First playthrough'],
  firstDetail: [
    '从第一章开始。每次看一步，隐藏未收集的画面。',
    'Start in Chapter I. See one step at a time, with unseen art hidden.',
  ],
  collect: ['补全收集', 'Find missing memories'],
  collectDetail: [
    '查找所有章节的缺图与成就，点开提示后再看解法。',
    'Search all chapters. Reveal artwork and solutions when you choose.',
  ],
  full: ['完整攻略', 'Complete guide'],
  fullDetail: [
    '展开全部路线、插图和结局。包含完整剧透。',
    'Show every path, illustration and ending. Full spoilers.',
  ],
  later: ['随时可以在「阅读设置」中调整。', 'You can change this anytime under Reading settings.'],
  appearance: ['页面显示', 'Page appearance'],
  scale: ['阅读字号', 'Reading size'],
  regular: ['标准', 'Default'],
  large: ['大', 'Large'],
  largest: ['特大', 'Larger'],
  illustrated: ['章节装饰', 'Chapter artwork'],
  still: ['减少动效', 'Reduce motion'],
  clearType: ['使用清晰易读的正文与标题', 'Use plain, legible type'],
  sample: ['林间有一条小路，小路的尽头有一间小屋。', 'A path runs through the woods to a quiet cabin.'],
  tools: ['插图、字体与离线阅读', 'Art, type & offline access'],
  spoiler: ['章节上限', 'Chapter limit'],
  reveal: ['显示路线详情', 'Reveal route details'],
  conceal: ['收起路线详情', 'Hide route details'],
  retry: ['重新加载', 'Try again'],
  choicesError: ['暂时无法读取游戏选项。', 'Game choices could not be loaded.'],
  loadingMap: ['正在展开手绘地图…', 'Unfolding the map…'],
  mapError: [
    '没有读到地图笔迹，请检查连接或重新解压完整攻略。',
    'The map could not load. Check your connection or extract the complete guide.',
  ],
} as const satisfies Record<string, Pair>
