<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import type { ComputedRef, Ref, ShallowRef } from 'vue'
import { achievements, atTier, memories, visibleAward, visibleMemory } from '../domain/catalog.ts'
import type { Pair, Achievement, Memory } from '../domain/catalog.ts'
import { chooseAction, continueRoute } from '../domain/route-operations.ts'
import type { ActionOutcome, AvailableAction, RouteContext } from '../domain/route-operations.ts'
import {
  alternateHistories,
  encounterKey,
  localMenus,
  menuPreview,
  optionLabel,
  readableActions,
  readableOperation,
  stagePreview,
} from '../domain/route-reading.ts'
import {
  beginOpening,
  beginScriptWalk,
  confirmScriptTurn,
  previewTurn,
  restoreScriptWalk,
  rewindScriptWalk,
  sameFacts,
  scriptWalkKey,
} from '../domain/route-session.ts'
import type { RouteFrame, ScriptTurn } from '../domain/route-session.ts'
import type { WalkNote } from '../domain/walk-progress.ts'
import type { MapConditions, MapValue } from '../domain/map-path.ts'
import { projectedFacts } from '../domain/route-conditions.ts'
import type { MapReading } from '../state.ts'
import { stablePosition, positionIndex } from '../domain/map-positions.ts'
import { vertices, voices } from '../domain/navigation.ts'
import type { Voice } from '../domain/navigation.ts'
import forks from '../data/map-forks.json' with { type: 'json' }
import {
  routeChoiceText as labels,
  routeFactNames,
  routeStageNames,
  routeValueLabel,
} from '../i18n/route-choices.ts'
import { bi, inspect, localName, goalLabel, nodeTitle, prefs, runConditions, t } from '../state.ts'
import { commitWalk, walkIssues, walkNotes, storageIssue, storageStatus } from '../progress-store.ts'
import { eventReadable } from '../map/access.ts'
import Glyph from './Glyph.vue'

