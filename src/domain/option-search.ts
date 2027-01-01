import type { Pair, Tier } from './catalog.ts'
import type { Destination } from './sharing.ts'

export interface IndexedOption {
  option: string
  label: Pair
  key: string
  origin: string
  menu: string
  sub: Pair
  condition?: Pair
  level: Tier
  point: number
  destination: Omit<Destination, 'lang' | 'page'>
}

export interface OptionHit extends IndexedOption {
  kind: 'option'
  id: string
}
