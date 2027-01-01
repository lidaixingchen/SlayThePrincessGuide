<script setup lang="ts">
import { ref, shallowRef, computed, nextTick } from 'vue'
import type { Ref, ShallowRef, ComputedRef } from 'vue'
import {
  achievements,
  atTier,
  blankProgress,
  chapters,
  memories,
  progressKinds,
  states,
  totals,
} from '../domain/catalog.ts'
import type { Checklist, Progress } from '../domain/catalog.ts'
import { galleryVerified, visibleCollection } from '../domain/collection.ts'
import type { CollectionRow, GallerySummary } from '../domain/collection.ts'
import { exportNotes, readFileData } from '../domain/import.ts'
import type { Loaded } from '../domain/import.ts'
import { blankRun, deliveryPositions, runStatus } from '../domain/planner.ts'
import type { DeliveryPosition, Run } from '../domain/planner.ts'
import { activeRouteLabel, deliveryCountText, plannerLabels, plannerStatus } from '../i18n/planner.ts'
import { progressText } from '../i18n/progress.ts'
import { reconcileReturnSave, returnPhase, returnTally } from '../domain/return-progress.ts'
import type { WalkNotes } from '../domain/walk-progress.ts'
import { scriptWalkKey } from '../domain/route-session.ts'
import { routeChoiceText } from '../i18n/route-choices.ts'
import {
  applyProgress,
  canUndoReset,
  collectionRows,
  discardTemporaryWalks,
  importUndo,
  previewProgress,
  readBackup,
  recoverWalk,
  refreshProgress,
  resetCollections,
  sameWalkContent,
  storageStatus,
  temporaryWalkStatus,
  undoImport,
  undoReset,
  walkIssues,
  walkNotes,
} from '../progress-store.ts'
import type { ImportPreview, ImportSelection } from '../progress-store.ts'
import {
  bi,
  flash,
  goalLabel,
  hasGameProgress,
  localName,
  prefs,
  progress,
  run,
  t,
  targetVisible,
  uiText,
} from '../state.ts'
import type { Target } from '../state.ts'
import type { Label } from '../i18n/messages.ts'
import { facts } from '../domain/navigation.ts'
import Glyph from './Glyph.vue'
import { saveFile } from '../download.ts'
import { originalRecords } from '../journal.ts'
import { getChoices } from '../sections.ts'

const props: Readonly<{ category?: Checklist }> = defineProps<{ category?: Checklist }>()
const originals: Record<string, string> | undefined = originalRecords()
const pending: ShallowRef<Loaded | null> = shallowRef(null)
const reading: Ref<boolean> = ref(false)
const busy: Ref<boolean> = ref(false)
const message: Ref<Label | null> = ref(null)
const affectedImport: Ref<string> = ref('')
const walkErrorIndex: Ref<number | undefined> = ref()
const review: Ref<{ key: string; revision: number } | undefined> = ref()
const compareSave: Ref<boolean> = ref(false)
const confirmDiscard: Ref<boolean> = ref(false)
const preview: Ref<ImportPreview | null> = ref(null)
const kinds: Ref<Checklist[]> = ref([])
const paths: Ref<string[]> = ref([])
const replaceRun: Ref<boolean> = ref(false)
const resetSelection: Ref<Checklist[]> = ref([])
const resetPreview: Ref<Record<Checklist, CollectionRow> | null> = ref(null)
const cancelReset: Ref<HTMLButtonElement | null> = ref(null)
const openReset: Ref<HTMLButtonElement | null> = ref(null)
const resetUndoButton: Ref<HTMLButtonElement | null> = ref(null)
const ready: ComputedRef<boolean> = computed((): boolean => storageStatus.value === 'ready')
const savedExportLabel: ComputedRef<string> = computed((): string =>
  temporaryWalkStatus.value.active ? bi(['导出已保存的记录', 'Export saved progress']) : t('export'),
)
const saveAlignment: ComputedRef<ReturnType<typeof reconcileReturnSave> | undefined> = computed(
  (): ReturnType<typeof reconcileReturnSave> | undefined => {
    if (pending.value?.kind !== 'slot' || !pending.value.run || !preview.value) return
    return reconcileReturnSave(preview.value.run.value, pending.value.run)
  },
)
const alignText: Record<'earlier' | 'mismatch' | 'unclear', Label> = {
  earlier: 'saveEarlier',
  mismatch: 'saveEvidenceMismatch',
  unclear: 'saveEvidenceUnknown',
}
const phaseText: Record<ReturnType<typeof returnPhase>, Label | undefined> = {
  inProgress: undefined,
  unknown: 'saveReturnPhaseUnknown',
  awaitingChoice: 'saveReturnAwaiting',
  dissolved: 'saveReturnDissolved',
  completed: 'saveReturnCompleted',
}
const menuText: Record<GallerySummary['menu'], Label> = {
  open: 'saveGalleryMenuOpen',
  closed: 'saveGalleryMenuClosed',
  unknown: 'saveGalleryMenuUnknown',
}
interface GalleryReadout {
  counts: string
  status: Label
  menu: Label
}
const galleryReadouts: ComputedRef<{ current?: GalleryReadout; incoming?: GalleryReadout }> = computed(
  (): { current?: GalleryReadout; incoming?: GalleryReadout } =>
    prefs.level === 4
      ? {
          current: galleryReadout(collectionRows.value.images.gallery),
          incoming: galleryReadout(pending.value?.gallery),
        }
      : {},
)
const knownCount = (count: number | null): string =>
  count === null ? t('saveReturnCountUnknown') : String(count)
