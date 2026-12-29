import { readFile, writeFile } from 'node:fs/promises'
import { writeSection, writeReadingSections } from './sections.mjs'
import { localizeDrawing, validateDrawing } from './map-positions.mjs'
import { drawingFile } from '../src/domain/sections.ts'

const scene = JSON.parse(await readFile('public/guide.excalidraw', 'utf8'))
validateDrawing(scene)
await writeReadingSections()
await writeSection(drawingFile('zh'), scene)
await localizeDrawing(scene)
await writeFile('public/guide.en.excalidraw', JSON.stringify(scene))
await writeSection(drawingFile('en'), scene)
