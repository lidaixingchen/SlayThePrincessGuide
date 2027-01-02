<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import type { ComputedRef, Ref, ShallowRef } from 'vue'
import { asPair, chapter, chapterKey } from '../domain/catalog.ts'
import type { Pair, Step, Tier } from '../domain/catalog.ts'
import { directionFor } from '../domain/chapter-directions.ts'
import type { ChapterDirection } from '../domain/chapter-directions.ts'
import type { ChoiceLookup, ChoiceSet } from '../domain/choices.ts'
import { eventTarget, replayPoint } from '../domain/map-events.ts'
import type { MapEvent } from '../domain/map-events.ts'
import { visibleMapNote } from '../domain/map-notes.ts'
import type { MapNote } from '../domain/map-notes.ts'
import { caption, originAt, vertices } from '../domain/navigation.ts'
import { sharedRoute, sharedSteps, unlockTier } from '../domain/sharing.ts'
import type { Destination, SharedRoute } from '../domain/sharing.ts'
import { walkMenu } from '../domain/walk-menu.ts'
import type { MenuPlan } from '../domain/walk-menu.ts'
import { walkSource } from '../domain/walk-progress.ts'
import type { WalkContext, WalkSource } from '../domain/walk-progress.ts'
import { messages } from '../i18n/messages.ts'
import { readText } from '../i18n/reading.ts'
import { walkLabels as labels } from '../i18n/walk.ts'
import { getChoices } from '../sections.ts'
import { prefs } from '../state.ts'
import MapActionDetail from './MapActionDetail.vue'

interface Props {
  link: Destination
  outline?: boolean
  stepPreview?: boolean
}
const props: Readonly<Props> = defineProps<Props>()
const route: ComputedRef<SharedRoute> = computed((): SharedRoute => sharedRoute(props.link)!)
const tier: ComputedRef<Tier> = computed((): Tier => unlockTier(props.link))
const steps: ComputedRef<Step[]> = computed((): Step[] => sharedSteps(route.value, tier.value))
const stepIndex: ComputedRef<number> = computed((): number => {
  const id: string | undefined = props.link.stepId
  return id === undefined ? -1 : steps.value.findIndex((step: Step): boolean => step.id === id)
})
const context: ComputedRef<WalkContext> = computed((): WalkContext => {
  const { key, origin, direction }: SharedRoute = route.value
  const { kind, id, action }: Destination = props.link
  return { key, origin, direction, track: kind === 'route' ? null : { kind, id, origin, action } }
})
const source: ComputedRef<WalkSource | undefined> = computed((): WalkSource | undefined =>
  stepIndex.value < 0 ? undefined : walkSource(context.value, stepIndex.value),
)
const lookup: ShallowRef<ChoiceLookup | undefined> = shallowRef()
const failed: Ref<boolean> = ref(false)

watch(
  (): string | undefined => source.value?.key,
  async (
    key: string | undefined,
    _previous: string | undefined,
    onCleanup: (cleanup: () => void) => void,
  ): Promise<void> => {
    lookup.value = undefined
    failed.value = false
    if (!key) return
    let active: boolean = true
    onCleanup((): void => {
      active = false
    })
    try {
      const request: ReturnType<typeof getChoices> = getChoices(key)
      const data: ChoiceLookup = typeof request === 'function' ? request : await request
      if (active) lookup.value = data
    } catch {
      if (active) failed.value = true
    }
  },
  { immediate: true },
)

const menu: ComputedRef<MenuPlan | undefined> = computed((): MenuPlan | undefined => {
  const step: Step | undefined = steps.value[stepIndex.value]
  const from: WalkSource | undefined = source.value
  if (!step || !from) return
  const choices: ChoiceSet | undefined = lookup.value?.(step, from.key, from.origin)
  return choices && walkMenu(choices, context.value)
})

function local(pair: Pair): string {
  return asPair(pair, prefs.lang)
}

