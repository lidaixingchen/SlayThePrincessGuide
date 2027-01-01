<script setup lang="ts">
import { computed, ref } from 'vue'
import type { ComputedRef, Ref } from 'vue'
import type { EventEntry } from '../domain/map-events.ts'
import type { WalkAction } from '../domain/walk-actions.ts'
import type { MapExit } from '../domain/navigation.ts'
import { atTier } from '../domain/catalog.ts'
import { encounterKey } from '../domain/route-reading.ts'
import { branchItemsText, exitReturns, inspectorText as labels } from '../i18n/inspector.ts'
import { choicePrompt, exitInScope, thornReleaseContext } from '../map/inspector.ts'
import type { ForkChoice } from '../map/inspector.ts'
import { bi, localName, nodeTitle, prefs, routePlan, view } from '../state.ts'
import Glyph from './Glyph.vue'
import MapExitConditions from './MapExitConditions.vue'
import MapItemRow from './MapItemRow.vue'
import MapThornReview from './MapThornReview.vue'

interface Props {
  choice: ForkChoice
  origin: string
  items: readonly EventEntry[]
  atRoute: boolean
  action?: WalkAction
}
const props: Readonly<Props> = defineProps<Props>()
interface CardEvents {
  choose: [exit: MapExit, keyboard: boolean]
  point: [option: number | undefined]
  focusOption: [option: number | undefined]
}
const emit: <K extends keyof CardEvents>(event: K, ...args: CardEvents[K]) => void =
  defineEmits<CardEvents>()
const exit: ComputedRef<MapExit> = computed((): MapExit => props.choice.exit)
const visitedChapter: ComputedRef<string | undefined> = computed((): string | undefined => {
  const key: string | undefined = encounterKey(exit.value.history?.field ?? '')
  if (key && atTier(key, prefs.level)) return localName(key)
})
const title: ComputedRef<string> = computed((): string =>
  bi(props.action?.item.label ?? props.choice.title).replace(/\n/g, prefs.lang === 'zh' ? '' : ' '),
)
const targetPath: ComputedRef<boolean> = computed(
  (): boolean => props.atRoute && !!view.track && exit.value.recommended,
)
const thorn: ComputedRef<ReturnType<typeof thornReleaseContext>> = computed(
  (): ReturnType<typeof thornReleaseContext> =>
    thornReleaseContext(exit.value.source, exit.value, prefs.level),
)
const expanded: Ref<boolean> = ref(false)
const counts: ComputedRef<string> = computed((): string => {
  let memories: number = 0
  let achievements: number = 0
  let clues: number = 0
  for (const entry of props.items) {
    if (!entry.event.verified || entry.relation === 'clue') clues++
    else if (entry.item.kind === 'memory') memories++
    else achievements++
  }
  return bi(branchItemsText(memories, achievements, clues))
})

function point(event: PointerEvent): void {
  if (event.pointerType !== 'touch') emit('point', exit.value.option)
}
function focusOption(event: FocusEvent): void {
  if (event.currentTarget instanceof HTMLElement && event.currentTarget.matches(':focus-visible')) {
    emit('focusOption', exit.value.option)
  }
}
</script>
<template>
  <article
    v-if="exitInScope(exit.source, exit, prefs.level)"
    class="map-exit-card"
    :data-exit="exit.option"
    :data-recommended="targetPath"
  >
    <button
      type="button"
      class="map-exit-content"
      :class="{ 'game-choice': action }"
      :data-walk-action="action?.option"
      @pointerenter="point"
      @pointermove="point"
      @pointerleave="emit('point', undefined)"
      @pointercancel="emit('point', undefined)"
      @focus="focusOption"
      @blur="emit('focusOption', undefined)"
      @click="emit('choose', exit, !$event.detail)"
    >
      <span class="map-exit-title">
        <strong>{{ title }}</strong>
        <small v-if="targetPath">{{ bi(labels.targetPath) }}</small>
        <Glyph name="right" :size="16" />
      </span>
      <span v-if="exit.leave?.result === 'blocked'" class="map-exit-result">{{
        bi(labels.leaveBlocked)
      }}</span>
      <span
        v-else-if="exit.leave && (exit.leave.result === 'unknown' || exit.leave.visibility === 'unknown')"
        class="map-exit-result"
        >{{ bi(labels.leaveUnknown) }}</span
      >
      <span
        v-else-if="exit.history?.kind === 'menu' || exit.history?.kind === 'stage'"
        class="map-exit-result"
      >
        <template v-if="visitedChapter">{{ visitedChapter }} · </template>
        {{ bi(exit.history.kind === 'menu' ? labels.returnsHere : labels.toMirror) }}
      </span>
      <span v-else-if="thorn" class="map-exit-result">{{
        bi(thorn.skipsKiss ? labels.skippedKiss : labels.kissPath)
      }}</span>
      <span
        v-else-if="exit.destination !== exit.option && !choicePrompt(exit.destination)"
        class="map-exit-destination"
      >
        <Glyph name="forward" :size="15" />
        <span
          >{{ nodeTitle(exit.destination)
          }}<template v-if="choice.leadsTo"> → {{ bi(choice.leadsTo) }}</template></span
        >
      </span>
      <span v-if="choice.voice" class="map-exit-result"
        >{{ bi(labels.nextVoice) }} · {{ bi(choice.voice) }}</span
      >
      <span v-if="exit.history?.kind === 'unknown'" class="map-exit-result">
        {{
          visitedChapter
            ? bi(labels.checkVisit).replace('{chapter}', visitedChapter)
            : bi(labels.checkHistory)
        }}
      </span>
      <MapExitConditions :conditions="choice.conditions" />
      <span
        v-if="
          atRoute &&
          view.track &&
          routePlan.target !== exit.source &&
          !exit.recommended &&
          !thorn?.skipsKiss
        "
        class="map-item-status"
      >
        {{ bi(exitReturns[exit.returnsToTarget]) }}
      </span>
    </button>
    <MapThornReview v-if="thorn && !thorn.skipsKiss" :point="thorn.review" />
    <template v-if="items.length">
      <button type="button" class="map-exit-count" :aria-expanded="expanded" @click="expanded = !expanded">
        <Glyph :name="expanded ? 'down' : 'right'" :size="14" />{{ counts }}
      </button>
      <ul v-if="expanded" class="map-items">
        <MapItemRow
          v-for="item in items"
          :key="item.item.id"
          :entry="item"
          :origin="origin"
          show-conditions
        />
      </ul>
    </template>
  </article>
</template>
