<script setup lang="ts">
import { computed } from 'vue'
import type { ComputedRef } from 'vue'
import { asPair, entryExample } from '../domain/catalog.ts'
import type { Language, Pair } from '../domain/catalog.ts'
import { actionLabels, visibleChoices } from '../domain/map-actions.ts'
import type { MapAction } from '../domain/map-actions.ts'
import { replayChoices, replayOrder } from '../domain/map-replay.ts'
import type { ReplayOrder } from '../domain/map-replay.ts'
import { replayText, sceneText as labels } from '../i18n/album.ts'
import { prefs, run } from '../state.ts'

interface Props {
  action: MapAction
  chapter: string
  origin: string
  menuOnly?: boolean
  finale?: boolean
  sharedLang?: Language
}
const props: Readonly<Props> = defineProps<Props>()
const entry: ComputedRef<readonly string[]> = computed((): readonly string[] =>
  entryExample(props.chapter, props.origin, props.action),
)
const bi = (pair: Pair): string => asPair(pair, props.sharedLang ?? prefs.lang)
const order: ComputedRef<ReplayOrder | undefined> = computed((): ReplayOrder | undefined =>
  props.sharedLang ? undefined : replayOrder(run.value, props.action),
)
const turn: ComputedRef<string> = computed((): string => {
  const result: ReplayOrder | undefined = order.value
  if (!result) return ''
  if (result.kind !== 'round') return bi(replayText[result.kind])
  return bi(replayText.order)
    .replace('{order}', String(result.order))
    .replace('{round}', String(result.round))
})
const groups: ComputedRef<string[][]> = computed((): string[][] => {
  const { action, origin, chapter }: Readonly<Props> = props
  if (action.mode === 'replay') {
    const choices: readonly string[] = action.deliverySteps?.[origin || chapter] ?? []
    return choices.map((id: string): string[] => [id])
  }
  return action.steps.map(visibleChoices)
})
const count: ComputedRef<string> = computed((): string =>
  groups.value.length === 1
    ? bi(labels.single)
    : bi(labels.count).replace('{count}', String(groups.value.length)),
)
</script>

<template>
  <div
    class="scene-action"
    :class="{ 'scene-menu-only': menuOnly }"
    :data-scene-action="action.id"
    :data-action-mode="action.mode"
  >
    <template v-if="!menuOnly">
      <small>{{ bi(labels[action.mode]) }}</small>
      <strong>{{ bi(action.title) }}</strong>
      <p class="goal-text">{{ bi(action.detail) }}</p>
    </template>
    <p v-if="order" class="scene-order" :data-replay-order="order.kind">{{ turn }}</p>
    <details
      v-if="groups.length && (!menuOnly || action.mode === 'replay')"
      :key="action.id + origin"
      data-action-steps
      :open="menuOnly && order?.kind !== 'round'"
    >
      <summary>
        {{ bi(action.mode === 'replay' ? labels.deliveryMenu : labels.menu) }} · {{ count }}
      </summary>
      <ol>
        <li v-for="(group, index) in groups" :key="index">
          <template v-for="(ref, choice) in group" :key="ref">
            <span v-if="choice" class="scene-or">{{ bi(labels.or) }}</span>
            <span>{{ bi(actionLabels[ref]!) }}</span>
          </template>
        </li>
      </ol>
    </details>
    <details
      v-if="action.mode === 'replay'"
      :key="action.id + String(finale)"
      data-replay-menu
      :open="finale || menuOnly"
    >
      <summary>{{ bi(replayText.steps) }}</summary>
      <p>{{ bi(replayText.reverse) }}</p>
      <ol>
        <li v-for="(pair, index) in replayChoices.opening" :key="index">{{ bi(pair) }}</li>
        <li v-if="order?.kind === 'round' && order.round === 1">{{ bi(replayText.first) }}</li>
        <li v-else>{{ bi(replayText.advance).replace('{choice}', bi(replayChoices.advance)) }}</li>
      </ol>
    </details>
    <details v-if="entry.length" :key="'entry-' + action.id + origin" data-action-entry>
      <summary>
        {{ bi(labels.entryMenu) }} · {{ bi(labels.count).replace('{count}', String(entry.length)) }}
      </summary>
      <ol>
        <li v-for="(ref, index) in entry" :key="index">{{ bi(actionLabels[ref]!) }}</li>
      </ol>
    </details>
  </div>
</template>

<style scoped>
.scene-action {
  border-inline-start: 2px solid var(--red);
  padding-inline-start: 0.8rem;
  overflow-wrap: anywhere;
  line-height: 1.6;
}
.scene-menu-only {
  --red: var(--walk-highlight);
  --muted: var(--walk-faded);
  color: var(--walk-cream);
  margin-block: 0.75rem;
}
.scene-action .scene-order,
.scene-action details p {
  margin: 0.35rem 0;
  font: 15px/1.55 var(--sans);
}
.scene-action .scene-order {
  color: var(--red);
  font-weight: 600;
}
.scene-action > small {
  color: var(--muted);
  font: 13px/1.5 var(--sans);
}
.scene-action > strong {
  display: block;
  color: var(--red);
  line-height: 1.45;
}
.scene-action > .goal-text {
  margin: 0.35rem 0;
  font-size: inherit;
  line-height: 1.65;
}
.scene-action summary {
  color: var(--red);
  cursor: pointer;
  padding-block: 0.35rem;
  font: 600 14px/1.5 var(--sans);
}
.scene-action ol {
  margin: 0.35rem 0;
  padding-inline-start: 1.8rem;
}
.scene-action li {
  padding: 0.25rem 0;
  line-height: 1.55;
  font-size: 15px;
}
.scene-action li::marker {
  color: var(--muted);
  font-family: var(--sans);
}
.scene-or {
  margin: 0 0.45em;
  color: var(--red);
  font-weight: 600;
}
</style>
