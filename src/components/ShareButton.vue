<script setup lang="ts">
import { computed, ref, onUnmounted, nextTick } from 'vue'
import type { ComputedRef, Ref } from 'vue'
import { currentLink } from '../links.ts'
import { t } from '../state.ts'
import type { Target } from '../state.ts'
import type { Label } from '../i18n/messages.ts'
import Glyph from './Glyph.vue'
import ToolButton from './ToolButton.vue'

interface Props {
  item?: Target
  stepId?: string
  routeOnly?: boolean
}
const props: Readonly<Props> = defineProps<Props>()
const copied: Ref<boolean> = ref(false)
const needsManual: Ref<boolean> = ref(false)
const manual: Ref<HTMLDialogElement | null> = ref(null)
const field: Ref<HTMLInputElement | null> = ref(null)
const link: Ref<string> = ref('')
const href: ComputedRef<string> = computed((): string =>
  currentLink(props.item, props.stepId, props.routeOnly),
)
const label: ComputedRef<Label> = computed(
  (): Label => (props.stepId !== undefined ? 'shareStep' : props.routeOnly ? 'shareRoute' : 'copyLink'),
)
const FEEDBACK_MS: number = 2000
let timer: number | undefined
async function share(): Promise<void> {
  link.value = href.value
  if (!link.value) return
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
      :class="label === 'copyLink' ? 'tool' : 'action'"
      type="button"
      data-share
      :disabled="!href"
      :title="t(label)"
      :aria-label="t(label)"
      @click="share"
    >
      <Glyph :name="copied ? 'check' : 'link'" :size="18" />
      <template v-if="label !== 'copyLink'">{{ t(label) }}</template>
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
