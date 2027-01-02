<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, shallowRef, useId, watch } from 'vue'
import type { ComputedRef, Ref, ShallowRef } from 'vue'
import { atTier, saveText, STRANGER, TURN_AWAY, variant } from '../domain/catalog.ts'
import type { Pair, Step } from '../domain/catalog.ts'
import { directionFor } from '../domain/chapter-directions.ts'
import type { ChapterDirection } from '../domain/chapter-directions.ts'
import { directionLabels } from '../i18n/directions.ts'
import { previousWalkNote, startWalkAt, walkContextKey, walkSource } from '../domain/walk-progress.ts'
import { advanceComparison, switchSection, sectionWindow, walkPosition } from '../domain/walk-section.ts'
import type { SectionPosition, WalkPosition, WalkSection } from '../domain/walk-section.ts'
import { currentWalkActions, locateWalkMenu, walkStepState } from '../domain/walk-actions.ts'
import { walkMenus } from '../domain/walk-route-view.ts'
import type { RouteContext } from '../domain/route-operations.ts'
import type { StepLocation } from '../domain/sharing.ts'
import type { WalkContext, WalkProgress, WalkSource, WalkNote } from '../domain/walk-progress.ts'
import type { WalkAction, WalkMenuStart, WalkStepState } from '../domain/walk-actions.ts'
import { chapterOneBlade } from '../domain/menu-opening.ts'
import conditionalMenus from '../data/conditional-menus.json' with { type: 'json' }
import { walkLabels as labels } from '../i18n/walk.ts'
import { reading } from '../reading.ts'
import {
  bi,
  chapterTitle,
  goalLabel,
  localName,
  mobile,
  openGameProgress,
  prefs,
  showGroup,
  view,
} from '../state.ts'
import type { Target, WalkReading } from '../state.ts'
import { sharedWalkStep } from '../links.ts'
import { chapterNavigation, directoryVisible } from '../chapter-navigation.ts'
import {
  canUndoWalk,
  canSeeWalk,
  captureWalkContext,
  companionSession,
  confirmCurrentWalkAction,
  endCurrentFollowing,
  currentFollowConflict,
  followDiversion,
  followedSection,
  followedStepNumber,
  followTarget,
  followingSession,
  followWalkContext,
  getWalkDisplay,
  getWalkProgress,
  loadWalkTurn,
  resumeWalkSession,
  resolveFollowConflict,
  saveWalkView,
  setWalkDisplay,
  startFollowingAt,
  undoWalk,
  walkActionPreview,
  walkNotes,
} from '../walk.ts'
import type { FollowSwitch, WalkDisplay, WalkDiversion, WalkTurn } from '../walk.ts'
import { storageStatus, runRevision } from '../progress-store.ts'
import Glyph from './Glyph.vue'
import ShareButton from './ShareButton.vue'
import WalkStep from './WalkStep.vue'
import { walkGuidance } from '../domain/walk-guidance.ts'
import WalkSaveAdvice from './WalkSaveAdvice.vue'
import WalkIndex from './WalkIndex.vue'
import WalkFinish from './WalkFinish.vue'
import WalkRouteDetails from './WalkRouteDetails.vue'
import RouteChoices from './RouteChoices.vue'
import '../styles/companion.css'

