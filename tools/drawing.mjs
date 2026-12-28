import { readFile, writeFile } from 'node:fs/promises'
import { gzipSync } from 'node:zlib'
const read = async (file) => JSON.parse(await readFile(file, 'utf8'))
const scene = await read('public/guide.excalidraw')
const { vertices } = await read('src/data/chart.json')
const captions = await read('src/data/captions.json')
async function packageDrawing(source, lang) {
  const encoded = gzipSync(JSON.stringify(source)).toString('base64')
  const body =
    'document.currentScript.dispatchEvent(new CustomEvent("guide-map-ready",{detail:"' + encoded + '"}))'
  await writeFile('public/guide-map.' + lang + '.js', body)
}
await packageDrawing(scene, 'zh')
const labels = scene.elements.filter((el) => el.type === 'text')
const padding = 0.92
const maxHeight = 1.02
const lineCap = 5
const glyphWidth = (ch) => {
  if (/[ilI.,'’!;:| ]/.test(ch)) return 0.28
  if (/[ftjr()[\]]/.test(ch)) return 0.36
  if (/[MWmw@%]/.test(ch)) return 0.87
  if (/[A-Z]/.test(ch)) return 0.71
  return 0.56
}
const units = (str) => Array.from(str).reduce((sum, c) => sum + glyphWidth(c), 0)
function wrap(words, limit) {
  const lines = []
  let row = ''
  for (const word of words) {
    const next = row ? row + ' ' + word : word
    if (row && units(next) > limit) {
      lines.push(row)
      row = word
    } else row = next
  }
  if (row) lines.push(row)
  return lines
}
function fit(text, el, point) {
  const raw = text.split('\n')
  const cols = Math.max(point.w, (point.box?.w ?? 0) * padding)
  const rows = Math.max(point.h, (point.box?.h ?? 0) * padding)
  const measure = (lines) => {
    const weight = Math.max(...lines.map(units))
    const size = Math.min(el.fontSize, cols / weight, (rows * maxHeight) / (lines.length * el.lineHeight))
    return {
      size,
      width: size * weight,
      height: size * el.lineHeight * lines.length,
      text: lines.join('\n'),
    }
  }
  let best = measure(raw)
  if (!point.box || raw.length > lineCap) return best
  const words = text.trim().split(/\s+/)
  const width = units(words.join(' '))
  for (let count = 1; count <= lineCap; count++) {
    const target = width / count
    const candidate = measure(wrap(words, target))
    if (candidate.size > best.size) best = candidate
  }
  return best
}
labels.forEach((el, index) => {
  const point = vertices[index]
  const en = captions[point.n][1]
  const { size, width, height, text } = fit(en, el, point)
  el.x += (el.width - width) / 2
  el.y += (el.height - height) / 2
  Object.assign(el, { width, height, fontSize: size, text, originalText: text })
  if (el.customData?.localization) el.customData.localization.language = 'en'
})
await writeFile('public/guide.en.excalidraw', JSON.stringify(scene))
await packageDrawing(scene, 'en')