interface Props {
  point?: number
  facts?: MapConditions
  resumed?: MapReading['resumed']
  guideMenus?: readonly RouteContext[]
}
type ScriptFailure = 'failed' | 'conflict' | 'invalid'
const props: Readonly<Props> = defineProps<Props>()
const open: Ref<boolean> = ref(false)
const chosen: ShallowRef<AvailableAction | undefined> = shallowRef()
const start: ShallowRef<WalkNote | undefined> = shallowRef()
const observedMenu: ShallowRef<RouteContext | undefined> = shallowRef()
const guideSource: ShallowRef<readonly RouteContext[] | undefined> = shallowRef()
const fromResumed: Ref<boolean> = ref(false)
const preview: ShallowRef<RouteFrame[]> = shallowRef([])
const busy: Ref<boolean> = ref(false)
const failure: Ref<ScriptFailure | undefined> = ref()
const replacementRevision: Ref<number | undefined> = ref()
let sourceVersion: number = 0
const nextPage: number = 6
const limit: Ref<number> = ref(nextPage)
const saved: ComputedRef<WalkNote | undefined> = computed(
  (): WalkNote | undefined => walkNotes.value[scriptWalkKey],
)
const savedRevision: ComputedRef<number | undefined> = computed(
  (): number | undefined => saved.value?.revision,
)
const usesSaved: ComputedRef<boolean> = computed(
  (): boolean => !start.value && !observedMenu.value && !fromResumed.value,
)
const replacementChanged: ComputedRef<boolean> = computed(
  (): boolean => !!start.value && replacementRevision.value !== savedRevision.value,
)
const unreadableRecord: ComputedRef<boolean> = computed(
  (): boolean => walkIssues.value[scriptWalkKey]?.kind === 'record' && !saved.value,
)
const waitingForGuide: ComputedRef<boolean> = computed(
  (): boolean => !!guideSource.value && !props.guideMenus?.length,
)
const problem: ComputedRef<Pair | undefined> = computed((): Pair | undefined => {
  if (unreadableRecord.value) return labels.recordInvalid
  if (replacementChanged.value || failure.value === 'conflict') return labels.concurrent
  if (failure.value === 'failed') return labels.saveFailed
  if (failure.value === 'invalid') return labels.invalid
})
const menus: ComputedRef<readonly RouteContext[]> = computed((): readonly RouteContext[] => {
  if (props.guideMenus) return props.guideMenus
  const position: string | undefined = props.point === undefined ? undefined : stablePosition(props.point)
  if (!position) return []
  const resumed: MapReading['resumed'] = props.resumed
  if (resumed?.kind === 'stage') return []
  const local: RouteContext[] = localMenus(position, prefs.level, resumed?.facts ?? runConditions.value)
  if (!resumed) return local
  return local
    .filter((menu: RouteContext): boolean => resumed.stops.includes(menu.menu))
    .map((menu: RouteContext): RouteContext => ({ ...menu, facts: runConditions.value }))
})
const atMap: ComputedRef<boolean> = computed((): boolean => props.point !== undefined)
const fresh: ComputedRef<WalkNote> = computed(beginOpening)
const note: ComputedRef<WalkNote> = computed((): WalkNote => start.value ?? saved.value ?? fresh.value)
const savedFrame: ComputedRef<RouteFrame | undefined> = computed((): RouteFrame | undefined => {
  if (!open.value) return
  try {
    return restoreScriptWalk(note.value)
  } catch {
    return
  }
})
const frame: ComputedRef<RouteFrame | undefined> = computed((): RouteFrame | undefined => {
  const observed: RouteContext | undefined = observedMenu.value
  return preview.value.at(-1) ?? (observed ? { context: observed } : savedFrame.value)
})
const context: ComputedRef<RouteContext | undefined> = computed(
  (): RouteContext | undefined => frame.value?.context,
)
const boundary: ComputedRef<ActionOutcome | undefined> = computed(
  (): ActionOutcome | undefined => frame.value?.boundary,
)
const readable: ComputedRef<boolean> = computed(
  (): boolean => !!context.value && readableOperation(context.value.position, prefs.level),
)
const actions: ComputedRef<AvailableAction[]> = computed((): AvailableAction[] =>
  context.value && !boundary.value ? readableActions(context.value, prefs.level) : [],
)
const turns: ComputedRef<ScriptTurn[]> = computed((): ScriptTurn[] => {
  const here: RouteContext | undefined = context.value
  if (!here || !readable.value) return []
  const action: AvailableAction | undefined = chosen.value
  const results: ActionOutcome[] = boundary.value
    ? continueRoute(here, boundary.value)
    : action
      ? chooseAction(here, action)
      : []
  return results.map(
    (result: ActionOutcome): ScriptTurn => ({
      source: here.menu,
      occurrence: here.occurrence,
      result,
      action,
    }),
  )
})
const location: ComputedRef<number | undefined> = computed((): number | undefined =>
  context.value ? positionIndex(context.value.position) : undefined,
)
const divergences: ComputedRef<string[]> = computed((): string[] =>
  context.value ? alternateHistories(context.value, prefs.level) : [],
)
const difference: ComputedRef<string | undefined> = computed((): string | undefined => {
  const first: RouteContext | undefined = preview.value[0]?.context
  if (!first?.preview) return
  for (const [key, value] of Object.entries(first.assumptions ?? {})) {
    const label: string | undefined = fieldLabel(key)
    const given: MapValue | undefined = first.facts[key]
    if (!label || value === undefined || given === undefined || given === value) continue
    return [
      bi(labels.changed),
      label,
      bi(routeValueLabel(key, given)) + ' → ' + bi(routeValueLabel(key, value)),
    ].join(' · ')
  }
  return bi(labels.hypothetical)
})
function clearSelection(): void {
  chosen.value = undefined
  limit.value = nextPage
  failure.value = undefined
}
function switchTo(source?: WalkNote): void {
  sourceVersion++
  preview.value = []
  observedMenu.value = undefined
  guideSource.value = undefined
  fromResumed.value = false
  start.value = source
  replacementRevision.value = savedRevision.value
  clearSelection()
}
function selectMenu(menu: RouteContext): void {
  if (props.resumed) {
    switchTo()
    fromResumed.value = true
    preview.value = [menuPreview(menu, props.resumed.facts)]
  } else if (menu.constraints?.length) {
    switchTo()
    observedMenu.value = menu
  } else switchTo(beginScriptWalk(menu))
  guideSource.value = props.guideMenus
}
function startAtPosition(): void {
  const resumed: MapReading['resumed'] = props.resumed
  if (resumed?.kind === 'stage' && props.point !== undefined && resumed.stops[0]) {
    const position: string | undefined = stablePosition(props.point)
    if (position) {
      fromResumed.value = true
      preview.value = [stagePreview(position, resumed.stops[0], runConditions.value, resumed.facts)]
    }
  } else if (menus.value[0]) selectMenu(menus.value[0])
}
function toggle(event: Event): void {
  open.value = (event.target as HTMLDetailsElement).open
  if (!open.value || start.value || observedMenu.value || preview.value.length) return
  if (
    props.resumed ||
    !saved.value ||
    (atMap.value && !menus.value.some((menu: RouteContext): boolean => menu.menu === saved.value?.cursor))
  )
    startAtPosition()
}
watch([(): number | undefined => props.point, (): MapReading['resumed'] => props.resumed], (): void => {
  switchTo()
  if (open.value) startAtPosition()
})
watch(
  (): Props['guideMenus'] => props.guideMenus,
  (next?: readonly RouteContext[], prior?: readonly RouteContext[]): void => {
    if (waitingForGuide.value) return
    const previous: readonly RouteContext[] | undefined = guideSource.value ?? prior
    if (
      next &&
      previous &&
      next.length === previous.length &&
      next.every((menu: RouteContext, index: number): boolean => {
        const before: RouteContext = previous[index]!
        return (
          menu.menu === before.menu &&
          menu.position === before.position &&
          menu.origin === before.origin &&
          sameFacts(menu.facts, before.facts) &&
          JSON.stringify(menu.constraints ?? []) === JSON.stringify(before.constraints ?? [])
        )
      })
    )
      return
    if (!guideSource.value && (!open.value || saved.value || start.value || preview.value.length)) return
    switchTo()
    startAtPosition()
  },
)
watch(savedRevision, (): void => {
  if (!usesSaved.value || busy.value) return
  const wasInspecting: boolean = !!chosen.value || !!preview.value.length
  switchTo()
  if (wasInspecting) failure.value = 'conflict'
})
watch((): number => prefs.level, clearSelection)
function selectAction(action: AvailableAction): void {
  const current: boolean = chosen.value?.operationId === action.operationId
  clearSelection()
  if (!current) chosen.value = action
}
function forward(turn: ScriptTurn): void {
  if (!frame.value) return
  preview.value = [...preview.value, previewTurn(frame.value, turn)]
  clearSelection()
}
function previous(): void {
  preview.value = preview.value.slice(0, -1)
  if (!preview.value.length) fromResumed.value = false
  clearSelection()
}
function resetPreview(): void {
  preview.value = []
  fromResumed.value = false
  clearSelection()
}
function reviewReplacement(): void {
  replacementRevision.value = savedRevision.value
  resetPreview()
}
function explore(changes: MapConditions): void {
  const here: RouteContext | undefined = context.value
  if (!here) return
  preview.value = [...preview.value, menuPreview(here, changes)]
  clearSelection()
}
async function save(next: WalkNote): Promise<void> {
  if (
    busy.value ||
    replacementChanged.value ||
    unreadableRecord.value ||
    waitingForGuide.value ||
    observedMenu.value ||
    preview.value.length
  )
    return
  const version: number = sourceVersion
  const expected: WalkNote | undefined = saved.value
  const priorIssue: typeof storageIssue.value = storageIssue.value
  busy.value = true
  failure.value = undefined
  try {
    const committed: boolean = await commitWalk(
      scriptWalkKey,
      expected,
      next,
      undefined,
      undefined,
      'confirm',
    )
    if (version !== sourceVersion) return
    if (committed) switchTo()
    else {
      const issue: typeof storageIssue.value = storageIssue.value
      const storageFailed: boolean =
        issue !== priorIssue && issue?.status === 'failed' && expected?.revision === savedRevision.value
      const status: ScriptFailure = storageFailed ? 'failed' : 'conflict'
      if (status === 'conflict' && usesSaved.value) switchTo()
      failure.value = status
    }
  } finally {
    busy.value = false
  }
}
function confirm(turn: ScriptTurn): void {
  if (turn.result.preview || replacementChanged.value || observedMenu.value || preview.value.length) return
  const current: WalkNote = note.value
  try {
    const next: WalkNote = confirmScriptTurn(current, turn)
    if (next === current) failure.value = 'invalid'
    else void save(next)
  } catch {
    failure.value = 'invalid'
  }
}
function rewind(count: number): void {
  if (saved.value && !start.value) void save(rewindScriptWalk(saved.value, count))
}
function menuLabel(menu: RouteContext): string {
  const choice: AvailableAction | undefined = readableActions(menu, prefs.level)[0]
  return choice ? bi(optionLabel(choice.option)) : bi(labels.next)
}
function chapterTitle(position: string): string {
  const point: number = positionIndex(position)!
  return localName(vertices[point]!.key)
}
function stageLabel(outcome: ActionOutcome): string {
  const name: Pair | undefined = routeStageNames[outcome.stop.ref]
  if (outcome.stop.kind === 'ending') return bi(labels.end)
  if (name) return bi(name)
  if (outcome.stop.kind === 'chapter') return bi(labels.chapter) + ' · ' + chapterTitle(outcome.destination)
  if (outcome.stop.kind === 'stage') return bi(labels.stage)
  const current: RouteFrame = previewTurn(frame.value!, {
    source: context.value!.menu,
    occurrence: context.value!.occurrence,
    result: outcome,
  })
  return bi(labels.next) + ' · ' + menuLabel(current.context)
}
function fieldLabel(key: string): string | undefined {
  const chapter: string | undefined = encounterKey(key)
  if (chapter && atTier(chapter, prefs.level)) {
    return prefs.lang === 'zh' ? '本轮遇过' + localName(chapter) : 'Encountered ' + localName(chapter)
  }
  const label: Pair | undefined = routeFactNames[key]
  if (label) return bi(label)
}
function assumptions(result: ActionOutcome): string[] {
  const details: string[] = []
  for (const [key, value] of Object.entries(result.assumptions)) {
    const name: string | undefined = fieldLabel(key)
    if (name && value !== undefined) details.push(name + ' · ' + bi(routeValueLabel(key, value)))
  }
  for (const test of result.constraints) {
    const name: string | undefined = fieldLabel(test.name)
    if (!name) continue
    if (test.truthy !== undefined) {
      details.push(name + ' · ' + bi(routeValueLabel(test.name, test.truthy)))
      continue
    }
    const value: MapValue | undefined = test.min ?? test.max ?? test.value
    if (value === undefined) continue
    const qualifier: Pair = test.exclude ? labels.exclude : test.min !== undefined ? labels.min : labels.max
    details.push(name + ' · ' + bi(qualifier) + ' ' + bi(routeValueLabel(test.name, value)))
  }
  return details
}
function resultEvents(result: ActionOutcome): string[] {
  const items: string[] = []
  for (const id of result.events) {
    const memory: Memory | undefined = memories.get(id)
    const award: Achievement | undefined = achievements.get(id)
    if (memory && visibleMemory(memory, prefs.level) && eventReadable({ kind: 'memory', id }))
      items.push(goalLabel({ kind: 'memory', id }))
    if (award && visibleAward(award, prefs.level) && eventReadable({ kind: 'achievement', id }))
      items.push(bi(award.title))
  }
  return items
}
const voiceKeys: Readonly<Record<string, string>> = forks.voices.byName
function nextVoices(result: ActionOutcome): string[] {
  const names: Set<string> = new Set()
  for (const [key, value] of Object.entries(result.after)) {
    if (value === context.value?.facts[key] || typeof value !== 'string' || !key.endsWith('Voice')) continue
    const voice: Voice | undefined = voices.find((entry: Voice): boolean => entry.key === voiceKeys[value])
    if (voice && atTier(voice.key, prefs.level)) names.add(bi(voice.title))
  }
  return [...names]
}
function stats(facts: MapConditions): string[] {
  const list: string[] = []
  for (const key of [
    'deliveries',
    'deliveryMinimum',
    'emptyReturns',
    'fightRound',
    'fightResistance',
    'fightViolence',
    'cruelMirrorReplies',
    'blade',
  ]) {
    const value: MapValue | undefined = facts[key]
    if (value === undefined || (!value && key !== 'blade')) continue
    list.push(bi(routeFactNames[key]!) + ' · ' + bi(routeValueLabel(key, value)))
  }
  return list
}
</script>

