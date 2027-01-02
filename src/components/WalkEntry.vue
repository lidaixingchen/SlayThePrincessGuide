<script setup lang="ts">
import { computed, ref } from 'vue'
import type { ComputedRef, Ref } from 'vue'
import { atTier, variants } from '../domain/catalog.ts'
import type { Variant } from '../domain/catalog.ts'
import { fromGroup } from '../domain/navigation.ts'
import { bi, goal, inspect, localName, prefs, showGroup, t, trace, view } from '../state.ts'
import { inspectorText } from '../i18n/inspector.ts'
import { walkLabels as labels } from '../i18n/walk.ts'
import { saveWalkView } from '../walk.ts'
import Glyph from './Glyph.vue'

interface Props {
  scope?: 'map' | 'guide'
  chapterKey?: string
  origin?: string
}
const props: Readonly<Props> = defineProps<Props>()
const key: ComputedRef<string> = computed((): string => props.chapterKey ?? view.key)
const activeOrigin: ComputedRef<string> = computed((): string =>
  props.scope !== 'map' && view.walkReading?.pickOrigin ? '' : (props.origin ?? view.origin),
)
const choices: ComputedRef<Variant[]> = computed((): Variant[] =>
  variants[key.value]!.filter(
    (entry: Variant): boolean => !!entry.origin && atTier(entry.origin, prefs.level),
  ),
)
const single: ComputedRef<boolean> = computed((): boolean => choices.value.length === 1)
const fixed: ComputedRef<string> = computed((): string => {
  if (!view.track || key.value !== view.key) return ''
  const detail: ReturnType<typeof goal> = goal(view.track)
  return 'origin' in detail ? detail.origin : ''
})
const pending: Ref<string> = ref('')
function select(origin: string): void {
  pending.value = ''
  if (!single.value && origin === activeOrigin.value) return
  if (props.scope !== 'map') {
    saveWalkView()
    if (view.track && key.value === view.key && !single.value && !fixed.value)
      trace({ ...view.track, origin }, 'guide')
    else change(origin)
    return
  }
  if (single.value && props.scope === 'map') {
    inspect(fromGroup(origin))
    return
  }
  if (view.track && (single.value || fixed.value || key.value !== view.key)) {
    pending.value = origin
    return
  }
  if (view.track) trace({ ...view.track, origin }, props.scope ?? 'guide')
  else change(origin)
}
function change(origin: string): void {
  pending.value = ''
  const scope: NonNullable<Props['scope']> = props.scope ?? 'guide'
  if (single.value) showGroup(origin, scope, '', 'chapter', view.walkReading?.fromRoute)
  else
    showGroup(
      key.value,
      scope,
      origin,
      scope === 'guide' ? (view.walkReading?.section ?? 'chapter') : undefined,
    )
}
</script>
<template>
  <div
    v-if="choices.length && (!single || scope === 'map' || view.walkReading?.section === 'entry')"
    class="origin-row"
    :class="{ 'row-opts': scope === 'map' }"
  >
    <template v-if="single">
      <button type="button" class="walk-parent" @click="select(activeOrigin)">
        {{
          scope === 'map'
            ? bi(inspectorText.previewParent)
            : bi(labels.viewParent).replace('{chapter}', localName(activeOrigin))
        }}
        <Glyph name="right" :size="13" />
      </button>
    </template>
    <template v-else>
      <span>{{ fixed ? bi(labels.requiredOrigin) : t('from') }}</span>
      <button
        v-for="entry in choices"
        :key="entry.origin"
        type="button"
        :aria-pressed="activeOrigin === entry.origin"
        @click="select(entry.origin)"
      >
        {{ localName(entry.origin) }}
      </button>
    </template>
    <div
      v-if="pending"
      class="walk-conflict"
      role="group"
      :aria-label="bi(labels.conflict)"
      @keydown.esc.stop="pending = ''"
    >
      <p v-if="fixed" role="status">
        {{ bi(inspectorText.requiresOrigin).replace('{chapter}', localName(fixed)) }}
      </p>
      <p :role="fixed ? undefined : 'status'">{{ bi(labels.conflict) }}</p>
      <button type="button" @click="pending = ''">{{ bi(labels.keepTarget) }}</button>
      <button type="button" @click="change(pending)">
        {{
          bi(single ? labels.changeChapter : labels.changeOrigin).replace('{chapter}', localName(pending))
        }}
      </button>
    </div>
  </div>
</template>
