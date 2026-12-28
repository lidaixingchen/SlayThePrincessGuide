<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { ComputedRef, Ref } from 'vue'
import { atTier, chapters, reverse } from '../domain/catalog.ts'
import type { Language, Pair, Step, Tier } from '../domain/catalog.ts'
import { getChoices } from '../sections.ts'
import type { ChoiceSet, ChoiceLookup, Alternative } from '../domain/choices.ts'
import { readText } from '../i18n/reading.ts'
import type { WalkSource } from '../domain/walk-progress.ts'
import { walkLabels } from '../i18n/walk.ts'
import { bi, other, prefs } from '../state.ts'
import type { ReadingMode } from '../domain/reading.ts'
import { reading } from '../reading.ts'
import Glyph from './Glyph.vue'

interface Props {
  step: Step
  index: number
  total: number
  source: WalkSource
}
const props: Readonly<Props> = defineProps<Props>()
const useOtherLanguage: Ref<boolean> = ref(false)
const revealResults: Ref<boolean> = ref(false)
const choiceLang: ComputedRef<Language> = computed(
  (): Language => (useOtherLanguage.value ? reverse(prefs.lang) : prefs.lang),
)
const lookup: Ref<ChoiceLookup | undefined> = ref()
const failed: Ref<boolean> = ref(false)
async function loadOptions(): Promise<void> {
  const key: string = props.source.key
  failed.value = false
  lookup.value = undefined
  try {
    const data: ChoiceLookup = await getChoices(key)
    if (props.source.key === key) lookup.value = data
  } catch {
    if (props.source.key === key) failed.value = true
  }
}
watch((): string => props.source.key, loadOptions, { immediate: true })
const choices: ComputedRef<ChoiceSet | undefined> = computed((): ChoiceSet | undefined =>
  lookup.value?.(props.step, props.source.key, props.source.origin),
)
const visibleResults: ComputedRef<boolean> = computed(
  (): boolean => reading.mode === 'full' || revealResults.value,
)
function choiceText(pair: Pair): string {
  return useOtherLanguage.value ? other(pair) : bi(pair)
}
function resultAllowed({ key = props.source.key, tier }: Alternative): boolean {
  return (tier === undefined || tier <= prefs.level) && chapters.has(key) && atTier(key, prefs.level)
}
watch([(): Step => props.step, (): ReadingMode => reading.mode, (): Tier => prefs.level], (): void => {
  revealResults.value = false
})
</script>

<template>
  <article class="walk-current" aria-live="polite">
    <header class="walk-current-heading">
      <h3><Glyph name="diamond" :size="13" />{{ bi(walkLabels.operation) }}</h3>
      <span>{{ index + 1 }} / {{ total }}</span>
    </header>
    <div v-if="failed" class="walk-choice-heading" role="alert">
      <small>{{ bi(readText.choicesError) }}</small>
      <button class="walk-choice-language" data-reload-choices @click="loadOptions">
        {{ bi(readText.retry) }}
      </button>
    </div>
    <template v-if="choices?.picks.length">
      <div class="walk-choice-heading">
        <small>{{ bi(walkLabels.recommendation) }}</small>
        <button
          class="walk-choice-language"
          :aria-label="bi(choiceLang === 'zh' ? walkLabels.choicesInEnglish : walkLabels.choicesInChinese)"
          @click="useOtherLanguage = !useOtherLanguage"
        >
          <span :lang="choiceLang === 'zh' ? 'en' : 'zh-CN'">{{
            choiceLang === 'zh' ? 'EN' : '中文'
          }}</span>
        </button>
      </div>
      <ol class="walk-choice-list" :lang="choiceLang === 'zh' ? 'zh-CN' : 'en'">
        <li v-for="(pick, n) in choices.picks" :key="n">
          <Glyph name="right" :size="16" />{{ choiceText(pick) }}
        </li>
      </ol>
    </template>
    <p class="walk-instruction" :class="{ 'walk-instruction-alone': !choices?.picks.length }">
      <small v-if="choices?.picks.length">{{ bi(walkLabels.instruction) }}</small>
      {{ bi(step.text) }}
    </p>
    <details v-if="choices?.others.length" :key="index" class="walk-alternatives">
      <summary>{{ bi(walkLabels.alternatives) }}</summary>
      <button
        v-if="reading.mode !== 'full' && choices.others.some(resultAllowed)"
        class="walk-choice-language"
        :aria-pressed="revealResults"
        @click="revealResults = !revealResults"
      >
        {{ bi(revealResults ? walkLabels.hideResults : walkLabels.revealResults) }}
      </button>
      <ul>
        <li v-for="(item, n) in choices.others" :key="n">
          <strong :lang="choiceLang === 'zh' ? 'zh-CN' : 'en'">{{ choiceText(item.label) }}</strong>
          <p v-if="visibleResults && resultAllowed(item)">{{ bi(item.result) }}</p>
          <p v-else-if="visibleResults">{{ bi(walkLabels.protectedResult) }}</p>
        </li>
      </ul>
    </details>
  </article>
</template>
