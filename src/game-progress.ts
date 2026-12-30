import type { EntryAvailability } from './domain/planner.ts'
import { chapterAdvice, entryReasonText } from './i18n/planner.ts'
import { bi, hasGameProgress, localName, run } from './state.ts'

export function entryLabel(entry: EntryAvailability, key: string = entry.origin): string {
  const name: string = localName(key)
  if (!hasGameProgress.value || entry.reason === 'unrecorded') return name
  return name + ' · ' + bi(entryReasonText(entry.reason))
}

export function entryHint(entry: EntryAvailability): string | undefined {
  const { origin, key, reason }: EntryAvailability = entry
  if (!hasGameProgress.value || reason === 'unrecorded') return
  switch (reason) {
    case 'open':
      return bi(run.value.active?.key === key ? chapterAdvice.active : chapterAdvice.open).replace(
        '{chapter}',
        localName(key),
      )
    case 'runIncomplete':
    case 'used':
      return bi(chapterAdvice[reason]).replace('{chapter}', localName(origin))
    case 'shared':
      return bi(chapterAdvice.shared).replace('{chapter}', localName(key))
    case 'originUnknown':
    case 'full':
    case 'oblivion':
      return bi(chapterAdvice[reason])
    default:
      return bi(entryReasonText(reason))
  }
}
