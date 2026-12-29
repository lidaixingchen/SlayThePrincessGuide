import type { Box, Vertex } from '../domain/navigation.ts'
import type { Language } from '../domain/catalog.ts'
import { cover } from './geometry.ts'

export type MeasureContext = Pick<CanvasRenderingContext2D, 'font' | 'measureText' | 'textBaseline'>
export type Alignment = 'left' | 'center' | 'right'

export interface MapRow {
  text: string
  font: string
  align: Alignment
  box: Box
  x: number
  y: number
}

export interface TextLayout {
  rows: MapRow[]
  box: Box
  ruleBox?: Box
}

interface GlyphSize {
  w: number
  ascent: number
  descent: number
}

const REFERENCE_FONT_SIZE: number = 40
const LINE_HEIGHT: number = 1.21
const PARAGRAPH_LEADING: number = 0.42
const TITLE_GAP: number = 0.34
const TITLE_WEIGHT_SCALE: number = 1.04
const RULE_HEIGHT: number = 0.09
const RULE_WIDTH_SHARE: number = 0.69
const VOICE_COLUMN_GAP: number = 0.45
const BOX_TEXT_WIDTH_SHARE: number = 0.87
const BOX_TEXT_HEIGHT_SHARE: number = 0.84
const TEXT_WIDTH_TOLERANCE: number = 1.1
const ELLIPSIS: string = '…'
const SPACE_RUN: RegExp = /\s+/gu
const HAS_HAN: RegExp = /\p{Script=Han}/u
// 前引号和左括号跟随下一个字，句末标点与闭引号跟随前一个字。
const CHINESE_UNITS: RegExp =
  /[\p{Open_Punctuation}\p{Initial_Punctuation}]*(?:[\p{Script=Latin}\d]+|.)[，。！？、：；…\p{Close_Punctuation}\p{Final_Punctuation}]*\s*/gu
const LIST_MARKER: RegExp = /^([-•·])\s+/u
const VOICE_SEPARATOR: RegExp = /\s*—\s*|\s+·\s+/u
const glyphMetrics: Map<string, Map<string, GlyphSize>> = new Map()
let revision: number = 0

export function clearText(): void {
  glyphMetrics.clear()
  revision++
}

export const textRevision = (): number => revision

const fontAt = (family: string, size: number, bold: boolean): string =>
  `${bold ? 'bold ' : ''}${size}px ${family}`

function metric(ctx: MeasureContext, family: string, text: string, bold: boolean): GlyphSize {
  const font: string = fontAt(family, REFERENCE_FONT_SIZE, bold)
  let glyphs: Map<string, GlyphSize> | undefined = glyphMetrics.get(font)
  if (!glyphs) {
    glyphs = new Map()
    glyphMetrics.set(font, glyphs)
  }
  let result: GlyphSize | undefined = glyphs.get(text)
  if (!result) {
    ctx.font = font
    ctx.textBaseline = 'middle'
    const measured: TextMetrics = ctx.measureText(text)
    result = {
      w: measured.width / REFERENCE_FONT_SIZE,
      ascent: measured.actualBoundingBoxAscent / REFERENCE_FONT_SIZE,
      descent: measured.actualBoundingBoxDescent / REFERENCE_FONT_SIZE,
    }
    glyphs.set(text, result)
  }
  return result
}

export const widthOf = (
  ctx: MeasureContext,
  family: string,
  text: string,
  size: number,
  bold: boolean = false,
): number => metric(ctx, family, text, bold).w * size

export const glyphHeight = (ctx: MeasureContext, family: string, lang: Language, size: number): number => {
  const sample: GlyphSize = metric(ctx, family, lang === 'zh' ? '再见公主' : 'Slay the Princess', false)
  return size * (sample.ascent + sample.descent)
}

export function textRow(
  ctx: MeasureContext,
  family: string,
  text: string,
  x: number,
  y: number,
  size: number,
  align: Alignment,
  bold: boolean = false,
): MapRow {
  const { w, ascent, descent }: GlyphSize = metric(ctx, family, text, bold)
  const width: number = w * size
  const left: number = align === 'left' ? x : align === 'center' ? x - width / 2 : x - width
  return {
    text,
    x,
    y,
    font: fontAt(family, size, bold),
    align,
    box: { x: left, y: y - ascent * size, w: width, h: (ascent + descent) * size },
  }
}

export const measureRows = (rows: readonly MapRow[]): Box =>
  rows.slice(1).reduce((box: Box, row: MapRow): Box => cover(box, row.box), rows[0]!.box)

export function fitLine(text: string, maxWidth: number, measure: (text: string) => number): string {
  const line: string = text.replace(SPACE_RUN, ' ').trim()
  if (measure(line) <= maxWidth) return line
  if (measure(ELLIPSIS) > maxWidth) return ''
  const characters: string[] = Array.from(line)
  let min: number = 0
  let max: number = characters.length
  while (min < max) {
    const end: number = Math.ceil((min + max) / 2)
    if (measure(characters.slice(0, end).join('').trimEnd() + ELLIPSIS) <= maxWidth) min = end
    else max = end - 1
  }
  const prefix: string = characters.slice(0, min).join('').trimEnd()
  const lastSpace: number = prefix.lastIndexOf(' ')
  return (lastSpace >= prefix.length / 2 ? prefix.slice(0, lastSpace) : prefix) + ELLIPSIS
}

