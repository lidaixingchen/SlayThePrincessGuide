<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { ComputedRef, Ref } from 'vue'
import type { Pair } from '../domain/catalog.ts'
import { memories, START } from '../domain/catalog.ts'
import { fromGroup } from '../domain/navigation.ts'
import { runCount, startRun, LAST_EMPTY } from '../domain/planner.ts'
import type { Run } from '../domain/planner.ts'
import {
  canUndoReturn,
  completeVoidEnding,
  confirmVoidChoice,
  recordReturn,
  repeatVoidChoice,
  returnPhase,
  returnTally,
  selectDissolution,
  undoReturn,
} from '../domain/return-progress.ts'
import {
  beginReturnWalk,
  chooseReturnOption,
  dissolveReturnOption,
  firstReturnOptions,
  initialReturnOptions,
  isReturnGoal,
  repeatReturnOption,
  reportBlockedReturn,
  returnCandidates,
  returnOption,
  returnExample,
  returnPrompt,
  undoReturnOption,
} from '../domain/return-guide.ts'
import type { ReturnOption, ReturnRoute } from '../domain/return-guide.ts'
import { requiredReturns, returnRewards } from '../domain/return-rewards.ts'
import { entryHint } from '../game-progress.ts'
import { commitRun, runRevision, storageStatus } from '../progress-store.ts'
import {
  bi,
  goalLabel,
  hasGameProgress,
  hasProgress,
  inspect,
  localName,
  openModal,
  prefs,
  run,
  showGroup,
  t,
  targetVisible,
  view,
} from '../state.ts'
import type { Target } from '../state.ts'
import { returnLabels as labels } from '../i18n/return-guide.ts'
import CheckMark from './CheckMark.vue'
import CollectionIcon from './CollectionIcon.vue'
import '../styles/return-guide.css'

interface ReturnReward {
  id: string
  kind: 'images' | 'badges'
  label: string
  checked: boolean
}

const props: Readonly<{ planner?: boolean; plannedKey?: string; plannedOrigin?: string }> = defineProps<{
  planner?: boolean
  plannedKey?: string
  plannedOrigin?: string
}>()
const revealed: Ref<boolean> = ref(false)
const advancing: Ref<boolean> = ref(false)
const saving: Ref<boolean> = ref(false)
const wanted: ComputedRef<Target | null> = computed((): Target | null => {
  const target: Target | null = props.planner ? null : view.track
  return target && isReturnGoal(target.id) && targetVisible(target) ? target : null
})
const visible: ComputedRef<boolean> = computed(
  (): boolean => props.planner === true || wanted.value !== null,
)
const open: ComputedRef<boolean> = computed(
  (): boolean => props.planner === true || prefs.reading.mode === 'full' || revealed.value,
)
watch(
  [(): string => prefs.reading.mode, (): number => prefs.level, (): string | undefined => wanted.value?.id],
  (): void => {
    advancing.value = false
    revealed.value = false
  },
)

const count: ComputedRef<number | null> = computed((): number | null => runCount(run.value, 'empty'))
watch(count, (): void => {
  advancing.value = false
})
const tally: ComputedRef<ReturnType<typeof returnTally>> = computed(
  (): ReturnType<typeof returnTally> => returnTally(run.value),
)
const phase: ComputedRef<ReturnType<typeof returnPhase>> = computed(
  (): ReturnType<typeof returnPhase> => returnPhase(run.value),
)
const targetCount: ComputedRef<number> = computed((): number => requiredReturns(wanted.value?.id ?? ''))
const candidates: ComputedRef<ReturnRoute[]> = computed((): ReturnRoute[] =>
  returnCandidates(run.value, prefs.level),
)
const routes: ComputedRef<ReturnRoute[]> = computed((): ReturnRoute[] => {
  const possible: ReturnRoute[] = candidates.value.filter(
    (route: ReturnRoute): boolean =>
      route.availability.state !== 'blocked' && initialReturnOptions(route).length > 0,
  )
  return possible.sort((a: ReturnRoute, b: ReturnRoute): number => preference(b) - preference(a))
})
const routePriority: Readonly<
  Record<'unknown' | 'open' | 'currentOrigin' | 'planned' | 'currentChapter', number>