function returnReadout(value: Run): string {
  const count: ReturnType<typeof returnTally> = returnTally(value)
  return count.pending
    ? t(value.source === 'started' ? 'saveReturnManualTally' : 'saveReturnTally')
        .replace('{total}', knownCount(value.empty))
        .replace('{reported}', knownCount(count.reported))
        .replace('{pending}', String(count.pending))
    : knownCount(value.empty)
}
function galleryReadout(summary: GallerySummary | undefined): GalleryReadout | undefined {
  if (!summary) return
  const groups: GallerySummary['groups'] = summary.groups
  const cells: GallerySummary['cells'] = summary.cells
  const closedGroup: boolean = [...chapters.keys()].some((key: string): boolean => groups[key] === 'closed')
  const uncertain: boolean =
    [...chapters.keys()].some((key: string): boolean => (groups[key] ?? 'unknown') === 'unknown') ||
    [...memories.keys()].some((id: string): boolean => (cells[id] ?? 'unknown') === 'unknown')
  const count: number = [...memories.keys()].filter((id: string): boolean => cells[id] === 'open').length
  const status: Label = galleryVerified(summary)
    ? 'saveGalleryComplete'
    : uncertain
      ? 'saveGalleryEvidenceUnknown'
      : closedGroup
        ? 'saveGalleryGroupClosed'
        : 'saveGalleryMissing'
  return { counts: uiText(count, totals.images), status, menu: menuText[summary.menu] }
}
const total: ComputedRef<Progress> = computed(
  (): Progress => ({
    images: [...memories.keys()].filter((id: string): boolean =>
      visibleCollection('images', id, prefs.level),
    ),
    badges: [...achievements.keys()].filter((id: string): boolean =>
      visibleCollection('badges', id, prefs.level),
    ),
    vessels: states
      .map((state: (typeof states)[number]): string => state.state)
      .filter((id: string): boolean => visibleCollection('vessels', id, prefs.level)),
  }),
)
const visibleCount = (kind: Checklist): number =>
  progress.value[kind].filter((id: string): boolean => total.value[kind].includes(id)).length
const resettable = (key: Checklist, row: CollectionRow): boolean =>
  row.ids.length > 0 || (key === 'images' && !!row.gallery)
