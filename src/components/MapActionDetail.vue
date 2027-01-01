<script setup lang="ts">
import { computed } from 'vue'
import type { ComputedRef } from 'vue'
import { asPair, entryExample } from '../domain/catalog.ts'
import type { Language, Pair } from '../domain/catalog.ts'
import { actionLabels, visibleChoices } from '../domain/map-actions.ts'
import type { MapAction } from '../domain/map-actions.ts'
import { CAPACITY, deliveryCount } from '../domain/planner.ts'
import { replayChoices, replayRequirement } from '../domain/map-replay.ts'
import type { ReplayRequirement } from '../domain/map-replay.ts'
import { eventPoint, eventTarget, replayPoint } from '../domain/map-events.ts'
import type { MapEvent } from '../domain/map-events.ts'
import { solutionInScope } from '../domain/navigation.ts'
import { replayOrderText, replaySceneText, replayText, sceneText as labels } from '../i18n/album.ts'
import { entryHint } from '../game-progress.ts'
import {
  goalLabel,
  inspectAction,
  localName,
  openGameProgress,
  prefs,
  preview,
  run,
  targetVisible,
  view,
} from '../state.ts'
import type { Target } from '../state.ts'

interface Props {
  action: MapAction
  chapter: string
  origin: string
  menuOnly?: boolean
  finale?: boolean
  showFinale?: boolean
  sharedLang?: Language
  previewPaths?: boolean
}
const props: Readonly<Props> = defineProps<Props>()
const emit: {
  (event: 'path', target: Target): void
  (event: 'review'): void
} = defineEmits<{ path: [target: Target]; review: [] }>()
const entry: ComputedRef<readonly string[]> = computed((): readonly string[] =>
  entryExample(props.chapter, props.origin, props.action),
)
const bi: (pair: Pair) => string = (pair: Pair): string => asPair(pair, props.sharedLang ?? prefs.lang)
const translation: (pair: Pair) => string = (pair: Pair): string =>
  asPair(pair, (props.sharedLang ?? prefs.lang) === 'zh' ? 'en' : 'zh')
