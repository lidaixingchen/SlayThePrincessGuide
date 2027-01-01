import { shallowRef, watchEffect, nextTick, computed } from 'vue'
import type { ShallowRef, ComputedRef } from 'vue'
import { artCatalog, indexArchive, indexDirectory } from './domain/art.ts'
import type { LocalPictures } from './domain/art.ts'
import { memories } from './domain/catalog.ts'
import type { Label } from './i18n/messages.ts'
import { achievementIndexFile } from './domain/achievement-art.ts'
import type { AchievementArtIndex, AchievementArtState } from './domain/achievement-art.ts'
import { readSection } from './sections.ts'

export const online: boolean = import.meta.env.MODE !== 'offline'
const baseFolder: string = import.meta.env.DEV ? './web-art/' : './images/'
const names: Map<string, string> = artCatalog(memories.keys())
export const pictureTotal: number = names.size
export const pictures: ShallowRef<LocalPictures | null> = shallowRef(null)
export const quality: ComputedRef<Label> = computed(
  (): Label => (pictures.value ? 'artConnected' : online ? 'artWeb' : 'artOffline'),
)
const placeholder: string = './seal.svg'
const fallback: Map<string, string> = new Map()
const achievementArt: ShallowRef<AchievementArtIndex | null> = shallowRef(null)
let achievementArtRequest: Promise<void> | null = null

export function getAchievementArt(id: string, state: AchievementArtState): string | null {
  if (!achievementArt.value && !achievementArtRequest) {
    achievementArtRequest = readSection(achievementIndexFile)
      .then(async (response: Response): Promise<void> => {
        achievementArt.value = (await response.json()) as AchievementArtIndex
      })
      .catch((): void => {})
      .finally((): void => {
        achievementArtRequest = null
      })
  }
  const index: AchievementArtIndex | null = achievementArt.value
  return state === 'crown' ? (index?.crown ?? null) : (index?.icons[id] ?? null)
}

export function artUrl(name: string): string {
  const standard: string = online ? baseFolder + name.replace(/\.(jpg|png)$/, '.webp') : './game/' + name
  const chosen: string | undefined = pictures.value?.url(name)
  if (chosen) fallback.set(chosen, standard)
  return chosen ?? standard
}
export function galleryImage(id: string, thumb: boolean = false): string {
  return artUrl(thumb ? 'thumb/' + id + '.png' : 'full/' + id + '.jpg')
}
export function logo(key: string): string {
  return artUrl('chapter/' + key + '.png')
}
export function localImage(id: string): boolean {
  return !online || !!pictures.value?.has('full/' + id + '.jpg')
}
export function usePictures(next: LocalPictures | null): void {
  const previous: LocalPictures | null = pictures.value
  fallback.clear()
  pictures.value = next
  if (previous) void nextTick((): void => previous.dispose())
}
export async function loadPictures(files: File[]): Promise<LocalPictures> {
  const archive: File | undefined =
    files.find((file: File): boolean => file.name.toLowerCase() === 'archive.rpa') ??
    files.find((file: File): boolean => file.name.toLowerCase().endsWith('.rpa'))
  return archive ? indexArchive(archive, names) : indexDirectory(files, names)
}
export function watchArtwork(): void {
  watchEffect((): void => {
    const style: CSSStyleDeclaration = document.documentElement.style
    style.setProperty('--portrait', 'url("' + artUrl('portrait.png') + '")')
    style.setProperty('--woods', 'url("' + artUrl('woods.jpg') + '")')
  })
  document.addEventListener(
    'error',
    (event: Event): void => {
      const target: EventTarget | null = event.target
      if (
        !(target instanceof HTMLImageElement) ||
        target.hasAttribute('data-achievement-image') ||
        target.getAttribute('src') === placeholder
      )
        return
      const url: string | undefined = fallback.get(target.src)
      if (!url) target.classList.add('art-fallback')
      target.src = url ?? placeholder
    },
    true,
  )
  document.addEventListener(
    'load',
    (event: Event): void => {
      if (event.target instanceof HTMLImageElement && event.target.getAttribute('src') !== placeholder)
        event.target.classList.remove('art-fallback')
    },
    true,
  )
  window.addEventListener('pagehide', (event: PageTransitionEvent): void => {
    if (!event.persisted) pictures.value?.dispose()
  })
}
