<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import type { ComputedRef, Ref } from 'vue'
import { START } from '../domain/catalog.ts'
import { mapNote } from '../domain/map-notes.ts'
import { mapToolsText as labels } from '../i18n/map-tools.ts'
import { readablePoint } from '../map/access.ts'
import {
  afterBranch,
  beforeBranch,
  followingPoint,
  locateTarget,
  resumeRoute,
  visitBranch,
} from '../map/tracking.ts'
import {
  bi,
  focusedAction,
  hasBack,
  hasMapSelection,
  hasNext,
  historyStep,
  home,
  localName,
  prefs,
  preview,
  returnToSource,
  routePlan,
  t,
  trackText,
  ui,
  view,
} from '../state.ts'
import Glyph from './Glyph.vue'
import ShareButton from './ShareButton.vue'
import ToolButton from './ToolButton.vue'

const emit: (event: 'clearSelection') => void = defineEmits<{ clearSelection: [] }>()
const more: Ref<HTMLDetailsElement | null> = ref(null)
const moreToggle: Ref<HTMLElement | null> = ref(null)
const routeControls: ComputedRef<boolean> = computed((): boolean => {
  if (!hasMapSelection.value) return false
  if (view.track) return routePlan.value.status !== 'collection'
  return view.focus >= 0 && mapNote(view.focus)?.kind !== 'legend'
})
const targetAvailable: ComputedRef<boolean> = computed((): boolean => {
  return !!view.track && routePlan.value.status !== 'collection' && readablePoint(routePlan.value.target)
})
const canResume: ComputedRef<boolean> = computed((): boolean => {
  const point: number | undefined = followingPoint.value
  return routeControls.value && point !== undefined && readablePoint(point)
})
const sourceText: ComputedRef<string> = computed(
  (): string => t('sourceRoute') + (prefs.lang === 'zh' ? '' : ' ') + localName(view.origin || START),
)

function closeMore(restoreFocus: boolean): void {
  if (!more.value?.open) return
  more.value.open = false
  if (restoreFocus) moreToggle.value?.focus()
}
function onFocusOut(event: FocusEvent): void {
  if (event.relatedTarget instanceof Node && more.value?.contains(event.relatedTarget)) return
  closeMore(false)
}
function onPointerDown(event: PointerEvent): void {
  if (event.target instanceof Node && !more.value?.contains(event.target)) closeMore(false)
}
function act(action: () => void): void {
  closeMore(true)
  action()
}
watch(
  (): number => ui.revision,
  (): void => closeMore(false),
)
onMounted((): void => document.addEventListener('pointerdown', onPointerDown, true))
onUnmounted((): void => document.removeEventListener('pointerdown', onPointerDown, true))
</script>

<template>
  <div class="map-top" role="group" :aria-label="bi(labels.navigation)">
    <div class="map-controls">
      <div class="map-control-group tools">
        <ToolButton :label="t('back')" icon="back" :disabled="!hasBack" @click="historyStep(-1)" />
        <ToolButton :label="t('forward')" icon="forward" :disabled="!hasNext" @click="historyStep(1)" />
        <ShareButton />
      </div>
      <button class="map-home map-control-group" type="button" :title="t('home')" @click="home">
        <Glyph name="locate" :size="16" />{{ t('home') }}
      </button>
      <button
        v-if="hasMapSelection"
        class="map-clear-selection map-control-group"
        type="button"
        data-map-clear-selection
        @click="emit('clearSelection')"
      >
        <Glyph name="close" :size="16" />
        {{ view.track ? t('exitTrack') : bi(labels.clearSelection) }}
      </button>
      <div v-if="routeControls && (beforeBranch || afterBranch)" class="map-control-group map-branches">
        <button
          v-if="beforeBranch"
          type="button"
          :title="t('returnFork')"
          :aria-label="t('returnFork')"
          @click="visitBranch(beforeBranch)"
        >
          <Glyph name="left" :size="16" /><span>{{ t('returnFork') }}</span>
        </button>
        <button
          v-if="afterBranch"
          type="button"
          :title="bi(labels.nextBranch)"
          :aria-label="bi(labels.nextBranch)"
          @click="visitBranch(afterBranch)"
        >
          <span>{{ bi(labels.nextBranch) }}</span
          ><Glyph name="right" :size="16" />
        </button>
      </div>
      <details
        v-if="targetAvailable || view.source"
        ref="more"
        class="map-more map-control-group"
        @focusout="onFocusOut"
        @keydown.escape.stop.prevent="closeMore(true)"
      >
        <summary ref="moreToggle" :title="bi(labels.more)" :aria-label="bi(labels.more)">
          <Glyph name="menu" :size="17" />
        </summary>
        <div class="map-more-actions">
          <button v-if="targetAvailable" type="button" @click="act(locateTarget)">
            <Glyph name="pin" :size="17" />{{ bi(labels.target) }}
          </button>
          <button v-if="view.source" type="button" @click="act(returnToSource)">
            <Glyph name="undo" :size="17" />{{ bi(labels.source) }}
          </button>
        </div>
      </details>
    </div>
    <div
      v-if="view.track || view.source || canResume || (!view.inspect && readablePoint(view.focus))"
      class="map-tracking map-control-group"
    >
      <div v-if="!view.inspect && readablePoint(view.focus)" class="pinned-goal">
        <button
          type="button"
          :aria-label="t('focusItem')"
          :title="
            focusedAction && prefs.reading.mode === 'full' ? bi(focusedAction.action.title) : t('focusItem')
          "
          @click="view.inspect = true"
        >
          <Glyph name="pin" :size="16" />
          <span
            v-if="focusedAction && prefs.reading.mode === 'full'"
            class="pinned-action"
            data-pinned-action
            >{{ bi(focusedAction.action.title) }}</span
          >
          <span v-else>{{ t('focusItem') }}</span>
        </button>
      </div>
      <button
        v-if="view.track"
        type="button"
        class="map-tracking-copy"
        aria-haspopup="dialog"
        @click="preview(view.track)"
      >
        <strong
          ><Glyph name="pin" :size="15" /><span>{{ bi(labels.tracking) }} · {{ trackText }}</span></strong
        >
        <small>{{ sourceText }}</small>
      </button>
      <button v-if="canResume" class="map-resume" type="button" @click="resumeRoute">
        <Glyph name="locate" :size="16" />{{ bi(labels.resume) }}
      </button>
      <div v-if="targetAvailable || view.source" class="map-tracking-actions">
        <button v-if="targetAvailable" type="button" @click="locateTarget">
          <Glyph name="pin" :size="16" />{{ bi(labels.target) }}
        </button>
        <button v-if="view.source" type="button" @click="returnToSource">
          <Glyph name="undo" :size="16" />{{ bi(labels.source) }}
        </button>
      </div>
    </div>
    <slot name="overview" />
  </div>
</template>

<style src="../styles/map-tools.css"></style>
