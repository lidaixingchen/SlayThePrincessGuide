<script setup lang="ts">
import { onMounted, ref, computed, watch } from 'vue'
import type { Ref, ComputedRef } from 'vue'
import { t, bi, prefs, ui, closeOverlay, preview, level, referenceTabs, levelLabels } from '../state.ts'
import { saveDrawing } from '../download.ts'
import { activatesRow } from '../row-action.ts'
import { takeCollectionProgressCategory } from '../collection-progress.ts'
import type { Checklist } from '../domain/catalog.ts'
import { followProtected, followRoute, pendingLink, readRoute } from '../links.ts'
import { unlockTier } from '../domain/sharing.ts'
import { facts, visibleFact } from '../domain/navigation.ts'
import type { Fact } from '../domain/navigation.ts'
import type { Label } from '../i18n/messages.ts'
import ProgressPanel from './ProgressPanel.vue'
import PicturePanel from './PicturePanel.vue'
import ReadingPanel from './ReadingPanel.vue'
import SharedPreview from './SharedPreview.vue'
import { readText as read } from '../i18n/reading.ts'
import site from '../data/site.json' with { type: 'json' }
import Preview from './Preview.vue'
import Glyph from './Glyph.vue'
import ToolButton from './ToolButton.vue'
const modal: Ref<HTMLDialogElement | null> = ref(null)
const progressCategory: Checklist | undefined =
  ui.modal === 'progress' ? takeCollectionProgressCategory() : undefined
