<script setup lang="ts">
import { computed, ref } from 'vue'
import type { ComputedRef, Ref } from 'vue'
import type { Checklist } from '../domain/catalog.ts'
import { hasProgress, mark, t } from '../state.ts'
import { storageStatus } from '../progress-store.ts'
import Glyph from './Glyph.vue'
const props: Readonly<{ kind: Checklist; id: string; label: string; full?: boolean }> = defineProps<{
  kind: Checklist
  id: string
  label: string
  full?: boolean
}>()
const checked: ComputedRef<boolean> = computed((): boolean => hasProgress(props.kind, props.id))
const saving: Ref<boolean> = ref(false)
async function toggle(): Promise<void> {
  if (saving.value) return
  saving.value = true
  try {
    await mark(props.kind, props.id)
  } finally {
    saving.value = false
  }
}
</script>
<template>
  <button
    type="button"
    role="checkbox"
    :aria-checked="checked"
    :aria-busy="saving || undefined"
    :aria-disabled="saving || undefined"
    :aria-label="t(checked ? 'unmark' : 'mark') + ' · ' + label"
    :title="t(checked ? 'unmark' : 'mark')"
    class="mark"
    :class="{ checked, full }"
    :data-mark="id"
    :disabled="storageStatus !== 'ready'"
    @click.stop="toggle"
  >
    <span class="box-mark"><Glyph v-if="checked" name="check" :size="14" /></span>
    <span v-if="full">{{ t(checked ? 'marked' : 'mark') }}</span>
    <slot />
  </button>
</template>