> = {
  unknown: 0,
  open: 1,
  currentOrigin: 2,
  planned: 3,
  currentChapter: 4,
}
function preference(route: ReturnRoute): number {
  if (run.value.active?.key === route.key) return routePriority.currentChapter
  if (route.key === props.plannedKey && route.origin === props.plannedOrigin) return routePriority.planned
  if (run.value.active?.origin === route.origin || route.origin === wanted.value?.origin)
    return routePriority.currentOrigin
  return route.availability.state === 'open' ? routePriority.open : routePriority.unknown
}
const current: ComputedRef<ReturnRoute | undefined> = computed((): ReturnRoute | undefined =>
  candidates.value.find(
    (route: ReturnRoute): boolean =>
      route.key === run.value.returnWalk?.key && route.origin === run.value.returnWalk.origin,
  ),
)
const selectedOptions: ComputedRef<ReturnOption[]> = computed((): ReturnOption[] =>
  (run.value.returnWalk?.choices ?? []).map(returnOption),
)
const prompt: ComputedRef<ReturnType<typeof returnPrompt>> = computed(
  (): ReturnType<typeof returnPrompt> => returnPrompt(run.value),
)
const example: ComputedRef<ReturnRoute | undefined> = computed((): ReturnRoute | undefined =>
  returnCandidates(startRun(), prefs.level).find(
    (route: ReturnRoute): boolean => route.key === route.origin && route.availability.state === 'open',
  ),
)

function rewardTarget(id: string): Target {
  return { id, kind: memories.has(id) ? 'memory' : 'achievement' }
}
function rewardName(ids: readonly string[]): string {
  return ids.map(rewardTarget).filter(targetVisible).map(goalLabel).join(' · ')
}
const result: ComputedRef<ReturnReward[]> = computed((): ReturnReward[] => {
  if (count.value === null || count.value === 0) return []
  const milestones: number[] = []
  if (targetCount.value && targetCount.value < count.value) milestones.push(targetCount.value)
  const finalChoiceMade: boolean = phase.value === 'dissolved' || phase.value === 'completed'
  if (count.value === LAST_EMPTY ? finalChoiceMade : !milestones.length) milestones.push(count.value)
  return milestones
    .flatMap((milestone: number): readonly string[] => returnRewards[milestone - 1] ?? [])
    .map(rewardTarget)
    .filter(targetVisible)
    .map((target: Target): ReturnReward => {
      const kind: ReturnReward['kind'] = target.kind === 'memory' ? 'images' : 'badges'
      return { id: target.id, kind, label: goalLabel(target), checked: hasProgress(kind, target.id) }
    })
})
const pendingRewards: ComputedRef<ReturnReward[]> = computed((): ReturnReward[] =>
  result.value.filter((reward: ReturnReward): boolean => !reward.checked),
)
const collectedRewards: ComputedRef<ReturnReward[]> = computed((): ReturnReward[] =>
  result.value.filter((reward: ReturnReward): boolean => reward.checked),
)
const nextName: ComputedRef<string> = computed((): string =>
  count.value === null ? '' : rewardName(returnRewards[count.value] ?? []),
)
const canSave: ComputedRef<boolean> = computed(
  (): boolean => !saving.value && storageStatus.value === 'ready',
)