<template>
  <details
    v-if="!atMap || menus.length || resumed?.kind === 'stage' || saved || unreadableRecord"
    class="map-disclosure route-choices"
    data-route-choices
    @toggle="toggle"
  >
    <summary>{{ bi(labels.open) }}</summary>
    <div v-if="open" class="route-choices-body">
      <p class="route-choices-note">{{ bi(labels.note) }}</p>
      <div class="route-choices-tools">
        <button
          v-if="saved && (start || observedMenu || preview.length)"
          type="button"
          class="small-link"
          data-script-resume
          @click="switchTo()"
        >
          {{ bi(labels.recorded) }}
        </button>
        <button
          v-if="saved || start || observedMenu"
          type="button"
          class="small-link"
          data-script-new
          @click="switchTo(fresh)"
        >
          {{ bi(labels.opening) }}
        </button>
      </div>
      <details
        v-if="menus.length > 1 || (menus[0] && menus[0].menu !== context?.menu)"
        class="map-disclosure"
      >
        <summary>{{ bi(atMap ? labels.select : labels.guide) }} · {{ menus.length }}</summary>
        <div class="route-choices-list">
          <button
            v-for="menu of menus"
            :key="menu.menu"
            type="button"
            :data-script-menu="menu.menu"
            :aria-pressed="menu.menu === context?.menu"
            @click="selectMenu(menu)"
          >
            {{ menuLabel(menu) }}
          </button>
        </div>
      </details>
      <p v-if="problem" role="alert" data-script-problem>{{ bi(problem) }}</p>
      <button
        v-if="replacementChanged && !unreadableRecord"
        type="button"
        class="small-link"
        data-script-review
        :disabled="busy"
        @click="reviewReplacement"
      >
        {{ bi(labels.reviewReplacement) }}
      </button>
      <p v-if="waitingForGuide" role="status">{{ bi(labels.waitForGuide) }}</p>
      <p v-else-if="!frame || !context" role="alert">{{ bi(labels.invalid) }}</p>
      <p v-else-if="!readable" role="status">{{ t('protected') }}</p>
      <template v-else>
        <div class="route-choices-head" aria-live="polite">
          <strong>{{ boundary ? stageLabel(boundary) : chapterTitle(context.position) }}</strong>
          <small
            >{{ bi(preview.length || observedMenu ? labels.previewing : labels.count) }}
            <template v-if="preview.length || !observedMenu">
              · {{ preview.length || note.history.length }}</template
            ></small
          >
        </div>
        <p v-if="observedMenu" class="route-choices-note">{{ bi(labels.observedGuide) }}</p>
        <p v-if="stats(projectedFacts(context)).length" class="route-choices-note">
          {{ stats(projectedFacts(context)).join(' / ') }}
        </p>
        <button
          v-if="location !== undefined && location !== point"
          type="button"
          class="small-link"
          data-script-map
          @click="inspect(location)"
        >
          <Glyph name="locate" :size="15" />{{ bi(labels.inspect) }} · {{ nodeTitle(location) }}
        </button>
        <div v-if="actions.length" class="route-choices-list game-options">
          <button
            v-for="action in actions"
            :key="action.operationId"
            type="button"
            class="game-choice"
            :data-script-choice="action.option"
            :aria-pressed="chosen?.operationId === action.operationId"
            @click="selectAction(action)"
          >
            {{ bi(optionLabel(action.option)) }}
            <small v-if="action.visibility === 'unknown'">{{ bi(labels.needsCheck) }}</small>
          </button>
        </div>
        <p v-else-if="!turns.length && boundary?.stop.kind !== 'ending'" role="status">
          {{ bi(labels.blocked) }}
        </p>
        <div v-if="turns.length" class="route-choices-results" aria-live="polite">
          <section
            v-for="(turn, index) in turns.slice(0, limit)"
            :key="index"
            class="route-result"
            :data-script-result="turn.result.stop.ref"
          >
            <template v-if="readableOperation(turn.result.destination, prefs.level)">
              <small v-for="reason of assumptions(turn.result)" :key="reason"
                >{{ bi(labels.assumption) }} · {{ reason }}</small
              >
              <strong>{{ stageLabel(turn.result) }}</strong>
              <span v-if="nextVoices(turn.result).length"
                >{{ bi(labels.voice) }} · {{ nextVoices(turn.result).join(' / ') }}</span
              >
              <span v-if="resultEvents(turn.result).length"
                >{{ bi(labels.events) }} · {{ resultEvents(turn.result).join(' / ') }}</span
              >
              <small v-if="turn.result.preview">{{ bi(labels.check) }}</small>
              <div class="route-choices-tools">
                <button type="button" class="small-link" data-script-preview @click="forward(turn)">
                  {{ bi(labels.preview) }}
                </button>
                <button
                  v-if="!turn.result.preview && !observedMenu && !preview.length"
                  type="button"
                  class="route-confirm"
                  data-script-confirm
                  :disabled="busy || replacementChanged || unreadableRecord || storageStatus === 'loading'"
                  @click="confirm(turn)"
                >
                  {{ bi(start && saved?.history.length ? labels.replace : labels.confirm) }}
                </button>
              </div>
            </template>
            <p v-else>{{ t('protected') }}</p>
          </section>
          <button v-if="turns.length > limit" type="button" class="small-link" @click="limit += nextPage">
            {{ bi(labels.more) }}
          </button>
        </div>
        <div class="route-choices-tools">
          <template v-if="preview.length">
            <button type="button" class="small-link" data-script-back @click="previous">
              {{ bi(labels.previous) }}
            </button>
            <button type="button" class="small-link" @click="resetPreview">
              {{ bi(labels.return) }}
            </button>
          </template>
          <button
            v-else-if="!start && !observedMenu && note.history.length"
            type="button"
            class="small-link"
            :disabled="busy"
            data-script-undo
            @click="rewind(note.history.length - 1)"
          >
            {{ bi(labels.rewind) }}
          </button>
        </div>
        <details
          v-if="!boundary && !preview.length && (divergences.length || (atMap && facts))"
          class="map-disclosure"
        >
          <summary>{{ bi(labels.alternatives) }}</summary>
          <div class="route-choices-list">
            <button v-if="atMap && facts" type="button" @click="explore(facts)">
              {{ bi(labels.here) }} · {{ bi(labels.previewing) }}
            </button>
            <button
              v-for="key of divergences"
              :key="key"
              type="button"
              @click="explore({ [key]: !context.facts[key] })"
            >
              {{ fieldLabel(key) }} · {{ bi(routeValueLabel(key, !context.facts[key])) }}
            </button>
          </div>
        </details>
        <p v-if="difference" class="route-choices-note" role="status">{{ difference }}</p>
        <details
          v-if="!start && !observedMenu && !preview.length && note.history.length"
          class="map-disclosure"
        >
          <summary>{{ bi(labels.history) }}</summary>
          <ol class="route-history">
            <li v-for="(entry, index) in note.history" :key="index">
              <template
                v-if="entry.transition && readableOperation(entry.transition.position, prefs.level)"
              >
                {{
                  bi(
                    entry.option === 'continue'
                      ? (routeStageNames[entry.menu] ?? labels.stage)
                      : optionLabel(entry.option),
                  )
                }}
                <button type="button" class="small-link" :disabled="busy" @click="rewind(index)">
                  {{ bi(labels.earlier) }}
                </button>
              </template>
              <span v-else>{{ t('protected') }}</span>
            </li>
          </ol>
        </details>
      </template>
    </div>
  </details>
</template>
