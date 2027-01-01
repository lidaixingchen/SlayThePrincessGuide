import { readFile } from 'node:fs/promises'
import { fontFiles } from './typography.mjs'
import { sectionFiles } from './sections.mjs'

export { achievementIndexFile } from '../src/domain/achievement-art.ts'

export const releaseFiles = [
  ...new Set([
    'fonts.css',
    'ink.woff2',
    'serif.woff2',
    'labels.woff',
    ...fontFiles,
    'seal.svg',
    'paper.svg',
    'guide.excalidraw',
    'guide.en.excalidraw',
    ...sectionFiles,
    'OFL.txt',
    'credits.txt',
  ]),
]

export const onlineFolder = 'web-dist'
export const localFolder = 'dist'
export const previews = 'web-art'
export const originals = 'public/game'
const mediaProfiles = {
  full: { width: 960, quality: 74 },
  thumb: { width: 240, quality: 76 },
  chapter: { width: 125, quality: 82 },
  decoration: { width: 1050, quality: 82 },
}
export function settings(name) {
  return mediaProfiles[name.split('/')[0]] ?? mediaProfiles.decoration
}
export function displayFile(name) {
  return name.replace(/\.(jpg|png)$/, '.webp')
}
export async function imageList() {
  const read = async (file) => JSON.parse(await readFile(file, 'utf8'))
  const groups = await read('src/data/gallery.json')
  const decorations = await read('tools/art.json')
  return [
    ...Object.keys(decorations),
    ...groups.flatMap((group) =>
      group.cells.flatMap((cell) => ['full/' + cell.id + '.jpg', 'thumb/' + cell.id + '.png']),
    ),
  ]
}
