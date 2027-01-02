<script setup lang="ts">
import { computed, onUnmounted, ref, shallowRef, watch } from 'vue'
import type { ComputedRef, Ref, ShallowRef } from 'vue'
import { achievements, atTier, chapters, visibleAward } from '../domain/catalog.ts'
import type { Pair, Step } from '../domain/catalog.ts'
import { walkContinueLabel, walkMenuStart } from '../domain/walk-actions.ts'
import type { WalkAction, WalkMenuStart } from '../domain/walk-actions.ts'
import type { Alternative } from '../domain/choices.ts'
import { actionFor } from '../domain/map-actions.ts'
import type { MapAction } from '../domain/map-actions.ts'
import MapActionDetail from './MapActionDetail.vue'
import type { WalkGuidance } from '../domain/walk-guidance.ts'
import prompts from '../data/walk-prompts.json' with { type: 'json' }
import type { MenuGroup, MenuItem, MenuPlan } from '../domain/walk-menu.ts'
import { replayText } from '../i18n/album.ts'
import { readText } from '../i18n/reading.ts'
import type { WalkContext, WalkSource } from '../domain/walk-progress.ts'
import { walkLabels as labels } from '../i18n/walk.ts'
import { bi, goalLabel, prefs, t } from '../state.ts'
import { reading } from '../reading.ts'
import { modeTier } from '../domain/reading.ts'
import { chapterOneBlade, chapterOneBasement } from '../domain/menu-opening.ts'
import { walkDiversions } from '../walk.ts'
import type { WalkDiversion, WalkTurn } from '../walk.ts'
import conditionalMenus from '../data/conditional-menus.json' with { type: 'json' }
import AchievementIcon from './AchievementIcon.vue'
import CheckMark from './CheckMark.vue'
import Glyph from './Glyph.vue'

