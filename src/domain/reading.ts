import type { Tier } from './catalog.ts'

export type ReadingMode = 'first' | 'collect' | 'full'
export type TextSize = 'regular' | 'large' | 'largest'
export interface Reading {
  chosen: boolean
  mode: ReadingMode
  scale: TextSize
  illustrated: boolean
  still: boolean
  clearType: boolean
}
export const modes: readonly ReadingMode[] = ['first', 'collect', 'full']
export const scales: readonly TextSize[] = ['regular', 'large', 'largest']
export const newReading = (): Reading => ({
  chosen: false,
  mode: 'first',
  scale: 'regular',
  illustrated: true,
  still: false,
  clearType: false,
})
export const modeTier = (mode: ReadingMode): Tier => (mode === 'first' ? 1 : 4)
export const mayShowArtwork = (mode: ReadingMode, collected: boolean): boolean =>
  mode === 'full' || collected

export type Palette =
  | 'cabin'
  | 'shards'
  | 'blade'
  | 'stair'
  | 'veil'
  | 'moon'
  | 'claw'
  | 'briar'
  | 'chain'
  | 'lace'
  | 'crown'
  | 'thorns'
  | 'ash'
  | 'still'
const palettes: Record<string, Palette> = {
  zch1: 'cabin',
  stranger: 'shards',
  adversary: 'claw',
  tower: 'stair',
  spectre: 'veil',
  nightmare: 'moon',
  razor: 'blade',
  beast: 'claw',
  witch: 'briar',
  prisoner: 'chain',
  damsel: 'lace',
  needle: 'moon',
  fury: 'blade',
  apotheosis: 'crown',
  dragon: 'shards',
  wraith: 'veil',
  clarity: 'moon',
  den: 'claw',
  wild: 'briar',
  thorn: 'thorns',
  cage: 'chain',
  grey: 'ash',
  happy: 'lace',
  ztlq: 'still',
  zfinale: 'still',
}
export const paletteFor = (key: string, illustrated: boolean): Palette =>
  illustrated ? (palettes[key] ?? 'cabin') : 'cabin'
