<script setup lang="ts">
import { computed } from 'vue'
import type { ComputedRef } from 'vue'
import { variant, cell, chapterKey, achievements } from '../domain/catalog.ts'
import { logo } from '../media.ts'
import { planCollection, stages } from '../domain/collection.ts'
import type { Stage, ChecklistGroup, GroupGoal } from '../domain/collection.ts'
import { t, bi, run, progress, localName, showGroup, preview, goalLabel } from '../state.ts'
import Glyph from './Glyph.vue'

interface Batch {
  stage: Stage
  rows: ChecklistGroup[]
  count: number
}
const batches: ComputedRef<Batch[]> = computed((): Batch[] => {
  const groups: ChecklistGroup[] = planCollection(progress.value, run.value)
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
</script>
<template>
  <p class="plan-copy">{{ t('groupInfo') }}</p>
  <section v-for="batch in batches" :key="batch.stage" class="collection-section" :data-stage="batch.stage">
    <div class="line-heading">
      <h2>{{ t(batch.stage === 'later' ? 'nextRuns' : batch.stage) }}</h2>
      <strong>{{ batch.count }}</strong>
    </div>
    <details v-for="g in batch.rows" :key="g.key + g.origin" class="collection-row" :data-goals="g.key">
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
        <p class="fine">
          <Glyph name="bookmark" :size="15" /> {{ bi(variant(g.key, g.origin).save.text) }}
        </p>
        <div class="target-list">
          <button
            v-for="item in g.items"
            :key="item.id"
            :data-goal="item.id"
            :aria-label="goalLabel(item)"
            @click="preview({ ...item, origin: g.origin })"
          >
            <Glyph :name="item.kind === 'achievement' ? 'achievements' : 'gallery'" :size="15" />{{
              label(item, g.key)
            }}
          </button>
        </div>
        <button class="small-link" @click="showGroup(g.key, 'guide', g.origin)">
          {{ t('guide') }}<Glyph name="right" :size="16" />
        </button>
      </div>
    </details>
  </section>
  <p v-if="!batches.length" class="empty">{{ t('targetsDone') }}</p>
</template>
