import { readSection } from './sections.ts'
import { drawingFile } from './domain/sections.ts'
import type { Language } from './domain/catalog.ts'

const MAP_FILES: Record<Language, string> = {
  zh: '再见公主_手绘路线图.excalidraw',
  en: 'Slay_the_Princess.excalidraw',
}
const REVOKE_DELAY: number = 1000
export function saveFile(blob: Blob, name: string): void {
  const link: HTMLAnchorElement = document.createElement('a')
  const url: string = URL.createObjectURL(blob)
  link.href = url
  link.download = name
  link.click()
  window.setTimeout((): void => URL.revokeObjectURL(url), REVOKE_DELAY)
}
export async function saveDrawing(lang: Language): Promise<void> {
  const response: Response = await readSection(drawingFile(lang))
  saveFile(await response.blob(), MAP_FILES[lang])
}