const heading: ComputedRef<string> = computed((): string => {
  const { target, key }: SharedRoute = route.value
  if (props.link.point !== undefined) return local(chapter(vertices[props.link.point]!.key).title)
  const path: ChapterDirection | undefined = directionFor(context.value, tier.value)
  if (path) return `${local(chapter(key).title)} · ${local(path.title)}`
  if (!target || props.link.stepId !== undefined) return local(chapter(key).title)
  if ('title' in target) return local(target.title)
  return `${local(chapter(chapterKey(target.id)).title)} ${target.pos}`
})
const pointTitle: ComputedRef<string> = computed((): string => {
  const point: number | undefined = props.link.point
  return point === undefined ? '' : caption(vertices[point]!.n, prefs.lang)
})
const note: ComputedRef<MapNote | undefined> = computed((): MapNote | undefined =>
  props.link.point === undefined
    ? undefined
    : visibleMapNote(props.link.point, tier.value, prefs.reading.mode, true),
)
const scene: ComputedRef<MapEvent | undefined> = computed((): MapEvent | undefined => {
  const { link }: Props = props
  if (!link.action || (link.point === undefined && link.page !== 'preview')) return
  return eventTarget(link.id, route.value.origin, tier.value, link.action)
})
const finale: ComputedRef<boolean> = computed(
  (): boolean =>
    props.link.point !== undefined &&
    scene.value?.kind === 'replay' &&
    props.link.point === replayPoint(scene.value, tier.value),
)
const origin: ComputedRef<string> = computed((): string => {
  const { point }: Destination = props.link
  return point === undefined || scene.value ? route.value.origin : originAt(point, route.value.origin)
})
const rows: ComputedRef<Step[]> = computed((): Step[] => {
  const { link }: Props = props
  if (link.page === 'map') return []
  if (link.stepId !== undefined) return stepIndex.value < 0 ? [] : [steps.value[stepIndex.value]!]
  if (route.value.target && !props.outline)
    return steps.value.filter((step: Step): boolean => step.id === 'goal-' + route.value.targetId)
  return steps.value.filter(
    (step: Step): boolean => !step.id || unlockTier({ ...link, stepId: step.id }) <= tier.value,
  )
})
</script>

<template>
  <section class="reader-body scrollable" :lang="prefs.lang === 'zh' ? 'zh-CN' : 'en'" data-shared-preview>
    <p class="fine">
      {{
        local(
          outline
            ? messages.sharePreviewHint
            : stepPreview
              ? messages.shareStepHint
              : messages.shareOnceHint,
        )
      }}
    </p>
    <h3>{{ heading }}</h3>
    <p v-if="origin && link.page !== 'preview'" class="fine">
      {{ local(messages.entry) }} · {{ local(chapter(origin).title) }}
    </p>
    <article v-if="scene?.action">
      <p v-if="pointTitle" class="shared-point">{{ pointTitle }}</p>
      <MapActionDetail
        :action="scene.action"
        :chapter="scene.key"
        :origin="route.origin"
        :stage="finale ? 'finale' : link.point !== undefined ? 'delivery' : undefined"
        :show-finale="scene.kind === 'replay' && link.page === 'preview'"
        :shared-lang="prefs.lang"
      />
    </article>
    <article v-else-if="note" data-shared-note>
      <h4>{{ local(note.title) }}</h4>
      <section v-for="(group, index) in note.groups" :key="index">
        <h5 v-if="group.title">{{ local(group.title) }}</h5>
        <p v-if="group.lead" class="shared-point">{{ local(group.lead) }}</p>
        <ul v-if="group.rules?.length">
          <li v-for="(rule, ruleIndex) in group.rules" :key="ruleIndex">
            <p>{{ local(rule.text) }}</p>
            <p v-if="rule.example" class="fine">{{ local(rule.example) }}</p>
          </li>
        </ul>
        <ul v-if="group.voices?.length">
          <li v-for="voice in group.voices" :key="local(voice.title)">
            {{ local(voice.alias) }} · {{ local(voice.title) }}
          </li>
        </ul>
      </section>
    </article>
    <p v-else-if="link.point !== undefined" class="shared-point">{{ pointTitle }}</p>
    <slot />
    <ol v-if="outline" class="shared-stages">
      <li v-for="(step, index) in rows" :key="step.id ?? index">
        {{ local(step.title ?? labels.goalCheck) }}
      </li>
    </ol>
    <article
      v-for="(step, index) in outline || scene?.kind === 'replay' ? [] : rows"
      :key="step.id ?? index"
    >
      <h4 v-if="step.title">{{ local(step.title) }}</h4>
      <p>{{ local(step.text) }}</p>
    </article>
    <p v-if="failed" class="fine" role="alert">{{ local(readText.choicesError) }}</p>
    <p v-else-if="source && !lookup" class="fine" role="status">{{ local(messages.reading) }}</p>
    <div v-if="menu?.groups.length" class="shared-menu" data-shared-menu>
      <section v-for="(group, index) in menu.groups" :key="index" :data-relation="group.kind">
        <h4>
          {{ local(group.title ?? labels[group.kind]) }}
          <small v-if="group.title && group.kind === 'sequence'">{{ local(labels.sequence) }}</small>
        </h4>
        <component :is="group.kind === 'sequence' ? 'ol' : 'ul'">
          <li v-for="(option, position) in group.options" :key="position">
            <small v-if="option.when">{{ local(option.when) }}</small>
            {{ local(option.label) }}
          </li>
        </component>
      </section>
    </div>
    <p v-if="link.point === undefined && link.stepId === undefined && !rows.length">
      {{ local(route.target ? messages.protected : chapter(route.key).clue) }}
    </p>
  </section>
</template>

<style scoped>
.shared-point {
  white-space: pre-line;
}
.shared-stages {
  padding-inline-start: 1.7em;
  margin-block: 1em;
  color: var(--muted);
  line-height: 1.85;
}
.shared-stages li::marker {
  color: var(--red);
}
.shared-menu small {
  display: block;
}
</style>
