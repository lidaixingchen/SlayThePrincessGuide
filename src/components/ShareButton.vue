<script setup lang="ts">
import { ref, onUnmounted, nextTick } from 'vue'
import type { Ref } from 'vue'
import { currentLink } from '../links.ts'
import { t } from '../state.ts'
import type { Target } from '../state.ts'
import Glyph from './Glyph.vue'
import ToolButton from './ToolButton.vue'

const props: Readonly<{ item?: Target }> = defineProps<{ item?: Target }>()
const copied: Ref<boolean> = ref(false)
const needsManual: Ref<boolean> = ref(false)
const manual: Ref<HTMLDialogElement | null> = ref(null)
const field: Ref<HTMLInputElement | null> = ref(null)
const link: Ref<string> = ref('')
const FEEDBACK_MS: number = 2000
let timer: number | undefined
async function share(): Promise<void> {
  link.value = currentLink(props.item)
  try {
    await navigator.clipboard.writeText(link.value)
    copied.value = true
    window.clearTimeout(timer)
    timer = window.setTimeout((): void => {
      copied.value = false
    }, FEEDBACK_MS)
  } catch {
    needsManual.value = true
    await nextTick()
    manual.value?.showModal()
    field.value?.select()
  }
}
onUnmounted((): void => window.clearTimeout(timer))
</script>
<template>
  <span class="share-control">
    <button
      class="tool"
      type="button"
      data-share
      :title="t('copyLink')"
      :aria-label="t('copyLink')"
      @click="share"
    >
      <Glyph :name="copied ? 'check' : 'link'" :size="18" />
    </button>
    <span v-if="copied" class="share-message" role="status">{{ t('shareCopied') }}</span>
    <dialog
      v-if="needsManual"
      class="modal manual-link"
      ref="manual"
      :aria-label="t('manualLink')"
      @cancel.stop
      @close="needsManual = false"
    >
      <header class="dialog-heading">
        <h2>{{ t('manualLink') }}</h2>
        <ToolButton :label="t('close')" icon="close" @click="manual?.close()" />
      </header>
      <div class="reader-body">
        <input
          ref="field"
          :aria-label="t('manualLink')"
          readonly
          :value="link"
          @focus="field?.select()"
          @click="field?.select()"
        />
      </div>
    </dialog>
  </span>
</template>
