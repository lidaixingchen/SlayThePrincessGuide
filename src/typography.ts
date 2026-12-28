import { shallowReactive } from 'vue'

export type LocalTypeface = 'kelmscott' | 'kaiti'

interface TypefaceOptions {
  file: string
  family: string
  property: string
}

export const localTypefaceKinds: readonly LocalTypeface[] = ['kelmscott', 'kaiti']
const localOptions: Record<LocalTypeface, TypefaceOptions> = {
  kelmscott: {
    file: 'KelmscottRomanNF.ttf',
    family: 'Local Kelmscott',
    property: '--local-kelmscott',
  },
  kaiti: {
    file: 'KaiTi.ttf',
    family: 'Local KaiTi',
    property: '--local-kaiti',
  },
}
const faces: Map<LocalTypeface, FontFace> = shallowReactive(new Map<LocalTypeface, FontFace>())
const typographyChanges: EventTarget = new EventTarget()
const FONT_CHANGED: string = 'change'

export function typefaceFile(kind: LocalTypeface): string {
  return localOptions[kind].file
}

export function hasLocalTypeface(kind: LocalTypeface): boolean {
  return faces.has(kind)
}

export function onTypefaceChange(listener: () => void): void {
  typographyChanges.addEventListener(FONT_CHANGED, listener)
}

export function shareTypefaces(destination: Document): () => void {
  let shared: FontFace[] = []
  const sync = (): void => {
    for (const face of shared) destination.fonts.delete(face)
    shared = Array.from(faces.values())
    for (const face of shared) destination.fonts.add(face)
  }
  sync()
  onTypefaceChange(sync)
  return (): void => typographyChanges.removeEventListener(FONT_CHANGED, sync)
}

export async function installLocalTypeface(file: File): Promise<void> {
  const kind: LocalTypeface | undefined = localTypefaceKinds.find(
    (candidate: LocalTypeface): boolean =>
      typefaceFile(candidate).toLowerCase() === file.name.toLowerCase(),
  )
  if (!kind) throw new TypeError('字体文件名')
  const options: TypefaceOptions = localOptions[kind]
  const face: FontFace = await new FontFace(options.family, await file.arrayBuffer()).load()
  const previous: FontFace | undefined = faces.get(kind)
  if (previous) document.fonts.delete(previous)
  document.fonts.add(face)
  faces.set(kind, face)
  document.documentElement.style.setProperty(options.property, `"${options.family}"`)
  typographyChanges.dispatchEvent(new Event(FONT_CHANGED))
}

export function resetLocalTypeface(kind: LocalTypeface): void {
  const face: FontFace | undefined = faces.get(kind)
  if (!face) return
  document.fonts.delete(face)
  faces.delete(kind)
  document.documentElement.style.removeProperty(localOptions[kind].property)
  typographyChanges.dispatchEvent(new Event(FONT_CHANGED))
}
