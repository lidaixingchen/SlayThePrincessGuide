<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { ComputedRef, Ref } from 'vue'
import { atTier, memories, roots, START, variants, ordered } from '../domain/catalog.ts'
import type { Chapter, Checklist, Variant } from '../domain/catalog.ts'
import { solutionInScope } from '../domain/navigation.ts'
import type { WalkContext } from '../domain/walk-progress.ts'
import {
  bi,
  goalLabel,
  hasProgress,
  localName,
  mark,
  openGameProgress,
  prefs,
  preview,
  showGroup,
  targetVisible,
} from '../state.ts'
import type { Target } from '../state.ts'
import { storageStatus, walkNotes } from '../progress-store.ts'
import { walkContextKey } from '../domain/walk-progress.ts'
import type { WalkActionRecord } from '../domain/walk-actions.ts'
import { walkLabels as labels } from '../i18n/walk.ts'
import { directionFor } from '../domain/chapter-directions.ts'
import type { ChapterDirection } from '../domain/chapter-directions.ts'
import { directionLabels } from '../i18n/directions.ts'
import AchievementIcon from './AchievementIcon.vue'
import { creditsParent } from '../checklist.ts'
import AlbumChecklist from './AlbumChecklist.vue'
import Glyph from './Glyph.vue'

const props: Readonly<{ context: WalkContext; compact: boolean }> = defineProps<{
  context: WalkContext
  compact: boolean
}>()
const emit: (event: 'follow', target: Target) => void = defineEmits<{ follow: [target: Target] }>()
const direction: ComputedRef<ChapterDirection | undefined> = computed((): ChapterDirection | undefined =>
  directionFor(props.context, prefs.level),
)
function visitChapter(key: string): void {
  showGroup(key, 'guide', props.context.key === START ? '' : props.context.key, 'chapter')
}
const target: ComputedRef<Target | null> = computed((): Target | null => {
  const item: Target | null = props.context.track
  return item &&
    targetVisible(item) &&
    solutionInScope(item.id, prefs.level, props.context.origin, item.action)
    ? item
    : null
})
const collection: ComputedRef<Checklist | null> = computed((): Checklist | null => {
  if (target.value?.kind === 'memory') {
    const id: string = target.value.id
    if (
      memories.get(id)?.replay &&
      !walkNotes.value[walkContextKey(props.context)]?.history.some(
        (entry: WalkActionRecord): boolean => entry.stepId === 'goal-' + id && entry.option === 'continue',
      )
    )
      return null
    return 'images'
  }
  if (target.value?.kind === 'achievement') return 'badges'
  return null
})
const obtained: ComputedRef<boolean> = computed(
  (): boolean => !!collection.value && !!target.value && hasProgress(collection.value, target.value.id),
)
const skipped: Ref<boolean> = ref(false)
watch(target, (): void => {
  skipped.value = false
})
function record(): void {
  if (collection.value && target.value && !obtained.value) mark(collection.value, target.value.id)
}
const memoryAfterGame: Target = { kind: 'memory', id: 'happy_5', origin: 'damsel' }
const next: ComputedRef<Target | null> = computed((): Target | null =>
  target.value?.id === 'ACH_HAPPY_GAMES' &&
  targetVisible(memoryAfterGame) &&
  solutionInScope(memoryAfterGame.id, prefs.level, memoryAfterGame.origin)
    ? memoryAfterGame
    : null,
)
const destinations: ComputedRef<Chapter[]> = computed((): Chapter[] => {
  const key: string = props.context.key
  const paths: Chapter[] =
    key === START
      ? roots
      : ordered.filter((ch: Chapter): boolean =>
          variants[ch.key]!.some((v: Variant): boolean => v.origin === key),
        )
  return paths.filter((ch: Chapter): boolean => atTier(ch.key, prefs.level))
})
</script>
<template>
  <section class="walk-finished">
    <h4 v-if="!direction" role="status"><Glyph name="check" :size="17" />{{ bi(labels.complete) }}</h4>
    <template v-if="direction">
      <p role="status">
        {{
          direction.next
            ? bi(directionLabels.arrive).replace('{chapter}', localName(direction.next))
            : bi(directionLabels.mirror)
        }}
      </p>
      <div v-if="!compact" class="walk-task-actions">
        <button
          v-if="direction.next"
          class="walk-primary"
          type="button"
          data-path-next
          @click="visitChapter(direction.next)"
        >
          {{ bi(directionLabels.open).replace('{chapter}', localName(direction.next)) }}
          <Glyph name="right" :size="16" />
        </button>
        <button v-else type="button" class="walk-primary" data-path-plan @click="openGameProgress">
          {{ bi(directionLabels.plan) }} <Glyph name="right" :size="16" />
        </button>
      </div>
    </template>
    <template v-else-if="target && collection">
      <div class="walk-finished-target">
        <AchievementIcon v-if="target.kind === 'achievement'" :id="target.id" size="small" />
        <Glyph v-else name="gallery" :size="18" />
        <div>
          <small>{{ bi(labels.checkNow) }}</small>
          <p>{{ goalLabel(target) }}</p>
        </div>
      </div>
      <p v-if="obtained" role="status">{{ bi(labels.collected) }}</p>
      <div v-else class="walk-task-actions">
        <button
          v-if="!skipped"
          type="button"
          class="walk-primary"
          data-walk-record
          :disabled="storageStatus !== 'ready'"
          @click="record"
        >
          {{ bi(labels.record) }}
        </button>
        <button type="button" :data-walk-check-later="skipped ? undefined : ''" @click="skipped = !skipped">
          {{ bi(skipped ? labels.reviewResult : labels.laterCheck) }}
        </button>
      </div>
      <small v-if="!obtained && !compact">
        <button type="button" class="walk-finish-requirements" @click="preview(target)">
          {{ bi(labels.reviewGoal) }}
        </button>
      </small>
      <AlbumChecklist v-if="creditsParent && !compact" credits />
      <div v-if="next && !compact" class="walk-task-actions walk-next-goal">
        <button type="button" @click="emit('follow', next)" :data-walk-next="next.id">
          {{ bi(labels.relatedMemory) }} · {{ goalLabel(next) }} <Glyph name="right" :size="16" />
        </button>
      </div>
    </template>
    <details v-else-if="!context.track && !compact && destinations.length">
      <summary>{{ bi(labels.branch) }}</summary>
      <div class="walk-branches">
        <button
          v-for="dest in destinations"
          :key="dest.key"
          type="button"
          @click="showGroup(dest.key, 'guide', context.key)"
        >
          {{ bi(dest.title) }}<Glyph name="right" :size="14" />
        </button>
      </div>
    </details>
    <p v-else>{{ bi(labels.endHint) }}</p>
  </section>
</template>
