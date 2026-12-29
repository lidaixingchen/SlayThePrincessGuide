import type { Pair } from '../domain/catalog.ts'

export const searchText = {
  guide: ['搜索路线、标注或收集项', 'Search routes, map labels or collectibles'],
  guideTip: ['中英名称、地图说明、格位或编号', 'Names, map notes, grid positions or IDs'],
  routeLocking: ['路线锁定机制', 'Route locking mechanism'],
} satisfies Record<string, Pair>
