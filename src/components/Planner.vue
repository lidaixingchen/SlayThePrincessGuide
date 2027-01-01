<script lang="ts">
import { ref as persistentRef, shallowRef as persistentShallowRef, watch as watchReading } from 'vue'
import type { Ref as PersistentRef, ShallowRef as PersistentShallowRef } from 'vue'
import type { Run as RecordedRun } from '../domain/planner.ts'
import { prefs as plannerPrefs } from '../state.ts'

interface RunEdit {
  before: RecordedRun
  after: number
}
const savedEdit: PersistentShallowRef<RunEdit | null> = persistentShallowRef(null)
const savingRun: PersistentRef<boolean> = persistentRef(false)
const revealed: PersistentRef<boolean> = persistentRef(false)
watchReading(
  [(): string => plannerPrefs.reading.mode, (): number => plannerPrefs.level],
  (): void => {
    revealed.value = false
  },
  { flush: 'sync' },
)
</script>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { Ref, ComputedRef } from 'vue'
import { roots, branches, cell, states, outcomes, achievements, ordered } from '../domain/catalog.ts'
import { logo } from '../media.ts'
import { activatesRow } from '../row-action.ts'
import type { Chapter, Outcome } from '../domain/catalog.ts'
import {
  startRun,
  blankRun,
  buildItinerary,
  canUse,
  record,
  forecast,
  deliveryKnowledge,
  deliveryPositions,
  firstVessel,
  suggest,
  used,
  CAPACITY,
  LAST_EMPTY,
  full,
  matchesState,
  openingAlternative,
  emptyKey,
  deliveryCount,
  runStatus,
  runCount,
  setCruelReplies,
  entryAvailability,
  editSlots,
} from '../domain/planner.ts'
import type {
  DeliveryPosition,
  Ending,
  Run,
  Status,
  Slot,
  Forecast,
  Suggestion,
  ActiveRoute,
  EntryAvailability,
} from '../domain/planner.ts'
import {
  activeRouteLabel,
  deliveryCountText,
  plannerLabels,
  plannerStatus,
  runControls,
} from '../i18n/planner.ts'
import { entryHint, entryLabel } from '../game-progress.ts'
import { commitRun, runRevision, storageStatus } from '../progress-store.ts'
import {
  t,
  bi,
  prefs,
  run,
  hasGameProgress,
  hasBack,
  historyStep,
  view,
  localName,
  progress,
  preview,
  level,
  openModal,
  page,
  openReference,
  uiText,
  showGroup,
} from '../state.ts'
import type { PlanTab } from '../state.ts'
import Glyph from './Glyph.vue'
import ToolButton from './ToolButton.vue'
import CheckMark from './CheckMark.vue'
import CollectionPlans from './CollectionPlans.vue'
import ReturnGuide from './ReturnGuide.vue'
import AchievementIcon from './AchievementIcon.vue'

