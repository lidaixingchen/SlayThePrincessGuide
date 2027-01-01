<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import type { ComputedRef, Ref } from 'vue'
import {
  checklistReturning,
  confirmCurrentCredits,
  creditsParent,
  endingSelection,
  followChecklistTarget,
  gallerySelection,
  selectedEndingFinished,
} from '../checklist.ts'
import type { GalleryBasis } from '../checklist.ts'
import { albumNeighbor } from '../domain/album.ts'
import { ALL, chapterKey, memories } from '../domain/catalog.ts'
import type { Memory, Pair } from '../domain/catalog.ts'
import {
  checklistFocus,
  creditChoice,
  creditOptions,
  galleryAudit,
  voidCredits,
} from '../domain/checklist.ts'
import type { CreditOption, GalleryAudit, GalleryCount } from '../domain/checklist.ts'
import type { GallerySummary } from '../domain/collection.ts'
import { eventTarget } from '../domain/map-events.ts'
import { albumLabels } from '../i18n/album.ts'
import { checklistLabels as labels } from '../i18n/checklist.ts'
import { collectionRows, storageStatus } from '../progress-store.ts'
import { reading } from '../reading.ts'
import {
  bi,
  goalLabel,
  hasProgress,
  localName,
  prefs,
  progress,
  returnToSource,
  run,
  t,
  targetVisible,
  view,
  visibleGroups,
} from '../state.ts'
import type { Target } from '../state.ts'
import CheckMark from './CheckMark.vue'
import AchievementIcon from './AchievementIcon.vue'
import Glyph from './Glyph.vue'

const props: Readonly<{ credits?: boolean }> = defineProps<{ credits?: boolean }>()
const target: ComputedRef<Target | null> = computed((): Target | null => {
  const request: Target | null | undefined = props.credits ? creditsParent.value : view.track
  return request && targetVisible(request) ? request : null
})
const root: Ref<HTMLElement | null> = ref(null)
const gallery: ComputedRef<boolean> = computed((): boolean => view.checklist === 'gallery')
const evidence: ComputedRef<GallerySummary | undefined> = computed(
  (): GallerySummary | undefined => collectionRows.value.images.gallery,
)
const totals: ComputedRef<GalleryAudit> = computed(
  (): GalleryAudit => galleryAudit(progress.value.images, evidence.value, prefs.level, ALL),
)
const scoped: ComputedRef<GalleryAudit> = computed(
  (): GalleryAudit =>
    gallerySelection.chapter === ALL
      ? totals.value
      : galleryAudit(progress.value.images, evidence.value, prefs.level, gallerySelection.chapter),
)
const basis: ComputedRef<GalleryBasis> = computed(
  (): GalleryBasis =>
    (evidence.value && gallerySelection.basis) ||
    (totals.value.complete && totals.value.file ? 'file' : 'cumulative'),
)
const gaps: ComputedRef<GalleryCount> = computed(
  (): GalleryCount => (basis.value === 'file' ? scoped.value.file : undefined) ?? scoped.value.cumulative,
)
const missingIds: ComputedRef<string[]> = computed((): string[] =>
  gaps.value.missing.map((memory: Memory): string => memory.id),
)
const primary: ComputedRef<Memory | undefined> = computed((): Memory | undefined => {
  const id: string | undefined = gallerySelection.item
  return (id && missingIds.value.includes(id) ? memories.get(id) : undefined) ?? gaps.value.missing[0]
})
const shownMemories: ComputedRef<Memory[]> = computed((): Memory[] =>
  gallerySelection.all ? gaps.value.missing : primary.value ? [primary.value] : [],
)
const nextMissing: ComputedRef<string | undefined> = computed((): string | undefined =>
  primary.value ? albumNeighbor(missingIds.value, primary.value.id, 1, (): boolean => true) : undefined,
)
const revealed: Ref<Set<string>> = ref(new Set<string>())
const selected: ComputedRef<CreditOption | undefined> = computed((): CreditOption | undefined =>
  creditChoice(endings.value, (props.credits ? view.track?.id : endingSelection.item) ?? ''),
)
const endings: ComputedRef<CreditOption[]> = computed((): CreditOption[] =>
  target.value && !gallery.value ? creditOptions(run.value, prefs.level) : [],
)
const atCredits: ComputedRef<boolean> = computed((): boolean => {
  const ending: CreditOption | undefined = selected.value
  if (!ending) return false
  if (endingSelection.current === ending.id) return true
  if (ending.result === 'oblivion') return voidCredits(run.value)
  return props.credits === true || selectedEndingFinished(ending.id)
})
const goodEnding: Ref<boolean> = ref(false)
const watching: Ref<boolean> = ref(false)
const pending: Ref<boolean> = ref(false)
const menuLabels: Record<'open' | 'closed' | 'unknown', Pair> = {
  open: labels.openMenu,
  closed: labels.closedMenu,
  unknown: labels.unknownMenu,
}
const availability: Record<CreditOption['readiness'], Pair> = {
  ready: labels.endingReady,
  pending: labels.endingPending,
  unknown: labels.endingUnknown,
}

