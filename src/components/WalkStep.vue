<script setup lang="ts">
import { computed, onUnmounted, ref, shallowRef, watch } from 'vue'
import type { ComputedRef, Ref, ShallowRef } from 'vue'
import { achievements, atTier, chapters, visibleAward } from '../domain/catalog.ts'
import type { Pair, Step } from '../domain/catalog.ts'
import { menuForWalkStep, walkContinueLabel, walkMenuStart } from '../domain/walk-actions.ts'
import type { WalkAction, WalkMenuStart } from '../domain/walk-actions.ts'
import type { Alternative } from '../domain/choices.ts'
import { actionFor } from '../domain/map-actions.ts'
import type { MapAction } from '../domain/map-actions.ts'
import MapActionDetail from './MapActionDetail.vue'
import WalkOutcomes from './WalkOutcomes.vue'
import type { MenuGroup, MenuItem, MenuPlan } from '../domain/walk-menu.ts'
import { replayText } from '../i18n/album.ts'
import { readText } from '../i18n/reading.ts'
import type { WalkContext, WalkSource } from '../domain/walk-progress.ts'
import { walkLabels as labels } from '../i18n/walk.ts'
import { bi, chapterTitle, goalLabel, prefs, preview as previewTarget, t } from '../state.ts'
import { reading } from '../reading.ts'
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
  displayIndex: number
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
  compact: boolean
  resumeMenu: boolean
  sharedMenu?: string
  atBladeTable: boolean
  savePoint?: Pair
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
  (event: 'review-voice'): void
  (event: 'check-delivery'): void
} = defineEmits<{
  confirm: [action: WalkAction]
  compare: [action: WalkAction]
  divert: [choice: WalkDiversion]
  retry: []
  highlight: [action: WalkAction | undefined]
  'start-menu': [anchor: WalkMenuStart]
  'review-voice': []
  'check-delivery': []
}>()
const action: ComputedRef<MapAction | undefined> = computed((): MapAction | undefined =>
  props.step.action && props.context.track
    ? actionFor(props.context.track.id, props.context.origin, props.step.action)
    : undefined,
)
const currentScene: ComputedRef<string> = computed((): string => props.step.scene ?? props.source.key)
const destination: ComputedRef<string> = computed((): string => {
  const { key, track }: WalkContext = props.context
  if (track) return goalLabel(track)
  return currentScene.value !== key ? chapterTitle(key) : ''
})
const menu: ComputedRef<MenuPlan | undefined> = computed((): MenuPlan | undefined =>
  props.turn ? menuForWalkStep(props.turn.route, props.index) : undefined,
)
const revealResults: Ref<boolean> = ref(false)
const showResults: ComputedRef<boolean> = computed(
  (): boolean => reading.mode === 'full' || revealResults.value,
)
const actions: ComputedRef<WalkAction[]> = computed((): WalkAction[] =>
  (props.preview && !props.comparing) || props.finished || props.loading ? [] : (props.turn?.actions ?? []),
)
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
const gameNight: ComputedRef<boolean> = computed(
  (): boolean =>
    !!props.context.track &&
    conditionalMenus.gameNight.goals.includes(props.context.track.id) &&
    props.step.id?.startsWith('goal-') === true,
)
const stepTitle: ComputedRef<string> = computed((): string =>
  bi(
    props.atBladeTable
      ? labels.bladeQuestion
      : gameNight.value
        ? labels.gameNightStep
        : (props.step.title ?? labels.goalCheck),
  ),
)
const targetHeading: ComputedRef<string> = computed((): string =>
  props.context.track && props.following && !props.compact ? destination.value : '',
)
function openTarget(): void {
  if (props.context.track) previewTarget(props.context.track)
}
const stepCount: ComputedRef<string> = computed((): string =>
  props.total === 1 && props.context.track && props.following
    ? `${props.displayIndex + 1} / ${props.total}`
    : bi(labels.stepCount)
        .replace('{step}', String(props.displayIndex + 1))
        .replace('{total}', String(props.total)),
)
const knownVoice: ComputedRef<WalkAction['before']['voice']> = computed(
  (): WalkAction['before']['voice'] =>
    actions.value[0]?.before.voice ??
    props.turn?.expected?.history.at(-1)?.after.voice ??
    props.turn?.expected?.start.anchor?.conditions.voice,
)
interface HospitalityStart {
  label: 'joinedMeal' | 'declinedMeal' | 'pendingMeal' | 'alreadyPlaying'
  anchor: WalkMenuStart
}
const hospitalityStarts: ComputedRef<HospitalityStart[]> = computed((): HospitalityStart[] => {
  const note: WalkTurn['expected'] = props.turn?.expected
  if (
    !gameNight.value ||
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
      if (item.hospitalityBefore === 'ate' || item.hospitalityBefore === 'refused') {
        possible.push({
          label: item.hospitalityBefore === 'ate' ? 'joinedMeal' : 'declinedMeal',
          anchor: walkMenuStart(group, item),
        })
      }
      if (item.id === 'event:ACH_HAPPY_GAMES') {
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
  return possible
})
const alternativesOpen: Ref<boolean> = ref(false)
const alternate: Ref<string> = ref('')
const diversions: ShallowRef<Map<string, WalkDiversion>> = shallowRef(new Map())
const loadingAlternatives: Ref<boolean> = ref(false)
const failedAlternatives: Ref<boolean> = ref(false)
function toggleAlternatives(event: Event): void {
  alternativesOpen.value = (event.currentTarget as HTMLDetailsElement).open
}
async function loadAlternatives(): Promise<void> {
  alternate.value = ''
  failedAlternatives.value = false
  diversions.value = new Map()
  const turn: WalkTurn | null = props.turn
  if (!alternativesOpen.value || props.preview || !turn || !props.context.track) return
  loadingAlternatives.value = true
  try {
    const choices: Map<string, WalkDiversion> = await walkDiversions(
      turn,
      menu.value?.others.filter(resultAllowed) ?? [],
    )
    if (turn === props.turn && alternativesOpen.value) diversions.value = choices
  } catch {
    if (turn === props.turn) failedAlternatives.value = true
  } finally {
    if (turn === props.turn) loadingAlternatives.value = false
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
const blade: ComputedRef<string> = computed((): string => {
  const state: WalkAction['before']['blade'] = actions.value[0]?.before.blade
  return state ? bi(labels[state]) : ''
})
const hospitality: ComputedRef<string> = computed((): string => {
  const state: WalkAction['before']['hospitality'] = actions.value[0]?.before.hospitality
  return state ? bi(labels[state]) : ''
})
const voice: ComputedRef<string> = computed((): string => {
  const state: WalkAction['before']['voice'] = props.preview ? undefined : knownVoice.value
  return state ? bi(labels[state]) : ''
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
      menu.value?.others.some(resultAllowed),
  ),
)
watch([(): Step => props.step, (): WalkTurn | null => props.turn, (): string => reading.mode], (): void => {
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
    <header class="walk-current-heading">
      <div>
        <small v-if="total > 1 || !targetHeading || currentScene !== context.key" class="walk-scene">
          <span><Glyph name="diamond" :size="13" />{{ chapterTitle(currentScene) }}</span>
          <span v-if="destination && !targetHeading && !(compact && context.track)">
            <Glyph name="right" :size="14" />{{ destination }}
          </span>
        </small>
        <h3 tabindex="-1">
          <button
            v-if="targetHeading"
            class="walk-goal-title"
            type="button"
            data-walk-target
            @click="openTarget"
          >
            {{ targetHeading }}
          </button>
          <template v-else>{{ stepTitle }}</template>
        </h3>
        <p
          v-if="targetHeading && (atBladeTable || gameNight || step.title) && stepTitle !== targetHeading"
          class="walk-step-title"
        >
          {{ stepTitle }}
        </p>
      </div>
      <div class="walk-counter">
        <small v-if="preview || following">{{
          bi(comparing ? labels.readTogether : preview ? labels.browsing : labels.follow)
        }}</small>
        <span>{{ stepCount }}</span>
      </div>
    </header>
    <slot v-if="preview" />
    <div v-if="blade || hospitality || voice" class="walk-choice-heading">
      <span v-if="blade">{{ blade }}</span>
      <span v-if="hospitality">{{ hospitality }}</span>
      <span v-if="voice">{{ voice }}</span>
    </div>
    <p
      v-if="turn?.blocked && (!preview || comparing) && !finished"
      class="walk-instruction"
      role="status"
      data-walk-blocked
    >
      {{ bi(labels.changedPath) }}
    </p>
    <p
      v-else-if="
        !finished && ((!comparing && (preview || !actions.length)) || actions[0]?.option === 'continue')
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
    <p v-if="savePoint" class="walk-save-now">
      <Glyph name="bookmark" :size="16" /><span
        ><b>{{ t('savePoint') }}</b
        >{{ bi(savePoint) }}</span
      >
    </p>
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

    <div v-if="gameNight && !preview && knownVoice === 'skeptic'" class="walk-task-actions">
      <p role="status">{{ bi(labels.gameNightNeedsVoice) }}</p>
      <button type="button" @click="emit('review-voice')">{{ bi(labels.reviewDamsel) }}</button>
    </div>
    <div v-else-if="hospitalityStarts.length" class="walk-task-actions walk-hospitality">
      <p>{{ bi(labels.hospitalityQuestion) }}</p>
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
    <template v-else-if="actions.length">
      <div v-if="!reviewResult" class="walk-choice-heading">
        <b>{{
          bi(
            actions[0]?.item.voiceUnknown
              ? labels.confirmGameVoice
              : actions[0]?.option === 'continue'
                ? labels.nextAction
                : labels.inGame,
          )
        }}</b>
      </div>
      <ul class="walk-action-cards" :aria-busy="pending">
        <li v-for="choice in actions" :key="choice.menu + ':' + choice.option">
          <WalkOutcomes
            v-if="choice.outcomes"
            :choice="choice"
            :pending="pending"
            :comparing="comparing"
            @select="comparing ? emit('compare', $event) : emit('confirm', $event)"
          />
          <button
            v-else
            type="button"
            class="walk-action-card"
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
    </template>

    <p v-if="menuPrompt" class="walk-menu-prompt">{{ bi(labels.menuPrompt) }}</p>
    <section
      v-for="(group, groupIndex) in references"
      :key="groupIndex"
      class="walk-menu-group"
      :data-relation="group.kind"
    >
      <h4>
        <b>{{ bi(group.title ?? labels[group.kind]) }}</b>
      </h4>
      <ol class="walk-choice-list">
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
              class="walk-start-menu"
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
      v-if="menu?.others.length && !finished && !loading && !comparing"
      :key="step.id + '-' + reading.mode"
      class="walk-alternatives"
      @toggle="toggleAlternatives"
    >
      <summary>{{ bi(labels.alternatives) }} · {{ menu.others.length }}</summary>
      <p v-if="loadingAlternatives" role="status">{{ t('reading') }}</p>
      <p v-else-if="failedAlternatives" role="alert">
        {{ bi(readText.choicesError) }}
        <button type="button" @click="loadAlternatives">{{ bi(readText.retry) }}</button>
      </p>
      <ul>
        <li v-for="item in menu.others" :key="item.option">
          <button
            v-if="diversions.has(item.option) && resultAllowed(item)"
            type="button"
            class="walk-divert"
            :data-other-choice="item.option"
            :disabled="pending"
            :aria-expanded="alternate === item.option"
            @click="alternate = alternate === item.option ? '' : item.option"
          >
            <strong>{{ bi(item.label) }}</strong
            ><Glyph :name="alternate === item.option ? 'down' : 'right'" :size="16" />
          </button>
          <strong v-else>{{ bi(item.label) }}</strong>
          <p v-if="showResults" class="walk-outcome">
            {{ bi(resultAllowed(item) ? item.result : labels.protectedResult) }}
          </p>
          <div
            v-if="alternate === item.option && diversions.has(item.option) && resultAllowed(item)"
            class="walk-task-actions walk-change-path"
          >
            <p role="status">
              {{ bi(labels.pauseGoal).replace('{goal}', destination) }}
            </p>
            <p class="walk-diversion-save">
              <Glyph name="bookmark" :size="16" />{{ bi(savePoint ?? labels.saveAtChoice) }}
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
    <details
      v-if="menu?.help && !finished && !comparing"
      :key="'help-' + step.id"
      class="walk-alternatives walk-help"
    >
      <summary>{{ bi(labels.help) }}</summary>
      <p>{{ bi(menu.help) }}</p>
    </details>
    <slot v-if="!preview" />
  </article>
</template>