const hasRecords: ComputedRef<boolean> = computed(
  (): boolean =>
    hasGameProgress.value ||
    progressKinds.some((key: Checklist): boolean => resettable(key, collectionRows.value[key])) ||
    Object.keys(walkNotes.value).length > 0 ||
    Object.keys(walkIssues.value).length > 0,
)
const eligible: ComputedRef<Checklist[]> = computed((): Checklist[] => {
  const rows: Record<Checklist, CollectionRow> = resetPreview.value ?? collectionRows.value
  return progressKinds.filter((key: Checklist): boolean => resettable(key, rows[key]))
})
const selectedReset: ComputedRef<Checklist[]> = computed((): Checklist[] =>
  resetSelection.value.filter((key: Checklist): boolean => eligible.value.includes(key)),
)
const hiddenReset: ComputedRef<number> = computed((): number =>
  selectedReset.value.reduce(
    (sum: number, key: Checklist): number =>
      sum +
      (resetPreview.value?.[key].ids.filter((id: string): boolean => !total.value[key].includes(id))
        .length ?? 0),
    0,
  ),
)
interface PathPreview {
  key: string
  conflict: boolean
  label: string
}
const routeRows: ComputedRef<PathPreview[]> = computed((): PathPreview[] => {
  const incoming: WalkNotes = pending.value?.steps ?? {}
  return Object.keys(incoming)
    .filter((key: string): boolean => !sameWalkContent(incoming[key], preview.value?.steps[key]))
    .map(
      (key: string, index: number): PathPreview => ({
        key,
        conflict: !!preview.value?.steps[key],
        label: pathLabel(key, index),
      }),
    )
})
const collectionsOnly: ComputedRef<boolean> = computed(
  (): boolean =>
    pending.value?.kind === 'backup' && kinds.value.length > 0 && !replaceRun.value && !paths.value.length,
)
function showRun(run: Run): string {
  const positions: DeliveryPosition[] = deliveryPositions(run)
  const ordered: boolean = positions.every(
    (position: DeliveryPosition): boolean => position.order !== undefined,
  )
  return positions
    .map(({ slot }: DeliveryPosition): string =>
      slot ? localName(slot.key) : bi(plannerLabels.unknownCount),
    )
    .join(ordered ? ' → ' : ' · ')
}
const delta = (key: Checklist): number =>
  pending.value?.progress[key].filter(
    (id: string): boolean => !preview.value?.collections[key].ids.includes(id),
  ).length ?? 0

type PathIdentity = [
  chapter: string,
  origin: string,
  kind: Target['kind'] | null,
  id: string | null,
  action?: string | null,
  branch?: string,
]
function pathLabel(identifier: string, index: number): string {
  if (identifier === scriptWalkKey) return bi(routeChoiceText.open)
  let parts: PathIdentity
  try {
    parts = JSON.parse(identifier)
  } catch {
    return t('protectedRoute')
  }
  if (!Array.isArray(parts)) return t('protectedRoute')
  const [key, origin, kind, id, , branch]: PathIdentity = parts
  if (!chapters.has(key) || !atTier(key, prefs.level) || (origin && !atTier(origin, prefs.level)))
    return t('protectedRoute')
  const route: string =
    localName(key) +
    (origin ? ' · ' + localName(origin) : '') +
    (branch ? ' · ' + t('savedWalkBranch').replace('{number}', String(index + 1)) : '')
  if (!kind || !id) return route
  if (
    (kind === 'memory' && !memories.has(id)) ||
    (kind === 'achievement' && !achievements.has(id)) ||
    (kind === 'fact' && !facts[Number(id)])
  )
    return route
  const target: Target = { kind, id }
  return targetVisible(target) ? route + ' · ' + goalLabel(target) : t('protectedRoute')
}

async function choose(event: Event): Promise<void> {
  const input: HTMLInputElement = event.target as HTMLInputElement
  const file: File | undefined = input.files?.[0]
  if (!file) return
  pending.value = null
  compareSave.value = false
  message.value = null
  reading.value = true
  try {
    const loaded: Loaded = await readFileData(new Uint8Array(await file.arrayBuffer()), getChoices)
    await refreshProgress()
    const initial: ImportPreview = previewProgress()
    preview.value = initial
    kinds.value = progressKinds.filter((kind: Checklist): boolean => mayImport(loaded, kind))
    replaceRun.value = false
    paths.value = []
    pending.value = loaded
  } catch (error) {
    if (error instanceof Error && error.message === 'steps') {
      message.value = 'walkBackupError'
      walkErrorIndex.value = typeof error.cause === 'number' ? error.cause + 1 : undefined
    } else
      message.value =
        error instanceof Error && error.message === 'backup-format' ? 'backupFormat' : 'importError'
  } finally {
    input.value = ''
    reading.value = false
  }
}

