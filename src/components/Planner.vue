<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { Ref, ComputedRef } from 'vue'
import { roots, branches, cell, states, outcomes, achievements, ordered } from '../domain/catalog.ts'
import { logo } from '../media.ts'
import type { Chapter, Outcome } from '../domain/catalog.ts'
import {
  blankRun,
  buildItinerary,
  canUse,
  record,
  reserve,
  forecast,
  redRounds,
  suggest,
  used,
  CAPACITY,
  LAST_EMPTY,
  full,
  matchesState,
} from '../domain/planner.ts'
import type { Ending, Run, Status, Slot, Forecast, Suggestion, ActiveRoute } from '../domain/planner.ts'
import {
  t,
  bi,
  prefs,
  run,
  view,
  localName,
  progress,
  preview,
  level,
  openReference,
  uiText,
  showGroup,
  flash,
} from '../state.ts'
import type { PlanTab } from '../state.ts'
import Glyph from './Glyph.vue'
import ToolButton from './ToolButton.vue'
import CheckMark from './CheckMark.vue'
import CollectionPlans from './CollectionPlans.vue'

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
const revealed: Ref<boolean> = ref(false)
const showPlanner: ComputedRef<boolean> = computed(
  (): boolean => prefs.level === 4 && (prefs.reading.mode === 'full' || revealed.value),
)
watch(
  [(): string => prefs.reading.mode, (): number => prefs.level],
  (): void => {
    revealed.value = false
  },
  { flush: 'sync' },
)
function revealPlanner(): void {
  level(4)
  revealed.value = true
}
const source: Ref<string> = ref(run.value.active?.origin ?? roots[0]!.key)
const entry: Ref<string> = ref(run.value.active?.key ?? source.value)
const targets: ComputedRef<Chapter[]> = computed((): Chapter[] =>
  ordered.filter(
    (g: Chapter): boolean =>
      branches.some((o: Outcome): boolean => o.key === g.key && o.origins.includes(source.value)) &&
      (!run.value.active || canUse(run.value, source.value, g.key) === 'open'),
  ),
)
const choices: ComputedRef<Outcome[]> = computed((): Outcome[] =>
  branches.filter(
    (o: Outcome): boolean =>
      o.key === entry.value && o.origins.includes(source.value) && matchesState(run.value, o),
  ),
)
const picked: Ref<string> = ref(choices.value[0]!.id)
const option: ComputedRef<Outcome> = computed(
  (): Outcome => outcomes.get(picked.value) ?? choices.value[0]!,
)
const restrict: Ref<boolean> = ref(false)
const confirm: Ref<boolean> = ref(false)
const undo: Ref<Run | null> = ref(null)
const completed: ComputedRef<Forecast> = computed((): Forecast => forecast(run.value))
const status: ComputedRef<Status> = computed((): Status => canUse(run.value, source.value, entry.value))
const emptyStatus: ComputedRef<Status> = computed(
  (): Status => canUse(run.value, source.value, entry.value, true),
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
const mirrors: ComputedRef<number> = computed((): number => Math.min(CAPACITY - 1, run.value.slots.length))
const steps: ComputedRef<Slot[]> = computed((): Slot[] => redRounds(run.value))
const redCount: ComputedRef<number> = computed(
  (): number => steps.value.filter((s: Slot): boolean => s.red).length,
)
const endOfRun: ComputedRef<boolean> = computed(
  (): boolean => full(run.value) || run.value.empty >= LAST_EMPTY,
)
const stateName = (item: Outcome): string =>
  states.filter((o: Outcome): boolean => o.key === item.key).length > 1
    ? localName(item.key) + ' · ' + bi(item.title)
    : localName(item.key)
const summary = (slot: Slot): string => (slot.certain ? bi(outcomes.get(slot.id)!.title) : t('unresolved'))
const blockedNames: ComputedRef<string> = computed((): string =>
  completed.value.blocked.map((s: Slot): string => localName(s.key)).join(' / '),
)
const lockLast: ComputedRef<boolean> = computed(
  (): boolean => run.value.slots.length === 1 && run.value.away.includes('stranger'),
)
function replace(nextRun: Run): void {
  undo.value = run.value
  run.value = nextRun
  confirm.value = false
}
function restore(): void {
  if (undo.value) {
    run.value = undo.value
    undo.value = null
  }
  confirm.value = false
}
function reset(): void {
  if (confirm.value) replace(blankRun())
  else confirm.value = true
}
function recordPicked(): void {
  if (status.value === 'open') replace(record(run.value, option.value.id, source.value))
}
function fromEmpty(): void {
  if (emptyStatus.value === 'open') replace(reserve(run.value, source.value, entry.value))
}
function remove(i: number): void {
  const slots: Slot[] = run.value.slots.filter((_: Slot, index: number): boolean => i !== index)
  replace({ ...run.value, slots, cruel: Math.min(run.value.cruel, slots.length) })
}
function move(i: number, by: number): void {
  const slots: Slot[] = run.value.slots.slice()
  const slot: Slot = slots.splice(i, 1)[0]!
  slots.splice(i + by, 0, slot)
  replace({ ...run.value, slots })
}
function chooseOrigin(): void {
  entry.value = source.value
  chooseEntry()
}
function chooseEntry(): void {
  picked.value = choices.value[0]!.id
}
function loadPlan(nextRun: Run): void {
  replace(nextRun)
  view.planTab = 'currentRun'
  flash('done')
}
function redTable(): void {
  openReference('redRules')
}
function goal(id: string): void {
  preview({ kind: 'achievement', id })
}
function slotInfo(s: Slot): void {
  if (s.certain) preview({ kind: 'memory', id: outcomes.get(s.id)!.cell, origin: s.origin })
  else showGroup(s.key, 'guide', s.origin)
}
watch(
  (): PlanTab => view.planTab,
  (): void => {
    confirm.value = false
  },
)
watch(
  (): ActiveRoute | undefined => run.value.active,
  (active: ActiveRoute | undefined): void => {
    if (active) {
      source.value = active.origin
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
    <button v-if="showPlanner" class="small-link" @click="redTable">
      <Glyph name="scroll" />{{ t('redRules') }}
    </button>
  </div>
  <section v-if="!showPlanner" class="empty">
    <Glyph name="lock" :size="30" />
    <h2>{{ t('protected') }}</h2>
    <p>{{ t('phaseNotice') }}</p>
    <button class="action" data-reveal-planner @click="revealPlanner">{{ t('showAll') }}</button>
  </section>
  <template v-else>
    <div class="under-tabs">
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
    <template v-if="view.planTab === 'currentRun'">
      <div class="plan-top">
        <p class="fine">{{ t('simulated') }}</p>
        <div class="row-opts">
          <button v-if="undo" class="small-link" @click="restore">
            <Glyph name="undo" :size="14" />{{ t('undo') }}
          </button>
          <button v-if="confirm" class="small-link" @click="confirm = false">{{ t('cancel') }}</button>
          <button class="small-link" @click="reset">{{ t(confirm ? 'confirmRun' : 'newRun') }}</button>
        </div>
      </div>
      <div class="slots">
        <div v-for="i in CAPACITY" :key="i" :class="['plan-slot', { filled: run.slots[i - 1] }]">
          <small class="slot-index">{{ i }}</small>
          <template v-if="run.slots[i - 1]">
            <button class="slot-info" @click="slotInfo(run.slots[i - 1]!)">
              <img :src="logo(run.slots[i - 1]!.key)" alt="" />
              <strong>{{ localName(run.slots[i - 1]!.key) }}</strong>
              <span>{{ summary(run.slots[i - 1]!) }}</span>
              <small :class="{ red: run.slots[i - 1]!.red }">{{
                i === 1 && completed.special ? t('skip') : t(run.slots[i - 1]!.red ? 'red' : 'normal')
              }}</small>
            </button>
            <div class="slot-controls">
              <ToolButton
                :disabled="i === 1"
                icon="left"
                :label="t('earlier')"
                :size="14"
                @click="move(i - 1, -1)"
              />
              <ToolButton
                :disabled="lockLast"
                icon="close"
                :label="t(lockLast ? 'strangerFirst' : 'remove')"
                :size="14"
                @click="remove(i - 1)"
              />
              <ToolButton
                :disabled="i === run.slots.length"
                icon="right"
                :label="t('later')"
                :size="14"
                @click="move(i - 1, 1)"
              />
            </div>
          </template>
          <div v-else class="slot-empty">
            <Glyph name="heart" :size="32" /><span>{{ t('placeholder') }}</span>
          </div>
        </div>
      </div>
      <div class="planner-columns">
        <section>
          <template v-if="!endOfRun">
            <div class="line-heading">
              <h2>{{ t('addVessel') }}</h2>
              <small>{{ uiText(run.slots.length, CAPACITY) }}</small>
            </div>
            <aside v-if="run.active" class="save-box" data-active-route>
              <Glyph name="bookmark" />
              <div>
                <strong>{{ t('activeRoute') }} · {{ localName(run.active.key) }}</strong>
                <p>{{ t('activeAdvice') }}</p>
              </div>
            </aside>
            <div class="plan-pickers">
              <label
                >{{ t('part2')
                }}<select
                  v-model="source"
                  data-pick="origin"
                  :disabled="!!run.active"
                  @change="chooseOrigin"
                >
                  <option v-for="g in roots" :key="g.key" :value="g.key">
                    {{ bi(g.title) }}{{ locks.includes(g.key) ? ' · ' + t('used') : '' }}
                  </option>
                </select></label
              >
              <label
                >{{ t('chapter')
                }}<select v-model="entry" data-pick="chapter" @change="chooseEntry">
                  <option v-for="g in targets" :key="g.key" :value="g.key">{{ bi(g.title) }}</option>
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
            <div class="plan-goal" v-if="option">
              <p>{{ bi(cell(option.cell).goal) }}</p>
              <button class="small-link" @click="showGroup(option.key, 'guide', source)">
                {{ t('routeSteps') }}<Glyph name="right" :size="14" />
              </button>
            </div>
            <div class="row-opts">
              <button class="action ink" data-deliver :disabled="status !== 'open'" @click="recordPicked">
                <Glyph name="plus" :size="17" />{{ t(status === 'open' ? 'addVessel' : status) }}
              </button>
              <button
                class="action"
                data-return
                :disabled="emptyStatus !== 'open'"
                :title="t(emptyStatus)"
                @click="fromEmpty"
              >
                {{ t('emptyReturn') }}
              </button>
            </div>
            <p class="restriction" v-if="emptyStatus !== 'open'">{{ t(emptyStatus) }}</p>
          </template>
          <div class="line-heading">
            <h2>{{ t('replies') }}</h2>
            <span>{{ redCount }} / {{ steps.length }}</span>
          </div>
          <p class="fine">{{ t('reverseOrder') }}</p>
          <div class="rounds">
            <span v-for="s in steps" :key="s.origin" :class="{ red: s.red }">{{ localName(s.key) }}</span>
          </div>
          <p v-if="completed.blocked.length" class="restriction">
            {{ t('blockedBy') }} · {{ blockedNames }}
          </p>
          <p v-else-if="run.slots.length" class="red fine">{{ t('redReady') }}</p>
          <label class="mirror-setting"
            >{{ t('mirror')
            }}<select v-model.number="run.cruel" data-pick="cruel">
              <option v-for="n in mirrors + 1" :key="n" :value="n - 1">{{ n - 1 }}</option>
            </select></label
          >
          <p class="fine">{{ t('mirrorNote') }}</p>
        </section>
        <section>
          <div class="line-heading">
            <h2>{{ t('ending') }}</h2>
            <button class="small-link" @click="openReference('endingRules')">
              {{ t('endingRules') }}
            </button>
          </div>
          <div class="forecast">
            <strong v-if="run.slots.length">{{ t(completed.special ? 'special' : 'regular') }}</strong>
            <p class="fine" v-if="!endOfRun">{{ t('requiredFive') }}</p>
            <button
              v-for="end in completed.endings"
              :key="end"
              :data-ending="end"
              @click="goal(endingBadges[end])"
            >
              <Glyph name="diamond" :size="12" /><span>{{ t(end) }}</span
              ><Glyph name="right" :size="15" />
            </button>
          </div>
          <div class="run-flags">
            <p>
              {{ t('returnCount') }} <strong>{{ uiText(run.empty, LAST_EMPTY) }}</strong>
            </p>
            <p>
              {{ t('entered') }} <span>{{ locks.map(localName).join(' · ') || t('none') }}</span>
            </p>
            <small>{{ t('returnAdvice') }}</small>
          </div>
          <template v-if="!endOfRun">
            <div class="line-heading">
              <h2>{{ t('recommend') }}</h2>
              <label class="check-text"
                ><input v-model="restrict" type="checkbox" />{{ t('targetRed') }}</label
              >
            </div>
            <p class="fine">{{ t('suggestInfo') }}</p>
            <div class="next-pick" v-for="n in next" :key="n.id">
              <button @click="preview({ kind: 'memory', id: n.cell, origin: n.origin })">
                <strong>{{ localName(n.key) }}</strong
                ><small>{{ localName(n.origin) }} · {{ bi(n.title) }}</small>
              </button>
              <ToolButton
                :label="t('planEntry') + ' · ' + localName(n.key)"
                icon="plus"
                @click="replace(record(run, n.id, n.origin))"
              />
            </div>
            <p class="fine" v-if="!next.length">{{ t('noSuggestion') }}</p>
          </template>
        </section>
      </div>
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
        <p class="save-box"><Glyph name="bookmark" />{{ t('saveAdvice') }}</p>
        <p class="empty" v-if="!itinerary.length">{{ t('everyForm') }}</p>
      </template>
      <div v-for="(plan, j) in itinerary" :key="j" class="itinerary">
        <div class="line-heading">
          <h2>{{ t('run') }} {{ j + 1 }}</h2>
          <small>{{ uiText(plan.slots.length, CAPACITY) }}</small>
          <button class="small-link" @click="loadPlan(plan)">{{ t('copyPlan') }}</button>
        </div>
        <div class="schedule">
          <button v-for="s in plan.slots" :key="s.origin" @click="slotInfo(s)">
            <img :src="logo(s.key)" alt="" loading="lazy" />
            <span
              ><strong>{{ localName(s.key) }}</strong
              ><small>{{ localName(s.origin) }} · {{ summary(s) }}</small></span
            >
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
          <button @click="preview({ kind: 'memory', id: s.cell })">
            <img :src="logo(s.key)" alt="" loading="lazy" /><span
              >{{ stateName(s) }}<small>{{ bi(achievements.get(s.achievement)!.title) }}</small></span
            >
          </button>
        </div>
      </div>
    </template>
  </template>
</template>
