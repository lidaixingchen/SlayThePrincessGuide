import { shallowRef, watch } from 'vue'
import type { ShallowRef } from 'vue'
import type { Destination, SharedRoute } from './domain/sharing.ts'
import { readShare, shareURL, sharedRoute, unlockTier } from './domain/sharing.ts'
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
  ui,
} from './state.ts'
import type { Target } from './state.ts'

export const pendingLink: ShallowRef<Destination | null> = shallowRef(null)
interface SharedWalkStep {
  key: string
  origin: string
  targetId: string
  stepId: string
}
export const sharedWalkStep: ShallowRef<SharedWalkStep | null> = shallowRef(null)

export function currentLink(item?: Target, stepId?: string, routeOnly: boolean = false): string {
  const subject: Target | null = item ?? view.track
  const page: Destination['page'] = item
    ? 'preview'
    : view.page === 'map' && !routeOnly && !stepId
      ? 'map'
      : 'guide'
  const destination: Destination = {
    kind: subject?.kind ?? 'route',
    id: subject?.id ?? view.key,
    origin: subject ? goalOrigin(subject) : view.origin,
    lang: prefs.lang,
    page,
  }
  if (stepId !== undefined) destination.stepId = stepId
  if (page === 'map' && view.focus >= 0) {
    const pointLink: string = shareURL({ ...destination, point: view.focus }, prefs.level)
    if (pointLink) return pointLink
  }
  return shareURL(destination, prefs.level)
}

function follow(link: Destination): void {
  const route: SharedRoute | null = sharedRoute(link)
  if (!route) return
  pendingLink.value = null
  sharedWalkStep.value = null
  prefs.lang = link.lang
  dismiss()
  if (link.kind === 'route') {
    showGroup(route.key, link.page === 'map' ? 'map' : 'guide', route.origin)
  } else {
    const target: Target = { kind: link.kind, id: link.id, origin: route.origin }
    if (link.page === 'preview') preview(target)
    else trace(target, link.page)
  }
  if (link.point !== undefined && view.focus !== link.point) inspect(link.point, true)
  if (link.page === 'guide') {
    const stepId: string | undefined = link.stepId
    if (stepId && unlockTier({ ...link, stepId }) <= prefs.level)
      sharedWalkStep.value = { key: route.key, origin: route.origin, targetId: route.targetId, stepId }
  }
}
export function previewRouteStep(key: string, stepId: string): void {
  const link: Destination = { kind: 'route', id: key, origin: '', stepId, lang: prefs.lang, page: 'guide' }
  if (unlockTier(link) > prefs.level) {
    pendingLink.value = link
    openModal('shared')
  } else follow(link)
}
export function followProtected(): void {
  const link: Destination | null = pendingLink.value
  if (!link) return
  level(unlockTier(link))
  follow(link)
}
export function followRoute(): void {
  const link: Destination | null = pendingLink.value
  if (link && unlockTier(link) <= prefs.level) follow(link)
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
  if (!applyLanguage) link.lang = prefs.lang
  if (unlockTier(link) > prefs.level || (link.page === 'guide' && !link.stepId)) {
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
  watch(
    (): typeof ui.modal => ui.modal,
    (): void => {
      if (ui.modal !== 'shared') pendingLink.value = null
    },
  )
  window.addEventListener('hashchange', (): void => receive())
}
