<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import type { ComputedRef, Ref } from 'vue'
import { saveText, START, STRANGER, TURN_AWAY, variant } from '../domain/catalog.ts'
import type { Pair, Step } from '../domain/catalog.ts'
import { walkContextKey, walkSource } from '../domain/walk-progress.ts'
import type { WalkContext, WalkProgress, WalkSource } from '../domain/walk-progress.ts'
import { walkLabels as labels } from '../i18n/walk.ts'
import { reading } from '../reading.ts'
import { bi, goalLabel, prefs, t, view } from '../state.ts'
import type { WalkReading } from '../state.ts'
import { previewRouteStep, sharedWalkStep } from '../links.ts'
import {
  canUndoWalk,
  getWalkDisplay,
  getWalkProgress,
  setWalkDisplay,
  undoWalk,
  updateWalkProgress,
} from '../walk.ts'
import type { WalkDisplay } from '../walk.ts'
import Glyph from './Glyph.vue'
import ShareButton from './ShareButton.vue'
import WalkStep from './WalkStep.vue'
import WalkIndex from './WalkIndex.vue'
import WalkFinish from './WalkFinish.vue'
import '../styles/companion.css'

interface Props {
  context: WalkContext
  steps: Step[]
  compact?: boolean
}
const props: Readonly<Props> = defineProps<Props>()
type WalkEvent = {
  (event: 'locate', step: Step, index: number): void
  (event: 'openStep', chapter: string, stepId: string): void
}
const emit: WalkEvent = defineEmits<{
  locate: [step: Step, index: number]
  openStep: [chapter: string, stepId: string]
}>()
const compactDisplay: Ref<WalkDisplay> = ref('step')
const currentAction: Ref<HTMLElement | null> = ref(null)
const compactReading: Ref<WalkReading> = ref({})
const position: ComputedRef<WalkReading> = computed(
  (): WalkReading => (props.compact ? compactReading.value : (view.walkReading ?? {})),
)
function browse(next: WalkReading = {}): void {
  if (props.compact) compactReading.value = next
  else view.walkReading = next
}
const routeKey: ComputedRef<string> = computed((): string => walkContextKey(props.context))
const total: ComputedRef<number> = computed((): number => props.steps.length)
const progress: ComputedRef<WalkProgress> = computed(
  (): WalkProgress => getWalkProgress(props.context, props.steps),
)
const previewStep: ComputedRef<number> = computed((): number =>
  position.value.previewId
    ? props.steps.findIndex((step: Step): boolean => step.id === position.value.previewId)
    : -1,
)
const previewing: ComputedRef<boolean> = computed((): boolean => previewStep.value >= 0)
const index: ComputedRef<number> = computed((): number =>
  previewing.value ? previewStep.value : progress.value.index,
)
const active: ComputedRef<Step | undefined> = computed((): Step | undefined => props.steps[index.value])
const source: ComputedRef<WalkSource> = computed((): WalkSource => walkSource(props.context, index.value))
const targetName: ComputedRef<string> = computed((): string =>
  props.context.track ? goalLabel(props.context.track) : bi(labels.route),
)
const atWoods: ComputedRef<boolean> = computed(
  (): boolean => props.context.key === START && !props.context.track && index.value === 0,
)
const leaving: ComputedRef<boolean> = computed((): boolean => atWoods.value && !!position.value.leaving)
const shareStep: ComputedRef<string | undefined> = computed((): string | undefined =>
  leaving.value ? TURN_AWAY : active.value?.id,
)
const last: ComputedRef<boolean> = computed((): boolean => index.value === total.value - 1)
const done: ComputedRef<boolean> = computed((): boolean => progress.value.complete.includes(index.value))
const firstGap: ComputedRef<number> = computed((): number =>
  props.steps.findIndex((_: Step, n: number): boolean => !progress.value.complete.includes(n)),
)
const complete: ComputedRef<boolean> = computed((): boolean => firstGap.value < 0)
const showList: ComputedRef<boolean> = computed(
  (): boolean =>
    (props.compact ? compactDisplay.value : getWalkDisplay(props.context, reading.mode)) === 'all',
)
const save: ComputedRef<Pair> = computed(
  (): Pair => saveText(props.context.key, props.context.origin, prefs.level),
)

