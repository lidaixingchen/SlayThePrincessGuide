<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import type { ComputedRef, Ref } from 'vue'
import {
  START,
  awards,
  chapter,
  saveText,
  variant,
  visibleAward,
  visibleMemory,
} from '../domain/catalog.ts'
import type { Achievement, Memory, Pair, Step } from '../domain/catalog.ts'
import type { ChapterDirection } from '../domain/chapter-directions.ts'
import type { DirectionMatch } from '../domain/direction-choices.ts'
import { chapterStart } from '../domain/walk-section.ts'
import type { WalkContext, WalkProgress } from '../domain/walk-progress.ts'
import { chapterNavigation } from '../chapter-navigation.ts'
import { selectedWalkContext } from '../walk-context.ts'
import { followDirection, getWalkProgress, startFollowingAt } from '../walk.ts'
import { storageStatus } from '../progress-store.ts'
import { bi, prefs, showGroup, stepsFor, t, view } from '../state.ts'
import { directionLabels as labels } from '../i18n/directions.ts'
import { walkLabels } from '../i18n/walk.ts'
import { reading } from '../reading.ts'
import { logo } from '../media.ts'
import Glyph from './Glyph.vue'
import WalkChoiceFinder from './WalkChoiceFinder.vue'
import WalkSaveAdvice from './WalkSaveAdvice.vue'

interface Props {
  context: WalkContext
  directions: ChapterDirection[]
}
const props: Readonly<Props> = defineProps<Props>()
const finding: Ref<boolean> = ref(false)
const waiting: Ref<boolean> = ref(false)
const failed: Ref<boolean> = ref(false)
const finderButton: Ref<HTMLButtonElement | null> = ref(null)
const memories: ComputedRef<number> = computed(
  (): number =>
    chapter(props.context.key).cells.filter((entry: Memory): boolean => visibleMemory(entry, prefs.level))
      .length,
)
const achievements: ComputedRef<number> = computed(
  (): number =>
    awards.filter(
      (entry: Achievement): boolean => entry.key === props.context.key && visibleAward(entry, prefs.level),
    ).length,
)
const advice: ComputedRef<Pair> = computed((): Pair => {
  const { key, origin }: WalkContext = props.context
  return (
    variant(key, origin).steps.find((s: Step): boolean => s.scene === key)?.saveBefore ??
    saveText(key, origin, prefs.level)
  )
})
const disabled: ComputedRef<boolean> = computed(
  (): boolean => waiting.value || storageStatus.value === 'loading',
)
interface RouteRow {
  path: ChapterDirection
  resume: string
  artwork?: string
}
const rows: ComputedRef<RouteRow[]> = computed((): RouteRow[] => {
  const illustrate: boolean = reading.illustrated && reading.mode === 'full'
  const single: boolean =
    props.directions.filter((path: ChapterDirection): boolean => !!path.outcome).length === 1
  return props.directions.map(
    (path: ChapterDirection): RouteRow => ({
      path,
      resume: resumeLabel(path),
      artwork: illustrate && (path.next || single) ? logo(path.next ?? props.context.key) : undefined,
    }),
  )
})

function resumeLabel(path: ChapterDirection): string {
  const record: WalkContext = selectedWalkContext({
    key: props.context.key,
    origin: props.context.origin,
    track: null,
    direction: path.id,
  })
  const progress: WalkProgress = getWalkProgress(record, path.steps)
  if (progress.finished) return bi(labels.again)
  if (progress.index > 0) return bi(labels.resume).replace('{step}', String(progress.index + 1))
  return ''
}

async function followMenus(): Promise<boolean> {
  const steps: Step[] = stepsFor(props.context)
  const index: number = chapterStart(props.context.key, steps)
  if (index < 0 || !(await startFollowingAt(props.context, steps, index))) return false
  view.walkReading = undefined
  return true
}

async function select(path?: ChapterDirection, match?: DirectionMatch): Promise<void> {
  if (disabled.value) return
  waiting.value = true
  failed.value = false
  try {
    if (await (path ? followDirection(path.id, match) : followMenus())) {
      await nextTick()
      document
        .querySelector<HTMLElement>('.book-guide .walk-current-heading h3')
        ?.focus({ preventScroll: true })
    } else failed.value = true
  } catch {
    failed.value = true
  } finally {
    waiting.value = false
  }
}

function closeFinder(): void {
  finding.value = false
  void nextTick((): void => finderButton.value?.focus())
}
</script>

<template>
  <section class="walk-sequence chapter-directions" data-chapter-directions>
    <div class="direction-layout">
      <div class="direction-main">
        <WalkChoiceFinder
          v-if="finding"
          :directions="directions"
          :context="context"
          :disabled="disabled"
          @select="select"
          @menus="select()"
          @close="closeFinder"
        />
        <template v-else>
          <h3>{{ bi(labels.choose) }}</h3>
          <ul class="direction-list">
            <li v-for="{ path, resume, artwork } in rows" :key="path.id">
              <button
                type="button"
                class="direction-link"
                :data-direction="path.id"
                :disabled="disabled"
                @click="select(path)"
              >
                <img v-if="artwork" :src="artwork" alt="" />
                <span class="direction-copy">
                  <strong>{{ bi(path.title) }}</strong>
                  <span v-if="reading.mode === 'full'">{{ bi(path.hint) }}</span>
                  <small v-if="resume">{{ resume }}</small>
                </span>
                <Glyph name="right" :size="18" />
              </button>
            </li>
          </ul>
          <div class="direction-lookup">
            <button
              v-if="context.key === START"
              type="button"
              class="small-link"
              @click="chapterNavigation.startForest?.(true)"
            >
              {{ bi(labels.fromWoods) }} <Glyph name="right" :size="14" />
            </button>
            <span>{{ bi(labels.already) }}</span>
            <button
              ref="finderButton"
              type="button"
              class="small-link"
              data-find-choice
              @click="finding = true"
            >
              {{ bi(labels.find) }} <Glyph name="right" :size="14" />
            </button>
          </div>
        </template>
        <p v-if="failed" role="alert">{{ bi(walkLabels.tryAgain) }}</p>
      </div>
      <aside class="direction-notes">
        <section v-if="memories || achievements" data-chapter-collection>
          <h3>{{ bi(labels.heading) }}</h3>
          <button
            v-if="memories"
            type="button"
            class="direction-stat"
            data-memories
            @click="showGroup(context.key, 'gallery')"
          >
            <Glyph name="gallery" :size="18" />{{ t('memory') }}
            <span>{{ bi(labels.memories).replace('{count}', String(memories)) }}</span>
            <Glyph name="right" :size="15" />
          </button>
          <button
            v-if="achievements"
            type="button"
            class="direction-stat"
            data-badges
            @click="showGroup(context.key, 'achievements')"
          >
            <Glyph name="achievements" :size="18" />{{ t('achievements') }}
            <span>{{ bi(labels.achievements).replace('{count}', String(achievements)) }}</span>
            <Glyph name="right" :size="15" />
          </button>
        </section>
        <WalkSaveAdvice :point="advice" />
      </aside>
    </div>
  </section>
</template>
<style src="../styles/directions.css"></style>
