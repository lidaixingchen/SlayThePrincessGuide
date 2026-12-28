import { shallowRef, watch } from 'vue'
import type { ShallowRef } from 'vue'
import type { Destination } from './domain/sharing.ts'
import { readShare, shareURL, unlockTier } from './domain/sharing.ts'
import { vertices } from './domain/navigation.ts'
import {
  view,
  prefs,
  goalOrigin,
  level,
  trace,
  preview,
  showGroup,
  openModal,
  flash,
  inspect,
  dismiss,
} from './state.ts'
import type { Target } from './state.ts'

export const pendingLink: ShallowRef<Destination | null> = shallowRef(null)
export function currentLink(item?: Target): string {
  const subject: Target | null = item ?? view.track
  const page: 'map' | 'guide' = view.page === 'map' ? 'map' : 'guide'
  if (subject) {
    return shareURL({
      kind: subject.kind,
      id: subject.id,
      origin: goalOrigin(subject),
      lang: prefs.lang,
      page: item ? 'preview' : page,
    })
  }
  const destination: Destination = {
    kind: 'route',
    id: view.key,
    origin: view.origin,
    lang: prefs.lang,
    page,
  }
  if (page === 'map' && view.focus >= 0 && vertices[view.focus]?.key === view.key)
    destination.point = view.focus
  return shareURL(destination)
}
function follow(link: Destination): void {
  pendingLink.value = null
  dismiss()
  if (link.kind === 'route') {
    showGroup(link.id, link.page === 'map' ? 'map' : 'guide', link.origin)
    if (link.point !== undefined && view.focus !== link.point) inspect(link.point, true)
    return
  }
  const target: Target = { kind: link.kind, id: link.id, origin: link.origin }
  if (link.page === 'preview') preview(target)
  else trace(target, link.page)
}
export function followProtected(): void {
  const link: Destination | null = pendingLink.value
  if (!link) return
  level(unlockTier(link))
  follow(link)
}
function receive(applyLanguage: boolean = true): void {
  const hash: string = location.hash
  if (!hash) return
  const link: Destination | null = readShare(hash, prefs.lang)
  if (link && !prefs.reading.chosen) {
    prefs.lang = link.lang
    return
  }
  history.replaceState(history.state, '', location.href.split('#')[0]!)
  if (hash === '#lang=en' || hash === '#lang=zh') {
    prefs.lang = hash === '#lang=en' ? 'en' : 'zh'
    return
  }
  if (!link) {
    flash('shareMissing')
    return
  }
  if (applyLanguage) prefs.lang = link.lang
  if (unlockTier(link) > prefs.level) {
    pendingLink.value = link
    openModal('shared')
    return
  }
  follow(link)
}
export function installShareLinks(): void {
  receive()
  watch(
    (): boolean => prefs.reading.chosen,
    (): void => receive(false),
  )
  window.addEventListener('hashchange', (): void => receive())
}
