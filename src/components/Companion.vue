<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, shallowRef, watch } from 'vue'
import type { ComputedRef, Ref, ShallowRef } from 'vue'
import type { Step } from '../domain/catalog.ts'
import { walkLabels } from '../i18n/walk.ts'
import { bi, goalLabel, localName, openGameProgress, prefs, t, view, trackText } from '../state.ts'
import {
  canSeeWalk,
  companionSession,
  locateWalkStep,
  returnToWalkGuide,
  captureWalkContext,
} from '../walk.ts'
import { walkContextKey } from '../domain/walk-progress.ts'
import type { CompanionSession } from '../walk.ts'
import type { WalkContext } from '../domain/walk-progress.ts'
import Glyph from './Glyph.vue'
import WalkSequence from './WalkSequence.vue'
import { shareTypefaces } from '../typography.ts'

const WINDOW_WIDTH: number = 488
const WINDOW_HEIGHT: number = 680
const dialog: Ref<HTMLDialogElement | null> = ref(null)
const popupRoot: ShallowRef<HTMLElement | null> = shallowRef(null)
const popupBlocked: Ref<boolean> = ref(false)
const mapRequest: Ref<number | null> = ref(null)
const keepMain: Ref<HTMLButtonElement | null> = ref(null)
let mapTrigger: HTMLElement | null = null
let popup: Window | null = null
let stopSharing: (() => void) | undefined
let rootSync: MutationObserver | null = null
const target: ComputedRef<string> = computed((): string => {
  const context: WalkContext | undefined = companionSession.value?.context
  if (!context) return ''
  return context.track ? goalLabel(context.track) : localName(context.key)
})
const permitted: ComputedRef<boolean> = computed((): boolean =>
  Boolean(companionSession.value && canSeeWalk(companionSession.value.context)),
)
const sameGuide: ComputedRef<boolean> = computed(
  (): boolean =>
    !!companionSession.value &&
    view.page === 'guide' &&
    walkContextKey(companionSession.value.context) === walkContextKey(captureWalkContext()),
)

function disconnectPopup(): void {
  mapRequest.value = null
  mapTrigger = null
  stopSharing?.()
  stopSharing = undefined
  rootSync?.disconnect()
  rootSync = null
  popup = null
  popupRoot.value = null
}
function closePopup(): void {
  const previous: Window | null = popup
  disconnectPopup()
  previous?.close()
}
function closeCompanion(returnToGuide: boolean = false): void {
  const session: CompanionSession | null = companionSession.value
  dialog.value?.close()
  companionSession.value = null
  popupBlocked.value = false
  closePopup()
  if (returnToGuide && session) returnToWalkGuide(session.context)
}
function copyRootAttributes(destination: Document): void {
  const original: HTMLElement = document.documentElement
  const root: HTMLElement = destination.documentElement
  for (const attr of original.attributes) {
    if (attr.name === 'lang' || attr.name === 'style' || attr.name.startsWith('data-')) {
      root.setAttribute(attr.name, attr.value)
    }
  }
  for (const attr of [...root.attributes]) {
    if (!original.hasAttribute(attr.name)) root.removeAttribute(attr.name)
  }
}
function openPopup(): void {
  const child: Window | null = window.open(
    '',
    '_blank',
    `popup,width=${WINDOW_WIDTH},height=${WINDOW_HEIGHT}`,
  )
  if (!child) {
    popupBlocked.value = true
    return
  }
  const destination: Document = child.document
  destination.title = bi(walkLabels.companion)
  const viewport: HTMLMetaElement = destination.createElement('meta')
  viewport.name = 'viewport'
  viewport.content = 'width=device-width, initial-scale=1'
  destination.head.append(viewport)
  for (const original of document.head.querySelectorAll<HTMLLinkElement | HTMLStyleElement>(
    'link[rel="stylesheet"], style',
  )) {
    const stylesheet: HTMLLinkElement | HTMLStyleElement = destination.importNode(original, true)
    if (original instanceof HTMLLinkElement && stylesheet.tagName === 'LINK') {
      ;(stylesheet as HTMLLinkElement).href = original.href
    }
    destination.head.append(stylesheet)
  }
  copyRootAttributes(destination)
  stopSharing = shareTypefaces(destination)
  rootSync = new MutationObserver((): void => copyRootAttributes(destination))
  rootSync.observe(document.documentElement, { attributes: true })
  child.addEventListener(
    'pagehide',
    (): void => {
      if (popup !== child) return
      dialog.value?.close()
      companionSession.value = null
      disconnectPopup()
    },
    { once: true },
  )
  dialog.value?.close()
  popup = child
  popupRoot.value = destination.body
  popupBlocked.value = false
  child.focus()
}
function locate(_step: Step, index: number): void {
  if (popup && !sameGuide.value) {
    mapTrigger = popup.document.activeElement as HTMLElement | null
    mapRequest.value = index
    void nextTick((): void => keepMain.value?.focus())
    return
  }
  openMap(index)
}
function cancelMap(): void {
  mapRequest.value = null
  mapTrigger?.focus()
  mapTrigger = null
}
function openMap(index: number): void {
  const session: CompanionSession | null = companionSession.value
  if (!session) return
  const step: Step | undefined = session.steps[index]
  if (!step) return
  mapRequest.value = null
  mapTrigger = null
  if (!popup) closeCompanion()
  locateWalkStep(session.context, step, index)
  if (popup) window.focus()
}
function checkDelivery(): void {
  if (!popup) closeCompanion()
  openGameProgress()
  if (popup) window.focus()
}