interface Props {
  step: Step
  index: number
  gameNight: boolean
  comparing: boolean
  total: number
  context: WalkContext
  source: WalkSource
  turn: WalkTurn | null
  loading: boolean
  failed: boolean
  pending: boolean
  finished: boolean
  preview: boolean
  following: boolean
  resumeMenu: boolean
  sharedMenu?: string
  atBladeTable: boolean
}
const props: Readonly<Props> = defineProps<Props>()
const article: Ref<HTMLElement | null> = ref(null)
const emit: {
  (event: 'confirm', action: WalkAction): void
  (event: 'compare', action: WalkAction): void
  (event: 'divert', choice: WalkDiversion): void
  (event: 'retry'): void
  (event: 'highlight', action: WalkAction | undefined): void
  (event: 'start-menu', anchor: WalkMenuStart): void
  (event: 'review-fork', index: number): void
  (event: 'check-delivery'): void
} = defineEmits<{
  confirm: [action: WalkAction]
  compare: [action: WalkAction]
  divert: [choice: WalkDiversion]
  retry: []
  highlight: [action: WalkAction | undefined]
  'start-menu': [anchor: WalkMenuStart]
  'review-fork': [index: number]
  'check-delivery': []
}>()
const action: ComputedRef<MapAction | undefined> = computed((): MapAction | undefined =>
  props.step.action && props.context.track
    ? actionFor(props.context.track.id, props.context.origin, props.step.action)
    : undefined,
)
const guidance: ComputedRef<WalkGuidance | undefined> = computed((): WalkGuidance | undefined =>
  props.loading || props.finished || (props.preview && !props.comparing) ? undefined : props.turn?.guidance,
)
const menu: ComputedRef<MenuPlan | undefined> = computed(
  (): MenuPlan | undefined => props.turn?.guidance.plan,
)
const alternatives: ComputedRef<Alternative[]> = computed((): Alternative[] =>
  props.preview && !props.comparing
    ? (menu.value?.others ?? [])
    : guidance.value?.recovery
      ? []
      : (guidance.value?.others ?? []),
)
const menuKey: ComputedRef<string> = computed((): string =>
  [
    props.step.id,
    reading.mode,
    prefs.level,
    props.turn?.expected?.revision,
    props.turn?.expected?.history.length,
    props.turn?.actions.map((choice: WalkAction): string => choice.option).join('/'),
  ].join(':'),
)
const revealResults: Ref<boolean> = ref(false)
const showResults: ComputedRef<boolean> = computed(
  (): boolean => reading.mode === 'full' || revealResults.value,
)
const actions: ComputedRef<WalkAction[]> = computed((): WalkAction[] => {
  if (!guidance.value || guidance.value.recovery) return []
  const options: WalkAction[] = props.turn?.actions ?? []
  return hospitalityStarts.value.length
    ? options.filter((choice: WalkAction): boolean => !!choice.before.hospitality)
    : options
})
const reviewResult: ComputedRef<boolean> = computed((): boolean => {
  const choice: WalkAction | undefined = actions.value[0]
  return (
    props.following &&
    !props.preview &&
    (props.context.track?.kind === 'achievement' || props.context.track?.kind === 'memory') &&
    props.total === 1 &&
    actions.value.length === 1 &&
    !!choice?.completesStep &&
    choice.item.label === walkContinueLabel
  )
})
const choicePrompt: ComputedRef<string> = computed((): string => {
  const choice: WalkAction | undefined = actions.value[0]
  if (reviewResult.value) return ''
  if (choice?.item.voiceUnknown) return bi(labels.confirmGameVoice)
  return choice?.option === 'continue' ? bi(labels.nextAction) : ''
})
interface HospitalityStart {
  label: 'earlierMenu' | 'pendingMeal' | 'alreadyPlaying'
  anchor: WalkMenuStart
}
const hospitalityStarts: ComputedRef<HospitalityStart[]> = computed((): HospitalityStart[] => {
  const note: WalkTurn['expected'] = props.turn?.expected
  if (
    !props.gameNight ||
    !!guidance.value?.recovery ||
    props.preview ||
    props.loading ||
    props.finished ||
    note?.start.kind !== 'manual' ||
    !!note.start.anchor ||
    note.history.length > 0
  )
    return []
  const possible: HospitalityStart[] = []
  for (const group of menu.value?.groups ?? []) {
    for (const item of group.options) {
      if (group === menu.value?.groups[0] && item === group.options[0])
        possible.push({ label: 'earlierMenu', anchor: walkMenuStart(group, item) })
      if (item.id === prompts.game.playing) {
        possible.push({
          label: 'alreadyPlaying',
          anchor: walkMenuStart(group, item),
        })
      }
    }
  }
  const meal: MenuGroup | undefined = menu.value?.groups.find((group: MenuGroup): boolean =>
    group.options.some((item: MenuItem): boolean => item.menu === conditionalMenus.gameNight.hospitality),
  )
  if (meal?.options[0])
    possible.push({ label: 'pendingMeal', anchor: walkMenuStart(meal, meal.options[0]) })
  return props.turn?.actions.some((choice: WalkAction): boolean => !!choice.before.hospitality)
    ? possible
    : []
})
const alternativesOpen: Ref<boolean> = ref(false)
const alternate: Ref<string> = ref('')
const diversions: ShallowRef<Map<string, WalkDiversion>> = shallowRef(new Map())
const loadingAlternatives: Ref<boolean> = ref(false)
const failedAlternatives: Ref<boolean> = ref(false)
function toggleAlternatives(event: Event): void {
  const panel: HTMLDetailsElement = event.currentTarget as HTMLDetailsElement
  if (panel.isConnected) alternativesOpen.value = panel.open
}
let choiceRequest: number = 0
async function loadAlternatives(): Promise<void> {
  const request: number = ++choiceRequest
  loadingAlternatives.value = false
  alternate.value = ''
  failedAlternatives.value = false
  diversions.value = new Map()
  const turn: WalkTurn | null = props.turn
  if (!alternativesOpen.value || props.preview || !turn || !props.context.track) return
  loadingAlternatives.value = true
  try {
    const choices: Map<string, WalkDiversion> = await walkDiversions(
      turn,
      alternatives.value.filter(resultAllowed),
    )
    if (request === choiceRequest && turn === props.turn && alternativesOpen.value)
      diversions.value = choices
  } catch {
    if (request === choiceRequest && turn === props.turn) failedAlternatives.value = true
  } finally {
    if (request === choiceRequest && turn === props.turn) loadingAlternatives.value = false
  }
}
function changePath(): void {
  const choice: WalkDiversion | undefined = diversions.value.get(alternate.value)
  if (choice && !props.preview && !props.pending) emit('divert', choice)
}
watch(
  [
    alternativesOpen,
    (): WalkTurn | null => props.turn,
    (): number => prefs.level,
    (): boolean => props.preview,
  ],
  loadAlternatives,
)
const highlighted: ShallowRef<WalkAction | undefined> = shallowRef()
const pointed: ShallowRef<WalkAction | undefined> = shallowRef()
const focused: ShallowRef<WalkAction | undefined> = shallowRef()
let previewWindow: Window | null = null
function highlight(action?: WalkAction): void {
  highlighted.value = action
  emit('highlight', action)
  const windowForAction: Window | null = action ? (article.value?.ownerDocument.defaultView ?? null) : null
  if (windowForAction === previewWindow) return
  previewWindow?.removeEventListener('keydown', clearPreview, true)
  previewWindow = windowForAction
  previewWindow?.addEventListener('keydown', clearPreview, true)
}
function hoverChoice(event: PointerEvent, action?: WalkAction): void {
  if (event.pointerType === 'touch') return
  pointed.value = action
  highlight(pointed.value ?? focused.value)
}
function focusChoice(event: FocusEvent, action?: WalkAction): void {
  focused.value = (event.currentTarget as HTMLElement).matches(':focus-visible') ? action : undefined
  highlight(focused.value ?? pointed.value)
}
function clearPreview(event: KeyboardEvent): void {
  if (event.key !== 'Escape' || !highlighted.value) return
  event.preventDefault()
  event.stopPropagation()
  pointed.value = undefined
  focused.value = undefined
  highlight()
}
onUnmounted((): void => {
  previewWindow?.removeEventListener('keydown', clearPreview, true)
})
function resultAllowed({ key = props.source.key, tier }: Alternative): boolean {
  return (tier === undefined || tier <= prefs.level) && chapters.has(key) && atTier(key, prefs.level)
}
function itemResult(item: MenuItem): string {
  return item.outcome && resultAllowed(item.outcome) ? bi(item.outcome.result) : ''
}
function actionResult(choice: WalkAction): string {
  if (choice.option === chapterOneBlade) return bi(labels.bladeTableResult)
  if (choice.option === chapterOneBasement)
    return bi(choice.before.blade === 'armed' ? labels.armedDescentResult : labels.emptyDescentResult)
  return itemResult(choice.item)
}
const references: ComputedRef<MenuGroup[]> = computed((): MenuGroup[] =>
  props.comparing || props.loading
    ? []
    : (menu.value?.groups ?? []).filter(
        (group: MenuGroup): boolean => props.preview || group.kind === 'reference',
      ),
)
const firstSharedItem: ComputedRef<MenuItem | undefined> = computed((): MenuItem | undefined => {
  if (!props.sharedMenu) return
  for (const group of references.value) {
    const match: MenuItem | undefined = group.options.find(
      (item: MenuItem): boolean => walkMenuStart(group, item).menu === props.sharedMenu,
    )
    if (match) return match
  }
})
function canResumeMenu(group: MenuGroup, item: MenuItem): boolean {
  return (
    props.resumeMenu &&
    group.kind !== 'reference' &&
    !item.id.startsWith('event:') &&
    !item.voiceUnknown &&
    item.hospitalityBefore !== 'decided'
  )
}
const menuPrompt: ComputedRef<boolean> = computed((): boolean =>
  references.value.some((group: MenuGroup): boolean =>
    group.options.some((item: MenuItem): boolean => canResumeMenu(group, item)),
  ),
)
const example: ComputedRef<readonly Pair[] | undefined> = computed((): readonly Pair[] | undefined =>
  reading.mode === 'full' &&
  prefs.level === modeTier('full') &&
  !props.comparing &&
  !guidance.value?.recovery &&
  !props.turn?.needsDelivery
    ? guidance.value?.intermediate
    : undefined,
)
const help: ComputedRef<string> = computed((): string => {
  if (
    props.loading ||
    props.finished ||
    props.comparing ||
    guidance.value?.recovery ||
    props.turn?.needsDelivery
  )
    return ''
  if (guidance.value?.prerequisite)
    return bi(labels.precedingChoice).replace('{option}', bi(guidance.value.prerequisite.label))
  if (props.turn?.blocked && !props.preview) return bi(labels.recoverChoice)
  if (example.value) return bi(labels.intermediateChoices)
  return menu.value?.help && reading.mode !== 'first' ? bi(menu.value.help) : ''
})
const checkpoint: ComputedRef<string | undefined> = computed((): string | undefined => {
  if (props.preview) return
  const id: string | undefined = actions.value[0]?.item.checkpoint
  const award: ReturnType<typeof achievements.get> = id ? achievements.get(id) : undefined
  return award && visibleAward(award, prefs.level) ? id : undefined
})
const hasResults: ComputedRef<boolean> = computed((): boolean =>
  Boolean(
    actions.value.some((choice: WalkAction): boolean => !!itemResult(choice.item)) ||
      references.value.some((group: MenuGroup): boolean =>
        group.options.some((item: MenuItem): boolean => !!itemResult(item)),
      ) ||
      alternatives.value.some(resultAllowed),
  ),
)
watch([menuKey, (): WalkTurn | null => props.turn], (): void => {
  revealResults.value = false
  loadingAlternatives.value = false
  alternativesOpen.value = false
  alternate.value = ''
  pointed.value = undefined
  focused.value = undefined
  highlight()
})
</script>