function fill(pair: Pair, replacements: Record<string, string | number>): string {
  return Object.entries(replacements).reduce(
    (label: string, [key, value]: [string, string | number]): string =>
      label.replace(`{${key}}`, String(value)),
    bi(pair),
  )
}
function routeName(route: ReturnRoute): string {
  const name: string = localName(route.key)
  return route.origin === route.key
    ? name
    : name + ' · ' + fill(labels.from, { chapter: localName(route.origin) })
}
function optionContext(option: ReturnOption): string {
  const site: ReturnRoute['site'] | undefined = current.value?.site
  if (!site || selectedOptions.value.length || current.value?.active?.wraithExplored !== undefined)
    return ''
  if (site.explore && site.leave.includes(option.id))
    return bi(site.leave[0] === option.id ? labels.explored : labels.unexplored)
  return ''
}
function showMap(route: ReturnRoute): void {
  const origin: string = route.origin === route.key ? '' : route.origin
  if (wanted.value) inspect(fromGroup(route.key, origin), { origin })
  else showGroup(route.key, 'map', origin)
}
async function save(next: Run, expected: number): Promise<void> {
  if (!canSave.value || next === run.value) return
  saving.value = true
  await commitRun(expected, next)
  saving.value = false
}
function begin(route: ReturnRoute): void {
  void save(beginReturnWalk(run.value, route), runRevision.value)
}
function changeRoute(): void {
  const next: Run = { ...run.value }
  delete next.returnWalk
  void save(next, runRevision.value)
}
function select(id: string): void {
  void save(chooseReturnOption(run.value, id), runRevision.value)
}
function advanceFinal(action: typeof repeatVoidChoice): void {
  void save(action(run.value), runRevision.value)
}
function confirmReturn(): void {
  if (!canSave.value || !prompt.value.canConfirm || !current.value) return
  void save(recordReturn(run.value, current.value.origin, current.value.key), runRevision.value)
}
</script>

