<script setup lang="ts">
import { computed, nextTick, onMounted, ref, shallowRef } from 'vue'
import type { ComputedRef, Ref, ShallowRef } from 'vue'
import { START } from '../domain/catalog.ts'
import { findChoices, groupChoices, nextChoices } from '../domain/direction-choices.ts'
import type { DirectionMatch, ChoiceGroup, ChoiceLocation } from '../domain/direction-choices.ts'
import type { WalkContext } from '../domain/walk-progress.ts'
import type { ChapterDirection } from '../domain/chapter-directions.ts'
import type { ChoiceLookup } from '../domain/choices.ts'
import { getChoices } from '../sections.ts'
import { bi, t } from '../state.ts'
import { directionLabels as labels } from '../i18n/directions.ts'
import { readText } from '../i18n/reading.ts'
import Glyph from './Glyph.vue'

interface Props {
  context: WalkContext
  directions: ChapterDirection[]
  disabled: boolean
}
const props: Readonly<Props> = defineProps<Props>()
const emit: {
  (event: 'select', path: ChapterDirection, match: DirectionMatch): void
  (event: 'menus'): void
  (event: 'close'): void
} = defineEmits<{ select: [path: ChapterDirection, match: DirectionMatch]; close: []; menus: [] }>()
const choices: ShallowRef<ChoiceLookup | undefined> = shallowRef()
const failed: Ref<boolean> = ref(false)
const query: Ref<string> = ref('')
const location: Ref<ChoiceLocation> = ref('cabin')
const heading: Ref<HTMLHeadingElement | null> = ref(null)
const places: ComputedRef<ChoiceLocation[]> = computed((): ChoiceLocation[] => {
  const result: ChoiceLocation[] = ['cabin']
  if (props.context.key === START) return result
  for (const armed of [true, false]) {
    if (props.directions.some((d: ChapterDirection): boolean => d.downstairs?.armed === armed))
      result.push(armed ? 'armed' : 'unarmed')
  }
  return result
})
const history: ShallowRef<ChoiceGroup[]> = shallowRef([])
const results: ComputedRef<ChoiceGroup[]> = computed((): ChoiceGroup[] => {
  const lookup: ChoiceLookup | undefined = choices.value
  if (!lookup) return []
  const last: ChoiceGroup | undefined = history.value.at(-1)
  return groupChoices(
    last ? nextChoices(last, lookup) : findChoices(props.directions, lookup, location.value, query.value),
  )
})
function rewind(): void {
  history.value = history.value.slice(0, -1)
  void nextTick((): void => heading.value?.focus({ preventScroll: true }))
}
function select(group: ChoiceGroup): void {
  if (group.paths.length === 1) {
    const match: DirectionMatch = group.paths[0]!
    emit('select', match.path, match)
    return
  }
  history.value = [...history.value, group]
  void nextTick((): void => heading.value?.focus({ preventScroll: true }))
}
function description(group: ChoiceGroup): string {
  const first: DirectionMatch = group.paths[0]!
  const label: string =
    group.paths.length === 1
      ? bi(first.path.title)
      : group.paths.length === 2
        ? group.paths.map((match: DirectionMatch): string => bi(match.path.title)).join(' / ')
        : bi(labels.shared).replace('{count}', String(group.paths.length))
  return label + ' · ' + bi(labels.step).replace('{step}', String(first.index + 1))
}
async function load(): Promise<void> {
  failed.value = false
  try {
    choices.value = await getChoices(props.context.key)
  } catch {
    failed.value = true
  }
}
onMounted((): void => {
  heading.value?.focus({ preventScroll: true })
  void load()
})
</script>

<template>
  <section class="direction-finder" data-choice-finder @keydown.esc.stop="emit('close')">
    <h3 ref="heading" tabindex="-1">{{ bi(labels.match) }}</h3>
    <p class="fine">{{ bi(labels.matching) }}</p>
    <label v-if="!history.length" class="direction-search">
      <Glyph name="search" :size="16" />
      <input
        v-model="query"
        type="search"
        :placeholder="bi(labels.search)"
        :aria-label="bi(labels.search)"
      />
    </label>
    <div
      v-if="!history.length && places.length > 1 && !query.trim()"
      class="segmented"
      role="group"
      :aria-label="bi(labels.find)"
    >
      <button
        v-for="place in places"
        :key="place"
        type="button"
        :aria-pressed="location === place"
        @click="location = place"
      >
        {{ bi(labels[place]) }}
      </button>
    </div>
    <p v-if="failed" role="alert">
      {{ bi(readText.choicesError) }}
      <button class="small-link" type="button" @click="load">{{ bi(readText.retry) }}</button>
    </p>
    <p v-else-if="!choices" role="status">{{ t('reading') }}</p>
    <p v-else-if="!results.length" role="status">{{ bi(labels.noMatches) }}</p>
    <ul v-else class="walk-action-cards game-options">
      <li v-for="group in results" :key="group.id">
        <button
          class="game-choice walk-action-card"
          type="button"
          :data-current-option="group.option"
          :disabled="disabled"
          @click="select(group)"
        >
          <span class="walk-option-text">{{ bi(group.label) }}</span>
          <small class="walk-outcome">{{ description(group) }}</small>
          <Glyph name="right" :size="17" />
        </button>
      </li>
    </ul>
    <div class="direction-lookup">
      <button v-if="history.length" class="small-link" type="button" data-choice-back @click="rewind">
        <Glyph name="undo" :size="16" />{{ bi(labels.previous) }}
      </button>
      <button v-else class="small-link" type="button" data-return-directions @click="emit('close')">
        <Glyph name="back" :size="16" />{{ bi(labels.return) }}
      </button>
      <button
        v-if="!history.length"
        class="small-link"
        type="button"
        :disabled="disabled"
        data-follow-menus
        @click="emit('menus')"
      >
        {{ bi(labels.followMenus) }} <Glyph name="right" :size="15" />
      </button>
    </div>
  </section>
</template>
