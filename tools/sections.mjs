import { readFile, writeFile } from 'node:fs/promises'
import { gzipSync } from 'node:zlib'
import { join } from 'node:path'
import { DATA_READY, INK_FILE, choiceFile, drawingFile } from '../src/domain/sections.ts'
import routes from '../src/data/routes.json' with { type: 'json' }

const chapters = Object.keys(routes)
export const sectionFiles = [INK_FILE, drawingFile('zh'), drawingFile('en'), ...chapters.map(choiceFile)]

export async function writeSection(file, data) {
  const encoded = gzipSync(JSON.stringify(data)).toString('base64')
  const script = `document.currentScript.dispatchEvent(new CustomEvent("${DATA_READY}",{detail:"${encoded}"}))`
  await writeFile(join('public', file), script)
}

export function chapterChoices(data, key) {
  const rows = data.routes.filter((row) => row.chapter === key)
  const ids = new Set(rows.flatMap((row) => [...row.picks, ...row.others.map((item) => item.option)]))
  const options = Object.fromEntries([...ids].map((id) => [id, { label: data.options[id].label }]))
  return { routes: rows, options }
}

export async function writeReadingSections() {
  const read = async (file) => JSON.parse(await readFile(join('src', 'data', file), 'utf8'))
  await writeSection(INK_FILE, await read('strokes.json'))
  const data = await read('choices.json')
  await Promise.all(chapters.map((key) => writeSection(choiceFile(key), chapterChoices(data, key))))
}
