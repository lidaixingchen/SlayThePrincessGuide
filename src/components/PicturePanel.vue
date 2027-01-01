<script setup lang="ts">
import { onUnmounted, ref } from 'vue'
import type { Ref } from 'vue'
import { t, uiText } from '../state.ts'
import { pictureTotal, pictures, quality, loadPictures, usePictures, artUrl } from '../media.ts'
import type { LocalPictures } from '../domain/art.ts'
import Glyph from './Glyph.vue'
import TypefacePicker from './TypefacePicker.vue'
import OfflinePanel from './OfflinePanel.vue'

const busy: Ref<boolean> = ref(false)
const failed: Ref<boolean> = ref(false)
let active: boolean = true
onUnmounted((): void => {
  active = false
})

async function selectImages(event: Event): Promise<void> {
  const input: HTMLInputElement = event.target as HTMLInputElement
  const files: File[] = Array.from(input.files ?? [])
  if (!files.length) return
  failed.value = false
  busy.value = true
  try {
    const selection: LocalPictures = await loadPictures(files)
    if (active) usePictures(selection)
    else selection.dispose()
  } catch {
    failed.value = true
  } finally {
    busy.value = false
    input.value = ''
  }
}
function disconnect(): void {
  usePictures(null)
  failed.value = false
}
</script>
<template>
  <section class="reader-body scrollable artwork-panel" :aria-busy="busy">
    <div class="source-illustration">
      <img :src="artUrl('woods.jpg')" alt="" />
      <div role="status">
        <strong data-quality>{{ t(quality) }}</strong>
        <span v-if="pictures" data-count
          >{{ t('artMatches') }} · {{ uiText(pictures.size, pictureTotal) }}</span
        >
      </div>
    </div>
    <p v-if="pictures && pictures.size < pictureTotal">{{ t('artMissing') }}</p>
    <p v-if="!pictures">{{ t('artLead') }}</p>
    <p class="fine artwork-path">{{ t('artPath') }} <code>game/archive.rpa</code></p>
    <div class="file-actions">
      <label class="action ink file-pick"
        ><Glyph name="archive" />{{ t('artChoose') }}
        <input
          data-rpa
          type="file"
          accept=".rpa"
          :disabled="busy"
          :aria-label="t('artChoose')"
          @change="selectImages"
        />
      </label>
      <label class="action file-pick"
        ><Glyph name="gallery" />{{ t('artFolder') }}
        <input
          data-art-folder
          type="file"
          multiple
          webkitdirectory
          :disabled="busy"
          :aria-label="t('artFolder')"
          @change="selectImages"
        />
      </label>
      <button
        v-if="pictures"
        type="button"
        data-unload
        class="small-link"
        :disabled="busy"
        @click="disconnect"
      >
        {{ t('artReset') }}
      </button>
    </div>
    <p v-if="busy" role="status">{{ t('artReading') }}</p>
    <p v-if="failed" role="alert" class="restriction">{{ t('artBad') }}</p>
    <p class="fine">{{ t('artFolderHelp') }}</p>
    <p class="save-box"><Glyph name="lock" />{{ t('artPrivacy') }}</p>
    <TypefacePicker />
    <OfflinePanel />
  </section>
</template>
