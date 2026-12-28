<script setup lang="ts">
import { view, t, historyStep, hasBack, hasNext, openModal, openReference, ui, mobile } from '../state.ts'
import ToolButton from './ToolButton.vue'
import ShareButton from './ShareButton.vue'
import Glyph from './Glyph.vue'
</script>
<template>
  <div class="paper-scroll" :class="'book-' + view.page" @scroll.passive="ui.popover = false">
    <article class="book-page">
      <header class="book-line">
        <div class="tools">
          <ToolButton :label="t('back')" :disabled="!hasBack" icon="back" @click="historyStep(-1)" />
          <ToolButton :label="t('forward')" :disabled="!hasNext" icon="forward" @click="historyStep(1)" />
          <ShareButton v-if="view.page === 'guide'" />
        </div>
        <button class="text-button" @click="openReference('endingRules')">
          <Glyph name="scroll" :size="16" />{{ t('notes') }}
        </button>
        <button class="text-button" @click="openModal('progress')">
          <Glyph name="archive" :size="16" />{{ t(mobile ? 'progress' : 'manage') }}
        </button>
      </header>
      <slot />
    </article>
  </div>
</template>
