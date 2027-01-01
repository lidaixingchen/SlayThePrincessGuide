<script setup lang="ts">
import { computed, ref, onUnmounted, nextTick } from 'vue'
import type { ComputedRef, Ref } from 'vue'
import { currentLink, currentMapDestination, currentRouteDestination } from '../links.ts'
import type { StepLocation } from '../domain/sharing.ts'
import { shareURL, sharedRoute, sharedSteps, unlockTier } from '../domain/sharing.ts'
import type { Destination, MapPositionDestination, SharedRoute } from '../domain/sharing.ts'
import { mapNote } from '../domain/map-notes.ts'
import type { MapNote } from '../domain/map-notes.ts'
import { TURN_AWAY } from '../domain/catalog.ts'
import type { Step } from '../domain/catalog.ts'
import {
  bi,
  focusedAction,
  goalLabel,
  levelLabels,
  localName,
  mapStepId,
  nodeTitle,
  prefs,
  t,
  view,
} from '../state.ts'
import type { Target } from '../state.ts'
import type { Label } from '../i18n/messages.ts'
import { sharingLabels as labels } from '../i18n/sharing.ts'
import { replayText } from '../i18n/album.ts'
import { walkLabels } from '../i18n/walk.ts'
import Glyph from './Glyph.vue'
import ToolButton from './ToolButton.vue'

interface Props {
  item?: Target
  stepId?: string
  location?: StepLocation
  routeOnly?: boolean
  manualTarget?: HTMLElement | null
}
const props: Readonly<Props> = defineProps<Props>()
const copied: Ref<boolean> = ref(false)
const copying: Ref<boolean> = ref(false)
const needsManual: Ref<boolean> = ref(false)
const needsChooser: Ref<boolean> = ref(false)
const trigger: Ref<HTMLButtonElement | null> = ref(null)
const chooser: Ref<HTMLDialogElement | null> = ref(null)
const manual: Ref<HTMLElement | null> = ref(null)
const field: Ref<HTMLInputElement | null> = ref(null)
const link: Ref<string> = ref('')
const href: ComputedRef<string> = computed((): string =>
  currentLink(props.item, props.stepId, props.routeOnly, props.location),
)
const label: ComputedRef<Label> = computed(
  (): Label => (props.stepId !== undefined ? 'shareStep' : props.routeOnly ? 'shareRoute' : 'copyLink'),
)
const isMap: ComputedRef<boolean> = computed(
  (): boolean => view.page === 'map' && !props.item && props.stepId === undefined && !props.routeOnly,
)
interface ShareOption {
  kind: 'position' | 'step' | 'route'
  label: string
  name: string
  scope: string
  href: string
}
const options: ComputedRef<ShareOption[]> = computed((): ShareOption[] => {
  if (!isMap.value) return []
  const list: ShareOption[] = []
  const location: MapPositionDestination | null = currentMapDestination()
  if (location) {
    const href: string = shareURL(location, prefs.level)
    const name: string = localName(sharedRoute(location)!.key)
    if (href) {
      const point: number = location.point
      const note: MapNote | undefined = mapNote(point)
      const title: string =
        location.action && focusedAction.value
          ? bi(focusedAction.value.action.title)
          : note
            ? bi(note.title)
            : nodeTitle(point)
      list.push({
        kind: 'position',
        label:
          location.action && focusedAction.value?.action.mode === 'replay'
            ? bi(point === focusedAction.value.finale ? replayText.finale : replayText.delivery)
            : bi(labels.position),
        name: title,
        scope: scope(location, name),
        href,
      })
    } else {
      const entry: Destination = { ...location, point: undefined }
      const entryHref: string = shareURL(entry, prefs.level)
      if (entryHref)
        list.push({
          kind: 'position',
          label: bi(labels.chapter),
          name,
          scope: scope(entry),
          href: entryHref,
        })
    }
  }
  const destination: Destination = currentRouteDestination()
  const route: SharedRoute | null = sharedRoute(destination)
  const href: string = shareURL(destination, prefs.level)
  if (!route || !href) return list
  const chapter: string = localName(route.key)
  const name: string = view.track ? goalLabel(view.track) : chapter
  if (mapStepId.value !== undefined) {
    const stepLink: Destination = { ...destination, stepId: mapStepId.value }
    const stepHref: string = shareURL(stepLink, prefs.level)
    const step: Step | undefined = sharedSteps(route).find(
      (item: Step): boolean => item.id === stepLink.stepId,
    )
    const title: string | undefined =
      stepLink.stepId === TURN_AWAY
        ? bi(walkLabels.leaveTitle)
        : step &&
          (step.action && prefs.reading.mode !== 'full'
            ? name
            : step.title
              ? bi(step.title)
              : view.track
                ? name
                : bi(step.text))
    if (stepHref && title)
      list.push({
        kind: 'step',
        label: t('shareStep'),
        name: title,
        scope: scope(stepLink, name),
        href: stepHref,
      })
  }
  list.push({ kind: 'route', label: t('shareRoute'), name, scope: scope(destination, chapter), href })
  return list
})

function scope(destination: Destination, name?: string): string {
  const entry: string = destination.origin
    ? `${t('sourceRoute')}${prefs.lang === 'zh' ? '' : ' '}${localName(destination.origin)}`
    : ''
  return [name, entry, t(levelLabels[unlockTier(destination)])].filter(Boolean).join(' · ')
}

