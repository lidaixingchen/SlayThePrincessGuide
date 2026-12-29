<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import type { ComputedRef, Ref, ShallowRef } from 'vue'
import { asPair, atTier, chapters, START, STRANGER, variant } from '../domain/catalog.ts'
import type { Language, Pair, Step, Tier } from '../domain/catalog.ts'
import { getChoices } from '../sections.ts'
import type { Alternative, ChoiceLookup, ChoiceSet } from '../domain/choices.ts'
import { actionFor } from '../domain/map-actions.ts'
import type { MapAction } from '../domain/map-actions.ts'
import MapActionDetail from './MapActionDetail.vue'
import { walkMenu } from '../domain/walk-menu.ts'
import type { BladeState, MenuGroup, MenuItem, MenuPlan } from '../domain/walk-menu.ts'
import { readText } from '../i18n/reading.ts'
import type { WalkContext, WalkSource } from '../domain/walk-progress.ts'
import { walkLabels as labels } from '../i18n/walk.ts'
import { bi, goalLabel, localName, prefs, t } from '../state.ts'
import { reading } from '../reading.ts'
import type { ReadingMode } from '../domain/reading.ts'
import { choiceLanguage, setChoiceLanguage } from '../walk.ts'
import Glyph from './Glyph.vue'

interface Props {
  step: Step
  index: number
  total: number
  context: WalkContext
  source: WalkSource
  leaving: boolean
  preview: boolean
}
const props: Readonly<Props> = defineProps<Props>()
const action: ComputedRef<MapAction | undefined> = computed((): MapAction | undefined =>
  props.step.action && props.context.track && !props.leaving
    ? actionFor(props.context.track.id, props.context.origin, props.step.action)
    : undefined,
)
const revealResults: Ref<boolean> = ref(false)
type BladeFilter = BladeState | 'both'
const bladeFilters: readonly BladeFilter[] = ['both', 'armed', 'unarmed']
const blade: Ref<BladeFilter> = ref('both')
const language: ComputedRef<Language> = computed((): Language => choiceLanguage.value ?? prefs.lang)
const lang: ComputedRef<string> = computed((): string => (language.value === 'zh' ? 'zh-CN' : 'en'))
const sourceKey: ComputedRef<string> = computed((): string => (props.leaving ? STRANGER : props.source.key))
const currentScene: ComputedRef<string> = computed((): string => {
  const key: string = props.step.scene ?? props.context.key
  return key === START ? t('part1') : localName(key)
})
const destination: ComputedRef<string> = computed((): string => {
  const { key, track }: WalkContext = props.context
  if (track) return goalLabel(track)
  return props.step.scene && props.step.scene !== key ? localName(key) : ''
})
const lookup: ShallowRef<ChoiceLookup | undefined> = shallowRef()
const failed: Ref<boolean> = ref(false)

async function loadOptions(): Promise<void> {
  const key: string = sourceKey.value
  failed.value = false
  lookup.value = undefined
  try {
    const request: ReturnType<typeof getChoices> = getChoices(key)
    const data: ChoiceLookup = typeof request === 'function' ? request : await request
    if (sourceKey.value === key) lookup.value = data
  } catch {
    if (sourceKey.value === key) failed.value = true
  }
}
watch(sourceKey, loadOptions, { immediate: true })
const menu: ComputedRef<MenuPlan | undefined> = computed((): MenuPlan | undefined => {
  const step: Step = props.leaving ? variant(sourceKey.value).steps[0]! : props.step
  const choices: ChoiceSet | undefined = lookup.value?.(
    step,
    sourceKey.value,
    props.leaving ? '' : props.source.origin,
  )
  if (!choices) return
  const plan: MenuPlan = walkMenu(choices, props.context)
  if (props.leaving) {
    const first: MenuGroup = plan.groups[0]!
    return { groups: [{ kind: 'sequence', options: first.options.slice(1) }], others: plan.others }
  }
  return plan
})
function resultAllowed({ key = sourceKey.value, tier }: Alternative): boolean {
  return (tier === undefined || tier <= prefs.level) && chapters.has(key) && atTier(key, prefs.level)
}
const hasBladePaths: ComputedRef<boolean> = computed(
  (): boolean =>
    !!menu.value?.groups.some((group: MenuGroup): boolean => group.blade === 'armed') &&
    menu.value.groups.some((group: MenuGroup): boolean => group.blade === 'unarmed'),
)
const groups: ComputedRef<MenuGroup[]> = computed((): MenuGroup[] => {
  const all: MenuGroup[] = menu.value?.groups ?? []
  return !hasBladePaths.value || blade.value === 'both'
    ? all
    : all.filter((group: MenuGroup): boolean => !group.blade || group.blade === blade.value)
})
const hasResults: ComputedRef<boolean> = computed((): boolean =>
  groups.value.some((group: MenuGroup): boolean =>
    group.options.some((item: MenuItem): boolean => !!item.outcome && resultAllowed(item.outcome)),
  ),
)
const alternativesOpen: Ref<boolean> = ref(false)
function toggleAlternatives(event: Event): void {
  alternativesOpen.value = (event.currentTarget as HTMLDetailsElement).open
}
const showResultControl: ComputedRef<boolean> = computed(
  (): boolean =>
    reading.mode !== 'full' &&
    (hasResults.value || !!(alternativesOpen.value && menu.value?.others.some(resultAllowed))),
)
const showResults: ComputedRef<boolean> = computed(
  (): boolean => reading.mode === 'full' || revealResults.value,
)
function choiceText(pair: Pair): string {
  return asPair(pair, language.value)
}
function groupTitle(group: MenuGroup): string {
  return group.title ? bi(group.title) : ''
}
watch(
  [(): string | undefined => props.step.id, (): boolean => props.leaving, (): WalkContext => props.context],
  (): void => {
    blade.value = 'both'
    alternativesOpen.value = false
  },
)
watch(
  [
    (): Step => props.step,
    (): boolean => props.leaving,
    (): ReadingMode => reading.mode,
    (): Tier => prefs.level,
    blade,
  ],
  (): void => {
    revealResults.value = false
  },
)
</script>