function mayImport(incoming: Loaded, key: Checklist): boolean {
  return (
    incoming.kind !== 'slot' &&
    (incoming.progress[key].length > 0 || (key === 'images' && !!incoming.gallery))
  )
}

async function accept(loadRun: boolean, saveMode?: ImportSelection['saveMode']): Promise<void> {
  const incoming: Loaded | null = pending.value
  const expected: ImportPreview | null = preview.value
  if (!incoming || !expected || busy.value) return
  busy.value = true
  message.value = null
  const result: Awaited<ReturnType<typeof applyProgress>> = await applyProgress(incoming, expected, {
    collections: kinds.value,
    run: loadRun,
    steps: paths.value,
    saveMode,
  })
  if (result.status === 'saved') {
    pending.value = null
    message.value = 'done'
  } else {
    await refreshProgress()
    preview.value = previewProgress()
    paths.value = []
    replaceRun.value = false
    compareSave.value = false
    message.value = result.status === 'conflict' ? 'progressReviewAgain' : 'progressWriteFailed'
  }
  busy.value = false
}

async function restoreImport(): Promise<void> {
  if (busy.value) return
  const undo: typeof importUndo.value = importUndo.value
  const labels: string[] = progressKinds
    .filter((key: Checklist): boolean => !!undo?.collections[key])
    .map((key: Checklist): string => t(key))
  if (undo?.run) labels.push(t('currentRun'))
  if (undo && Object.keys(undo.walk).length) labels.push(t('routeBookmarks'))
  busy.value = true
  const result: Awaited<ReturnType<typeof undoImport>> = await undoImport()
  busy.value = false
  affectedImport.value = result.status === 'conflict' ? labels.join(' · ') : ''
  message.value =
    result.status === 'saved'
      ? 'importUndone'
      : result.status === 'conflict'
        ? 'importUndoConflict'
        : 'progressWriteFailed'
}

async function beginReset(): Promise<void> {
  if (busy.value || pending.value || reading.value) return
  busy.value = true
  message.value = null
  const refreshed: boolean = await refreshProgress()
  busy.value = false
  if (!refreshed) return
  resetPreview.value = collectionRows.value
  resetSelection.value = []
  await nextTick()
  cancelReset.value?.focus()
}

async function dismissReset(restoreFocus: boolean = true): Promise<void> {
  resetPreview.value = null
  resetSelection.value = []
  message.value = null
  await nextTick()
  if (restoreFocus) openReset.value?.focus()
}

function cancelClosedManagement(event: Event): void {
  if ((event.currentTarget as HTMLDetailsElement).open || busy.value) return
  review.value = undefined
  if (resetPreview.value) void dismissReset(false)
}

async function reset(): Promise<void> {
  const rows: Record<Checklist, CollectionRow> | null = resetPreview.value
  if (!rows || !selectedReset.value.length || busy.value) return
  const expected: Partial<Record<Checklist, CollectionRow>> = Object.fromEntries(
    selectedReset.value.map((key: Checklist): [Checklist, CollectionRow] => [key, rows[key]]),
  )
  busy.value = true
  message.value = null
  const result: Awaited<ReturnType<typeof resetCollections>> = await resetCollections(expected)
  if (result.status === 'saved') {
    busy.value = false
    await dismissReset()
    message.value = 'resetDone'
    resetUndoButton.value?.focus()
    return
  }
  await refreshProgress()
  resetPreview.value = collectionRows.value
  message.value = result.status === 'conflict' ? 'progressReviewAgain' : 'resetFailed'
  busy.value = false
}

async function restoreReset(): Promise<void> {
  if (busy.value) return
  busy.value = true
  const result: Awaited<ReturnType<typeof undoReset>> = await undoReset()
  busy.value = false
  message.value =
    result.status === 'saved'
      ? 'resetUndone'
      : result.status === 'conflict'
        ? 'resetExpired'
        : 'resetFailed'
}

function downloadOriginals(): void {
  const file: Blob = new Blob([JSON.stringify(originals, null, 2)], {
    type: 'application/json;charset=utf-8',
  })
  saveFile(file, 'slay-the-princess-journal.json')
}

