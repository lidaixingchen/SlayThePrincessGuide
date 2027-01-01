<script setup lang="ts">
import { view, t, historyStep, hasBack, hasNext, openModal, openReference, ui, mobile } from '../state.ts'
import { ref, watch } from 'vue'
import type { Ref } from 'vue'
import type { Page } from '../state.ts'
import ToolButton from './ToolButton.vue'
import ShareButton from './ShareButton.vue'
import Glyph from './Glyph.vue'

const folded: Ref<boolean> = ref(false)
const STEP: number = 24
const FOLD_AT: number = 98
let lastTop: number = 0
function onScroll(event: Event): void {
  ui.popover = false
  const reader: HTMLElement = event.currentTarget as HTMLElement
  const top: number = reader.scrollTop
  if (top <= STEP || !mobile.value) folded.value = false
  else if (top > FOLD_AT && top - lastTop >= STEP) {
    // 仅在滚动时决定收起，避免触摸选项转移焦点时页头改变高度。
    folded.value = !reader.ownerDocument.activeElement?.matches('.mobile-brand :focus-visible')
  } else if (lastTop - top >= STEP) folded.value = false
  if (Math.abs(lastTop - top) >= STEP || top <= STEP) lastTop = top
}
watch([mobile, (): Page => view.page, (): string => view.key], (): void => {
  folded.value = false
  lastTop = 0
})
</script>
<template>
  <div
    class="paper-scroll"
    :class="['book-' + view.page, { 'fold-brand': folded }]"
    @scroll.passive="onScroll"
  >
    <article class="book-page">
      <header class="book-line">
        <div class="tools">
          <ToolButton :label="t('back')" :disabled="!hasBack" icon="back" @click="historyStep(-1)" />
          <ToolButton :label="t('forward')" :disabled="!hasNext" icon="forward" @click="historyStep(1)" />
          <ShareButton v-if="view.page === 'guide' && !view.guideStart" />
        </div>
        <button class="text-button" @click="openReference('endingRules')">
          <Glyph name="scroll" :size="16" />{{ t('notes') }}
        </button>
        <button v-if="mobile" class="text-button" @click="openModal('progress')">
          <Glyph name="archive" :size="16" />{{ t('progress') }}
        </button>
      </header>
      <slot />
    </article>
  </div>
</template>
