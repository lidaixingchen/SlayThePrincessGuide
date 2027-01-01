import type { Pair } from '../domain/catalog.ts'

type CatalogKind = 'images' | 'badges'
type CatalogCount = 'all' | 'chapter' | 'missing' | 'available'

export const catalogLabels: Record<'jumpChapter' | 'importGallery' | 'later', Pair> = {
  jumpChapter: ['按章跳转', 'Jump to chapter'],
  importGallery: ['导入画廊记录', 'Import gallery records'],
  later: ['稍后导入', 'Import later'],
}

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