async function download(temporary: boolean = false): Promise<void> {
  try {
    const backup: ImportPreview = await readBackup(temporary ? 'temporary' : 'saved')
    const rows: Record<Checklist, CollectionRow> = backup.collections
    const payload: Progress = {
      images: rows.images.ids,
      badges: rows.badges.ids,
      vessels: rows.vessels.ids,
    }
    const file: Blob = new Blob(
      [
        temporary
          ? exportNotes(blankProgress(), blankRun(), backup.steps)
          : exportNotes(payload, backup.run.value, backup.steps, rows.images.gallery),
      ],
      {
        type: 'application/json;charset=utf-8',
      },
    )
    const prefix: string = temporary ? 'slay-the-princess-temporary-' : 'slay-the-princess-'
    saveFile(file, prefix + new Date().toISOString().split('T')[0] + '.json')
  } catch {
    flash('progressWriteFailed')
  }
}

function discardTemporary(): void {
  if (!confirmDiscard.value) {
    confirmDiscard.value = true
    return
  }
  discardTemporaryWalks()
  confirmDiscard.value = false
}

function reviewStep(step?: number): string {
  return step === undefined ? t('walkReviewStart') : t('walkReviewStep').replace('{step}', String(step))
}

async function repair(key: string, revision: number): Promise<void> {
  if (busy.value) return
  if (review.value?.key !== key || review.value.revision !== revision) {
    review.value = { key, revision }
    return
  }
  busy.value = true
  message.value = (await recoverWalk(key, revision)) ? 'done' : 'progressReviewAgain'
  review.value = undefined
  busy.value = false
}