<template>
  <section v-if="visible" class="return-guide" data-return-guide>
    <h2 :id="planner ? 'return-guide' : undefined" :data-plan-section="planner ? '' : undefined">
      {{ bi(labels.title) }}
    </h2>
    <button v-if="!open" type="button" class="action" @click="revealed = true">
      {{ bi(labels.reveal) }}
    </button>
    <template v-else>
      <template v-if="!hasGameProgress && !planner">
        <p>{{ bi(labels.unrecorded) }}</p>
        <div class="row-opts">
          <button class="action ink" :disabled="!canSave" @click="save(startRun(), runRevision)">
            {{ bi(labels.begin) }}
          </button>
          <button class="action" @click="openModal('progress')">{{ t('progress') }}</button>
        </div>
      </template>
      <template v-else-if="hasGameProgress">
        <p data-return-count :data-known="count !== null" aria-live="polite">
          {{ count === null ? bi(labels.unknown) : fill(labels.known, { count }) }}
        </p>
        <p v-if="run.source === 'imported' && tally.pending" class="fine">
          {{
            tally.reported === null
              ? fill(labels.pending, { pending: tally.pending })
              : fill(labels.tally, { file: tally.reported, pending: tally.pending })
          }}
        </p>
        <p v-if="wanted && count !== null && targetCount > count" class="fine">
          {{ fill(labels.remaining, { goal: goalLabel(wanted), count: targetCount - count }) }}
        </p>
        <p
          v-if="wanted && targetCount && count !== null && targetCount < count && targetCount < LAST_EMPTY"
          class="fine"
        >
          {{ bi(labels.checkPast) }}
        </p>
        <button v-if="count === null" class="small-link" @click="openModal('progress')">
          {{ bi(labels.supplement) }}
        </button>
        <div v-if="canUndoReturn(run)" class="row-opts return-recorded" aria-live="polite">
          <strong>{{ bi(labels.recorded) }}</strong>
          <button class="small-link" :disabled="!canSave" @click="save(undoReturn(run), runRevision)">
            {{ t('undo') }}
          </button>
        </div>

        <div
          v-if="count === LAST_EMPTY"
          class="return-current"
          :data-return-final="phase"
          :data-return-repeats="run.returnHistory?.repeats ?? 0"
        >
          <template v-if="phase === 'unknown'">
            <p>{{ bi(labels.finalUnknown) }}</p>
            <button class="action" :disabled="!canSave" @click="advanceFinal(confirmVoidChoice)">
              {{ bi(labels.finalConfirm) }}
            </button>
          </template>
          <template v-else-if="phase === 'awaitingChoice'">
            <p>{{ bi(labels.finalChoice) }}</p>
            <p v-if="run.returnHistory?.repeats" class="fine" aria-live="polite">
              {{ bi(labels.finalRepeat) }}
            </p>
            <div class="row-opts">
              <button
                class="action"
                :data-return-option="repeatReturnOption"
                :disabled="!canSave"
                @click="advanceFinal(repeatVoidChoice)"
              >
                {{ bi(returnOption(repeatReturnOption).label) }}
              </button>
              <button
                class="action"
                :data-return-option="dissolveReturnOption"
                :disabled="!canSave"
                @click="advanceFinal(selectDissolution)"
              >
                {{ bi(returnOption(dissolveReturnOption).label) }}
              </button>
            </div>
          </template>
          <template v-else-if="phase === 'dissolved'">
            <p>{{ bi(labels.finalResult) }}</p>
            <button
              class="action ink"
              data-return-result
              :disabled="!canSave"
              @click="advanceFinal(completeVoidEnding)"
            >
              {{ bi(labels.resultSeen) }}
            </button>
          </template>
          <p v-else-if="phase === 'completed'">{{ bi(labels.credits) }}</p>
        </div>

        <div v-if="pendingRewards.length" class="return-rewards">
          <h3>{{ bi(labels.checkNow) }}</h3>
          <div v-for="reward in pendingRewards" :key="reward.id" class="small-award">
            <CheckMark :kind="reward.kind" :id="reward.id" :label="reward.label" />
            <CollectionIcon :kind="reward.kind === 'badges' ? 'achievement' : 'memory'" :id="reward.id" />
            <span>{{ reward.label }}</span>
          </div>
        </div>
        <details v-if="collectedRewards.length" class="return-rewards">
          <summary>{{ bi(labels.collected) }}</summary>
          <div v-for="reward in collectedRewards" :key="reward.id" class="small-award">
            <CheckMark :kind="reward.kind" :id="reward.id" :label="reward.label" />
            <CollectionIcon :kind="reward.kind === 'badges' ? 'achievement' : 'memory'" :id="reward.id" />
            <span>{{ reward.label }}</span>
          </div>
        </details>

        <template v-if="count !== LAST_EMPTY">
          <button
            v-if="wanted && count && count === targetCount && !advancing && !current"
            class="action"
            @click="advancing = true"
          >
            {{ bi(labels.goOn) }}
          </button>
          <div v-else-if="current" class="return-current" :data-return-route="current.key">
            <div class="line-heading">
              <h3>{{ routeName(current) }}</h3>
              <button type="button" class="small-link" @click="showMap(current)">
                {{ bi(labels.map) }}
              </button>
            </div>
            <p v-if="current.availability.state === 'blocked'" class="restriction">
              {{ entryHint(current.availability) ?? bi(labels.routeUnavailable) }}
            </p>
            <template v-else>
              <details v-if="selectedOptions.length" class="return-history">
                <summary>{{ bi(labels.taken) }}</summary>
                <ol>
                  <li v-for="option in selectedOptions" :key="option.id">{{ bi(option.label) }}</li>
                </ol>
                <button
                  v-if="prompt.result !== 'blocked'"
                  class="small-link"
                  :disabled="!canSave"
                  @click="save(undoReturnOption(run), runRevision)"
                >
                  {{ bi(labels.undoChoice) }}
                </button>
              </details>
              <p v-if="prompt.options.length" class="fine">
                {{
                  firstReturnOptions.includes(prompt.options[0]!.id)
                    ? bi(prompt.canConfirm ? labels.unknownResponse : labels.firstResponse)
                    : bi(labels.observedMenu)
                }}
              </p>
              <div v-if="prompt.options.length" class="return-options">
                <button
                  v-for="option in prompt.options"
                  :key="option.id"
                  class="action"
                  :disabled="!canSave"
                  :data-return-option="option.id"
                  @click="select(option.id)"
                >
                  {{ bi(option.label) }}
                  <small v-if="optionContext(option)">{{ optionContext(option) }}</small>
                  <small v-if="option.visibility === 'unknown'">{{ bi(labels.checkVisible) }}</small>
                </button>
              </div>
              <p
                v-if="prompt.result === 'blocked'"
                class="restriction"
                role="status"
                :data-return-menu="prompt.menu"
              >
                {{ bi(labels.blockedByDelivery) }}
              </p>
              <template v-if="prompt.canReportBlocked">
                <p class="fine">{{ bi(labels.checkAttempt) }}</p>
                <button
                  class="action"
                  :disabled="!canSave"
                  @click="save(reportBlockedReturn(run), runRevision)"
                >
                  {{ bi(labels.reportBlocked) }}
                </button>
              </template>
              <template v-if="prompt.canConfirm">
                <p class="fine">{{ bi(labels.verifyScene) }}</p>
                <button class="action ink" data-return :disabled="!canSave" @click="confirmReturn">
                  {{ bi(labels.record) }}
                </button>
              </template>
            </template>
            <button class="small-link return-change" :disabled="!canSave" @click="changeRoute">
              {{ bi(labels.cancelRoute) }}
            </button>
          </div>
          <template v-else-if="routes.length">
            <p v-if="nextName" class="fine">
              {{
                count === LAST_EMPTY - 1 ? bi(labels.nextFinal) : fill(labels.nextGoal, { goal: nextName })
              }}
            </p>
            <div class="return-route">
              <h3>{{ routeName(routes[0]!) }}</h3>
              <p>{{ bi(labels.woods) }} · {{ bi(initialReturnOptions(routes[0]!)[0]!.label) }}</p>
              <p class="fine">{{ entryHint(routes[0]!.availability) }}</p>
              <div class="row-opts">
                <button
                  class="action ink"
                  :data-follow-return="routes[0]!.key"
                  :data-return-origin="routes[0]!.origin"
                  :disabled="!canSave"
                  @click="begin(routes[0]!)"
                >
                  {{ bi(routes[0]!.availability.state === 'open' ? labels.follow : labels.verifyRoute) }}
                </button>
                <button type="button" class="small-link" @click="showMap(routes[0]!)">
                  {{ bi(labels.map) }}
                </button>
              </div>
            </div>
            <details v-if="routes.length > 1" class="return-routes">
              <summary>{{ bi(labels.otherRoutes) }}</summary>
              <div
                v-for="route in routes.slice(1)"
                :key="route.origin + ':' + route.key"
                class="return-route"
              >
                <h3>{{ routeName(route) }}</h3>
                <p>{{ bi(labels.woods) }} · {{ bi(initialReturnOptions(route)[0]!.label) }}</p>
                <p class="fine">{{ entryHint(route.availability) }}</p>
                <div class="row-opts">
                  <button
                    class="action"
                    :data-follow-return="route.key"
                    :data-return-origin="route.origin"
                    :disabled="!canSave"
                    @click="begin(route)"
                  >
                    {{ bi(route.availability.state === 'open' ? labels.follow : labels.verifyRoute) }}
                  </button>
                  <button type="button" class="small-link" @click="showMap(route)">
                    {{ bi(labels.map) }}
                  </button>
                </div>
              </div>
            </details>
          </template>
          <p v-else class="restriction">
            {{ bi(run.canAttemptFlee === false ? labels.blockedByDelivery : labels.blocked) }}
          </p>
        </template>
      </template>

      <details
        v-if="
          hasGameProgress &&
          count !== LAST_EMPTY &&
          !current &&
          candidates.length &&
          candidates.some((route: ReturnRoute): boolean => route.availability.state === 'blocked')
        "
        class="return-routes"
      >
        <summary>{{ bi(labels.otherEntries) }}</summary>
        <dl>
          <template v-for="route in candidates" :key="route.origin + ':' + route.key">
            <template v-if="route.availability.state === 'blocked'">
              <dt>{{ routeName(route) }}</dt>
              <dd>{{ entryHint(route.availability) }}</dd>
            </template>
          </template>
        </dl>
      </details>
      <details
        v-if="example && (!hasGameProgress || (!routes.length && count !== LAST_EMPTY))"
        class="return-routes"
      >
        <summary>{{ bi(labels.example) }}</summary>
        <p>
          <strong>{{ routeName(example) }}</strong>
        </p>
        <ol>
          <li v-for="menu in returnExample(example)" :key="menu[0]?.id">
            {{ menu.map((option: ReturnOption): string => bi(option.label)).join(' / ') }}
          </li>
        </ol>
        <div class="row-opts">
          <button type="button" class="small-link" @click="showMap(example)">{{ bi(labels.map) }}</button>
          <button class="small-link" @click="showGroup(START, 'guide')">{{ localName(START) }}</button>
        </div>
      </details>
    </template>
  </section>
</template>
