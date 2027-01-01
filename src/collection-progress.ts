import type { Checklist } from './domain/catalog.ts'
import { openModal } from './state.ts'

let pendingCategory: Checklist | undefined

export function openCollectionProgress(category: Checklist): void {
  pendingCategory = category
  openModal('progress')
}

export function takeCollectionProgressCategory(): Checklist | undefined {
  const category: Checklist | undefined = pendingCategory
  pendingCategory = undefined
  return category
}
