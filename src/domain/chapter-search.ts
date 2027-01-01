import { BETWEEN, FINALE, START, chapterTier } from './catalog.ts'
import type { Chapter, Tier } from './catalog.ts'
import { fold, textMatchRank } from './navigation.ts'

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
  return visible.filter((chapter: Chapter): boolean => chapterMatchRank(chapter, text) !== undefined)
}

const numberedChapters: ReadonlyMap<string, Tier> = new Map(
  Object.entries(chapterNumbers).flatMap(([part, numbers]): [string, Tier][] =>
    numbers.map((number: string): [string, Tier] => [fold(number), Number(part) as Tier]),
  ),
)

export function chapterMatchRank(chapter: Chapter, text: string): number | undefined {
  const tier: Tier = chapterTier(chapter.key)
  const numberMatch: Tier | undefined = numberedChapters.get(text)
  const numbers: readonly string[] = chapterNumbers[tier] ?? []
  if (numberMatch !== undefined) return numberMatch === tier ? textMatchRank([text], text) : undefined
  const names: string[] = [...chapter.title, chapter.key, ...(chapterAliases[chapter.key] ?? [])]
  const folded: string[] = names.map(fold)
  return textMatchRank(
    [
      ...folded,
      ...numbers.flatMap((number: string): string[] =>
        folded.map((name: string): string => fold(number) + name),
      ),
    ],
    text,
  )
}