const endingBadges: Record<Ending, string> = {
  good: 'ACH_GOOD',
  oblivion: 'ACH_END_VOID',
  annihilation: 'ACH_ALONE',
  liberation: 'ACH_END_FREE1',
  leave: 'ACH_END_CABIN',
  loop: 'ACH_END_LOOP',
  slay: 'ACH_END_SLAY',
  slay_whoops: 'ACH_END_SLAY_ALT',
}
const tabs: PlanTab[] = ['currentRun', 'plans', 'collection']
const showPlanner: ComputedRef<boolean> = computed(
  (): boolean => prefs.level === 4 && (prefs.reading.mode === 'full' || revealed.value),
)
function revealPlanner(): void {
  level(4)
  revealed.value = true
}
function currentOrigin(active?: ActiveRoute): string {
  return active ? active.origin : roots[0]!.key
}
const source: Ref<string> = ref(currentOrigin(run.value.active))
const entry: Ref<string> = ref(run.value.active?.key ?? source.value)
const targets: ComputedRef<Chapter[]> = computed((): Chapter[] =>
  ordered.filter((g: Chapter): boolean =>
    branches.some((o: Outcome): boolean => o.key === g.key && o.origins.includes(source.value)),
  ),
)
const choices: ComputedRef<Outcome[]> = computed((): Outcome[] =>
  branches.filter(
    (o: Outcome): boolean =>
      o.key === entry.value && o.origins.includes(source.value) && matchesState(run.value, o),
  ),
)
const picked: Ref<string> = ref(choices.value[0]?.id ?? '')
const option: ComputedRef<Outcome | undefined> = computed(
  (): Outcome | undefined =>
    choices.value.find((choice: Outcome): boolean => choice.id === picked.value) ?? choices.value[0],
)
const restrict: Ref<boolean> = ref(false)
const confirm: Ref<'new' | 'clear' | null> = ref(null)
const confirmRevision: Ref<number> = ref(0)
const canWriteRun: ComputedRef<boolean> = computed(
  (): boolean => !savingRun.value && storageStatus.value === 'ready',
)
const undo: ComputedRef<RunEdit | null> = computed((): RunEdit | null =>
  savedEdit.value?.after === runRevision.value ? savedEdit.value : null,
)
const completed: ComputedRef<Forecast> = computed((): Forecast => forecast(run.value))
const status: ComputedRef<Status> = computed((): Status => canUse(run.value, source.value, entry.value))
const availability: ComputedRef<EntryAvailability> = computed(
  (): EntryAvailability => entryAvailability(run.value, source.value, entry.value),
)
const hasEntryAdvice: ComputedRef<boolean> = computed(
  (): boolean =>
    availability.value.state === 'unknown' ||
    availability.value.reason === 'used' ||
    availability.value.reason === 'shared',
)
const locks: ComputedRef<string[]> = computed((): string[] => [...new Set(used(run.value))])
const missing: ComputedRef<string[]> = computed((): string[] =>
  states
    .filter((o: Outcome): boolean => !progress.value.vessels.includes(o.state))
    .map((o: Outcome): string => o.state),
)
const itinerary: ComputedRef<Run[]> = computed((): Run[] =>
  view.collect ? [] : buildItinerary(missing.value, run.value),
)
const RECOMMENDATIONS: number = 4
const next: ComputedRef<Suggestion[]> = computed((): Suggestion[] =>
  suggest(run.value, missing.value, restrict.value).slice(0, RECOMMENDATIONS),
)
const cruel: ComputedRef<number | null> = computed((): number | null => runCount(run.value, 'cruel'))
const empty: ComputedRef<number | null> = computed((): number | null => runCount(run.value, 'empty'))
const delivered: ComputedRef<number> = computed((): number => deliveryCount(run.value))
const openSlotText: ComputedRef<string> = computed((): string =>
  deliveryKnowledge(run.value).deliveries === undefined
    ? bi(plannerLabels.unknownDelivery)
    : t('placeholder'),
)
const positions: ComputedRef<DeliveryPosition[]> = computed((): DeliveryPosition[] => {
  const cells: DeliveryPosition[] = deliveryPositions(run.value)
  while (cells.length < CAPACITY) cells.push({ order: cells.length + 1 })
  return cells
})
function deliverySummary(current: Run): string {
  const total: number | undefined = deliveryKnowledge(current).deliveries
  return total === undefined ? bi(deliveryCountText(current)) : uiText(total, CAPACITY)
}
const mirrors: ComputedRef<number[]> = computed((): number[] => {
  const limit: number = Math.min(CAPACITY - 1, delivered.value)
  const counts: number[] = Array.from({ length: limit + 1 }, (_: unknown, count: number): number => count)
  if (cruel.value !== null && cruel.value > limit) counts.push(cruel.value)
  return counts
})
const steps: ComputedRef<DeliveryPosition[]> = computed((): DeliveryPosition[] =>
  positions.value.slice(completed.value.special ? 1 : 0, delivered.value).reverse(),
)
const orderKnown: ComputedRef<boolean> = computed((): boolean =>
  steps.value.every((step: DeliveryPosition): boolean => step.order !== undefined),
)
const redCount: ComputedRef<number> = computed(
  (): number => steps.value.filter(({ slot }: DeliveryPosition): boolean => !!slot?.red).length,
)
const endOfRun: ComputedRef<boolean> = computed((): boolean => full(run.value) || emptyKey(run.value))
const stateName = (item: Outcome): string =>
  states.filter((o: Outcome): boolean => o.key === item.key).length > 1
    ? localName(item.key) + ' · ' + bi(item.title)
    : localName(item.key)
