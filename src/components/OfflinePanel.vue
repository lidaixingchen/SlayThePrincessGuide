<script setup lang="ts">
import { computed, onMounted } from 'vue'
import type { ComputedRef } from 'vue'
import { bi } from '../state.ts'
import { offlineText as text } from '../i18n/offline.ts'
import {
  applyOfflineUpdate,
  checkOfflineUpdate,
  installOfflineApp,
  manageGallery,
  offlineState as state,
  prepareOffline,
  refreshOffline,
} from '../pwa.ts'
import '../styles/offline.css'

const busy: ComputedRef<boolean> = computed((): boolean => state.activity !== 'idle')
onMounted(refreshOffline)
</script>

<template>
  <section class="offline-panel" aria-labelledby="offline-title" data-offline-panel>
    <h3 id="offline-title">{{ bi(text.title) }}</h3>
    <p v-if="state.phase === 'local'">{{ bi(text.local) }}</p>
    <p v-else-if="state.phase === 'unsupported'">{{ bi(text.unsupported) }}</p>
    <p v-else-if="state.phase === 'preparing'" role="status">{{ bi(text.preparing) }}</p>
    <template v-else-if="state.phase === 'failed'">
      <p role="alert">{{ bi(text.prepareFailed) }}</p>
      <button type="button" class="action" @click="prepareOffline">{{ bi(text.retry) }}</button>
    </template>
    <template v-else>
      <p data-offline-ready>{{ bi(text.ready) }}</p>
      <div v-if="state.total" class="offline-gallery">
        <div class="offline-meter-caption">
          <label for="offline-progress">{{ bi(text.gallery) }}</label>
          <span data-offline-count>{{ state.saved }} / {{ state.total }}</span>
        </div>
        <progress id="offline-progress" :value="state.saved" :max="state.total"></progress>
      </div>
      <div class="offline-actions">
        <button
          type="button"
          class="action"
          data-offline-save
          :disabled="busy || !state.total || state.saved === state.total"
          @click="manageGallery('save-gallery')"
        >
          {{ bi(state.notice === 'partial' ? text.retry : text.save) }}
        </button>
        <button
          type="button"
          class="action"
          data-offline-clear
          :disabled="busy || !state.saved"
          @click="manageGallery('clear-gallery')"
        >
          {{ bi(text.clear) }}
        </button>
      </div>
      <p v-if="state.activity === 'saving'" role="status">{{ bi(text.saving) }}</p>
      <p v-else-if="state.activity === 'clearing'" role="status">{{ bi(text.clearing) }}</p>
      <p v-else-if="state.notice === 'partial'" role="alert" data-offline-partial>
        {{ bi(text.partial) }}
      </p>
      <p v-else-if="state.notice === 'error'" role="alert">{{ bi(text.failed) }}</p>
      <p v-else-if="state.notice === 'saved'" role="status" data-offline-saved>{{ bi(text.saved) }}</p>
      <p v-else-if="state.notice === 'cleared'" role="status">{{ bi(text.cleared) }}</p>

      <div class="offline-actions offline-update">
        <span v-if="state.version">{{ bi(text.version) }} {{ state.version }}</span>
        <button
          v-if="state.updateAvailable"
          type="button"
          class="action"
          data-offline-update
          :disabled="busy"
          @click="applyOfflineUpdate"
        >
          {{ bi(text.update) }}
        </button>
        <button
          v-else
          type="button"
          class="action"
          data-offline-check
          :disabled="busy"
          @click="checkOfflineUpdate"
        >
          {{ bi(text.check) }}
        </button>
      </div>
      <p v-if="state.activity === 'checking'" role="status">{{ bi(text.checking) }}</p>
      <p v-else-if="state.activity === 'updating'" role="status">{{ bi(text.updating) }}</p>
      <p v-else-if="state.updateAvailable" role="status">{{ bi(text.updateReady) }}</p>
      <p v-else-if="state.notice === 'current'" role="status">{{ bi(text.current) }}</p>
    </template>
    <template v-if="state.phase === 'ready' || state.phase === 'preparing'">
      <button
        v-if="state.canInstall"
        type="button"
        class="action"
        data-offline-install
        @click="installOfflineApp"
      >
        {{ bi(text.install) }}
      </button>
      <p v-else-if="state.installed">{{ bi(text.installed) }}</p>
      <p v-else class="offline-install-tip">{{ bi(text.installHelp) }}</p>
    </template>
  </section>
</template>
