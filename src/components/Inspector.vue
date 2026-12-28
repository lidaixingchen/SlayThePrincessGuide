<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { ComputedRef, Ref } from 'vue'
import { captions, edges, visible, focusAt, occurrences } from '../domain/navigation.ts'
import type { Edge } from '../domain/navigation.ts'
import {
  chapter,
  variants,
  saveText,
  visibleAward,
  visibleMemory,
  memories,
  awards,
  chapterKey,
} from '../domain/catalog.ts'
import { logo, galleryImage } from '../media.ts'
import type { Memory, Achievement } from '../domain/catalog.ts'
import {
  view,
  bi,
  other,
  t,
  prefs,
  selected,
  steps,
  inspect,
  nodeTitle,
  trackText,
  moveToStep,
  showGroup,
  page,
  localName,
  closeTrace,
  preview,
} from '../state.ts'
import Glyph from './Glyph.vue'
import { reading, showPicture } from '../reading.ts'
import { readText as read } from '../i18n/reading.ts'
import ToolButton from './ToolButton.vue'
const exposed: Ref<number | null> = ref(null)
watch(
  [
    (): string => reading.mode,
    (): number => view.focus,
    (): string => view.origin,
    (): number => prefs.level,
  ],
  (): void => {
    exposed.value = null
  },
)
defineEmits<{ fit: [] }>()
function onSelection(item: Memory | Achievement): boolean {
  if (item.anchor !== selected.value?.n || item.id === view.track?.id) return false
  const key: string = 'target' in item ? item.target : item.key
  if (key === view.key && item.origin && item.origin !== view.origin) return false
  return focusAt(key, item.origin || view.origin, item.anchor) === view.focus
}
const pictures: ComputedRef<Memory[]> = computed((): Memory[] =>
  [...memories.values()].filter((m: Memory): boolean => onSelection(m) && visibleMemory(m, prefs.level)),
)
const badges: ComputedRef<Achievement[]> = computed((): Achievement[] =>
  awards.filter((a: Achievement): boolean => onSelection(a) && visibleAward(a, prefs.level)),
)
const same: ComputedRef<number[]> = computed((): number[] =>
  selected.value ? occurrences(selected.value.n, prefs.level) : [],
)
const at: ComputedRef<number> = computed((): number => same.value.indexOf(view.focus))
function cycle(by: -1 | 1): void {
  const list: number[] = same.value
  inspect(list[(at.value + by + list.length) % list.length]!)
}
const exits: ComputedRef<number[]> = computed((): number[] => [
  ...new Set(
    edges
      .filter((e: Edge): boolean => e[0] === view.focus || e.slice(3).includes(view.focus))
      .map((e: Edge): number => (e[0] === view.focus && e[3] !== undefined ? e[3] : e[1]))
      .filter((i: number): boolean => visible(i, prefs.level)),
  ),
])
</script>
<template>
  <section class="inspector scrollable" v-if="selected" :aria-label="t('here')">
    <header>
      <span>{{ t(view.track ? 'track' : 'here') }}</span
      ><ToolButton icon="close" :label="t('close')" @click="view.inspect = false" />
    </header>
    <div class="inspector-head">
      <img v-if="reading.mode === 'full'" :src="logo(view.key)" alt="" />
      <h2>{{ trackText }}</h2>
      <p>{{ other(chapter(view.key).title) }}</p>
    </div>
    <div class="focus-name" v-if="selected.n !== chapter(view.key).anchor">
      <strong>{{ bi(captions[selected.n]!) }}</strong>
      <p>{{ other(captions[selected.n]!) }}</p>
    </div>
    <div class="occurrences" v-if="same.length > 1">
      <ToolButton :label="t('priorMatch')" icon="left" :size="17" @click="cycle(-1)" />
      <span>{{ t('sameLabel') }} · {{ at + 1 }} / {{ same.length }}</span>
      <ToolButton :label="t('nextMatch')" icon="right" :size="17" @click="cycle(1)" />
    </div>
    <div v-if="exits.length" class="path-choices">
      <button v-for="id in exits" :key="id" class="small-link" @click="inspect(id)">
        {{ nodeTitle(id) }} <Glyph name="right" :size="14" />
      </button>
    </div>
    <div v-if="variants[view.key]!.length > 1" class="row-opts">
      <button
        v-for="route in variants[view.key]"
        :key="route.origin"
        :class="{ picked: view.origin === route.origin }"
        @click="showGroup(view.key, 'map', route.origin)"
      >
        {{ t('sourceRoute') }} {{ localName(route.origin) }}
      </button>
    </div>
    <button
      v-if="reading.mode !== 'full'"
      class="small-link reading-route"
      @click="exposed = exposed === view.focus ? null : view.focus"
    >
      <Glyph :name="exposed === view.focus ? 'eyeOff' : 'eye'" />{{
        bi(exposed === view.focus ? read.conceal : read.reveal)
      }}
    </button>
    <template v-if="reading.mode === 'full' || exposed === view.focus">
      <h3>{{ t('routeSteps') }}</h3>
      <ol class="step-list">
        <li v-for="(s, j) in steps" :key="j" :class="{ current: s.anchor === selected.n }">
          <button @click="moveToStep(s, j)">{{ bi(s.text) }}</button>
        </li>
      </ol>
      <p class="save-box">
        <Glyph name="bookmark" :size="17" />{{ bi(saveText(view.key, view.origin, prefs.level)) }}
      </p>
      <template v-if="pictures.length">
        <h3>{{ t('related') }}</h3>
        <div class="photo-sheet">
          <button
            v-for="m in pictures"
            :key="m.id"
            :data-linked-memory="m.id"
            :title="localName(chapterKey(m.id)) + ' ' + m.pos + ' · ' + bi(m.hint)"
            :aria-label="localName(chapterKey(m.id)) + ' ' + m.pos"
            @click="preview({ kind: 'memory', id: m.id })"
          >
            <img v-if="showPicture(m.id)" :src="galleryImage(m.id, true)" alt="" loading="lazy" /><Glyph
              v-else
              name="lock"
            /><span>{{ m.pos }}</span>
          </button>
        </div>
      </template>
      <template v-if="badges.length">
        <h3>{{ t('associated') }}</h3>
        <div class="path-choices">
          <button
            v-for="a in badges"
            :key="a.id"
            class="small-link"
            @click="preview({ kind: 'achievement', id: a.id })"
          >
            {{ bi(a.title) }} <Glyph name="right" :size="14" />
          </button>
        </div>
      </template>
    </template>
    <div class="row-opts stack">
      <button v-if="view.track" class="action ink" @click="preview(view.track)">
        {{ t('focusItem') }}
      </button>
      <button class="action" @click="page('guide')"><Glyph name="guide" />{{ t('guide') }}</button>
      <button class="action" @click="$emit('fit')"><Glyph name="fit" />{{ t('fitTrail') }}</button>
      <button class="small-link" @click="closeTrace">{{ t('exitTrack') }}</button>
    </div>
  </section>
</template>