const summary = (slot: Slot): string => (slot.certain ? bi(outcomes.get(slot.id)!.title) : t('unresolved'))
const blockedNames: ComputedRef<string> = computed((): string =>
  completed.value.blocked.map((s: Slot): string => localName(s.key)).join(' / '),
)
const lockLast: ComputedRef<boolean> = computed(
  (): boolean => delivered.value === 1 && run.value.away.includes('stranger'),
)
async function replace(nextRun: Run, revision: number = runRevision.value): Promise<void> {
  if (!canWriteRun.value) return
  const before: Run = run.value
  savingRun.value = true
  const result: Awaited<ReturnType<typeof commitRun>> = await commitRun(revision, nextRun)
  savingRun.value = false
  if (result.status === 'saved') {
    if (result.value !== revision) savedEdit.value = { before, after: result.value }
    confirm.value = null
  } else if (result.status === 'conflict') confirm.value = null
}
async function restore(): Promise<void> {
  const previous: RunEdit | null = undo.value
  if (!previous || !canWriteRun.value) return
  savingRun.value = true
  const result: Awaited<ReturnType<typeof commitRun>> = await commitRun(previous.after, previous.before)
  savingRun.value = false
  if (result.status !== 'failed') savedEdit.value = null
  confirm.value = null
}
function reset(): void {
  if (confirm.value === 'new') void replace(startRun(), confirmRevision.value)
  else {
    confirm.value = 'new'
    confirmRevision.value = runRevision.value
  }
}
function clearRun(): void {
  if (confirm.value === 'clear') void replace(blankRun(), confirmRevision.value)
  else {
    confirm.value = 'clear'
    confirmRevision.value = runRevision.value
  }
}
function cancelClosedManagement(event: Event): void {
  if (!(event.currentTarget as HTMLDetailsElement).open) confirm.value = null
}
function recordPicked(): void {
  if (hasGameProgress.value && status.value === 'open' && option.value)
    replace(record(run.value, option.value.id, source.value))
}
function remove(slot: Slot): void {
  const slots: Slot[] = run.value.slots.filter((current: Slot): boolean => current !== slot)
  replace(editSlots(run.value, slots))
}
function move(slot: Slot, by: number): void {
  const slots: Slot[] = run.value.slots.slice()
  const i: number = slots.indexOf(slot)
  slots.splice(i, 1)
  slots.splice(i + by, 0, slot)
  replace(editSlots(run.value, slots))
}
function chooseOrigin(): void {
  entry.value =
    run.value.active &&
    targets.value.some((chapter: Chapter): boolean => chapter.key === run.value.active?.key)
      ? run.value.active.key
      : source.value
  chooseEntry()
}
function chooseEntry(): void {
  picked.value = choices.value[0]?.id ?? ''
}
function chooseSuggestion(suggestion: Suggestion): void {
  source.value = suggestion.origin
  entry.value = suggestion.key
  picked.value = suggestion.id
}
function changeCruel(event: Event): void {
  if (!hasGameProgress.value) return
  const choice: string = (event.currentTarget as HTMLSelectElement).value
  replace(setCruelReplies(run.value, choice === '' ? null : Number(choice)))
}
function inspectPlan(plan: Run): void {
  const nextSlot: Slot | undefined =
    plan.slots.find(
      (slot: Slot): boolean =>
        !run.value.slots.some(
          (existing: Slot): boolean => existing.id === slot.id && existing.origin === slot.origin,
        ),
    ) ?? plan.slots[0]
  if (nextSlot) slotInfo(nextSlot)
}
function goal(id: string): void {
  preview({ kind: 'achievement', id })
}
function slotInfo(s: Slot): void {
  if (s.certain && s.origin) preview({ kind: 'memory', id: outcomes.get(s.id)!.cell, origin: s.origin })
  else if (prefs.reading.mode === 'full') showGroup(s.key, 'guide', s.origin)
}
const chapterAvailability = (key: string): string =>
  entryLabel(entryAvailability(run.value, source.value, key), key)
const slotOriginLabel = (slot: Slot): string =>
  slot.origin ? localName(slot.origin) : bi(plannerLabels.unknownOrigin)