interface Props {
  context: WalkContext
  steps: Step[]
  bannerChapter?: string
  compact?: boolean
  initialReading?: WalkReading
  routeDetails?: boolean
}
const props: Readonly<Props> = defineProps<Props>()
const emit: {
  (event: 'locate', step: Step, index: number): void
  (event: 'highlight', action: WalkAction | undefined): void
  (event: 'check-delivery'): void
} = defineEmits<{
  locate: [step: Step, index: number]
  highlight: [action: WalkAction | undefined]
  'check-delivery': []
}>()
const compactDisplay: Ref<WalkDisplay> = ref('step')
const titleId: string = useId()
const heading: Ref<HTMLElement | null> = ref(null)
const currentAction: Ref<HTMLElement | null> = ref(null)
const compactReading: Ref<WalkReading> = ref(props.initialReading ?? {})
const loadedTurn: ShallowRef<WalkTurn | null> = shallowRef(null)
const highlightedAction: ShallowRef<WalkAction | undefined> = shallowRef()
const loading: Ref<boolean> = ref(false)
const loadingFailed: Ref<boolean> = ref(false)
const pending: Ref<boolean> = ref(false)
const stale: Ref<boolean> = ref(false)
const conflict: Ref<boolean> = ref(false)
const targetConflict: ComputedRef<boolean> = computed(
  (): boolean => !props.compact && !!currentFollowConflict(),
)
let loadNumber: number = 0
let disposed: boolean = false
const position: ComputedRef<WalkReading> = computed(
  (): WalkReading => (props.compact ? compactReading.value : (view.walkReading ?? {})),
)
function browse(next: WalkReading = {}): void {
  if (props.compact) compactReading.value = next
  else view.walkReading = next.section ? { ...next, fromRoute: position.value.fromRoute } : next
}
const routeKey: ComputedRef<string> = computed((): string => walkContextKey(props.context))
const direction: ComputedRef<ChapterDirection | undefined> = computed((): ChapterDirection | undefined =>
  directionFor(props.context, prefs.level),
)
const note: ComputedRef<WalkNote | undefined> = computed(
  (): WalkNote | undefined => walkNotes.value[routeKey.value],
)
const progress: ComputedRef<WalkProgress> = computed(
  (): WalkProgress => getWalkProgress(props.context, props.steps),
)
const section: ComputedRef<WalkSection | undefined> = computed((): WalkSection | undefined => {
  if (props.context.track || position.value.leaving) return
  if (position.value.previewId) return position.value.section
  return followedSection(props.context, props.steps)
})
const visible: ComputedRef<ReturnType<typeof sectionWindow>> = computed(
  (): ReturnType<typeof sectionWindow> =>
    sectionWindow(props.context.key, props.steps, progress.value, section.value),
)
const total: ComputedRef<number> = computed((): number => visible.value.steps.length)
const comparing: ComputedRef<boolean> = computed(
  (): boolean => section.value === 'entry' && !!position.value.comparison && !position.value.overview,
)
const arrived: ComputedRef<boolean> = computed(
  (): boolean => comparing.value && position.value.comparison?.cursor !== position.value.previewId,
)
const turn: ComputedRef<WalkTurn | null> = computed((): WalkTurn | null => {
  const current: WalkTurn | null = loadedTurn.value
  if (!current || !comparing.value) return current
  const expected: WalkNote | undefined = position.value.comparison
  if (arrived.value)
    return { ...current, expected, actions: [], blocked: false, guidance: { others: [], blocked: [] } }
  const step: WalkStepState = walkStepState(current.route, expected)
  return {
    ...current,
    expected,
    actions: step.actions,
    blocked: !!step.blocked.length,
    guidance: walkGuidance(current.route, expected, index.value, step),
  }
})
const cursor: ComputedRef<WalkPosition> = computed(
  (): WalkPosition => walkPosition(props.steps, progress.value, position.value.previewId),
)
const otherFollowed: ComputedRef<WalkContext | undefined> = computed((): WalkContext | undefined => {
  const context: WalkContext | undefined = followingSession.value?.context
  if (!props.compact && context && canSeeWalk(context) && walkContextKey(context) !== routeKey.value)
    return context
})
const originalStep: ComputedRef<boolean> = computed(
  (): boolean => !otherFollowed.value && !note.value && !position.value.back && !props.compact,
)
const previewing: ComputedRef<boolean> = computed(
  (): boolean => cursor.value.preview || !!otherFollowed.value || !!position.value.option,
)
const index: ComputedRef<number> = computed((): number => cursor.value.index)
const displayIndex: ComputedRef<number> = computed((): number => index.value - visible.value.offset)
const departure: ComputedRef<boolean> = computed(
  (): boolean => previewing.value && !!position.value.leaving,
)
const inlineResume: ComputedRef<boolean> = computed((): boolean => {
  if (section.value && !followingSession.value) return false
  if (!props.compact && directoryVisible() && chapterNavigation.following?.()) return false
  if (
    !props.compact &&
    !followingSession.value &&
    !position.value.back &&
    !departure.value &&
    index.value === progress.value.index
  )
    return false
  return !originalStep.value || index.value > 0 || departure.value
})
const followingRoute: ComputedRef<boolean> = computed((): boolean => {
  if (props.compact) return true
  const context: WalkContext | undefined = followingSession.value?.context
  return !!context && walkContextKey(context) === routeKey.value
})
const showTally: ComputedRef<boolean> = computed(
  (): boolean =>
    (!previewing.value || !section.value) &&
    (total.value > 1 || !props.context.track || !followingRoute.value),
)
const canStopFollowing: ComputedRef<boolean> = computed(
  (): boolean => followingRoute.value && !props.compact && !props.context.track && !previewing.value,
)
const active: ComputedRef<Step | undefined> = computed((): Step | undefined =>
  departure.value ? variant(STRANGER).steps[0] : props.steps[index.value],
)
const source: ComputedRef<WalkSource> = computed(
  (): WalkSource =>
    departure.value ? { key: STRANGER, origin: '' } : walkSource(props.context, index.value),
)
const sceneLabel: ComputedRef<string> = computed((): string => {
  const scene: string = departure.value ? STRANGER : (active.value?.scene ?? props.context.key)
  if (direction.value || scene === props.bannerChapter || !atTier(scene, prefs.level)) return ''
  return props.compact ? chapterTitle(scene) : localName(scene)
})
const stepCount: ComputedRef<string> = computed((): string =>
  bi(labels.stepCount)
    .replace('{step}', String(displayIndex.value + 1))
    .replace('{total}', String(total.value)),
)
const status: ComputedRef<string> = computed((): string => {
  if (comparing.value) return bi(labels.readTogether)
  if (
    !followingRoute.value ||
    (props.context.track && !props.compact) ||
    (direction.value && finished.value)
  )
    return ''
  return bi(previewing.value ? labels.browsing : labels.follow)
})
const targetName: ComputedRef<string> = computed((): string =>
  props.context.track ? goalLabel(props.context.track) : bi(direction.value?.title ?? labels.route),
)
const returnLabel: ComputedRef<string> = computed((): string => {
  if (originalStep.value) return bi(labels.startFirst)
  if (otherFollowed.value) return bi(labels.resume)
  return bi(labels.returnStep).replace('{step}', String(followedStepNumber(props.context, props.steps)))
})
const last: ComputedRef<boolean> = computed((): boolean => displayIndex.value === total.value - 1)
const followLabel: ComputedRef<string> = computed((): string => {
  if (sharedMenu.value) return bi(labels.followMenu)
  if (sharedMenuMissing.value) return bi(labels.followStep)
  if (section.value === 'chapter')
    return otherFollowed.value
      ? bi(labels.switchChapter).replace('{chapter}', localName(props.context.key))
      : bi(labels.followStep)
  return bi(otherFollowed.value ? labels.followNew : labels.startHere)
})
const finished: ComputedRef<boolean> = computed((): boolean => progress.value.finished && !previewing.value)
const actions: ComputedRef<readonly WalkAction[]> = computed((): readonly WalkAction[] =>
  loading.value || (previewing.value && !comparing.value) || finished.value
    ? []
    : (turn.value?.actions ?? []),
)
const guideMenus: ComputedRef<RouteContext[]> = computed((): RouteContext[] => {
  if (!turn.value || loading.value || previewing.value || !note.value) return []
  return walkMenus(turn.value.route, note.value, actions.value, prefs.level)
})
const sharedMenu: ComputedRef<WalkMenuStart | undefined> = computed((): WalkMenuStart | undefined => {
  const menu: string | undefined = position.value.menu
  if (!menu || !turn.value || loading.value || comparing.value) return
  return locateWalkMenu(turn.value.route, index.value, menu)
})
const sharedMenuMissing: ComputedRef<boolean> = computed(
  (): boolean =>
    !!position.value.menu && !!turn.value && !loading.value && !comparing.value && !sharedMenu.value,
)
const shareLocation: ComputedRef<StepLocation | undefined> = computed((): StepLocation | undefined => {
  if (departure.value) return
  if (direction.value) return { section: 'chapter' }
  const menu: string | undefined = actions.value[0]?.menu
  const current: WalkMenuStart | undefined =
    menu && turn.value ? locateWalkMenu(turn.value.route, index.value, menu) : sharedMenu.value
  return { section: section.value, menu: current?.menu }
})
const atBladeTable: ComputedRef<boolean> = computed(
  (): boolean =>
    !props.context.direction &&
    actions.value.some(
      (item: WalkAction): boolean => item.menu === chapterOneBlade && item.before.blade !== 'armed',
    ),
)
const inlineAdvice: ComputedRef<boolean> = computed((): boolean => mobile.value || !!props.compact)
const gameNight: ComputedRef<boolean> = computed(
  (): boolean =>
    !!props.context.track &&
    conditionalMenus.gameNight.goals.includes(props.context.track.id) &&
    active.value?.id?.startsWith('goal-') === true,
)
const stepTitle: ComputedRef<string> = computed((): string => {
  if (finished.value && direction.value) return bi(directionLabels.completed)
  if (atBladeTable.value) return bi(labels.bladeQuestion)
  if (gameNight.value) return bi(labels.gameNightStep)
  return bi(active.value?.title ?? labels.goalCheck)
})
const savePoint: ComputedRef<Pair | undefined> = computed((): Pair | undefined =>
  finished.value
    ? undefined
    : (active.value?.saveBefore ??
      (atBladeTable.value ? labels.beforeBlade : direction.value && !index.value ? save.value : undefined)),
)
const checkPoint: ComputedRef<string | undefined> = computed(
  (): string | undefined => turn.value?.actions[0]?.item.checkpoint,
)
const showList: ComputedRef<boolean> = computed(
  (): boolean =>
    (props.compact ? compactDisplay.value : getWalkDisplay(props.context, reading.mode)) === 'all',
)
const save: ComputedRef<Pair> = computed(
  (): Pair => saveText(props.context.key, props.context.origin, prefs.level),
)