function toggleList(): void {
  const mode: WalkDisplay = showList.value ? 'step' : 'all'
  if (props.compact) compactDisplay.value = mode
  else setWalkDisplay(props.context, reading.mode, mode)
}
function scrollArea(): HTMLElement | null {
  return currentAction.value?.closest<HTMLElement>('.walk-companion,.paper-scroll') ?? null
}
async function showStart(top?: number): Promise<void> {
  await nextTick()
  const block: HTMLElement | null = currentAction.value
  const reader: HTMLElement | null = scrollArea()
  if (!block || !reader) return
  block.querySelector<HTMLElement>('h3')?.focus({ preventScroll: true })
  const align = (): void => {
    if (!block.isConnected) return
    if (top !== undefined) {
      reader.scrollTop = top
      return
    }
    const frame: DOMRect = reader.getBoundingClientRect()
    const rect: DOMRect = block.getBoundingClientRect()
    if (rect.top < frame.top || rect.bottom > frame.bottom) reader.scrollTop += rect.top - frame.top
  }
  align()
  block.ownerDocument.defaultView?.requestAnimationFrame(align)
}
function review(n: number): void {
  if (n < 0 || n >= total.value) return
  const id: string | undefined = props.steps[progress.value.index]?.id
  if (n === progress.value.index) {
    const back: WalkReading['back'] = position.value.back
    const restore: boolean = !!back && back.id === id
    browse({ leaving: restore && back?.leaving })
    void showStart(restore ? back?.top : undefined)
    return
  }
  const back: WalkReading['back'] = previewing.value
    ? position.value.back
    : id
      ? { id, top: scrollArea()?.scrollTop ?? 0, leaving: leaving.value }
      : undefined
  browse({ previewId: props.steps[n]?.id, back })
  void showStart()
}
function go(n: number): void {
  const away: boolean = leaving.value
  updateWalkProgress(props.context, props.steps, { type: 'go', index: n })
  browse({ leaving: away })
  void showStart()
}
function finish(): void {
  updateWalkProgress(props.context, props.steps, { type: 'finish', index: index.value })
  browse()
  void showStart()
}
function undo(): void {
  undoWalk(props.context, props.steps)
  review(progress.value.index)
}
function setDeparture(value: boolean): void {
  browse({ leaving: value })
  void showStart()
}
function leavePath(): void {
  const chapter: string = STRANGER
  const next: Step | undefined = variant(chapter).steps.find(
    (step: Step): boolean => step.scene === chapter,
  )
  if (!next?.id) return
  if (props.compact) emit('openStep', chapter, next.id)
  else previewRouteStep(chapter, next.id)
}
function locate(n: number): void {
  const step: Step | undefined = props.steps[n]
  if (step) emit('locate', step, n)
}
function switchStep(event: KeyboardEvent): void {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
  event.preventDefault()
  review(index.value + (event.key === 'ArrowLeft' ? -1 : 1))
}
watch(routeKey, (): void => {
  compactReading.value = {}
  compactDisplay.value = 'step'
})
watch(
  [sharedWalkStep, routeKey],
  (): void => {
    const request: typeof sharedWalkStep.value = sharedWalkStep.value
    const { key, origin, track }: WalkContext = props.context
    if (
      props.compact ||
      !request ||
      request.key !== key ||
      request.origin !== origin ||
      request.targetId !== (track?.id ?? '')
    )
      return
    const away: boolean = request.stepId === TURN_AWAY
    const previewId: string | undefined = away ? props.steps[0]?.id : request.stepId
    sharedWalkStep.value = null
    if (!previewId) return
    browse({ previewId, leaving: away })
    void showStart()
  },
  { immediate: true, flush: 'post' },
)
</script>

