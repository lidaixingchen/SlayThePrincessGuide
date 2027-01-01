import type { Language } from './catalog.ts'

export const DATA_READY: string = 'guide-data'
export const INK_FILE: string = 'guide-ink.js'
export const OPTIONS_FILE: string = 'guide-options.js'
export const drawingFile = (lang: Language): string => `guide-map.${lang}.js`
export const choiceFile = (chapter: string): string => `guide-choices-${chapter}.js`