async function load(): Promise<void> {
  const version: number = ++loadNumber
  loading.value = true
  loadingFailed.value = false
  try {
    const latest: WalkTurn = departure.value
      ? await loadWalkTurn({ key: STRANGER, origin: '', track: null }, variant(STRANGER).steps, 0, true)
      : await loadWalkTurn(props.context, props.steps, index.value, previewing.value)
    if (version === loadNumber) loadedTurn.value = latest
  } catch {
    if (version === loadNumber) {
      loadedTurn.value = null
      loadingFailed.value = true
    }
  } finally {
    if (version === loadNumber) loading.value = false
  }
}
watch([routeKey, note, index, previewing, departure, (): Step[] => props.steps, runRevision], load, {
  immediate: true,
})
onUnmounted((): void => {
  disposed = true
  loadNumber++
  if (!props.compact) saveWalkView()
  highlight()
})

function toggleList(): void {
  const mode: WalkDisplay = showList.value ? 'step' : 'all'
  if (props.compact) compactDisplay.value = mode
  else setWalkDisplay(props.context, reading.mode, mode)
}
function scrollArea(): HTMLElement | null {
  return currentAction.value?.closest<HTMLElement>('.walk-companion,.paper-scroll') ?? null
}
const advanceFocus: Ref<boolean> = ref(false)
function onChoiceKey(): boolean {
  return !!currentAction.value?.querySelector('.walk-action-card:focus-visible')
}
watch(
  [advanceFocus, loading, pending, turn],
  (): void => {
    if (!advanceFocus.value || loading.value || pending.value) return
    advanceFocus.value = false
    const block: HTMLElement | null = currentAction.value
    if (!block || disposed) return
    const doc: Document = block.ownerDocument
    if (doc.activeElement !== doc.body && !block.contains(doc.activeElement)) return
    const next: HTMLElement | undefined =
      block.querySelector<HTMLElement>(
        '.walk-action-card:enabled, [data-walk-recovery] button, [data-walk-blocked] button, .walk-primary:enabled',
      ) ??
      heading.value?.querySelector<HTMLElement>('h3') ??
      undefined
    next?.focus({ preventScroll: true })
    next?.scrollIntoView({ block: 'nearest' })
  },
  { flush: 'post' },
)