<template>
  <article class="walk-current" :data-step="step.id" :data-preview="preview">
    <header class="walk-current-heading">
      <div>
        <small class="walk-scene">
          <Glyph name="diamond" :size="13" />
          <span
            >{{ currentScene
            }}<template v-if="destination"> · {{ bi(labels.target) }} {{ destination }}</template></span
          >
        </small>
        <h3 tabindex="-1">
          {{ leaving ? bi(labels.leaveTitle) : step.title ? bi(step.title) : bi(labels.goalCheck) }}
        </h3>
      </div>
      <div class="walk-counter">
        <small>{{ bi(preview ? labels.browsing : labels.follow) }}</small>
        <span>{{ index + 1 }} / {{ total }}</span>
      </div>
    </header>
    <p v-if="step.saveBefore && !leaving" class="walk-save-now">
      <Glyph name="bookmark" :size="16" /><span
        ><b>{{ t('savePoint') }}</b
        >{{ bi(step.saveBefore) }}</span
      >
    </p>
    <p class="walk-instruction" :class="{ 'walk-instruction-alone': !menu }">
      {{ leaving ? bi(labels.leaveHint) : bi(step.text) }}
    </p>
    <MapActionDetail
      v-if="action && (action.mode === 'replay' || action.fromEntry)"
      :action="action"
      :chapter="context.key"
      :origin="context.origin"
      menu-only
    />
    <div v-if="failed" class="walk-choice-heading" role="alert">
      <small>{{ bi(readText.choicesError) }}</small>
      <button type="button" class="walk-choice-language" data-reload-choices @click="loadOptions">
        {{ bi(readText.retry) }}
      </button>
    </div>
    <div v-else-if="!lookup" class="walk-loading" role="status">{{ t('reading') }}</div>
    <template v-if="menu">
      <div class="walk-choice-heading">
        <b>{{ bi(menu.groups[0]?.kind === 'reference' ? labels.reference : labels.inGame) }}</b>
        <div class="walk-choice-language" role="group" :aria-label="bi(labels.choiceLang)">
          <small>{{ bi(labels.choiceLang) }}</small>
          <button
            type="button"
            lang="zh-CN"
            :aria-pressed="language === 'zh'"
            :aria-label="bi(labels.choicesInChinese)"
            @click="setChoiceLanguage('zh')"
          >
            中文
          </button>
          <button
            type="button"
            lang="en"
            :aria-pressed="language === 'en'"
            :aria-label="bi(labels.choicesInEnglish)"
            @click="setChoiceLanguage('en')"
          >
            EN
          </button>
        </div>
      </div>
      <div v-if="hasBladePaths" class="walk-blade-filter" role="group" :aria-label="bi(labels.bladeFilter)">
        <button
          v-for="filter in bladeFilters"
          :key="filter"
          type="button"
          :aria-pressed="blade === filter"
          @click="blade = filter"
        >
          {{ bi(labels[filter]) }}
        </button>
      </div>
      <section
        v-for="(group, groupIndex) in groups"
        :key="groupIndex"
        class="walk-menu-group"
        :data-relation="group.kind"
      >
        <h4 v-if="group.kind !== 'reference' && (groupTitle(group) || group.kind !== 'single')">
          <b v-if="groupTitle(group)">{{ groupTitle(group) }}</b>
          <small v-if="group.kind !== 'single' && !(group.kind === 'choose' && groupTitle(group))">{{
            bi(labels[group.kind])
          }}</small>
        </h4>
        <ol class="walk-choice-list" :lang="lang">
          <li v-for="(option, position) in group.options" :key="position">
            <div class="walk-option-main">
              <span v-if="option.when" class="walk-condition" :lang="prefs.lang">{{
                bi(option.when)
              }}</span>
              <span class="walk-option-text">{{ choiceText(option.label) }}</span>
              <p
                v-if="showResults && option.outcome && resultAllowed(option.outcome)"
                :lang="prefs.lang"
                class="walk-outcome"
              >
                {{ bi(option.outcome.result) }}
              </p>
            </div>
          </li>
        </ol>
      </section>
      <details
        v-if="menu.others.length"
        :key="step.id"
        class="walk-alternatives"
        @toggle="toggleAlternatives"
      >
        <summary>{{ bi(labels.alternatives) }} · {{ menu.others.length }}</summary>
        <ul>
          <li v-for="item in menu.others" :key="item.option">
            <strong :lang="lang">{{ choiceText(item.label) }}</strong>
            <p v-if="showResults" class="walk-outcome">
              {{ bi(resultAllowed(item) ? item.result : labels.protectedResult) }}
            </p>
          </li>
        </ul>
      </details>
      <button
        v-if="showResultControl"
        type="button"
        class="walk-reveal-results"
        :aria-pressed="revealResults"
        @click="revealResults = !revealResults"
      >
        <Glyph :name="revealResults ? 'eyeOff' : 'eye'" :size="16" />{{
          bi(revealResults ? labels.hideResults : labels.revealResults)
        }}
      </button>
      <details v-if="menu.help" :key="'help-' + step.id" class="walk-alternatives walk-help">
        <summary>{{ bi(labels.help) }}</summary>
        <p>{{ bi(menu.help) }}</p>
      </details>
    </template>
    <slot />
  </article>
</template>
