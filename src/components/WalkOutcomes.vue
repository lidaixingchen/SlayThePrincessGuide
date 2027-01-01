<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { ComputedRef, Ref } from 'vue'
import type { WalkAction } from '../domain/walk-actions.ts'
import type { Pair } from '../domain/catalog.ts'
import { walkOutcomeLabel } from '../domain/route-reading.ts'
import { walkLabels } from '../i18n/walk.ts'
import { bi, prefs } from '../state.ts'
import Glyph from './Glyph.vue'

interface Props {
  choice: WalkAction
  pending: boolean
  comparing?: boolean
  onMap?: boolean
}
interface Response {
  choice: WalkAction
  label: string
}
const props: Readonly<Props> = defineProps<Props>()
const emit: (event: 'select', choice: WalkAction) => void = defineEmits<{ select: [choice: WalkAction] }>()
const open: Ref<boolean> = ref(false)
watch(
  (): WalkAction => props.choice,
  (): void => {
    open.value = false
  },
)

const results: ComputedRef<Response[]> = computed((): Response[] =>
  (props.choice.outcomes ?? []).flatMap((choice: WalkAction): Response[] => {
    const label: Pair | undefined = choice.transition && walkOutcomeLabel(choice.transition, prefs.level)
    return label ? [{ choice, label: bi(label) }] : []
  }),
)
</script>

<template>
  <div class="walk-observation">
    <button
      type="button"
      class="game-choice walk-action-card"
      :aria-expanded="open"
      :data-walk-menu="choice.menu"
      :data-walk-option="comparing || onMap ? undefined : choice.option"
      :data-entry-option="comparing ? choice.option : undefined"
      :data-walk-action="onMap ? choice.option : undefined"
      :disabled="pending"
      @click="open = !open"
    >
      <span v-if="choice.item.when" class="walk-condition">{{ bi(choice.item.when) }}</span>
      <span class="walk-option-text">{{ bi(choice.item.label) }}</span>
      <small>{{ bi(walkLabels.checkOutcome) }}</small>
      <Glyph :name="open ? 'down' : 'right'" :size="16" />
    </button>
    <div v-if="open" class="walk-observation-list" role="group" :aria-label="bi(walkLabels.checkOutcome)">
      <p>{{ bi(comparing ? walkLabels.compareOutcome : walkLabels.observedOutcome) }}</p>
      <button
        v-for="result in results"
        :key="result.choice.observed"
        type="button"
        class="game-choice"
        :data-walk-outcome="result.choice.observed"
        :disabled="pending"
        @click="emit('select', result.choice)"
      >
        {{ result.label }}
      </button>
      <small v-if="results.length !== choice.outcomes?.length">{{ bi(walkLabels.moreOutcomes) }}</small>
    </div>
  </div>
</template>
