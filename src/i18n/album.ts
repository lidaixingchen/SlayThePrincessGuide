import type { Pair } from '../domain/catalog.ts'

interface AlbumLabels {
  filters: Pair
  hint: Pair
  revealArt: Pair
  revealAnswer: Pair
}
export const albumLabels: AlbumLabels = {
  filters: ['搜索与章节', 'Search & chapters'],
  hint: ['看游戏提示', 'Read in-game hint'],
  revealArt: ['揭示画面', 'Reveal image'],
  revealAnswer: ['显示解锁方法', 'Show unlock steps'],
}