function advanceView(previous: string | undefined, keyboard: boolean): void {
  if (keyboard) advanceFocus.value = true
  else if (previous !== active.value?.id || finished.value || arrived.value) void showStart()
}
async function showStart(top?: number): Promise<void> {
  await nextTick()
  const block: HTMLElement | null = currentAction.value
  const reader: HTMLElement | null = scrollArea()
  if (!block || !reader) return
  heading.value?.querySelector<HTMLElement>('h3')?.focus({ preventScroll: true })
  const align: () => void = (): void => {
    if (!block.isConnected) return
    if (top !== undefined) {
      reader.scrollTop = top
      return
    }
    const frame: DOMRect = reader.getBoundingClientRect()
    const rect: DOMRect = block.getBoundingClientRect()
    const start: number = heading.value?.getBoundingClientRect().top ?? rect.top
    if (start < frame.top || rect.bottom > frame.bottom) reader.scrollTop += start - frame.top
  }
  align()
  block.ownerDocument.defaultView?.requestAnimationFrame(align)
}
function review(n: number, fromIndex: boolean = false): void {
  if (n < visible.value.offset || n >= visible.value.offset + total.value) return
  const top: number = scrollArea()?.scrollTop ?? 0
  stale.value = false
  conflict.value = false
  const id: string | undefined = props.steps[progress.value.index]?.id
  const back: WalkReading['back'] = previewing.value
    ? position.value.back
    : id
      ? { id, top, leaving: false }
      : undefined
  browse({
    section: section.value,
    previewId: props.steps[n]?.id,
    positions: position.value.positions,
    pickOrigin: position.value.pickOrigin,
    back,
  })
  void showStart(!props.compact && (fromIndex || top === 0) ? 0 : undefined)
}
function readEntry(): void {
  const comparison: WalkNote | undefined =
    position.value.comparison ?? startWalkAt(undefined, props.steps, index.value, sharedMenu.value)
  browse({ ...position.value, comparison, overview: false })
  void showStart()
}
function compare(choice: WalkAction): void {
  const { previewId, comparison, positions }: WalkReading = position.value
  if (!comparing.value || !turn.value || !previewId || !comparison || loading.value) return
  const next: SectionPosition = advanceComparison(
    turn.value.route,
    { section: 'entry', previewId, comparison },
    choice,
  )
  const keyboard: boolean = onChoiceKey()
  browse({ ...next, positions })
  advanceView(previewId, keyboard)
}
function undoComparison(): void {
  const prior: WalkNote | undefined = position.value.comparison
  if (!comparing.value || !prior?.history.length) return
  const comparison: WalkNote = previousWalkNote(prior)
  browse({
    section: 'entry',
    comparison,
    previewId: comparison.cursor!,
    positions: position.value.positions,
  })
  void showStart()
}
function viewChapter(): void {
  const { key, origin }: WalkContext = props.context
  browse(switchSection(key, props.steps, 'chapter', origin, origin, position.value))
  void showStart()
}
function resume(): void {
  if (otherFollowed.value) resumeWalkSession('guide')
  else {
    const back: WalkReading['back'] = position.value.back
    browse()
    void showStart(back?.id === props.steps[progress.value.index]?.id ? back?.top : undefined)
  }
}
function stopFollowing(): void {
  endCurrentFollowing()
  if (direction.value) {
    showGroup(props.context.key, 'guide', props.context.origin, 'chapter')
    return
  }
  view.source = undefined
  browse({ section: section.value, previewId: active.value?.id })
  void showStart()
}
function followHere(): void {
  const menu: WalkMenuStart | undefined = sharedMenu.value
  const resume: boolean =
    !!menu &&
    !!turn.value &&
    !!note.value &&
    currentWalkActions(turn.value.route, note.value).some(
      (choice: WalkAction): boolean => choice.stepId === active.value?.id && choice.menu === menu.menu,
    )
  void follow(undefined, resume ? undefined : menu)
}
async function follow(keep?: 'keep-target' | 'use-source', anchor?: WalkMenuStart): Promise<void> {
  if (pending.value || section.value === 'entry') return
  pending.value = true
  stale.value = false
  try {
    if (keep && targetConflict.value) {
      stale.value = !(await resolveFollowConflict(keep))
      if (!stale.value) void showStart()
      return
    }
    if (otherFollowed.value && section.value !== 'chapter' && !position.value.menu) {
      const result: FollowSwitch = await followWalkContext(props.context, otherFollowed.value, keep)
      conflict.value = result === 'conflict'
      stale.value = result === 'stale'
      if (result !== 'followed') return
    } else if (
      !(await startFollowingAt(
        props.context,
        props.steps,
        index.value,
        !!props.compact,
        anchor,
        sharedMenuMissing.value,
      ))
    ) {
      stale.value = true
      return
    }
    browse()
    void showStart()
  } catch {
    stale.value = true
  } finally {
    pending.value = false
  }
}
async function followRelated(target: Target): Promise<void> {
  if (pending.value) return
  pending.value = true
  stale.value = false
  try {
    const switched: FollowSwitch = await followTarget(target)
    stale.value = switched === 'stale'
  } finally {
    pending.value = false
  }
}
function highlight(action?: WalkAction): void {
  highlightedAction.value = action
  if (!props.compact) walkActionPreview.value = action
  emit('highlight', action)
}
function checkDelivery(): void {
  if (props.compact) emit('check-delivery')
  else openGameProgress()
}
async function updateWalk(operation: () => Promise<boolean>): Promise<void> {
  const readingPosition: WalkReading = position.value
  const priorStep: string | undefined = active.value?.id
  const keyboard: boolean = onChoiceKey()
  const route: string = routeKey.value
  const ownsPosition: () => boolean = (): boolean => {
    if (disposed || position.value !== readingPosition) return false
    if (props.compact) {
      const pinned: WalkContext | undefined = companionSession.value?.context
      return !!pinned && walkContextKey(pinned) === route
    }
    return view.page === 'guide' && walkContextKey(captureWalkContext()) === route
  }
  pending.value = true
  stale.value = false
  try {
    const changed: boolean = await operation()
    if (!ownsPosition()) return
    if (changed) {
      browse()
      advanceView(priorStep, keyboard)
    } else stale.value = true
  } catch {
    if (ownsPosition()) stale.value = true
  } finally {
    pending.value = false
  }
}
function confirm(action: WalkAction): void {
  const current: WalkTurn | null = turn.value
  if (!current || pending.value || previewing.value) return
  void updateWalk((): Promise<boolean> => confirmCurrentWalkAction(current, action, !!props.compact))
}
function divert(choice: WalkDiversion): void {
  const current: WalkTurn | null = turn.value
  if (!current || pending.value || previewing.value) return
  void updateWalk((): Promise<boolean> => followDiversion(current, choice, !!props.compact))
}
function undo(): void {
  if (!pending.value) void updateWalk((): Promise<boolean> => undoWalk(props.context))
}
function startDownstairs(): void {
  const start: number | undefined = direction.value?.downstairs?.index
  if (start === undefined || pending.value) return
  void updateWalk(
    (): Promise<boolean> => startFollowingAt(props.context, props.steps, start, !!props.compact),
  )
}
function locate(n: number): void {
  const step: Step | undefined = props.steps[n]
  if (step) {
    if (!previewing.value) saveWalkView()
    emit('locate', step, n)
  }
}
function switchStep(event: KeyboardEvent): void {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
  event.preventDefault()
  review(index.value + (event.key === 'ArrowLeft' ? -1 : 1))
}
watch(routeKey, (): void => {
  advanceFocus.value = false
  compactReading.value = props.initialReading ?? {}
  compactDisplay.value = 'step'
})
watch(
  (): WalkReading | undefined => props.initialReading,
  (next: WalkReading | undefined): void => {
    compactReading.value = next ?? {}
  },
)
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
    const previewId: string | undefined = request.stepId === TURN_AWAY ? props.steps[0]?.id : request.stepId
    sharedWalkStep.value = null
    if (!previewId) return
    browse({ ...position.value, previewId, leaving: request.stepId === TURN_AWAY })
    void showStart()
  },
  { immediate: true, flush: 'post' },
)
</script>

