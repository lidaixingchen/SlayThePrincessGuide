import framing from '../data/guide-covers.json' with { type: 'json' }
import { chapterCover } from './catalog.ts'
import type { Tier } from './catalog.ts'

export interface GuideCover {
  image: string
  position?: string
  frame?: string
  underwater?: boolean
}

const frames: Readonly<Record<string, Partial<GuideCover>>> = framing

export function guideCover(key: string, origin: string, level: Tier): GuideCover {
  const image: string = chapterCover(key, origin, level)
  return { image, ...frames[image] }
}