function memoryTarget(memory: Memory): Target {
  return { kind: 'memory', id: memory.id }
}

function endingTarget(id: string): Target {
  return { kind: 'achievement', id }
}

function memoryButton(memory: Memory): Pair {
  return eventTarget(memory.id, memory.origin, prefs.level)?.destination === 'emptyReturns'
    ? labels.followReturn
    : albumLabels.followGuide
}

function showSteps(memory: Memory): boolean {
  return reading.mode === 'full' || revealed.value.has(memory.id)
}

async function follow(target: Target): Promise<void> {
  if (pending.value) return
  pending.value = true
  try {
    await followChecklistTarget(target, gallery.value ? missingIds.value : [])
  } finally {
    pending.value = false
  }
}

function selectMemory(memory: Memory): void {
  gallerySelection.item = memory.id
  void follow(memoryTarget(memory))
}

function selectEnding(id: string): void {
  if (watching.value) confirmCurrentCredits(id)
  else {
    if (endingSelection.item !== id) {
      endingSelection.current = undefined
      endingSelection.context = undefined
    }
    endingSelection.item = id
    endingSelection.choosing = false
  }
  goodEnding.value = false
  watching.value = false
  void focusItem(id)
}

function showEndingChoices(current: boolean): void {
  watching.value = current
  goodEnding.value = false
  endingSelection.choosing = true
}

function undoCreditsConfirmation(): void {
  endingSelection.current = undefined
  endingSelection.choosing = false
  void focusItem(selected.value?.id)
}

function showGoodEnding(): void {
  goodEnding.value = true
  endingSelection.choosing = false
  watching.value = false
  void focusItem()
}

function openOtherChapters(): void {
  gallerySelection.chapter = ALL
  gallerySelection.item = undefined
}

async function focusItem(id?: string, top?: number): Promise<void> {
  await nextTick()
  const region: HTMLElement | null = root.value?.closest('.paper-scroll') ?? null
  if (region && top !== undefined) region.scrollTop = top
  const node: HTMLElement | undefined = id
    ? Array.from(root.value?.querySelectorAll<HTMLElement>('[data-checklist-entry]') ?? []).find(
        (element: HTMLElement): boolean => element.dataset.checklistEntry === id,
      )
    : undefined
  const anchor: HTMLElement | null | undefined =
    node ??
    root.value?.querySelector<HTMLElement>('[data-checklist-empty]') ??
    root.value?.querySelector<HTMLElement>('[data-current-credits]') ??
    root.value?.querySelector<HTMLElement>('[data-checklist-result]')
  if (!anchor) return
  anchor.focus({ preventScroll: true })
  const bounds: DOMRect = anchor.getBoundingClientRect()
  const area: DOMRect | undefined = region?.getBoundingClientRect()
  if (area && (bounds.top < area.top || bounds.bottom > area.bottom))
    anchor.scrollIntoView({ block: 'nearest' })
}

watch(
  (): string | undefined => JSON.stringify(evidence.value),
  (): void => {
    gallerySelection.item = undefined
    gallerySelection.basis = undefined
  },
)

function advance(): void {
  const id: string | undefined = nextMissing.value
  gallerySelection.item = id
  void focusItem(id)
}

watch(
  [checklistReturning, root],
  (): void => {
    const frame: typeof checklistReturning.value = checklistReturning.value
    if (!frame || !root.value || frame.target.id !== target.value?.id || !view.checklist) return
    checklistReturning.value = undefined
    if (gallery.value) {
      gallerySelection.item = checklistFocus(frame.items, frame.child.id, missingIds.value)
      void focusItem(gallerySelection.item ?? primary.value?.id, frame.top)
    } else void focusItem(endingSelection.item, frame.top)
  },
  { immediate: true, flush: 'post' },
)