async function retry(): Promise<void> {
  if (busy.value) return
  busy.value = true
  await refreshProgress()
  busy.value = false
}
</script>
<template>
  <div class="reader-body scrollable progress-panel">
    <p v-if="!ready" role="alert" class="restriction">
      {{ t('progressUnavailable') }}
      <button class="small-link" :disabled="busy" @click="retry">{{ t('retryProgress') }}</button>
    </p>
    <section :data-progress-entry="hasRecords ? 'recorded' : 'empty'">
      <div v-if="hasRecords || props.category" class="progress-summary">
        <h3>{{ bi(progressText.collection) }}</h3>
        <p v-if="prefs.level < 4" class="fine">{{ t('visibleProgress') }}</p>
        <div class="score-sheet">
          <div
            v-for="key in progressKinds"
            :key="key"
            :data-progress-category="key"
            :tabindex="key === props.category ? -1 : undefined"
            :autofocus="key === props.category"
            :role="key === props.category ? 'group' : undefined"
            :aria-label="
              key === props.category
                ? t(key) + ' · ' + uiText(visibleCount(key), total[key].length)
                : undefined
            "
          >
            <p>{{ t(key) }}</p>
            <strong>{{ uiText(visibleCount(key), total[key].length) }}</strong>
            <span class="meter"
              ><span
                :style="{
                  width: (total[key].length ? (100 * visibleCount(key)) / total[key].length : 0) + '%',
                }"
            /></span>
          </div>
        </div>
        <div v-if="galleryReadouts.current" class="fine" data-gallery-evidence>
          <strong>{{ t('saveGalleryCurrent') }} · {{ galleryReadouts.current.counts }}</strong>
          <p>{{ t(galleryReadouts.current.status) }} {{ t(galleryReadouts.current.menu) }}</p>
        </div>
        <p v-if="hasGameProgress" class="current-run-summary">
          <strong>{{ t('currentRun') }}</strong> · {{ bi(plannerStatus[runStatus(run)]) }}
          <template v-if="prefs.level === 4">
            · {{ t('delivered') }} {{ bi(deliveryCountText(run)) }}</template
          >
        </p>
      </div>
      <h3>{{ bi(progressText.import) }}</h3>
      <p>{{ bi(progressText.files) }}</p>
      <p class="fine">{{ t('privacy') }}</p>
      <div class="file-actions">
        <label class="action ink file-pick"
          ><Glyph name="upload" />{{ t('readFile') }}
          <input
            type="file"
            :aria-label="t('readFile')"
            :disabled="reading || busy || !!resetPreview"
            @change="choose"
          />
        </label>
        <button v-if="hasRecords" type="button" class="action" @click="download()">
          <Glyph name="download" />{{ savedExportLabel }}
        </button>
      </div>
    </section>
    <p v-if="reading" role="status">{{ t('reading') }}</p>
    <p
      v-if="message && !(message === 'resetDone' && canUndoReset)"
      role="status"
      class="restriction"
      data-progress-message
    >
      {{ t(message) }}
      <span v-if="message === 'walkBackupError'">{{ reviewStep(walkErrorIndex) }}</span>
      <span v-if="message === 'importUndoConflict' && affectedImport">{{ affectedImport }}</span>
    </p>
    <section v-if="pending" class="import-check" data-import-preview>
      <h3>{{ t('importTitle') }} · {{ t(pending.kind) }}</h3>
      <fieldset v-if="pending.kind !== 'slot'" class="progress-choices" :disabled="busy">
        <legend>{{ t('chooseImport') }}</legend>
        <label v-for="key in progressKinds" :key="key" class="gain">
          <input
            type="checkbox"
            v-model="kinds"
            :value="key"
            :disabled="!mayImport(pending, key)"
            :data-import-kind="key"
          />
          <span>{{ t(key) }}</span
          ><b>{{ pending.progress[key].length }}</b
          ><small>{{ t('addNew') }} +{{ delta(key) }}</small>
        </label>
        <label v-if="pending.run && pending.kind === 'backup'">
          <input type="checkbox" v-model="replaceRun" data-import-select-run />{{ t('replaceRun') }}
        </label>
      </fieldset>
      <p v-if="kinds.length" class="fine">{{ t('previewNote') }}</p>
      <p v-if="kinds.includes('images') && pending.gallery" class="fine">
        {{ bi(progressText.adoptGallery) }}
      </p>
      <p v-else-if="kinds.includes('images') && pending.kind === 'backup'" class="fine">
        {{ t('backupGalleryMarks') }}
      </p>
      <p v-if="pending.kind === 'persistent'" class="fine">{{ t('importNote') }}</p>
      <div v-if="galleryReadouts.incoming" class="fine" data-gallery-evidence-preview>
        <strong>{{ t('saveGalleryFile') }} · {{ galleryReadouts.incoming.counts }}</strong>
        <p>{{ t(galleryReadouts.incoming.status) }} {{ t(galleryReadouts.incoming.menu) }}</p>
      </div>
      <fieldset v-if="routeRows.length" class="progress-choices" data-import-steps :disabled="busy">
        <legend>{{ t('routeBookmarks') }} · {{ routeRows.length }}</legend>
        <label v-for="route in routeRows" :key="route.key">
          <input type="checkbox" v-model="paths" :value="route.key" data-import-walk />
          <span
            >{{ route.label
            }}<small>{{ t(route.conflict ? 'replaceSavedRoute' : 'restoreSavedRoute') }}</small></span
          >
        </label>
      </fieldset>
      <template v-if="pending.run">
        <p data-save-deliveries>{{ t('delivered') }} · {{ bi(deliveryCountText(pending.run)) }}</p>
        <p data-save-returns>{{ t('returnCount') }} · {{ returnReadout(pending.run) }}</p>
        <p v-if="phaseText[returnPhase(pending.run)]" class="fine" data-save-return-phase>
          {{ t(phaseText[returnPhase(pending.run)]!) }}
        </p>
        <p class="fine" v-if="prefs.level === 4">{{ showRun(pending.run) }}</p>
        <p v-if="prefs.level === 4 && pending.run.active">
          {{ bi(activeRouteLabel(pending.run.active)) }} · {{ localName(pending.run.active.key) }}
        </p>
        <template v-if="pending.kind === 'slot' && saveAlignment">
          <p v-if="saveAlignment.status === 'ready'" class="fine" data-save-continues>
            {{ bi(progressText.continueScope) }}
            {{ t('saveContinueExpected') }} · {{ returnReadout(saveAlignment.run) }}
          </p>
          <p v-else class="fine restriction" data-save-conflict>{{ t(alignText[saveAlignment.status]) }}</p>
          <div v-if="compareSave && preview" class="progress-impact" data-save-current>
            <strong>{{ t('currentRun') }}</strong>
            <p>{{ t('delivered') }} · {{ bi(deliveryCountText(preview.run.value)) }}</p>
            <p>{{ t('returnCount') }} · {{ returnReadout(preview.run.value) }}</p>
            <p v-if="prefs.level === 4 && preview.run.value.active">
              {{ bi(activeRouteLabel(preview.run.value.active)) }} ·
              {{ localName(preview.run.value.active.key) }}
            </p>
          </div>
          <p class="fine">{{ t('saveRewindEffect') }}</p>
        </template>
      </template>
      <p class="fine">{{ bi(progressText.undoScope) }}</p>
      <div class="row-opts">
        <template v-if="pending.kind === 'slot'">
          <button
            class="action ink"
            :disabled="!ready || busy || saveAlignment?.status !== 'ready'"
            data-import-run
            @click="accept(true, 'continue')"
          >
            {{ t('saveContinue') }}
          </button>
          <button
            class="action"
            :disabled="!ready || busy"
            data-import-rewind
            @click="accept(true, 'rewind')"
          >
            {{ t('saveRewind') }}
          </button>
          <button
            v-if="saveAlignment?.status !== 'ready' && !compareSave"
            type="button"
            class="small-link"
            :disabled="busy"
            data-save-compare
            @click="compareSave = true"
          >
            {{ t('saveContinueChecking') }}
          </button>
        </template>
        <button
          v-else
          class="action ink"
          :disabled="!ready || busy || !(kinds.length || replaceRun || paths.length)"
          data-import-go
          @click="accept(replaceRun)"
        >
          {{ t(collectionsOnly ? 'restoreOnlyCollections' : 'apply') }}
        </button>
        <button class="small-link" :disabled="busy" @click="pending = null">{{ t('cancel') }}</button>
      </div>
    </section>
    <div v-else-if="importUndo && !resetPreview" class="row-opts import-ok">
      <button class="small-link" :disabled="!ready || busy" data-undo @click="restoreImport">
        <Glyph name="undo" :size="15" />{{ t('undoImportProgress') }}
      </button>
    </div>
    <section v-if="temporaryWalkStatus.active" class="import-check" data-temporary-walks>
      <h3>{{ bi(['临时跟随', 'Temporary walkthroughs']) }}</h3>
      <p>
        {{
          bi([
            '临时跟随仍可在本页继续。可单独导出，再通过备份预览选择要保存的走法。',
            'Temporary walkthroughs can continue on this page. Export them separately and choose which records to save in the backup preview.',
          ])
        }}
      </p>
      <p v-if="confirmDiscard" class="fine">
        {{
          bi([
            '确认后将移除本页的临时跟随，恢复显示已保存的记录。',
            'Confirm to remove temporary walkthroughs from this page and show saved records again.',
          ])
        }}
      </p>
      <div class="row-opts">
        <button
          type="button"
          class="action"
          :disabled="!temporaryWalkStatus.exportable"
          data-export-temporary
          @click="download(true)"
        >
          {{ bi(['导出临时跟随', 'Export temporary walkthroughs']) }}
        </button>
        <button
          v-if="ready"
          type="button"
          class="small-link"
          data-discard-temporary
          @click="discardTemporary"
        >
          {{
            confirmDiscard
              ? bi(['确认恢复已保存的记录', 'Confirm showing saved records'])
              : bi(['恢复已保存的记录', 'Show saved records'])
          }}
        </button>
        <button v-if="confirmDiscard" type="button" class="small-link" @click="confirmDiscard = false">
          {{ t('cancel') }}
        </button>
      </div>
    </section>

    <details
      v-if="hasRecords || resetPreview || canUndoReset || importUndo || originals"
      class="fold"
      data-progress-management
      @toggle="cancelClosedManagement"
    >
      <summary>{{ bi(progressText.management) }}</summary>
      <section v-if="Object.keys(walkIssues).length" class="import-check" data-walk-review>
        <p>{{ t('walkReviewHelp') }}</p>
        <div v-for="(issue, key, index) in walkIssues" :key="key">
          <strong>{{ pathLabel(key, index) }}</strong>
          <template v-if="issue.kind === 'load'">
            {{ t('walkReviewLoad') }}
            <button class="small-link" :disabled="busy" @click="retry">{{ t('retryProgress') }}</button>
          </template>
          <template v-else>
            {{ reviewStep(issue.step) }}
            <button class="small-link" :disabled="busy || !ready" @click="repair(key, issue.revision)">
              {{
                review?.key === key && review.revision === issue.revision
                  ? t('walkConfirmRepair')
                  : issue.prefix
                    ? t('walkKeepPrefix')
                    : t('walkRestart')
              }}
            </button>
          </template>
        </div>
      </section>
      <section class="collection-management">
        <h3>{{ t('manageCollection') }}</h3>
        <button
          v-if="!resetPreview && eligible.length"
          ref="openReset"
          type="button"
          class="small-link"
          :disabled="!ready || reading || busy || !!pending"
          data-reset-start
          @click="beginReset"
        >
          {{ t('resetCollection') }}
        </button>
        <p v-else-if="!resetPreview" class="fine">{{ t('emptyCollection') }}</p>
        <div v-if="resetPreview" class="import-check" data-reset-preview>
          <h4>{{ t('resetCollection') }}</h4>
          <p>{{ t('resetScope') }}</p>
          <fieldset class="progress-choices" :disabled="busy">
            <legend>{{ t('choose') }}</legend>
            <button
              class="small-link"
              :disabled="!eligible.length"
              type="button"
              @click="resetSelection = [...eligible]"
            >
              {{ t('selectAllProgress') }}
            </button>
            <label v-for="key in progressKinds" :key="key">
              <input
                type="checkbox"
                v-model="resetSelection"
                :value="key"
                :disabled="!eligible.includes(key)"
                :data-reset-kind="key"
              />
              {{ t(key) }} · {{ uiText(resetPreview[key].ids.length, totals[key]) }}
            </label>
          </fieldset>
          <div v-if="selectedReset.length" class="progress-impact" data-reset-impact>
            <strong>{{ t('resetImpact') }}</strong>
            <ul>
              <li v-for="key in selectedReset" :key="key">
                {{ t(key) }} · {{ resetPreview[key].ids.length }}
              </li>
            </ul>
            <p v-if="hiddenReset">{{ t('hiddenResetCount').replace('{count}', String(hiddenReset)) }}</p>
            <p v-if="selectedReset.includes('images') && resetPreview.images.gallery">
              {{ t('resetGallerySummary') }}
            </p>
          </div>
          <p class="fine">{{ t('resetOtherData') }}</p>
          <p class="fine">{{ t('resetExpiry') }}</p>
          <div class="row-opts">
            <button type="button" class="action" @click="download()">{{ savedExportLabel }}</button>
            <button type="button" ref="cancelReset" class="action" :disabled="busy" @click="dismissReset()">
              {{ t('cancel') }}
            </button>
            <button
              type="button"
              class="action ink"
              :disabled="!ready || busy || !selectedReset.length"
              data-reset-confirm
              @click="reset"
            >
              {{ t('confirmResetCollection') }}
            </button>
          </div>
        </div>
        <div v-if="canUndoReset && !resetPreview && !pending" class="row-opts import-ok" role="status">
          {{ t('resetDone')
          }}<button
            type="button"
            ref="resetUndoButton"
            class="small-link"
            :disabled="!ready || busy"
            data-reset-undo
            @click="restoreReset"
          >
            {{ t('undoResetCollection') }}
          </button>
        </div>
      </section>
    </details>

    <details class="fold" data-progress-help>
      <summary>{{ bi(progressText.help) }}</summary>
      <code>SteamLibrary\steamapps\common\Slay the Princess\game\saves</code>
      <code>%APPDATA%\RenPy\SlaythePrincess-1651597024</code>
      <p class="fine">{{ bi(progressText.backupScope) }}</p>
      <button v-if="!hasRecords" type="button" class="small-link" @click="download()">
        <Glyph name="download" />{{ savedExportLabel }}
      </button>
      <section v-if="originals" class="collection-management">
        <h3>{{ t('originalRecords') }}</h3>
        <p class="fine">{{ t('originalScope') }}</p>
        <button type="button" class="small-link" @click="downloadOriginals">
          {{ t('exportOriginal') }}
        </button>
      </section>
    </details>
  </div>
</template>
<style scoped>
.progress-summary {
  margin-bottom: 16px;
}
.current-run-summary {
  margin-top: 10px;
}
.progress-panel > .fold {
  margin-top: 16px;
}
.progress-panel > .fold > .fine {
  margin-block: 8px;
}
</style>
