<script setup lang="ts">
import { ref, computed } from 'vue'
import type { Ref, ComputedRef } from 'vue'
import { progressKinds, totals } from '../domain/catalog.ts'
import type { Checklist, Progress } from '../domain/catalog.ts'
import { merge, exportNotes, readFileData } from '../domain/import.ts'
import type { Loaded } from '../domain/import.ts'
import type { Run, Slot } from '../domain/planner.ts'
import { progress, run, t, uiText, localName, prefs } from '../state.ts'
import Glyph from './Glyph.vue'
import { saveFile } from '../download.ts'

const pending: Ref<Loaded | null> = ref(null)
const busy: Ref<boolean> = ref(false)
const failed: Ref<boolean> = ref(false)
const undo: Ref<{ progress: Progress; run: Run } | null> = ref(null)
const merged: ComputedRef<Progress> = computed(
  (): Progress => (pending.value ? merge(progress.value, pending.value.progress) : progress.value),
)
const delta = (key: Checklist): number => merged.value[key].length - progress.value[key].length
const showRun = (slot: Slot): string => localName(slot.key)
async function choose(e: Event): Promise<void> {
  const input: HTMLInputElement = e.target as HTMLInputElement
  const file: File | undefined = input.files?.[0]
  if (!file) return
  pending.value = null
  failed.value = false
  busy.value = true
  try {
    pending.value = await readFileData(new Uint8Array(await file.arrayBuffer()))
  } catch {
    failed.value = true
  } finally {
    input.value = ''
    busy.value = false
  }
}
function accept(load: boolean): void {
  if (!pending.value) return
  undo.value = { progress: progress.value, run: run.value }
  progress.value = merged.value
  if (load && pending.value.run) run.value = pending.value.run
  pending.value = null
}
function restore(): void {
  if (!undo.value) return
  progress.value = undo.value.progress
  run.value = undo.value.run
  undo.value = null
}
function download(): void {
  const file: Blob = new Blob([exportNotes(progress.value, run.value)], {
    type: 'application/json;charset=utf-8',
  })
  saveFile(file, 'slay-the-princess-' + new Date().toISOString().split('T')[0] + '.json')
}
</script>
<template>
  <div class="reader-body scrollable">
    <div class="score-sheet">
      <div v-for="key in progressKinds" :key="key">
        <p>{{ t(key) }}</p>
        <strong>{{ uiText(progress[key].length, totals[key]) }}</strong>
        <span class="meter"
          ><span :style="{ width: (100 * progress[key].length) / totals[key] + '%' }"
        /></span>
      </div>
    </div>
    <h3>{{ t('archive') }}</h3>
    <p>{{ t('readInfo') }}</p>
    <div class="file-actions">
      <label class="action ink file-pick"
        ><Glyph name="upload" />{{ t('readFile')
        }}<input type="file" :aria-label="t('readFile')" :disabled="busy" @change="choose"
      /></label>
      <button class="action" @click="download"><Glyph name="download" />{{ t('export') }}</button>
    </div>
    <p v-if="busy" role="status">{{ t('reading') }}</p>
    <p v-if="failed" role="alert" class="restriction">{{ t('importError') }}</p>
    <section v-if="pending" class="import-check" data-import-preview>
      <h3>{{ t('importTitle') }} · {{ t(pending.kind) }}</h3>
      <div class="gain" v-for="key in progressKinds" :key="key">
        <span>{{ t(key) }}</span
        ><b>{{ pending.progress[key].length }}</b
        ><small>{{ t('addNew') }} +{{ delta(key) }}</small>
      </div>
      <p v-if="pending.kind === 'persistent'" class="fine">{{ t('importNote') }}</p>
      <template v-if="pending.run"
        ><p>{{ t('delivered') }} · {{ pending.run.slots.length }}</p>
        <p class="fine" v-if="prefs.level === 4">{{ pending.run.slots.map(showRun).join(' → ') }}</p>
        <p v-if="prefs.level === 4 && pending.run.active">
          {{ t('activeRoute') }} · {{ localName(pending.run.active.key) }}
        </p>
        <p class="fine">{{ t('replaceRun') }}</p>
      </template>
      <p class="fine">{{ t('previewNote') }}</p>
      <div class="row-opts">
        <button v-if="pending.run" class="action ink" data-import-run @click="accept(true)">
          {{ t('applyRun') }}
        </button>
        <button
          v-if="pending.kind !== 'slot'"
          class="action"
          :class="{ ink: !pending.run }"
          data-import-go
          @click="accept(false)"
        >
          {{ t('apply') }}
        </button>
        <button class="small-link" @click="pending = null">{{ t('cancel') }}</button>
      </div>
    </section>
    <div v-else-if="undo" class="row-opts import-ok" role="status">
      {{ t('done')
      }}<button class="small-link" data-undo @click="restore">
        <Glyph name="undo" :size="15" />{{ t('undo') }}
      </button>
    </div>
    <details class="fold">
      <summary>{{ t('location') }}</summary>
      <code>SteamLibrary\steamapps\common\Slay the Princess\game\saves</code>
      <code>%APPDATA%\RenPy\SlaythePrincess-1651597024</code>
    </details>
    <p class="fine">{{ t('localOnly') }}</p>
    <p class="fine">{{ t('privacy') }}</p>
  </div>
</template>
