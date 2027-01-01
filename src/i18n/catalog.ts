import type { Pair } from '../domain/catalog.ts'

type CatalogKind = 'images' | 'badges'
type CatalogCount = 'all' | 'chapter' | 'missing' | 'available'

export const catalogLabels = {
  jumpChapter: ['按章跳转', 'Jump to chapter'],
  importGallery: ['导入画廊记录', 'Import gallery records'],
  later: ['稍后导入', 'Import later'],
  search: ['搜索', 'Search'],
  slotNumbering: ['格位编号', 'Slot numbering'],
  emptySearch: [
    '当前章节范围和收集状态下没有匹配结果。',
    'No matches in the selected chapters and collection status.',
  ],
  emptyScope: [
    '当前剧透范围内，这里没有可显示的条目。',
    'There are no items to display here within the current spoiler range.',
  ],
  emptyCollected: ['这里还没有标记为已收集的条目。', 'You haven’t marked any items as collected here yet.'],
  clearSearch: ['清除搜索', 'Clear search'],
  showAllItems: ['查看全部条目', 'Show all items'],
} satisfies Record<string, Pair>

export const catalogCounts: Record<CatalogKind, Record<CatalogCount, Pair>> = {
  images: {
    all: ['共 {count} 格', 'Memories · {count}'],
    chapter: ['本章共 {count} 格', 'Memories in this chapter · {count}'],
    missing: ['未收集 {count} 格', 'Missing · {count}'],
    available: ['已收集 {count} 格', 'Collected · {count}'],
  },
  badges: {
    all: ['共 {count} 项', 'Achievements · {count}'],
    chapter: ['本章共 {count} 项', 'Achievements in this chapter · {count}'],
    missing: ['未收集 {count} 项', 'Missing · {count}'],
    available: ['已收集 {count} 项', 'Collected · {count}'],
  },
}
