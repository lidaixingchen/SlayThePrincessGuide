import { shallowRef, watch } from 'vue'
import type { ShallowRef } from 'vue'
import type { Destination, MapPositionDestination, SharedRoute, StepLocation } from './domain/sharing.ts'
import { mapPositionDestination, readShare, shareURL, sharedRoute, unlockTier } from './domain/sharing.ts'
import { isListHash, readListLocation } from './domain/list-location.ts'
import type { ListLocation } from './domain/list-location.ts'
import {
  view,
  focusedAction,
  prefs,
  goalOrigin,
  level,
  openSharedView,
  rememberSharedPreview,
  openModal,
  flash,
  closeOverlay,
  setLanguage,
  suggestWelcomeLanguage,
  installListLocation,
  restoreListLocation,
  ui,
} from './state.ts'
import type { Target } from './state.ts'
import { followOpenedRoute, saveWalkView } from './walk.ts'

export const pendingLink: ShallowRef<Destination | null> = shallowRef(null)
interface SharedWalkStep {
  key: string
  origin: string
  targetId: string
  stepId: string
}
export const sharedWalkStep: ShallowRef<SharedWalkStep | null> = shallowRef(null)

export function currentMapDestination(): MapPositionDestination | null {
  if (focusedAction.value && prefs.reading.mode === 'full')
    return {
      kind: 'memory',
      ...focusedAction.value.target,
      point: view.focus,
      page: 'map',
      lang: prefs.lang,
    }
  return mapPositionDestination(view.focus, view.mapReading.origin ?? view.origin, prefs.lang)
}
export function currentLink(
  item?: Target,
  stepId?: string,
  routeOnly: boolean = false,
  location?: StepLocation,
): string {
  if (!item && stepId === undefined && !routeOnly && view.page === 'map') {
    const destination: Destination | null = currentMapDestination()
    return destination ? shareURL(destination, prefs.level) : ''
  }
  return shareURL({ ...currentRouteDestination(item, stepId), ...location }, prefs.level)
}

export function currentRouteDestination(item?: Target, stepId?: string): Destination {
  const subject: Target | null = item ?? view.track
  const destination: Destination = {
    kind: subject?.kind ?? 'route',
    id: subject?.id ?? view.key,
    origin: item ? goalOrigin(item) : view.origin,
    action: subject?.action,
    lang: prefs.lang,
    page: item ? 'preview' : 'guide',
  }
  if (stepId !== undefined) destination.stepId = stepId
  if (!subject && view.direction) destination.direction = view.direction
  return destination
}

function changesTracking(link: Destination): boolean {
  if (!view.track || link.page !== 'guide') return false
  const route: SharedRoute | null = sharedRoute(link)
  return (
    route?.targetId !== view.track.id ||
    route.origin !== view.origin ||
    route.key !== view.key ||
    route.action !== view.track.action
  )
}
function follow(link: Destination, replace: boolean = false): void {
  const route: SharedRoute | null = sharedRoute(link)
  if (!route) return
  pendingLink.value = null
  sharedWalkStep.value = null
  openSharedView(link, replace)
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
  const previewFirst: boolean = changesTracking(link)
  level(unlockTier(link))
  if (previewFirst) {
    pendingLink.value = link
    openModal('shared')
  } else follow(link, !!history.state?.share)
}
export function readRoute(): void {
  const link: Destination | null = pendingLink.value
  if (link && unlockTier(link) <= prefs.level) follow(link, !!history.state?.share)
}
export async function followRoute(): Promise<void> {
  const link: Destination | null = pendingLink.value
  if (!link || unlockTier(link) > prefs.level) return
  saveWalkView()
  readRoute()
  if (link.page === 'guide' && !link.stepId) await followOpenedRoute('guide')
}
function receive(restored?: string): void {
  const hash: string = restored ?? location.hash
  if (!hash) return
  if (!restored && isListHash(hash) && !prefs.reading.chosen) return
  const list: ListLocation | null = restored ? null : readListLocation(hash, prefs.level)
  if (list) {
    restoreListLocation(list, history.state === null)
    return
  }
  const link: Destination | null = readShare(hash, prefs.lang)
  const replace: boolean = !!restored || history.state === null
  if (link && !prefs.reading.chosen) {
    suggestWelcomeLanguage(link.lang)
    return
  }
  if (!restored) history.replaceState(history.state, '', location.href.split('#')[0]!)
  if (hash === '#lang=en' || hash === '#lang=zh') {
    setLanguage(hash === '#lang=en' ? 'en' : 'zh')
    return
  }
  if (!link) {
    flash('shareMissing')
    return
  }
  const ask: boolean =
    unlockTier(link) > prefs.level ||
    (link.page === 'guide' && (!link.stepId || changesTracking(link))) ||
    (link.page === 'map' && prefs.reading.mode !== 'full' && link.point !== undefined)
  if (!restored && (ask || link.page === 'preview')) rememberSharedPreview(hash, replace)
  if (ask) {
    pendingLink.value = link
    openModal('shared')
    return
  }
  follow(link, replace)
}
export function installShareLinks(): void {
  receive()
  watch(
    (): boolean => prefs.reading.chosen,
    (chosen: boolean): void => {
      if (chosen) receive()
    },
  )
  watch(
    (): typeof ui.modal => ui.modal,
    (): void => {
      if (ui.modal !== 'shared') pendingLink.value = null
    },
  )
  window.addEventListener('hashchange', (): void => receive())
  window.addEventListener('popstate', (event: PopStateEvent): void => {
    pendingLink.value = null
    if (ui.modal === 'shared') closeOverlay()
    const hash: string | undefined = event.state?.share
    if (hash && ui.modal !== 'preview') receive(hash)
  })
  installListLocation()
}