<template>
  <section v-if="active" class="walk-sequence" :class="{ 'walk-compact': compact }">
    <div class="walk-toolbar">
      <span class="walk-scope">{{ bi(context.track ? labels.independent : labels.route) }}</span>
      <div class="walk-tally" role="status">
        <progress :value="progress.complete.length" :max="total" :aria-label="bi(labels.progress)" />
        <small>{{ bi(labels.completed) }} {{ progress.complete.length }} / {{ total }}</small>
      </div>
    </div>
    <div ref="currentAction" class="walk-current-target" @keydown="switchStep">
      <WalkStep
        :step="active"
        :index="index"
        :source="source"
        :context="context"
        :total="total"
        :preview="previewing"
        :leaving="leaving"
      >
        <div v-if="previewing" class="walk-task-actions walk-preview">
          <p>{{ bi(last ? labels.atEnd : labels.previewOnly) }}</p>
          <button type="button" class="walk-primary" data-walk-here @click="go(index)">
            {{ bi(labels.startHere) }}
          </button>
          <button type="button" data-walk-resume @click="review(progress.index)">
            <Glyph name="back" :size="16" />{{ bi(labels.resume) }} · {{ progress.index + 1 }}
          </button>
        </div>
        <div v-else-if="leaving" class="walk-task-actions">
          <button type="button" class="walk-primary" data-walk-away @click="leavePath">
            {{ bi(compact ? labels.leaveInMain : labels.leaveContinue) }}
          </button>
          <button type="button" @click="finish">{{ bi(labels.returnCabin) }}</button>
          <button type="button" @click="setDeparture(false)">
            <Glyph name="back" :size="16" />{{ bi(labels.backPath) }}
          </button>
        </div>
        <template v-else>
          <WalkFinish v-if="complete" :context="context" :compact="!!compact" />
          <div class="walk-task-actions">
            <template v-if="!done">
              <button type="button" class="walk-primary" data-walk-finish @click="finish">
                {{ bi(atWoods ? labels.chooseCabin : last ? labels.finish : labels.confirm) }}
                <Glyph :name="last ? 'check' : 'right'" :size="16" />
              </button>
              <button
                v-if="atWoods"
                type="button"
                class="walk-secondary"
                data-walk-leave
                @click="setDeparture(true)"
              >
                {{ bi(labels.choseLeave) }} <Glyph name="right" :size="16" />
              </button>
            </template>
            <template v-else>
              <template v-if="last && !complete">
                <span>{{ bi(labels.remaining) }}</span>
                <button type="button" class="walk-primary" @click="review(firstGap)">
                  {{ bi(labels.jumpRemaining) }}
                </button>
              </template>
              <button v-else-if="!complete" type="button" class="walk-primary" @click="go(index + 1)">
                {{ bi(labels.continue) }}
              </button>
              <button
                type="button"
                data-walk-reopen
                @click="updateWalkProgress(context, steps, { type: 'reopen', index })"
              >
                {{ bi(labels.reopen) }}
              </button>
            </template>
            <button
              v-if="canUndoWalk(context)"
              type="button"
              class="walk-undo"
              data-walk-undo
              @click="undo"
            >
              <Glyph name="undo" :size="16" />{{ t('undo') }}
            </button>
          </div>
        </template>
      </WalkStep>
    </div>
    <div class="walk-controls">
      <div class="walk-nav" role="group" :aria-label="bi(labels.browsing)" @keydown="switchStep">
        <button
          type="button"
          :disabled="index === 0"
          :aria-label="bi(labels.previous)"
          @click="review(index - 1)"
        >
          <Glyph name="left" :size="16" />{{ bi(labels.previous) }}
        </button>
        <button type="button" :disabled="last" :aria-label="bi(labels.next)" @click="review(index + 1)">
          {{ bi(labels.next) }}<Glyph name="right" :size="16" />
        </button>
      </div>
      <button
        type="button"
        class="walk-locate"
        :title="bi(labels.map)"
        :aria-label="bi(labels.map)"
        @click="locate(index)"
      >
        <Glyph name="pin" :size="16" /><span>{{ bi(labels.map) }}</span>
      </button>
      <button type="button" class="walk-toggle" :aria-expanded="showList" @click="toggleList">
        <Glyph name="scroll" :size="15" />{{ bi(showList ? labels.hideIndex : labels.showIndex) }}
      </button>
    </div>
    <WalkIndex
      v-if="showList"
      :steps="steps"
      :progress="progress"
      :index="index"
      :chapter="context.key"
      :target="targetName"
      @review="review"
      @locate="locate"
    />
    <div class="walk-foot">
      <details class="walk-save">
        <summary><Glyph name="bookmark" :size="16" />{{ bi(labels.saveNotes) }}</summary>
        <p>{{ bi(save) }}</p>
      </details>
      <details v-if="!compact" class="walk-share">
        <summary><Glyph name="link" :size="16" />{{ bi(labels.share) }}</summary>
        <div class="walk-share-options">
          <ShareButton :key="shareStep" :step-id="shareStep" />
          <ShareButton route-only />
        </div>
      </details>
    </div>
  </section>
</template>
