<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { ComputedRef, Ref } from 'vue'
import { walkLabels } from '../i18n/walk.ts'
import { bi, t, view } from '../state.ts'
import { currentFollowConflict, dismissFollowConflict, resolveFollowConflict } from '../walk.ts'

const dialog: Ref<HTMLDialogElement | null> = ref(null)
const pending: Ref<boolean> = ref(false)
const failed: Ref<boolean> = ref(false)
const visible: ComputedRef<boolean> = computed(
  (): boolean => view.page === 'map' && !!currentFollowConflict(),
)
function close(): void {
  if (!pending.value) dismissFollowConflict()
}
async function resolve(choice: 'keep-target' | 'use-source'): Promise<void> {
  if (pending.value) return
  pending.value = true
  failed.value = false
  try {
    failed.value = !(await resolveFollowConflict(choice))
  } catch {
    failed.value = true
  } finally {
    pending.value = false
  }
}
watch(
  dialog,
  (element: HTMLDialogElement | null): void => {
    if (!element) return
    failed.value = false
    element.showModal()
  },
  { flush: 'post' },
)
</script>

<template>
  <Teleport to="body">
    <dialog
      v-if="visible"
      ref="dialog"
      class="follow-conflict"
      aria-labelledby="follow-conflict-title"
      @cancel.prevent="close"
    >
      <h2 id="follow-conflict-title">{{ bi(walkLabels.historyConflict) }}</h2>
      <p v-if="failed" role="status">{{ bi(walkLabels.tryAgain) }}</p>
      <div class="actions">
        <button class="action" type="button" :disabled="pending" @click="resolve('keep-target')">
          {{ bi(walkLabels.keepHistory) }}
        </button>
        <button class="action" type="button" :disabled="pending" @click="resolve('use-source')">
          {{ bi(walkLabels.useHistory) }}
        </button>
        <button class="small-link" type="button" :disabled="pending" @click="close">
          {{ t('close') }}
        </button>
      </div>
    </dialog>
  </Teleport>
</template>

<style scoped>
.follow-conflict {
  max-width: min(90%, 34rem);
  padding: 20px;
  background: var(--paper);
  color: var(--ink);
  border: 1px solid var(--line);
}
.follow-conflict::backdrop {
  background: #161215a0;
}
.follow-conflict h2 {
  margin-top: 0;
}
.follow-conflict .actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}
</style>