<template>
  <section
    v-if="active"
    class="walk-sequence"
    :class="{ 'walk-compact': compact }"
    :aria-labelledby="titleId"
  >
    <div class="walk-step-layout">
      <header ref="heading" class="walk-current-heading" @keydown="switchStep">
        <div v-if="direction" class="walk-direction-title">
          <p>{{ localName(context.key) }} · {{ bi(direction.title) }}</p>
          <h3 :id="titleId" tabindex="-1">{{ stepTitle }}</h3>
        </div>
        <h3 v-else :id="titleId" tabindex="-1">{{ stepTitle }}</h3>
        <div class="walk-toolbar">
          <span v-if="sceneLabel" class="walk-scene">{{ sceneLabel }}</span>
          <span v-if="status" class="walk-status" :data-preview="previewing">{{ status }}</span>
          <div v-if="total > 1" class="walk-nav" role="group" :aria-label="bi(labels.browsing)">
            <button
              type="button"
              :disabled="displayIndex === 0"
              :aria-label="bi(labels.previous)"
              :title="bi(labels.previous)"
              @click="review(index - 1)"
            >
              <Glyph name="left" :size="16" /><span>{{ bi(labels.previous) }}</span>
            </button>
            <span class="walk-counter">
              <span aria-hidden="true">{{ displayIndex + 1 }} / {{ total }}</span>
              <span class="walk-screen-reader">{{ stepCount }}</span>
            </span>
            <button
              type="button"
              :disabled="last"
              :aria-label="bi(labels.next)"
              :title="bi(labels.next)"
              @click="review(index + 1)"
            >
              <span>{{ bi(labels.next) }}</span
              ><Glyph name="right" :size="16" />
            </button>
          </div>
          <button
            type="button"
            class="walk-locate"
            :title="bi(labels.map)"
            :aria-label="bi(labels.map)"
            @click="locate(index)"
          >
            <Glyph name="map" :size="16" /><span>{{ bi(labels.stepMap) }}</span>
          </button>
        </div>
      </header>
      <WalkSaveAdvice v-if="savePoint && !inlineAdvice" :point="savePoint" />
      <div ref="currentAction" class="walk-current-target" @keydown="switchStep">
        <WalkStep
          :step="active"
          :index="index"
          :game-night="gameNight"
          :comparing="comparing"
          :source="source"
          :context="context"
          :total="total"
          :preview="previewing"
          :following="followingRoute"
          :resume-menu="previewing && !section && !otherFollowed && !departure"
          :shared-menu="sharedMenu?.menu"
          :turn="turn"
          :loading="loading"
          :failed="loadingFailed"
          :pending="pending || storageStatus === 'loading'"
          :finished="finished"
          :at-blade-table="atBladeTable"
          @confirm="confirm"
          @compare="compare"
          @divert="divert"
          @retry="load"
          @highlight="highlight"
          @start-menu="follow(undefined, $event)"
          @review-fork="review($event)"
          @check-delivery="checkDelivery"
        >
          <template v-if="inlineAdvice && savePoint" #advice>
            <WalkSaveAdvice :point="savePoint" />
          </template>
          <div v-if="previewing" class="walk-task-actions walk-preview">
            <p v-if="sharedMenuMissing" role="status">{{ bi(labels.sharedMenuMissing) }}</p>
            <template v-if="section === 'entry'">
              <template v-if="comparing">
                <button v-if="arrived" type="button" class="walk-primary" @click="viewChapter">
                  {{ bi(labels.visitChapter) }}
                </button>
                <p v-else>{{ bi(labels.compareHint) }}</p>
                <button
                  v-if="position.comparison?.history.length"
                  type="button"
                  data-entry-undo
                  @click="undoComparison"
                >
                  <Glyph name="undo" :size="16" />{{ bi(labels.undoAction) }}
                </button>
                <button type="button" @click="browse({ ...position, overview: true })">
                  {{ bi(labels.showWholeStep) }}
                </button>
              </template>
              <button v-else type="button" class="walk-primary" @click="readEntry">
                {{ bi(labels.readEntry).replace('{chapter}', localName(context.key)) }}
              </button>
            </template>
            <p v-else-if="position.pickOrigin">{{ bi(labels.beforeFollowing) }}</p>
            <template v-else-if="conflict || targetConflict">
              <p role="status">{{ bi(labels.historyConflict) }}</p>
              <button type="button" :disabled="pending" @click="follow('keep-target')">
                {{ bi(labels.keepHistory) }}
              </button>
              <button type="button" :disabled="pending" @click="follow('use-source')">
                {{ bi(labels.useHistory) }}
              </button>
            </template>
            <template v-else>
              <p>{{ bi(labels.previewOnly) }}</p>
              <button
                v-if="!departure"
                type="button"
                class="walk-primary"
                data-walk-here
                :disabled="pending || (!!position.menu && (loading || loadingFailed))"
                @click="followHere"
              >
                {{ followLabel }}
              </button>
            </template>
            <button v-if="inlineResume" type="button" data-walk-resume @click="resume">
              <Glyph name="back" :size="16" />{{ returnLabel }}
            </button>
          </div>
          <template v-else>
            <button
              v-if="direction?.downstairs && !finished && index < direction.downstairs.index"
              type="button"
              class="small-link walk-downstairs"
              data-start-downstairs
              :disabled="pending"
              @click="startDownstairs"
            >
              {{
                bi(direction.downstairs.armed ? directionLabels.armedStart : directionLabels.unarmedStart)
              }}
              <Glyph name="right" :size="15" />
            </button>
            <WalkFinish
              v-if="progress.finished"
              :context="context"
              :compact="!!compact"
              @follow="followRelated"
            />
            <div v-if="canUndoWalk(context)" class="walk-task-actions">
              <button type="button" :disabled="pending" class="walk-undo" data-walk-undo @click="undo">
                <Glyph name="undo" :size="16" />{{ bi(labels.undoAction) }}
              </button>
            </div>
          </template>
          <p v-if="stale" class="walk-instruction" role="status">{{ bi(labels.tryAgain) }}</p>
        </WalkStep>
      </div>
      <WalkRouteDetails
        v-if="(routeDetails || compact) && !departure"
        :key="active.id"
        :context="context"
        :step="active"
        :index="index"
        :actions="actions"
        :highlight="highlightedAction"
        :note="comparing ? position.comparison : note"
        :preview="previewing"
        :checkpoint="checkPoint"
        :delivery="finished ? direction?.delivery : undefined"
        :compact="compact"
      />
    </div>
    <div v-if="total > 1 || canStopFollowing || showTally" class="walk-controls">
      <button
        v-if="total > 1"
        type="button"
        class="walk-toggle"
        :aria-expanded="showList"
        :aria-label="bi(showList ? labels.hideIndex : labels.showIndex)"
        @click="toggleList"
      >
        {{ bi(labels.index) }}<Glyph :name="showList ? 'up' : 'down'" :size="16" />
      </button>
      <div v-if="showTally" class="walk-tally" role="status" :aria-label="bi(labels.progress)">
        <small>{{
          bi(labels.completedCount).replace('{count}', String(visible.progress.complete.length))
        }}</small>
      </div>
      <button
        v-if="canStopFollowing"
        type="button"
        class="small-link"
        :disabled="pending"
        @click="stopFollowing"
      >
        {{ bi(labels.endFollow) }}
      </button>
    </div>
    <WalkIndex
      v-if="total > 1 && showList"
      :steps="visible.steps"
      :progress="visible.progress"
      :index="displayIndex"
      :chapter="context.key"
      :target="targetName"
      :following="followingRoute"
      @review="review($event + visible.offset, true)"
    />
    <div class="walk-foot">
      <details class="walk-save">
        <summary><Glyph name="bookmark" :size="16" />{{ bi(labels.saveNotes) }}</summary>
        <p>{{ bi(save) }}</p>
      </details>
      <details v-if="!compact && !position.pickOrigin" class="walk-share">
        <summary><Glyph name="link" :size="16" />{{ bi(labels.share) }}</summary>
        <div class="walk-share-options">
          <ShareButton
            :key="active.id"
            :step-id="departure ? TURN_AWAY : active.id"
            :location="shareLocation"
          />
          <ShareButton route-only />
        </div>
      </details>
      <RouteChoices
        v-if="routeDetails && !compact && reading.mode === 'full' && !position.pickOrigin && !direction"
        :guide-menus="guideMenus"
      />
      <slot name="notes" />
    </div>
  </section>
</template>