watch(
  [companionSession, popupRoot],
  (): void => {
    if (companionSession.value && dialog.value && !dialog.value.open) dialog.value.showModal()
  },
  { flush: 'post' },
)
watch(companionSession, (): void => {
  mapRequest.value = null
  mapTrigger = null
  if (popup && companionSession.value) popup.focus()
})
watch(permitted, (allowed: boolean): void => {
  if (!allowed && companionSession.value) closeCompanion()
})
watch(
  (): string => prefs.lang,
  (): void => {
    if (popup) popup.document.title = bi(walkLabels.companion)
  },
)
const closeForPage: () => void = (): void => closeCompanion()
window.addEventListener('pagehide', closeForPage)
onUnmounted((): void => {
  window.removeEventListener('pagehide', closeForPage)
  closeCompanion()
})
</script>

<template>
  <Teleport :to="popupRoot ?? 'body'">
    <dialog
      v-if="companionSession && permitted"
      ref="dialog"
      class="walk-companion"
      :class="{ 'walk-companion-popup': popupRoot }"
      aria-labelledby="walk-companion-heading"
      @cancel.prevent="closeCompanion()"
      @keydown.stop
    >
      <header class="walk-companion-head">
        <div>
          <p>
            <Glyph name="panel" :size="16" />{{ bi(popupRoot ? walkLabels.pinned : walkLabels.companion) }}
          </p>
          <h2 id="walk-companion-heading">
            <span class="walk-screen-reader">{{ bi(walkLabels.target) }}</span
            >{{ target }}
          </h2>
          <small v-if="companionSession.context.origin">
            {{ t('from') }} {{ localName(companionSession.context.origin) }}
          </small>
        </div>
        <button type="button" class="walk-return" @click="closeCompanion()">
          <Glyph name="close" :size="16" />{{ popupRoot ? bi(walkLabels.closeOnly) : t('close') }}
        </button>
      </header>
      <div v-if="popupRoot && !sameGuide" class="walk-main-target">
        <small>{{ bi(walkLabels.mainAt) }} · {{ view.page === 'guide' ? trackText : t(view.page) }}</small>
        <div v-if="mapRequest !== null" class="walk-conflict" @keydown.esc.stop.prevent="cancelMap">
          <p role="status">
            {{
              bi(walkLabels.replaceMap)
                .replace('{target}', target)
                .replace('{step}', String(mapRequest + 1))
            }}
          </p>
          <button type="button" class="action" ref="keepMain" @click="cancelMap">
            {{ bi(walkLabels.keepMain) }}
          </button>
          <button type="button" class="action" data-map-in-main @click="openMap(mapRequest)">
            {{ bi(walkLabels.mapMain) }}
          </button>
        </div>
        <button v-else type="button" class="small-link" @click="closeCompanion(true)">
          <Glyph name="external" :size="15" />{{ bi(walkLabels.openInMain) }} · {{ target }}
        </button>
      </div>
      <WalkSequence
        :context="companionSession.context"
        :steps="companionSession.steps"
        :initial-reading="companionSession.reading"
        compact
        @locate="locate"
        @check-delivery="checkDelivery"
      />
      <footer v-if="!popupRoot" class="walk-companion-foot">
        <small v-if="popupBlocked" role="status">{{ bi(walkLabels.blocked) }}</small>
        <button type="button" class="small-link" @click="openPopup">
          <Glyph name="external" :size="16" />{{ bi(walkLabels.window) }}
        </button>
      </footer>
    </dialog>
  </Teleport>
</template>