<template>
  <article ref="article" class="walk-current" :data-step="step.id" :data-preview="preview">
    <slot name="advice" />
    <slot v-if="preview" />
    <div v-if="guidance?.recovery" class="walk-task-actions" data-walk-recovery>
      <p role="status">{{ bi(labels[guidance.recovery.message]) }}</p>
      <button type="button" @click="emit('review-fork', guidance.recovery.index)">
        {{ bi(guidance.recovery.message === 'needBlade' ? labels.reviewWoods : labels.reviewDamsel) }}
      </button>
    </div>
    <div v-else-if="turn?.blocked && guidance" class="walk-instruction" data-walk-blocked>
      <p v-if="!guidance.blocked.length">{{ bi(step.text) }}</p>
      <p v-for="item in guidance.blocked" :key="item.id">{{ bi(item.label) }}</p>
      <button v-if="!comparing" type="button" class="walk-secondary" @click="emit('review-fork', index)">
        {{ bi(labels.reviewStep) }}
      </button>
    </div>
    <p
      v-else-if="
        !finished &&
        (context.direction
          ? step.text !== step.title && reading.mode === 'full'
          : (!comparing && (preview || !actions.length)) || actions[0]?.option === 'continue')
      "
      class="walk-instruction"
    >
      {{ bi(step.text) }}
    </p>
    <MapActionDetail
      v-if="action && (action.mode === 'replay' || action.fromEntry)"
      :action="action"
      :chapter="context.key"
      :origin="context.origin"
      menu-only
    />
    <div v-if="turn?.needsDelivery && !loading && !preview && !finished" class="walk-task-actions">
      <button type="button" class="walk-secondary" data-await-delivery @click="emit('check-delivery')">
        {{ bi(replayText.checkDelivery) }}
      </button>
    </div>
    <div v-if="failed" class="walk-choice-heading" role="alert">
      <small>{{ bi(readText.choicesError) }}</small>
      <button type="button" data-reload-choices @click="emit('retry')">{{ bi(readText.retry) }}</button>
    </div>
    <div v-else-if="loading" class="walk-loading" role="status">{{ t('reading') }}</div>

    <div v-if="checkpoint" class="walk-checkpoint">
      <b>{{ bi(labels.checkNow) }}</b>
      <AchievementIcon :id="checkpoint" size="small" />
      <CheckMark
        kind="badges"
        :id="checkpoint"
        :label="goalLabel({ kind: 'achievement', id: checkpoint })"
      />
      <span>{{ goalLabel({ kind: 'achievement', id: checkpoint }) }}</span>
    </div>

    <template v-if="actions.length">
      <div v-if="choicePrompt" class="walk-choice-heading">
        <b>{{ choicePrompt }}</b>
      </div>
      <ul
        class="walk-action-cards game-options"
        :aria-label="!choicePrompt && !reviewResult ? bi(labels.single) : undefined"
        :aria-busy="pending"
      >
        <li v-for="choice in actions" :key="choice.menu + ':' + choice.option">
          <button
            type="button"
            class="game-choice walk-action-card"
            :data-walk-option="comparing ? undefined : choice.option"
            :data-entry-option="comparing ? choice.option : undefined"
            :data-walk-menu="choice.menu"
            :data-walk-finish="choice.completesStep ? '' : undefined"
            :data-highlighted="highlighted === choice"
            :disabled="pending"
            @pointerenter="hoverChoice($event, choice)"
            @pointerleave="hoverChoice($event)"
            @focus="focusChoice($event, choice)"
            @blur="focusChoice($event)"
            @click="comparing ? emit('compare', choice) : emit('confirm', choice)"
          >
            <span v-if="choice.item.when" class="walk-condition">{{ bi(choice.item.when) }}</span>
            <span class="walk-option-text">{{
              bi(
                reviewResult
                  ? labels.reviewResult
                  : comparing && choice.option === 'continue'
                    ? labels.readNext
                    : choice.item.label,
              )
            }}</span>
            <small v-if="(showResults || atBladeTable) && actionResult(choice)" class="walk-outcome">{{
              actionResult(choice)
            }}</small>
            <Glyph name="right" :size="16" />
          </button>
        </li>
      </ul>
      <div v-if="hospitalityStarts.length" class="walk-task-actions walk-hospitality">
        <button
          v-for="item in hospitalityStarts"
          :key="item.label"
          type="button"
          :disabled="pending"
          :data-hospitality-start="item.label"
          @click="emit('start-menu', item.anchor)"
        >
          {{ bi(labels[item.label]) }}
        </button>
      </div>
    </template>

    <p v-if="menuPrompt" class="walk-menu-prompt">{{ bi(labels.menuPrompt) }}</p>
    <section
      v-for="(group, groupIndex) in references"
      :key="groupIndex"
      class="walk-menu-group"
      :data-relation="group.kind"
    >
      <h4 v-if="group.title || group.kind !== 'single'">
        <b>{{ bi(group.title ?? labels[group.kind]) }}</b>
      </h4>
      <ol
        class="walk-choice-list"
        :aria-label="!group.title && group.kind === 'single' ? bi(labels.single) : undefined"
      >
        <li
          v-for="(item, position) in group.options"
          :key="position"
          :data-shared-menu="
            sharedMenu && walkMenuStart(group, item).menu === sharedMenu ? sharedMenu : undefined
          "
        >
          <div class="walk-option-main">
            <span v-if="item === firstSharedItem" class="walk-shared-menu">{{
              bi(labels.sharedMenu)
            }}</span>
            <button
              v-if="canResumeMenu(group, item)"
              type="button"
              class="game-choice walk-start-menu"
              :data-start-menu="item.id"
              :aria-label="bi(labels.startMenu) + ' · ' + bi(item.label)"
              :disabled="pending || loading"
              @click="emit('start-menu', walkMenuStart(group, item))"
            >
              <span>
                <span v-if="item.when" class="walk-condition">{{ bi(item.when) }}</span>
                <span class="walk-option-text">{{ bi(item.label) }}</span>
              </span>
              <Glyph name="right" :size="16" />
            </button>
            <template v-else>
              <span v-if="item.when" class="walk-condition">{{ bi(item.when) }}</span>
              <span class="walk-option-text">{{ bi(item.label) }}</span>
            </template>
            <p v-if="showResults && itemResult(item)" class="walk-outcome">{{ itemResult(item) }}</p>
          </div>
        </li>
      </ol>
    </section>
    <details
      v-if="alternatives.length && !finished && !loading && !comparing"
      :key="menuKey"
      class="walk-alternatives"
      @toggle="toggleAlternatives"
    >
      <summary>{{ bi(labels.alternatives) }} ({{ alternatives.length }})</summary>
      <p v-if="loadingAlternatives" role="status">{{ t('reading') }}</p>
      <p v-else-if="failedAlternatives" role="alert">
        {{ bi(readText.choicesError) }}
        <button type="button" @click="loadAlternatives">{{ bi(readText.retry) }}</button>
      </p>
      <ul>
        <li v-for="item in alternatives" :key="item.option">
          <button
            v-if="
              (diversions.has(item.option) || guidance?.warning?.option === item.option) &&
              resultAllowed(item)
            "
            type="button"
            class="game-choice walk-divert"
            :data-other-choice="item.option"
            :disabled="pending"
            :aria-expanded="alternate === item.option"
            @click="alternate = alternate === item.option ? '' : item.option"
          >
            <strong>{{ bi(item.label) }}</strong
            ><Glyph :name="alternate === item.option ? 'down' : 'right'" :size="16" />
          </button>
          <strong v-else>{{ bi(item.label) }}</strong>
          <p
            v-if="
              alternate === item.option && guidance?.warning?.option === item.option && resultAllowed(item)
            "
            role="status"
          >
            {{ bi(labels[guidance.warning.message]) }}
          </p>
          <p v-if="showResults" class="walk-outcome">
            {{ bi(resultAllowed(item) ? item.result : labels.protectedResult) }}
          </p>
          <div
            v-if="
              context.track &&
              alternate === item.option &&
              diversions.has(item.option) &&
              resultAllowed(item)
            "
            class="walk-task-actions walk-change-path"
          >
            <p :role="guidance?.warning?.option === item.option ? undefined : 'status'">
              {{ bi(labels.pauseGoal).replace('{goal}', goalLabel(context.track)) }}
            </p>
            <p class="walk-diversion-save">
              <Glyph name="bookmark" :size="16" />{{ bi(labels.saveAtChoice) }}
            </p>
            <button type="button" class="walk-primary" :disabled="pending" @click="alternate = ''">
              {{ bi(labels.keepGoal) }}
            </button>
            <button type="button" class="walk-secondary" :disabled="pending" @click="changePath">
              {{ bi(labels.changePath) }}
            </button>
          </div>
        </li>
      </ul>
    </details>
    <button
      v-if="reading.mode !== 'full' && hasResults"
      type="button"
      class="walk-reveal-results"
      :aria-pressed="revealResults"
      @click="revealResults = !revealResults"
    >
      <Glyph :name="revealResults ? 'eyeOff' : 'eye'" :size="16" />
      {{ bi(revealResults ? labels.hideResults : labels.revealResults) }}
    </button>
    <details v-if="help" :key="'help-' + menuKey" class="walk-alternatives walk-help">
      <summary>{{ bi(labels.help) }}</summary>
      <p>{{ help }}</p>
      <ol v-if="example">
        <li v-for="(option, ordinal) in example" :key="ordinal">{{ bi(option) }}</li>
      </ol>
    </details>
    <slot v-if="!preview" />
  </article>
</template>