watch(missingIds, (visible: string[], previous: string[]): void => {
  const row: HTMLElement | null | undefined = document.activeElement?.closest('[data-checklist-row]')
  const id: string | undefined = row?.dataset.checklistRow
  if (!id || !root.value?.contains(row ?? null) || visible.includes(id)) return
  gallerySelection.item = checklistFocus(previous, id, visible)
  void focusItem(gallerySelection.item ?? primary.value?.id)
})
</script>

<template>
  <section
    v-if="target && (view.checklist || credits)"
    ref="root"
    class="album-checklist"
    :data-album-checklist="gallery ? 'gallery' : 'endings'"
  >
    <header v-if="!credits">
      <div>
        <p>{{ goalLabel(target) }}</p>
        <h2 tabindex="-1" data-checklist-result>
          {{ bi(gallery ? albumLabels.galleryChecklist : albumLabels.endingsChecklist) }}
        </h2>
      </div>
      <button
        v-if="view.source"
        type="button"
        class="small-link"
        data-return-source
        @click="returnToSource"
      >
        <Glyph name="back" :size="15" />{{ bi(albumLabels.returnToList) }}
      </button>
    </header>

    <template v-if="gallery">
      <div class="checklist-counts" aria-live="polite">
        <div data-checklist-total="cumulative">
          <span>{{ bi(labels.cumulative) }}</span>
          <strong>{{ totals.cumulative.confirmed }} / {{ totals.cumulative.total }}</strong>
        </div>
        <div v-if="totals.file" data-checklist-total="file">
          <span>{{ bi(labels.file) }}</span>
          <strong>{{ totals.file.confirmed }} / {{ totals.file.total }}</strong>
        </div>
      </div>
      <p v-if="!totals.file" class="checklist-note">{{ bi(labels.noFile) }}</p>
      <template v-else>
        <div class="checklist-actions" role="group" :aria-label="bi(labels.file)">
          <button
            type="button"
            :aria-pressed="basis === 'cumulative'"
            @click="gallerySelection.basis = 'cumulative'"
          >
            {{ bi(labels.checkingCumulative) }}
          </button>
          <button type="button" :aria-pressed="basis === 'file'" @click="gallerySelection.basis = 'file'">
            {{ bi(labels.checkingFile) }}
          </button>
        </div>
        <p class="checklist-note">{{ bi(menuLabels[totals.file.menu]) }}</p>
      </template>

      <label class="checklist-chapters">
        {{ bi(labels.selectChapter) }}
        <select v-model="gallerySelection.chapter" @change="gallerySelection.item = undefined">
          <option :value="ALL">{{ t('chapterAll') }}</option>
          <option v-for="group in visibleGroups" :key="group.key" :value="group.key">
            {{ bi(group.title) }}
          </option>
        </select>
      </label>
      <template v-if="basis === 'file'">
        <section v-if="scoped.file?.closedGroups.length" class="checklist-note" data-checklist-closed>
          <strong>{{ bi(labels.closedGroup) }}</strong>
          <ul>
            <li v-for="group in scoped.file.closedGroups" :key="group.key">
              {{ bi(group.title) }} · {{ bi(group.clue) }}
            </li>
          </ul>
        </section>
        <p v-if="scoped.file?.unknown" class="checklist-note" data-checklist-unknown>
          {{ bi(labels.unknownFile) }}
        </p>
      </template>

      <ul v-if="shownMemories.length" class="checklist-items">
        <li v-for="memory in shownMemories" :key="memory.id" :data-checklist-row="memory.id">
          <div class="checklist-entry">
            <strong>{{ localName(chapterKey(memory.id)) }} {{ memory.pos }}</strong>
            <p>{{ bi(showSteps(memory) ? memory.goal : memory.hint) }}</p>
          </div>
          <div class="checklist-actions">
            <CheckMark kind="images" :id="memory.id" :label="goalLabel(memoryTarget(memory))" />
            <button
              v-if="!showSteps(memory)"
              type="button"
              :data-checklist-entry="memory.id"
              @click="revealed.add(memory.id)"
            >
              {{ bi(albumLabels.revealAnswer) }}
            </button>
            <button
              v-else
              type="button"
              class="checklist-primary"
              :data-checklist-entry="memory.id"
              :disabled="pending || storageStatus === 'loading'"
              @click="selectMemory(memory)"
            >
              {{ bi(memoryButton(memory)) }}
            </button>
          </div>
        </li>
      </ul>
      <p v-else class="checklist-note" tabindex="-1" data-checklist-empty role="status">
        {{ bi(basis === 'file' ? labels.fileScopeComplete : labels.scopeComplete) }}
      </p>
      <div v-if="shownMemories.length || gallerySelection.chapter !== ALL" class="checklist-actions">
        <button v-if="nextMissing && !gallerySelection.all" type="button" @click="advance">
          {{ bi(labels.nextMissing) }}
        </button>
        <button
          v-if="missingIds.length > 1"
          type="button"
          @click="gallerySelection.all = !gallerySelection.all"
        >
          {{ bi(gallerySelection.all ? labels.hideMissing : labels.showMissing) }}
        </button>
        <button v-if="gallerySelection.chapter !== ALL" type="button" @click="openOtherChapters">
          {{ bi(labels.otherChapters) }}
        </button>
      </div>
      <p v-if="totals.verified" class="checklist-note" data-checklist-verified>
        {{ bi(labels.completeFile) }}
      </p>
      <p v-else-if="totals.complete && !totals.file" class="checklist-note">
        {{ bi(albumLabels.galleryComplete) }}
      </p>
    </template>

    <template v-else>
      <p v-if="!credits" class="checklist-note">{{ bi(labels.creditsIntro) }}</p>
      <div v-if="atCredits && selected" class="checklist-credits" tabindex="-1" data-current-credits>
        <strong
          ><AchievementIcon :id="selected.id" size="small" />
          {{ goalLabel(endingTarget(selected.id)) }}</strong
        >
        <p>{{ bi(labels.checkCredits) }}</p>
      </div>
      <div v-else-if="goodEnding" class="checklist-note" role="status" tabindex="-1" data-checklist-empty>
        {{ bi(labels.goodEndingHint) }}
      </div>
      <template v-if="!credits && endings.length">
        <div class="checklist-actions">
          <button
            v-if="selected && !atCredits && !goodEnding"
            type="button"
            class="checklist-primary"
            :disabled="pending || storageStatus === 'loading'"
            :data-checklist-entry="selected.id"
            @click="follow(endingTarget(selected.id))"
          >
            <AchievementIcon :id="selected.id" size="small" />
            {{ bi(labels.followEnding) }} · {{ goalLabel(endingTarget(selected.id)) }}
          </button>
          <button type="button" :aria-expanded="endingSelection.choosing" @click="showEndingChoices(false)">
            {{ bi(selected || goodEnding ? labels.changeEnding : labels.chooseEnding) }}
          </button>
          <button v-if="!atCredits" type="button" @click="showEndingChoices(true)">
            {{ bi(labels.currentCredits) }}
          </button>
          <button
            v-else-if="endingSelection.current === selected?.id"
            type="button"
            @click="undoCreditsConfirmation"
          >
            {{ bi(albumLabels.undoCreditsConfirmation) }}
          </button>
        </div>
        <ul v-if="endingSelection.choosing" class="checklist-items">
          <li v-for="ending in endings" :key="ending.id">
            <button type="button" :data-checklist-entry="ending.id" @click="selectEnding(ending.id)">
              <strong
                ><AchievementIcon :id="ending.id" size="small" />
                {{ goalLabel(endingTarget(ending.id)) }}</strong
              >
              <small v-if="!watching">{{ bi(availability[ending.readiness]) }}</small>
            </button>
          </li>
          <li v-if="watching">
            <button type="button" @click="showGoodEnding">
              {{ bi(labels.goodEnding) }}
            </button>
          </li>
        </ul>
      </template>
      <p v-else-if="!credits" class="checklist-note">{{ bi(albumLabels.endingsUnavailable) }}</p>
    </template>

    <CheckMark
      v-if="
        (gallery ? totals.verified || (totals.complete && !totals.file) : atCredits) ||
        hasProgress('badges', target.id)
      "
      kind="badges"
      :id="target.id"
      :label="goalLabel(target)"
      >{{ hasProgress('badges', target.id) ? t('marked') : bi(labels.obtained) }}</CheckMark
    >
  </section>
</template>

<style src="../styles/checklist.css"></style>
