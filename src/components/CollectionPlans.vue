<script lang="ts">
import { reactive } from 'vue'

const openGroups: Set<string> = reactive(new Set<string>())
</script>

<script setup lang="ts">
import { computed } from 'vue'
import type { ComputedRef } from 'vue'
import { saveText, cell, chapterKey, achievements } from '../domain/catalog.ts'
import { logo } from '../media.ts'
import { planCollection, stages } from '../domain/collection.ts'
import type { Stage, ChecklistGroup, ChecklistGoal, GroupGoal } from '../domain/collection.ts'
import type { EntryAvailability } from '../domain/planner.ts'
import { plannerLabels, runConditionText } from '../i18n/planner.ts'
import { entryLabel, entryHint } from '../game-progress.ts'
import {
  t,
  bi,
  run,
  hasGameProgress,
  progress,
  prefs,
  view,
  localName,
  showGroup,
  preview,
  goalLabel,
  trace,
} from '../state.ts'
import type { Target } from '../state.ts'
import Glyph from './Glyph.vue'
import CollectionIcon from './CollectionIcon.vue'

interface Batch {
  stage: Stage
  rows: ChecklistGroup[]
  count: number
}
const batches: ComputedRef<Batch[]> = computed((): Batch[] => {
  const groups: ChecklistGroup[] = planCollection(progress.value, run.value, prefs.level)
  return stages
    .map((stage: Stage): Batch => {
      const rows: ChecklistGroup[] = groups.filter((g: ChecklistGroup): boolean => g.stage === stage)
      const count: number = rows.reduce((sum: number, g: ChecklistGroup): number => sum + g.items.length, 0)
      return { stage, rows, count }
    })
    .filter((b: Batch): boolean => !!b.rows.length)
})
const label = (item: GroupGoal, key: string): string =>
  item.kind === 'achievement'
    ? bi(achievements.get(item.id)!.title)
    : chapterKey(item.id) === key
      ? cell(item.id).pos
      : goalLabel(item)
const groupKey = (group: ChecklistGroup): string => group.key + '/' + group.origin
const groupHeading = (stage: Stage): string =>
  stage === 'unknown'
    ? bi(hasGameProgress.value ? plannerLabels.verifyEntries : plannerLabels.byChapter)
    : t(stage === 'later' ? 'nextRuns' : stage)
function rememberGroup(group: ChecklistGroup, event: Event): void {
  if ((event.currentTarget as HTMLDetailsElement).open) openGroups.add(groupKey(group))
  else openGroups.delete(groupKey(group))
}
function groupHint(group: ChecklistGroup): string | undefined {
  const entry: EntryAvailability | undefined = group.items[0]?.entries.find(
    (candidate: EntryAvailability): boolean => candidate.origin === (group.origin || group.key),
  )
  if (entry && entry.state !== 'open') return entryHint(entry)
}
function selectedEntry(item: ChecklistGoal, group: ChecklistGroup): EntryAvailability | undefined {
  const chosen: string | undefined = view.planOrigins[item.id]
  return (
    item.entries.find((entry: EntryAvailability): boolean => entry.origin === chosen) ??
    item.entries.find((entry: EntryAvailability): boolean => entry.origin === (group.origin || group.key))
  )
}
function rememberOrigin(item: ChecklistGoal, event: Event): void {
  view.planOrigins[item.id] = (event.currentTarget as HTMLSelectElement).value
}
function openTarget(item: ChecklistGoal, group: ChecklistGroup, tracking: boolean = false): void {
  const origin: string = selectedEntry(item, group)?.origin ?? group.origin
  const target: Target = { kind: item.kind, id: item.id, origin: origin === group.key ? '' : origin }
  if (item.entries.length > 1) view.planOrigins[item.id] = origin
  openGroups.add(groupKey(group))
  if (tracking && prefs.reading.mode === 'full') trace(target)
  else preview(target)
}
</script>
<template>
  <p class="plan-copy">{{ bi(plannerLabels.collectionSummary) }}</p>
  <section v-for="batch in batches" :key="batch.stage" class="collection-section" :data-stage="batch.stage">
    <div class="line-heading">
      <h2>{{ groupHeading(batch.stage) }}</h2>
      <strong>{{ batch.count }}</strong>
    </div>
    <details
      v-for="g in batch.rows"
      :key="groupKey(g)"
      class="collection-row"
      :data-goals="g.key"
      :open="openGroups.has(groupKey(g))"
      @toggle="rememberGroup(g, $event)"
    >
      <summary>
        <img :src="logo(g.key)" alt="" loading="lazy" />
        <span
          >{{ localName(g.key)
          }}<small v-if="g.origin">{{ t('from') }} {{ localName(g.origin) }}</small></span
        >
        <b>{{ g.items.length }}</b
        ><Glyph name="down" :size="16" />
      </summary>
      <div class="collection-content">
        <p v-if="groupHint(g)" class="fine">{{ groupHint(g) }}</p>
        <p class="fine" v-if="prefs.reading.mode === 'full'">
          <Glyph name="bookmark" :size="15" /> {{ bi(saveText(g.key, g.origin, prefs.level)) }}
        </p>
        <ul class="target-list">
          <li
            v-for="item in g.items"
            :key="item.id"
            :data-plan-item="item.id"
            :data-plan-origin="selectedEntry(item, g)?.origin ?? g.origin"
          >
            <div class="plan-target-actions">
              <button
                class="plan-collection-link"
                :data-goal="item.id"
                :aria-label="goalLabel(item) + ' · ' + t(item.kind)"
                @click="openTarget(item, g)"
              >
                <CollectionIcon :kind="item.kind" :id="item.id" />{{ label(item, g.key) }}
                <small>{{ t(item.kind) }}</small>
              </button>
              <select
                v-if="item.entries.length > 1"
                :aria-label="goalLabel(item) + ' · ' + bi(plannerLabels.pickOrigin)"
                :value="selectedEntry(item, g)?.origin"
                @change="rememberOrigin(item, $event)"
              >
                <option v-for="entry in item.entries" :key="entry.origin" :value="entry.origin">
                  {{ entryLabel(entry) }}
                </option>
              </select>
              <button
                v-if="prefs.reading.mode === 'full' && item.entries.length"
                :data-plan-track="item.id"
                :aria-label="bi(plannerLabels.track) + ' · ' + goalLabel(item)"
                :title="bi(plannerLabels.track)"
                @click="openTarget(item, g, true)"
              >
                <Glyph name="map" :size="15" />
              </button>
            </div>
            <small
              v-if="item.condition && prefs.reading.mode === 'full'"
              :data-condition="hasGameProgress ? item.condition.state : undefined"
            >
              {{ bi(runConditionText(item.condition, hasGameProgress)) }}
            </small>
          </li>
        </ul>
        <button
          v-if="prefs.reading.mode === 'full'"
          class="small-link"
          @click="showGroup(g.key, 'guide', g.origin)"
        >
          {{ t('guide') }}<Glyph name="right" :size="16" />
        </button>
      </div>
    </details>
  </section>
  <p v-if="!batches.length" class="empty">{{ bi(plannerLabels.scopeDone) }}</p>
</template>

<style scoped>
.plan-collection-link {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.35em;
}
.plan-collection-link small {
  color: var(--muted);
}
</style>
