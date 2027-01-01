import type { Pair } from '../domain/catalog.ts'

export const sharingLabels = {
  title: ['地图分享', 'Share from the map'],
  position: ['分享此位置', 'Share this location'],
  chapter: ['只能分享章节入口', 'Only the chapter entrance can be shared'],
  selectPosition: ['请选择地图上的位置后再分享。', 'Select a location on the map to share it.'],
  copy: ['复制链接', 'Copy link'],
  copyError: ['自动复制失败，请手动复制链接。', 'Couldn’t copy the link. Copy it manually.'],
} satisfies Record<string, Pair>