const requirement: ComputedRef<ReplayRequirement | undefined> = computed(
  (): ReplayRequirement | undefined =>
    props.sharedLang || props.action.mode !== 'replay'
      ? undefined
      : replayRequirement(run.value, props.action, props.origin),
)
function visiblePath(action: MapAction): Target | undefined {
  const id: string = action.items[0]!
  const site: MapEvent | undefined =
    eventTarget(id, props.origin, prefs.level, action.id) ??
    eventTarget(id, undefined, prefs.level, action.id)
  const origin: string | undefined = site?.origins.includes(props.origin) ? props.origin : site?.origins[0]
  const target: Target = { kind: 'memory', id, origin, action: action.id }
  if (site && targetVisible(target) && solutionInScope(id, prefs.level, origin, action.id)) return target
}
const actualPath: ComputedRef<Target | undefined> = computed((): Target | undefined => {
  const result: ReplayRequirement | undefined = requirement.value
  if (
    (result?.kind === 'round' || result?.kind === 'checkOrder') &&
    result.action &&
    result.action.id !== props.action.id
  )
    return visiblePath(result.action)
  if (result?.kind === 'other') return visiblePath(result.other)
})
const turn: ComputedRef<string> = computed((): string => {
  const result: ReplayRequirement | undefined = requirement.value
  if (!result || result.kind === 'guide') return ''
  if (result.kind === 'round') return bi(replayOrderText(result))
  if (result.kind === 'checkOrder' && result.action)
    return bi(replayText.checkDeliveredOrder).replace('{chapter}', localName(props.chapter))
  if (result.kind === 'other') {
    return actualPath.value
      ? bi(replayText.other).replace('{path}', bi(result.other.title))
      : bi(replayText.checkDelivery)
  }
  if (result.kind === 'checkOutcome') {
    const choices: string[] = result.choices
      .filter(visiblePath)
      .map((path: MapAction): string => bi(path.title))
    return choices.length > 1
      ? bi(replayText.checkOutcome).replace('{choices}', choices.join(' / '))
      : bi(replayText.checkDelivery)
  }
  if (result.kind === 'blocked') {
    if (deliveryCount(run.value) >= CAPACITY) return bi(replayText.full)
    const entry: (typeof result.entries)[number] | undefined =
      result.entries.length === 1 ? result.entries[0] : undefined
    if (entry?.state === 'blocked') return entryHint(entry) ?? bi(replayText.blocked)
  }
  return bi(replayText[result.kind])
})
const advance: ComputedRef<string> = computed((): string => {
  const result: ReplayRequirement | undefined = requirement.value
  if (result?.kind !== 'round') return bi(replayText.advance).replace('{choice}', bi(replayChoices.advance))
  if (result.round === 1) return bi(replayText.first)
  return bi(replayText.advanceRounds)
    .replace('{count}', String(result.round - 1))
    .replace('{choice}', bi(replayChoices.advance))
})
const deliveryPlan: ComputedRef<boolean> = computed(
  (): boolean =>
    !!requirement.value &&
    (requirement.value.kind === 'checkOrder' ||
      requirement.value.kind === 'checkOutcome' ||
      requirement.value.kind === 'blocked' ||
      requirement.value.kind === 'skipped' ||
      (requirement.value.kind === 'round' && requirement.value.remaining !== 0)),
)
function openActualPath(): void {
  const target: Target | undefined = actualPath.value
  if (!target) return
  if (props.previewPaths) emit('path', target)
  else if (requirement.value?.kind !== 'other' && view.page === 'map') {
    const origin: string = target.origin ?? props.origin
    const site: MapEvent | undefined = eventTarget(target.id, origin, prefs.level, target.action)
    const point: number | undefined = props.finale ? replayPoint(site, prefs.level) : eventPoint(site)
    if (point !== undefined) inspectAction(target.id, origin, target.action!, point)
  } else preview(target)
}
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
    <template v-if="!menuOnly && !finale && !showFinale">
      <small>{{ bi(labels[action.mode]) }}</small>
    </template>
    <template v-if="!menuOnly && !finale">
      <strong>{{ bi(action.title) }}</strong>
      <p class="goal-text">{{ bi(action.detail) }}</p>
    </template>
    <p v-if="turn" class="scene-order" :data-replay-order="requirement?.kind">{{ turn }}</p>
    <p
      v-if="
        (requirement?.kind === 'round' || requirement?.kind === 'checkOrder') &&
        requirement.action &&
        requirement.action.id !== action.id &&
        actualPath
      "
      class="goal-text"
    >
      {{ bi(replayText.sameMemory).replace('{path}', bi(requirement.action.title)) }}
    </p>
    <p v-if="requirement?.kind === 'round' && requirement.remaining === null" class="scene-order">
      {{ bi(replayText.minimumDelivered).replace('{count}', String(requirement.delivered)) }}
    </p>
    <p v-else-if="requirement?.kind === 'round' && requirement.remaining" class="scene-order">
      {{
        bi(replayText.remaining)
          .replace('{count}', String(requirement.delivered))
          .replace('{remaining}', String(requirement.remaining))
      }}
    </p>
    <p v-if="finale || showFinale || (menuOnly && action.mode === 'replay')" class="goal-text">
      {{ bi(replaySceneText(action)) }}
    </p>
    <p v-if="finale && requirement?.kind === 'round' && requirement.remaining === 0" class="goal-text">
      {{ advance }}
    </p>
    <button v-if="actualPath" type="button" class="small-link" @click="openActualPath">
      {{
        requirement?.kind === 'other'
          ? bi(replayText.related) + ' · ' + goalLabel(actualPath)
          : bi(replayText.reveal)
      }}
    </button>
    <button
      v-if="deliveryPlan && !menuOnly"
      type="button"
      class="small-link"
      data-preview-progress="delivery"
      @click="previewPaths ? emit('review') : openGameProgress()"
    >
      {{ bi(replayText.checkDelivery) }}
    </button>
    <details
      v-if="!finale && groups.length && (!menuOnly || action.mode === 'replay')"
      :key="action.id + origin"
      data-action-steps
      :open="menuOnly && requirement?.kind !== 'round'"
    >
      <summary>
        {{ bi(action.mode === 'replay' ? labels.deliveryMenu : labels.menu) }} · {{ count }}
      </summary>
      <ol>
        <li v-for="(group, index) in groups" :key="index">
          <template v-for="(ref, choice) in group" :key="ref">
            <span v-if="choice" class="scene-or">{{ bi(labels.or) }}</span>
            <span>{{ bi(actionLabels[ref]!) }}</span>
            <small v-if="action.mode === 'replay'" class="scene-translation">{{
              translation(actionLabels[ref]!)
            }}</small>
          </template>
        </li>
      </ol>
    </details>
    <details
      v-if="
        action.mode === 'replay' && (finale || showFinale || (menuOnly && requirement?.kind === 'round'))
      "
      :key="action.id + String(finale)"
      data-replay-menu
      :open="menuOnly && requirement?.kind === 'round' && requirement.remaining === 0"
    >
      <summary>{{ bi(replayText.steps) }}</summary>
      <p>{{ bi(replayText.reverse).replace('{count}', String(CAPACITY)) }}</p>
      <ol>
        <li v-for="(pair, index) in replayChoices.opening" :key="index">
          <span>{{ bi(pair) }}</span>
          <small class="scene-translation">{{ translation(pair) }}</small>
        </li>
        <li>
          <span>{{ advance }}</span>
          <small v-if="requirement?.kind !== 'round' || requirement.round > 1" class="scene-translation">{{
            translation(replayChoices.advance)
          }}</small>
        </li>
      </ol>
    </details>
    <details v-if="!finale && entry.length" :key="'entry-' + action.id + origin" data-action-entry>
      <summary>
        {{ bi(labels.entryMenu) }} · {{ bi(labels.count).replace('{count}', String(entry.length)) }}
      </summary>
      <ol>
        <li v-for="(ref, index) in entry" :key="index">
          <span>{{ bi(actionLabels[ref]!) }}</span>
          <small v-if="action.mode === 'replay'" class="scene-translation">{{
            translation(actionLabels[ref]!)
          }}</small>
        </li>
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
.scene-translation {
  display: block;
  color: var(--muted);
  font: 13px/1.5 var(--sans);
}
</style>