const temporary: Ref<boolean> = ref(false)
const permitted: ComputedRef<boolean> = computed(
  (): boolean => !!pendingLink.value && unlockTier(pendingLink.value) <= prefs.level,
)
const stepPreview: ComputedRef<boolean> = computed(
  (): boolean => permitted.value && !!pendingLink.value?.stepId,
)
const outline: ComputedRef<boolean> = computed(
  (): boolean =>
    !!pendingLink.value &&
    pendingLink.value.page === 'guide' &&
    !pendingLink.value.stepId &&
    unlockTier(pendingLink.value) <= prefs.level,
)
const sharedHeading: Ref<HTMLElement | null> = ref(null)
const downloading: Ref<boolean> = ref(false)
const downloadFailed: Ref<boolean> = ref(false)
async function exportDrawing(): Promise<void> {
  downloading.value = true
  downloadFailed.value = false
  try {
    await saveDrawing(prefs.lang)
  } catch {
    downloadFailed.value = true
  } finally {
    downloading.value = false
  }
}
const refs: ComputedRef<Fact[]> = computed((): Fact[] =>
  facts.filter((f: Fact): boolean => f.section === ui.refTab && visibleFact(f, prefs.level)),
)
const title: ComputedRef<Label> = computed(
  (): Label =>
    ui.modal === 'shared'
      ? outline.value
        ? 'shareOutline'
        : stepPreview.value
          ? 'shareStepPreview'
          : temporary.value || permitted.value
            ? 'shareOnceTitle'
            : 'sharedTitle'
      : ui.modal === 'art'
        ? 'artTitle'
        : ui.modal === 'progress'
          ? 'progress'
          : ui.modal === 'help'
            ? 'help'
            : 'notes',
)
const links: Record<string, string> = {
  studio: site.game,
  project: site.repository,
  originalPost: site.flowchart,
  creditsFile: './credits.txt',
  original: 'https://link.excalidraw.com/readonly/eZqhS10VdYvin4HljFUf',
  community1: 'https://steamcommunity.com/sharedfiles/filedetails/?id=3356655869',
  community2: 'https://steamcommunity.com/sharedfiles/filedetails/?id=3362181574',
}
function backdrop(e: MouseEvent): void {
  if (e.target !== modal.value || !modal.value) return
  const rect: DOMRect = modal.value.getBoundingClientRect()
  if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom)
    closeDialog()
}
function closeDialog(): void {
  if (ui.modal === 'progress' && progressCategory) modal.value?.close()
  closeOverlay()
}
watch(
  (): number => ui.refTab,
  (): void => {
    const scroller: HTMLElement | null = document.querySelector('.reader-body')
    if (scroller) scroller.scrollTop = 0
  },
)
watch(
  [pendingLink, (): typeof ui.modal => ui.modal],
  (): void => {
    temporary.value = false
  },
  { flush: 'sync' },
)
watch(
  (): number => prefs.level,
  (): void => {
    if (temporary.value) closeOverlay()
  },
)
watch(
  temporary,
  (open: boolean): void => {
    if (open) sharedHeading.value?.focus()
  },
  { flush: 'post' },
)
onMounted((): void => modal.value?.showModal())
</script>
<template>
  <dialog
    ref="modal"
    class="modal"
    :class="['modal-' + ui.modal]"
    aria-labelledby="dialog-title"
    @click="backdrop"
    @cancel.prevent="closeDialog"
  >
    <Preview v-if="ui.modal === 'preview' && ui.preview" />
    <template v-else>
      <header class="dialog-heading">
        <h2 id="dialog-title" ref="sharedHeading" :tabindex="temporary ? -1 : undefined">
          {{ ui.modal === 'reading' ? bi(read.reading) : ui.modal === 'art' ? bi(read.tools) : t(title) }}
        </h2>
        <ToolButton :label="t('close')" icon="close" @click="closeDialog" />
      </header>
      <ProgressPanel v-if="ui.modal === 'progress'" :category="progressCategory" />
      <ReadingPanel v-if="ui.modal === 'reading'" />
      <PicturePanel v-if="ui.modal === 'art'" />
      <SharedPreview
        v-if="ui.modal === 'shared' && pendingLink && (temporary || outline || stepPreview)"
        :link="pendingLink"
        :outline="outline"
        :step-preview="stepPreview"
      >
        <div v-if="outline || stepPreview" class="row-opts">
          <button type="button" class="action ink" data-shared-follow autofocus @click="followRoute">
            {{ t(outline ? 'shareFollow' : 'showSteps') }}
          </button>
          <button v-if="outline" type="button" class="small-link" data-shared-read @click="readRoute">
            {{ t('shareRead') }}
          </button>
          <button type="button" class="small-link" @click="closeOverlay">{{ t('cancel') }}</button>
        </div>
        <div v-else-if="permitted && pendingLink.page === 'map'" class="row-opts">
          <button type="button" class="action ink" data-shared-map @click="readRoute">
            {{ t('jump') }}
          </button>
          <button type="button" class="small-link" @click="closeOverlay">{{ t('cancel') }}</button>
        </div>
      </SharedPreview>
      <div v-else-if="ui.modal === 'shared' && pendingLink" class="reader-body scrollable">
        <p v-if="permitted">{{ t('shareMapHint') }}</p>
        <p v-else>{{ t('shareRange') }} · {{ t(levelLabels[unlockTier(pendingLink)]) }}</p>
        <div class="row-opts">
          <button class="action ink" type="button" data-shared-once autofocus @click="temporary = true">
            {{ t('shareOnce') }}
          </button>
          <button v-if="!permitted" class="action" type="button" data-shared @click="followProtected">
            {{ t('shareReveal') }}
          </button>
          <button class="small-link" type="button" @click="closeOverlay">{{ t('cancel') }}</button>
        </div>
      </div>
      <div v-if="ui.modal === 'help'" class="reader-body scrollable help-panel">
        <p>{{ t('aboutBody') }}</p>
        <p>{{ t('aboutControls') }}</p>
        <details class="help-shortcuts">
          <summary>{{ t('hotkeys') }}</summary>
          <div class="shortcut-groups">
            <section aria-labelledby="general-shortcuts">
              <h3 id="general-shortcuts">{{ t('keyGeneral') }}</h3>
              <dl>
                <dt>{{ t('openSearch') }}</dt>
                <dd><kbd>/</kbd> <kbd>Ctrl + K</kbd> <kbd>⌘ + K</kbd></dd>
                <dt>{{ t('close') }}</dt>
                <dd><kbd>Esc</kbd></dd>
              </dl>
            </section>
            <section aria-labelledby="map-shortcuts">
              <h3 id="map-shortcuts">{{ t('mapShort') }}</h3>
              <dl>
                <dt>{{ t('keyPan') }}</dt>
                <dd>
                  <kbd>{{ t('keyArrows') }}</kbd>
                </dd>
                <dt>{{ t('keyZoom') }}</dt>
                <dd><kbd>+</kbd> <kbd>−</kbd></dd>
                <dt>{{ t('fit') }}</dt>
                <dd><kbd>0</kbd></dd>
                <dt>{{ t('keyHome') }}</dt>
                <dd><kbd>Home</kbd></dd>
              </dl>
            </section>
          </div>
        </details>
        <h3>{{ t('credits') }}</h3>
        <p class="fine">{{ t('attribution') }}</p>
        <div class="help-links">
          <a v-for="(href, key) in links" :key="key" :href="href" target="_blank" rel="noreferrer"
            >{{ t(key as Label) }} <Glyph name="external" :size="14"
          /></a>
        </div>
        <div class="row-opts">
          <button class="action" :disabled="downloading" data-download @click="exportDrawing">
            <Glyph name="download" />{{ t('download') }}
          </button>
        </div>
        <p v-if="downloadFailed" role="alert">{{ t('downloadError') }}</p>
      </div>
      <template v-if="ui.modal === 'reference'">
        <div class="under-tabs">
          <button
            v-for="(tab, i) in referenceTabs"
            :key="tab"
            :aria-pressed="ui.refTab === i"
            @click="ui.refTab = i"
          >
            {{ t(tab) }}
          </button>
        </div>
        <div class="reader-body scrollable">
          <div class="empty" v-if="!refs.length">
            <p>{{ t('protected') }}</p>
            <button class="small-link" @click="level(4)">{{ t('showAll') }}</button>
          </div>
          <button
            v-for="note in refs"
            :key="note.title[1]"
            class="note-row selectable-row"
            @click="activatesRow($event) && preview({ kind: 'fact', id: String(facts.indexOf(note)) })"
          >
            <strong>{{ bi(note.title) }} <Glyph name="right" :size="14" /></strong>
            <p>{{ bi(note.body) }}</p>
          </button>
        </div>
      </template>
    </template>
  </dialog>
</template>
