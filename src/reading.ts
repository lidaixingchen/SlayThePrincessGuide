import { computed, watchEffect } from 'vue'
import type { ComputedRef } from 'vue'
import { atTier, chapterKey, ALL, START } from './domain/catalog.ts'
import type { WalkContext } from './domain/walk-progress.ts'
import { modeTier, paletteFor, mayShowArtwork } from './domain/reading.ts'
import type { Palette, Reading, ReadingMode } from './domain/reading.ts'
import { prefs, view, ui, level, goalGroup, hasProgress, targetVisible } from './state.ts'

export const reading: Reading = prefs.reading

export function chooseReading(mode: ReadingMode): void {
  const firstVisit: boolean = !reading.chosen
  const leavingCollection: boolean = reading.mode === 'collect' && mode !== 'collect'
  reading.mode = mode
  reading.chosen = true
  level(modeTier(mode))
  if (mode === 'first' && firstVisit) view.page = 'guide'
  if (mode === 'collect') {
    view.memoryFilter = 'missing'
    view.awardFilter = 'missing'
    if (firstVisit) {
      view.page = 'gallery'
      view.gallery = ALL
    }
  } else if (firstVisit || leavingCollection) {
    if (view.memoryFilter === 'missing') view.memoryFilter = 'displayAll'
    if (view.awardFilter === 'missing') view.awardFilter = 'displayAll'
  }
}
export const currentChapter: ComputedRef<string> = computed((): string => {
  if (ui.modal === 'preview' && ui.preview) {
    return ui.preview.kind === 'memory' ? chapterKey(ui.preview.id) : goalGroup(ui.preview)
  }
  if (view.page === 'gallery') return view.gallery === ALL ? START : view.gallery
  if (view.page === 'achievements') return view.badges === ALL ? START : view.badges
  const route: WalkContext | undefined = view.walkReading?.fromRoute?.context
  if (view.page === 'guide' && route?.track && atTier(route.key, prefs.level) && targetVisible(route.track))
    return route.key
  return view.page === 'plan' ? START : view.key
})
export const palette: ComputedRef<Palette> = computed(
  (): Palette => paletteFor(currentChapter.value, reading.illustrated),
)
export function showPicture(id: string): boolean {
  return mayShowArtwork(reading.mode, hasProgress('images', id))
}
export function applyReading(): void {
  watchEffect((): void => {
    const root: DOMStringMap = document.documentElement.dataset
    root.palette = palette.value
    root.ornaments = reading.illustrated ? 'ink' : 'plain'
    root.textSize = reading.scale
    root.motion = reading.still ? 'still' : 'system'
    root.type = reading.clearType ? 'plain' : 'game'
    root.reading = reading.mode
  })
}