export function wrap(text: string, maxWidth: number, measure: (text: string) => number): string[] {
  if (measure(text) <= maxWidth) return [text]
  const words: string[] = HAS_HAN.test(text)
    ? (text.match(CHINESE_UNITS) ?? [])
    : text.includes(' ')
      ? text.split(/(?<=\s)/u)
      : Array.from(text)
  const rows: string[] = []
  let row: string = ''
  for (const word of words) {
    const next: string = row + word
    if (row && measure(next.trimEnd()) > maxWidth) {
      rows.push(row.trimEnd())
      row = word.trimStart()
    } else row = next
  }
  if (row) rows.push(row.trimEnd())
  return rows
}

export function repeatExcerpt(text: string): string | undefined {
  const lines: string[] = text.split('\n').map((line: string): string => line.trim())
  const first: string = lines[0]!
  if (
    lines.length < 2 ||
    !lines.every((line: string): boolean => line.toLowerCase() === first.toLowerCase())
  )
    return undefined
  const [phrase, duplicate]: string[] = first.split(/[,，]/u)
  return (duplicate?.trim().toLowerCase() === phrase!.toLowerCase() ? phrase : first) + ELLIPSIS
}

export function nodeText(
  ctx: MeasureContext,
  family: string,
  v: Vertex,
  text: string,
  readingScale: number,
  bold: boolean,
): TextLayout {
  const box: Box = v.box ?? v
  const maxWidth: number = v.box ? v.box.w * BOX_TEXT_WIDTH_SHARE : v.w * TEXT_WIDTH_TOLERANCE
  const maxHeight: number = v.box ? v.box.h * BOX_TEXT_HEIGHT_SHARE : v.h
  const base: number = v.size * readingScale
  const measure = (value: string): number => widthOf(ctx, family, value, base, bold)
  const lines: string[] = text.split('\n').flatMap((line: string): string[] => {
    return v.box ? wrap(line.trim(), maxWidth, measure) : [line.trim()]
  })
  const widest: number = Math.max(1, ...lines.map(measure))
  const size: number = Math.min(base, (base * maxWidth) / widest, maxHeight / (LINE_HEIGHT * lines.length))
  const step: number = size * LINE_HEIGHT
  const x: number = box.x + box.w / 2
  const y: number = box.y + box.h / 2
  const rows: MapRow[] = lines.flatMap((line: string, index: number): MapRow[] => {
    if (!line) return []
    return [
      textRow(ctx, family, line, x, y + step * (index - (lines.length - 1) / 2), size, 'center', bold),
    ]
  })
  return { rows, box: measureRows(rows) }
}

export function proseText(
  ctx: MeasureContext,
  family: string,
  box: Box,
  text: string,
  size: number,
  title: boolean,
  rule: boolean,
  align: Alignment = 'left',
): TextLayout {
  const lines: string[] = text.split('\n')
  const measure = (value: string): number => widthOf(ctx, family, value, size)
  const columns: number = Math.max(
    0,
    ...lines.map((line: string): number => {
      const fields: string[] = line.split(VOICE_SEPARATOR)
      return fields.length === 2 ? measure(fields[0]!) : 0
    }),
  )
  const step: number = size * LINE_HEIGHT
  const rows: MapRow[] = []
  let y: number = box.y + step / 2
  let ruleBox: Box | undefined
  if (title) {
    const heading: string = lines.shift()!.trim()
    const titleSize: number = Math.min(
      size * TITLE_WEIGHT_SCALE,
      box.w / widthOf(ctx, family, heading, 1, true),
    )
    const x: number = align === 'center' ? box.x + box.w / 2 : box.x
    const row: MapRow = textRow(ctx, family, heading, x, y, titleSize, align, true)
    rows.push(row)
    if (!lines[0]?.trim()) lines.shift()
    if (rule) {
      ruleBox = {
        x: row.box.x,
        y: row.box.y + row.box.h + size * TITLE_GAP,
        w: Math.min(box.w * RULE_WIDTH_SHARE, row.box.w),
        h: size * RULE_HEIGHT,
      }
      y = ruleBox.y + ruleBox.h + size * TITLE_GAP + step / 2
    } else y += step + size * PARAGRAPH_LEADING
  }

  let hanging: number = 0
  for (const source of lines) {
    const line: string = source.trim()
    if (!line) {
      hanging = 0
      y += size * PARAGRAPH_LEADING
      continue
    }
    const marker: string | undefined = line.match(LIST_MARKER)?.[0]
    const indent: number = source !== source.trimStart() ? hanging : 0
    if (marker) hanging = measure(marker)
    const fields: string[] = line.split(VOICE_SEPARATOR)
    if (fields.length === 2 && columns + size * VOICE_COLUMN_GAP + measure(fields[1]!) <= box.w) {
      rows.push(textRow(ctx, family, fields[0]!, box.x, y, size, 'left'))
      rows.push(
        textRow(ctx, family, fields[1]!, box.x + columns + size * VOICE_COLUMN_GAP, y, size, 'left'),
      )
      y += step
      continue
    }
    const width: number = box.w - (marker ? hanging : indent)
    const wrapped: string[] = wrap(marker ? line.slice(marker.length) : line, width, measure)
    wrapped.forEach((part: string, index: number): void => {
      const text: string = marker && index === 0 ? marker + part : part
      const dx: number = marker && index > 0 ? hanging : indent
      const x: number = align === 'center' ? box.x + box.w / 2 : box.x + dx
      rows.push(textRow(ctx, family, text, x, y, size, align))
      y += step
    })
  }
  return { rows, box: measureRows(rows), ruleBox }
}
