import type { ActiveRoute, EntryAvailability } from './domain/planner.ts'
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
    case 'open': {
      const active: ActiveRoute | undefined = run.value.active
      const status: 'open' | 'pending' | 'active' =
        active?.key !== key ? 'open' : active.entryPending ? 'pending' : 'active'
      return bi(chapterAdvice[status]).replace('{chapter}', localName(key))
    }
    case 'runIncomplete':
    case 'used':
      return bi(chapterAdvice[reason]).replace('{chapter}', localName(origin))
    case 'openingChoice':
    case 'shared':
      return bi(chapterAdvice[reason]).replace('{chapter}', localName(key))
    case 'originUnknown':
    case 'full':
    case 'oblivion':
      return bi(chapterAdvice[reason])
    default:
      return bi(entryReasonText(reason))
  }
}