watch(
  [(): PlanTab => view.planTab, runRevision],
  (): void => {
    confirm.value = null
  },
  { flush: 'sync' },
)
watch(
  (): ActiveRoute | undefined => run.value.active,
  (active: ActiveRoute | undefined): void => {
    if (active) {
      source.value = currentOrigin(active)
      entry.value = active.key
      chooseEntry()
    }
  },
  { flush: 'sync' },
)
</script>
<template>
  <div class="page-title">
    <h1>{{ t('plan') }}</h1>
  </div>
  <section v-if="!showPlanner" class="empty">
    <Glyph name="lock" :size="30" />
    <h2>{{ t('protected') }}</h2>
    <p>{{ t('phaseNotice') }}</p>
    <button class="action" data-reveal-planner @click="revealPlanner">{{ t('showAll') }}</button>
  </section>
  <template v-else>
    <div class="under-tabs planner-tabs">
      <button
        v-for="tab in tabs"
        :key="tab"
        :data-plan-tab="tab"
        :aria-pressed="view.planTab === tab"
        @click="view.planTab = tab"
      >
        {{ t(tab) }}
      </button>
    </div>
    <section v-if="view.planTab === 'currentRun' && !hasGameProgress" class="progress-setup">
      <div class="line-heading">
        <h2 id="current-run" data-plan-section data-run-status="unrecorded">
          {{ bi(plannerStatus.unrecorded) }}
        </h2>
        <button class="small-link" @click="openReference('endingRules')">{{ t('endingRules') }}</button>
      </div>
      <p>{{ bi(confirm ? runControls.startScope : plannerLabels.startToRecord) }}</p>
      <div class="row-opts progress-setup-actions">
        <button class="action ink" :disabled="!canWriteRun" @click="reset">
          <Glyph name="bookmark" :size="17" />{{
            bi(confirm ? plannerLabels.confirmStart : plannerLabels.newGame)
          }}
        </button>
        <button v-if="confirm" class="small-link" :disabled="savingRun" @click="confirm = null">
          {{ t('cancel') }}
        </button>
        <button v-if="!confirm && undo" class="small-link" :disabled="!canWriteRun" @click="restore">
          <Glyph name="undo" :size="14" />{{ t('undo') }}
        </button>
        <button v-if="!confirm" class="action" :disabled="savingRun" @click="openModal('progress')">
          <Glyph name="upload" :size="17" />{{ bi(plannerLabels.importGame) }}
        </button>
        <button v-if="!confirm" class="small-link" @click="hasBack ? historyStep(-1) : page('map')">
          {{ bi(plannerLabels.backToGuide) }} <Glyph name="right" :size="14" />
        </button>
      </div>
      <p class="fine">{{ bi(plannerLabels.localOnly) }}</p>
      <ReturnGuide planner />
    </section>
    <template v-else-if="view.planTab === 'currentRun'">
      <div class="plan-top">
        <div>
          <h2 id="current-run" data-plan-section :data-run-status="runStatus(run)">
            {{ bi(plannerStatus[runStatus(run)]) }}
          </h2>
          <p class="fine">{{ t('delivered') }} · {{ deliverySummary(run) }}</p>
        </div>
      </div>
      <div class="planner-columns run-actions">
        <section>
          <template v-if="!endOfRun">
            <h2 id="deliveries" data-plan-section>{{ bi(runControls.deliveryRoute) }}</h2>
            <p v-if="run.active" class="fine" data-active-route>
              <strong>{{ bi(activeRouteLabel(run.active)) }} · {{ localName(run.active.key) }}</strong>
              {{ t('activeAdvice') }}
            </p>
            <div class="plan-pickers">
              <label
                >{{ t('part2')
                }}<select
                  v-model="source"
                  data-pick="origin"
                  :disabled="!!run.active?.origin && !openingAlternative(run)"
                  @change="chooseOrigin"
                >
                  <option v-if="run.active && !run.active.origin" value="" disabled>
                    {{ bi(plannerLabels.pickOrigin) }}
                  </option>
                  <option v-for="g in roots" :key="g.key" :value="g.key">
                    {{ bi(g.title) }}{{ locks.includes(g.key) ? ' · ' + t('used') : '' }}
                  </option>
                </select></label
              >
              <label
                >{{ t('chapter')
                }}<select v-model="entry" data-pick="chapter" @change="chooseEntry">
                  <option v-for="g in targets" :key="g.key" :value="g.key">
                    {{ chapterAvailability(g.key) }}
                  </option>
                </select></label
              >
              <label
                >{{ t('chooseOutcome')
                }}<select v-model="picked" data-pick="outcome">
                  <option v-for="o in choices" :key="o.id" :value="o.id">
                    {{ bi(o.title) }}{{ o.red ? ' · ' + t('red') : '' }}
                  </option>
                </select></label
              >
            </div>
            <p
              v-if="hasEntryAdvice"
              id="delivery-entry-advice"
              class="fine"
              :data-entry-availability="availability.state"
            >
              {{ entryHint(availability) }}
            </p>
          </template>
          <div v-if="!endOfRun || undo" class="row-opts run-commit">
            <button
              v-if="!endOfRun"
              class="action ink"
              data-deliver
              :aria-describedby="hasEntryAdvice ? 'delivery-entry-advice' : undefined"
              :disabled="!canWriteRun || status !== 'open' || !option"
              @click="recordPicked"
            >
              <Glyph name="plus" :size="17" />{{ t(status === 'open' ? 'addVessel' : status) }}
            </button>
            <button v-if="undo" class="small-link" :disabled="!canWriteRun" @click="restore">
              <Glyph name="undo" :size="14" />{{ t('undo') }}
            </button>
          </div>
          <div class="run-flags">
            <p>
              {{ t('entered') }} <span>{{ locks.map(localName).join(' · ') || t('none') }}</span>
            </p>
            <p>
              {{ t('returnCount') }}
              <strong data-empty-count>{{
                empty === null ? bi(plannerLabels.unknownCount) : uiText(empty, LAST_EMPTY)
              }}</strong>
            </p>
          </div>
          <div class="plan-goal" v-if="!endOfRun && option">
            <p>{{ bi(cell(option.cell).goal) }}</p>
            <button class="small-link" @click="showGroup(option.key, 'guide', source)">
              {{ t('routeSteps') }}<Glyph name="right" :size="14" />
            </button>
          </div>
        </section>
        <section v-if="!endOfRun">
          <div class="line-heading">
            <h2 id="recommendations" data-plan-section>{{ t('recommend') }}</h2>
            <label class="check-text"
              ><input v-model="restrict" type="checkbox" />{{ t('targetRed') }}</label
            >
          </div>
          <p class="fine">{{ t('suggestInfo') }}</p>
          <div class="next-pick" v-for="n in next" :key="n.id">
            <button :data-goal="n.cell" @click="preview({ kind: 'memory', id: n.cell, origin: n.origin })">
              <strong>{{ localName(n.key) }}</strong
              ><small>{{ localName(n.origin) }} · {{ bi(n.title) }}</small>
              <small v-if="entryAvailability(run, n.origin, n.key).state !== 'open'">{{
                entryHint(entryAvailability(run, n.origin, n.key))
              }}</small>
            </button>
            <ToolButton
              :label="bi(plannerLabels.selectDelivery) + ' · ' + localName(n.key)"
              icon="right"
              @click="chooseSuggestion(n)"
            />
          </div>
          <p class="fine" v-if="!next.length">{{ t('noSuggestion') }}</p>
        </section>
      </div>
      <p v-if="run.unresolvedSlots" class="fine">
        {{ bi(plannerLabels.unresolvedDeliveries).replace('{count}', String(run.unresolvedSlots)) }}
      </p>
      <div class="slots">
        <div v-for="({ order, slot }, i) in positions" :key="i" :class="['plan-slot', { filled: slot }]">
          <small class="slot-index">{{ order ?? '·' }}</small>
          <template v-if="slot">
            <button class="slot-info" :data-goal="outcomes.get(slot.id)?.cell" @click="slotInfo(slot)">
              <img :src="logo(slot.key)" alt="" />
              <strong>{{ localName(slot.key) }}</strong>
              <span>{{ summary(slot) }}</span>
              <small>{{ slotOriginLabel(slot) }}</small>
              <small :class="{ red: slot.red }">{{
                order === 1 && completed.special ? t('skip') : t(slot.red ? 'red' : 'normal')
              }}</small>
            </button>
            <div class="slot-controls">
              <ToolButton
                :disabled="!canWriteRun || slot === run.slots[0]"
                icon="left"
                :label="t('earlier')"
                :size="14"
                @click="move(slot, -1)"
              />
              <ToolButton
                :disabled="!canWriteRun || lockLast"
                icon="close"
                :label="t(lockLast ? 'strangerFirst' : 'remove')"
                :size="14"
                @click="remove(slot)"
              />
              <ToolButton
                :disabled="!canWriteRun || slot === run.slots.at(-1)"
                icon="right"
                :label="t('later')"
                :size="14"
                @click="move(slot, 1)"
              />
            </div>
          </template>
          <div v-else class="slot-empty">
            <Glyph name="heart" :size="32" />
            <span>{{ i < delivered ? bi(plannerLabels.unresolvedDelivery) : openSlotText }}</span>
          </div>
        </div>
      </div>
      <ReturnGuide planner :planned-key="entry" :planned-origin="source" />
      <details class="run-fold" data-run-forecast :open="endOfRun">
        <summary id="run-forecast" data-plan-section>{{ bi(runControls.forecast) }}</summary>
        <p class="fine">{{ bi(runControls.forecastNote) }}</p>
        <div class="planner-columns">
          <section>
            <div class="line-heading">
              <h2>{{ t('replies') }}</h2>
              <span v-if="!run.unresolvedSlots">{{ redCount }} / {{ steps.length }}</span>
            </div>
            <p class="fine">{{ t('reverseOrder') }}</p>
            <div v-if="orderKnown" class="rounds">
              <span v-for="{ slot, order } in steps" :key="order" :class="{ red: slot?.red }">{{
                slot ? localName(slot.key) : bi(plannerLabels.unknownCount)
              }}</span>
            </div>
            <p v-else class="fine">{{ bi(plannerLabels.unknownOrder) }}</p>
            <p v-if="completed.blocked.length" class="restriction">
              {{ t('blockedBy') }} · {{ blockedNames }}
            </p>
            <p v-else-if="run.slots.length && completed.eligible" class="red fine">{{ t('redReady') }}</p>
            <p class="fine">{{ t('mirrorNote') }}</p>
            <button class="small-link" @click="openReference('redRules')">
              <Glyph name="scroll" />{{ t('redRules') }}
            </button>
          </section>
          <section>
            <div class="line-heading">
              <h2>{{ t('ending') }}</h2>
              <button class="small-link" @click="openReference('endingRules')">
                {{ t('endingRules') }}
              </button>
            </div>
            <div class="forecast">
              <strong v-if="firstVessel(run)">
                {{ t(completed.special ? 'special' : 'regular') }}
              </strong>
              <p class="fine" v-if="!endOfRun">{{ t('requiredFive') }}</p>
              <button
                v-for="end in completed.endings"
                :key="end"
                :data-ending="end"
                :data-goal="endingBadges[end]"
                @click="goal(endingBadges[end])"
              >
                <AchievementIcon :id="endingBadges[end]" size="small" /><span>{{ t(end) }}</span
                ><Glyph name="right" :size="15" />
              </button>
              <template v-if="completed.possibleEndings.length">
                <p class="fine">{{ bi(plannerLabels.possibleEndings) }}</p>
                <button
                  v-for="end in completed.possibleEndings"
                  :key="end"
                  :data-ending="end"
                  data-ending-state="unknown"
                  :data-goal="endingBadges[end]"
                  @click="goal(endingBadges[end])"
                >
                  <AchievementIcon :id="endingBadges[end]" size="small" /><span>{{ t(end) }}</span>
                  <Glyph name="right" :size="15" />
                </button>
              </template>
            </div>
            <p class="fine">{{ t('returnAdvice') }}</p>
            <p class="fine" v-if="empty !== null && empty < LAST_EMPTY && completed.canReturn">
              {{ bi(plannerLabels.nextEmptyThreshold).replace('{count}', String(empty + 1)) }}
            </p>
          </section>
        </div>
      </details>
      <details class="run-fold" data-run-replies :open="endOfRun">
        <summary>{{ bi(runControls.recordReplies) }}</summary>
        <p class="fine">{{ bi(runControls.recordRepliesNote) }}</p>
        <label class="mirror-setting">
          {{ t('mirror') }}
          <select :value="cruel ?? ''" :disabled="!canWriteRun" data-pick="cruel" @change="changeCruel">
            <option value="">{{ bi(plannerLabels.unknownCount) }}</option>
            <option v-for="n in mirrors" :key="n" :value="n">{{ n }}</option>
          </select>
        </label>
      </details>
      <details class="run-fold" data-run-management @toggle="cancelClosedManagement">
        <summary>{{ bi(runControls.manage) }}</summary>
        <p class="fine" v-if="confirm">
          {{ bi(runControls[confirm === 'new' ? 'newScope' : 'clearScope']) }}
        </p>
        <div class="row-opts">
          <button v-if="confirm" class="small-link" :disabled="savingRun" @click="confirm = null">
            {{ t('cancel') }}
          </button>
          <button
            v-if="confirm !== 'clear'"
            :class="confirm === 'new' ? 'action ink' : 'action'"
            :disabled="!canWriteRun"
            @click="reset"
          >
            {{ t(confirm === 'new' ? 'confirmRun' : 'newRun') }}
          </button>
          <button
            v-if="confirm !== 'new'"
            :class="confirm === 'clear' ? 'action ink' : 'small-link'"
            :disabled="!canWriteRun"
            @click="clearRun"
          >
            {{ t(confirm === 'clear' ? 'confirmClearRun' : 'clearCurrentRun') }}
          </button>
        </div>
      </details>
    </template>
    <template v-else-if="view.planTab === 'plans'">
      <div class="segmented plan-mode">
        <button :aria-pressed="!view.collect" @click="view.collect = false">{{ t('byForm') }}</button>
        <button data-collection-plan :aria-pressed="!!view.collect" @click="view.collect = true">
          {{ t('byGoals') }}
        </button>
      </div>
      <CollectionPlans v-if="view.collect" />
      <template v-else>
        <p class="plan-copy">{{ t('itineraryInfo') }}</p>
        <p class="save-box plan-save"><Glyph name="bookmark" />{{ t('saveAdvice') }}</p>
        <p class="empty" v-if="!itinerary.length">{{ t('everyForm') }}</p>
      </template>
      <div v-for="(plan, j) in itinerary" :key="j" class="itinerary">
        <div class="line-heading">
          <h2 :id="'itinerary-run-' + (j + 1)" data-plan-section>{{ t('run') }} {{ j + 1 }}</h2>
          <small>{{ deliverySummary(plan) }}</small>
          <button v-if="plan.slots.length" class="small-link" @click="inspectPlan(plan)">
            {{ bi(plannerLabels.lookupDelivery) }}
          </button>
        </div>
        <div class="schedule">
          <button
            v-for="s in plan.slots"
            :key="s.id"
            :data-goal="outcomes.get(s.id)?.cell"
            class="selectable-row"
            @click="activatesRow($event) && slotInfo(s)"
          >
            <img :src="logo(s.key)" alt="" loading="lazy" />
            <span>
              <strong>{{ localName(s.key) }}</strong>
              <small>
                <template v-if="s.origin !== s.key">{{ slotOriginLabel(s) }} · </template>{{ summary(s) }}
              </small>
            </span>
            <Glyph name="right" :size="14" class="plan-row-arrow" />
          </button>
        </div>
        <p v-if="!plan.slots.length" class="fine">{{ t('noSuggestion') }}</p>
      </div>
    </template>
    <template v-else>
      <div class="line-heading">
        <p class="plan-copy">{{ t('vesselNote') }}</p>
        <span>{{ uiText(progress.vessels.length, states.length) }}</span>
      </div>
      <div class="vessel-index">
        <div v-for="s in states" :key="s.state" class="vessel-line">
          <CheckMark kind="vessels" :id="s.state" :label="stateName(s)" />
          <h3 :id="'vessel-' + s.state" :data-plan-section="stateName(s)">
            <button
              class="vessel-preview selectable-row"
              :data-goal="s.cell"
              @click="activatesRow($event) && preview({ kind: 'memory', id: s.cell })"
            >
              <img :src="logo(s.key)" alt="" loading="lazy" />
              <span>
                <strong>{{ stateName(s) }}</strong>
                <small>{{ bi(achievements.get(s.achievement)!.title) }}</small>
              </span>
              <Glyph name="right" :size="14" class="plan-row-arrow" />
            </button>
          </h3>
        </div>
      </div>
    </template>
  </template>
</template>
