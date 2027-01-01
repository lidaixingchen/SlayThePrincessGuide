import { BETWEEN, FINALE, START, chapterTier } from './catalog.ts'
import type { Chapter, Tier } from './catalog.ts'
import { fold } from './navigation.ts'

const chapterNumbers: Partial<Record<Tier, readonly string[]>> = {
  1: ['第一章', '第1章', 'Chapter 1', 'Chapter I', 'Ch 1', '1', 'I'],
  2: ['第二章', '第2章', 'Chapter 2', 'Chapter II', 'Ch 2', '2', 'II'],
  3: ['第三章', '第3章', 'Chapter 3', 'Chapter III', 'Ch 3', '3', 'III'],
}
const chapterAliases: Readonly<Record<string, readonly string[] | undefined>> = {
  [START]: ['序章', '开场', 'Prologue', 'Opening'],
  [BETWEEN]: ['章节之间', 'Interlude'],
  [FINALE]: ['终局', '结局', 'Finale'],
  spectre: ['Specter'],
  grey: ['Gray', '灰色公主'],
  happy: ['幸福生活', '幸福结局'],
}

export function findChapters(query: string, visible: readonly Chapter[]): Chapter[] {
  const text: string = fold(query)
  if (!text) return [...visible]
  const numberMatch: string | undefined = Object.keys(chapterNumbers).find((part: string): boolean =>
    (chapterNumbers[Number(part) as Tier] ?? []).some((number: string): boolean => fold(number) === text),
  )
  if (numberMatch)
    return visible.filter((chapter: Chapter): boolean => chapterTier(chapter.key) === Number(numberMatch))
  return visible.filter((chapter: Chapter): boolean => {
    const numbers: readonly string[] = chapterNumbers[chapterTier(chapter.key)] ?? []
    const names: string[] = [...chapter.title, chapter.key, ...(chapterAliases[chapter.key] ?? [])]
    return names.some((name: string): boolean => {
      const label: string = fold(name)
      return (
        label.includes(text) ||
        numbers.some((number: string): boolean => (fold(number) + label).includes(text))
      )
    })
  })
}