const FEEDBACK_MS: number = 2000
const copiedOption: Ref<ShareOption['kind'] | null> = ref(null)
let timer: number | undefined
function resetFeedback(): void {
  copied.value = false
  copiedOption.value = null
}
function closeChooser(): void {
  needsChooser.value = false
  resetFeedback()
}
function closeManual(): void {
  if (manual.value instanceof HTMLDialogElement) {
    manual.value.close()
    return
  }
  needsManual.value = false
  trigger.value?.focus()
}
function manualEscape(event: KeyboardEvent): void {
  if (!props.manualTarget || !needsManual.value) return
  event.preventDefault()
  event.stopPropagation()
  closeManual()
}
async function openShare(): Promise<void> {
  if (copying.value) return
  if (needsManual.value) {
    field.value?.focus()
    field.value?.select()
    return
  }
  if (!isMap.value) {
    await share(href.value)
    return
  }
  needsChooser.value = true
  await nextTick()
  chooser.value?.showModal()
}
async function share(url: string, kind?: ShareOption['kind']): Promise<void> {
  if (!url || copying.value) return
  copying.value = true
  try {
    await navigator.clipboard.writeText(url)
    if (!trigger.value || (kind && !chooser.value?.open)) return
    copied.value = true
    copiedOption.value = kind ?? null
    window.clearTimeout(timer)
    timer = window.setTimeout(resetFeedback, FEEDBACK_MS)
  } catch {
    if (!trigger.value || (kind && !chooser.value?.open)) return
    chooser.value?.close()
    closeChooser()
    link.value = url
    needsManual.value = true
    await nextTick()
    if (manual.value instanceof HTMLDialogElement) manual.value.showModal()
    field.value?.focus()
    field.value?.select()
  } finally {
    copying.value = false
  }
}
onUnmounted((): void => window.clearTimeout(timer))
</script>
<template>
  <span class="share-control">
    <button
      ref="trigger"
      :class="label === 'copyLink' ? 'tool' : 'action'"
      type="button"
      data-share
      :disabled="!isMap && !href"
      :title="isMap ? bi(labels.title) : t(label)"
      :aria-label="isMap ? bi(labels.title) : t(label)"
      :aria-disabled="copying || undefined"
      :aria-busy="copying || undefined"
      :aria-haspopup="isMap ? 'dialog' : undefined"
      @click="openShare"
      @keydown.esc="manualEscape"
    >
      <Glyph :name="copied ? 'check' : 'link'" :size="18" />
      <template v-if="label !== 'copyLink'">{{ t(label) }}</template>
    </button>
    <span v-if="copied && !isMap" class="share-message" role="status">{{ t('shareCopied') }}</span>
    <dialog
      v-if="isMap && needsChooser"
      ref="chooser"
      class="modal map-share"
      :aria-label="bi(labels.title)"
      @keydown.stop
      @cancel.stop
      @close="closeChooser"
    >
      <header class="dialog-heading">
        <h2>{{ bi(labels.title) }}</h2>
        <ToolButton :label="t('close')" icon="close" @click="chooser?.close()" />
      </header>
      <div class="reader-body scrollable">
        <p v-if="!options.some((option) => option.kind === 'position')" class="fine">
          {{ bi(labels.selectPosition) }}
        </p>
        <section v-for="option in options" :key="option.kind" class="map-share-option">
          <h3>{{ option.label }}</h3>
          <p>{{ option.name }}</p>
          <p class="fine">{{ option.scope }}</p>
          <button
            class="action"
            type="button"
            :data-share-option="option.kind"
            :aria-label="option.label"
            :aria-disabled="copying || undefined"
            :aria-busy="copying || undefined"
            @click="share(option.href, option.kind)"
          >
            <Glyph :name="copiedOption === option.kind ? 'check' : 'link'" :size="18" />
            {{ bi(labels.copy) }}
          </button>
          <span v-if="copiedOption === option.kind" class="map-share-status" role="status">
            {{ t('shareCopied') }}
          </span>
        </section>
      </div>
    </dialog>
    <Teleport v-if="needsManual" :to="manualTarget ?? 'body'" :disabled="!manualTarget">
      <component
        :is="manualTarget ? 'div' : 'dialog'"
        ref="manual"
        class="manual-link"
        :class="manualTarget ? 'manual-link-inline' : 'modal'"
        :aria-label="manualTarget ? undefined : t('manualLink')"
        @keydown.stop
        @keydown.esc="manualEscape"
        @cancel.stop
        @close="needsManual = false"
      >
        <header :class="manualTarget ? 'manual-link-heading' : 'dialog-heading'">
          <p v-if="manualTarget" role="alert">{{ bi(labels.copyError) }}</p>
          <h2 v-else>{{ t('manualLink') }}</h2>
          <ToolButton :label="t('close')" icon="close" @click="closeManual" />
        </header>
        <div :class="{ 'reader-body': !manualTarget }">
          <input
            ref="field"
            :aria-label="t('manualLink')"
            readonly
            :value="link"
            @focus="field?.select()"
            @click="field?.select()"
          />
        </div>
      </component>
    </Teleport>
  </span>
</template>

<style scoped>
.map-share {
  width: min(580px, 90vw);
  white-space: normal;
}
.map-share-option + .map-share-option {
  margin-top: 1rem;
  padding-top: 1rem;
  border-top: 1px solid var(--line);
}
.map-share-option h3,
.map-share-option p {
  margin-block: 0 0.4rem;
}
.map-share-status {
  margin-inline-start: 0.75rem;
}
</style>
