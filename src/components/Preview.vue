<script setup lang="ts">
import { computed, ref, watch, onMounted, onUnmounted } from 'vue'
import type { ComputedRef, Ref } from 'vue'
import {
  achievements,
  cell,
  chapter,
  chapterKey,
  relatedAwards,
  visibleMemory,
  visibleAward,
  saveText,
  detailSteps,
  scriptPath,
  START,
  BETWEEN,
} from '../domain/catalog.ts'
import { logo, galleryImage, localImage } from '../media.ts'
import type { Achievement, Memory, Step } from '../domain/catalog.ts'
import { facts } from '../domain/navigation.ts'
import type { Fact } from '../domain/navigation.ts'
import {
  ui,
  prefs,
  t,
  bi,
  other,
  goalLabel,
  goalGroup,
  goalOrigin,
  goal,
  preview,
  trace,
  localName,
  closeOverlay,
  changeLanguage,
} from '../state.ts'
import type { Target } from '../state.ts'
import Glyph from './Glyph.vue'
import ToolButton from './ToolButton.vue'
import ShareButton from './ShareButton.vue'
import CheckMark from './CheckMark.vue'

const target: ComputedRef<Target> = computed((): Target => ui.preview!)
const group: ComputedRef<string> = computed((): string => goalGroup(target.value))
const item: ComputedRef<Memory | Achievement | Fact> = computed((): Memory | Achievement | Fact =>
  goal(target.value),
)
const memory: ComputedRef<Memory | null> = computed((): Memory | null =>
  target.value.kind === 'memory' ? cell(target.value.id) : null,
)
const badge: ComputedRef<Achievement | null> = computed((): Achievement | null =>
  target.value.kind === 'achievement' ? achievements.get(target.value.id)! : null,
)
const note: ComputedRef<Fact | null> = computed((): Fact | null =>
  target.value.kind === 'fact' ? facts[Number(target.value.id)]! : null,
)
const pic: ComputedRef<Memory | null> = computed(
  (): Memory | null =>
    memory.value ??
    (badge.value?.cell && visibleMemory(cell(badge.value.cell), prefs.level)
      ? cell(badge.value.cell)
      : null),
)
const allowed: ComputedRef<Memory[]> = computed((): Memory[] =>
  memory.value
    ? chapter(chapterKey(memory.value.id)).cells.filter((c: Memory): boolean =>
        visibleMemory(c, prefs.level),
      )
    : [],
)
const related: ComputedRef<Achievement[]> = computed((): Achievement[] =>
  memory.value
    ? relatedAwards(memory.value.id).filter((a: Achievement): boolean => visibleAward(a, prefs.level))
    : [],
)
const together: ComputedRef<string[]> = computed((): string[] =>
  (memory.value?.together ?? []).filter((id: string): boolean => visibleMemory(cell(id), prefs.level)),
)
const origin: ComputedRef<string> = computed((): string => goalOrigin(target.value))
const route: ComputedRef<Step[]> = computed((): Step[] =>
  group.value === START || group.value === BETWEEN
    ? []
    : detailSteps(group.value, origin.value, target.value.id),
)
const index: ComputedRef<number> = computed((): number =>
  allowed.value.findIndex((v: Memory): boolean => v.id === target.value.id),
)
const sources: ComputedRef<string[]> = computed((): string[] => {
  const data: Memory | Fact | Achievement = item.value
  if ('ref' in data) return [data.ref]
  return data.grants
    .split(/[,，、·]\s*/)
    .map((ref: string): string =>
      ref.trim().replace(/^(\w+)\.rpy/, (_: string, k: string): string => scriptPath(k)),
    )
})
const ZOOM_STEP: number = 0.5
const MAXIMUM: number = 4
const BASE: number = 1
const large: Ref<boolean> = ref(false)
const scale: Ref<number> = ref(BASE)
const dx: Ref<number> = ref(0)
const dy: Ref<number> = ref(0)
let originX: number = 0
let originY: number = 0
let moving: boolean = false
function reset(): void {
  scale.value = BASE
  dx.value = 0
  dy.value = 0
}
function zoom(change: number): void {
  scale.value = Math.min(MAXIMUM, Math.max(BASE, scale.value + change))
  if (scale.value === BASE) reset()
}
function start(ev: PointerEvent): void {
  moving = true
  originX = ev.clientX - dx.value
  originY = ev.clientY - dy.value
  const targetElement: HTMLElement = ev.currentTarget as HTMLElement
  targetElement.setPointerCapture(ev.pointerId)
}
function drag(ev: PointerEvent): void {
  if (!moving || scale.value === BASE) return
  const maxX: number = (innerWidth * (scale.value - BASE)) / 2
  const maxY: number = (innerHeight * (scale.value - BASE)) / 2
  dx.value = Math.max(-maxX, Math.min(maxX, ev.clientX - originX))
  dy.value = Math.max(-maxY, Math.min(maxY, ev.clientY - originY))
}
function stop(): void {
  moving = false
}
function turn(direction: number): void {
  const next: Memory | undefined = allowed.value[index.value + direction]
  if (next) preview({ kind: 'memory', id: next.id, origin: origin.value })
}
function navigate(e: KeyboardEvent): void {
  if (e.key === 'ArrowLeft') turn(-1)
  if (e.key === 'ArrowRight') turn(1)
  if (large.value && e.key === 'Escape') {
    e.preventDefault()
    large.value = false
  }
  if (large.value && (e.key === '+' || e.key === '=')) zoom(ZOOM_STEP)
  if (large.value && e.key === '-') zoom(-ZOOM_STEP)
}
watch(target, (): void => {
  reset()
  const body: HTMLElement | null = document.querySelector('.detail-scroll')
  if (body) body.scrollTop = 0
})
watch(large, reset)
onMounted((): void => window.addEventListener('keydown', navigate))
onUnmounted((): void => window.removeEventListener('keydown', navigate))
</script>
<template>
  <template v-if="large && pic">
    <section class="large-art">
      <div
        class="art-pan"
        @wheel.prevent="zoom($event.deltaY < 0 ? ZOOM_STEP : -ZOOM_STEP)"
        @pointerdown="start"
        @pointermove="drag"
        @pointerup="stop"
        @pointercancel="stop"
        @dblclick="scale === BASE ? zoom(BASE) : reset()"
      >
        <img
          :src="galleryImage(pic.id)"
          :alt="bi(pic.hint)"
          :style="{ transform: 'translate(' + dx + 'px,' + dy + 'px) scale(' + scale + ')' }"
          draggable="false"
        />
      </div>
      <div class="art-controls">
        <ToolButton
          v-if="memory"
          :label="t('previous')"
          icon="left"
          :disabled="index === 0"
          @click="turn(-1)"
        />
        <ToolButton
          :label="t('zoomOut')"
          icon="minus"
          :disabled="scale === BASE"
          @click="zoom(-ZOOM_STEP)"
        />
        <button class="percent" :title="t('fitImage')" @click="reset">{{ scale * 100 }}%</button>
        <ToolButton
          :label="t('zoomIn')"
          icon="plus"
          :disabled="scale === MAXIMUM"
          @click="zoom(ZOOM_STEP)"
        />
        <ToolButton
          v-if="memory"
          :label="t('next')"
          icon="right"
          :disabled="index === allowed.length - 1"
          @click="turn(1)"
        />
        <ToolButton :label="t('close')" icon="close" @click="large = false" />
      </div>
    </section>
  </template>
  <template v-else>
    <div class="dialog-heading">
      <div>
        <small>{{ t(target.kind) }} · {{ localName(group) }}</small>
        <h2 id="dialog-title">{{ goalLabel(target) }}</h2>
      </div>
      <div class="tools">
        <ShareButton :item="target" />
        <button class="language-link" :aria-label="t('language')" @click="changeLanguage">
          {{ prefs.lang === 'zh' ? 'EN' : '中' }}
        </button>
        <template v-if="memory"
          ><ToolButton
            :label="t('previous')"
            icon="left"
            :disabled="index === 0"
            @click="turn(-1)" /><ToolButton
            :label="t('next')"
            icon="right"
            :disabled="index === allowed.length - 1"
            @click="turn(1)"
        /></template>
        <ToolButton :label="t('close')" icon="close" @click="closeOverlay" />
      </div>
    </div>
    <div class="detail-scroll scrollable">
      <div class="detail-layout" :class="{ compact: !pic }">
        <div v-if="pic" class="detail-media">
          <button
            :aria-label="t(localImage(pic.id) ? 'fullImage' : 'artView')"
            class="art-display"
            @click="large = true"
          >
            <img :src="galleryImage(pic.id)" :alt="bi(pic.hint)" />
            <Glyph name="expand" :size="25" />
          </button>
          <div class="picture-byline">
            <span>{{ localName(chapterKey(pic.id)) }} · {{ pic.pos }}</span>
            <button class="small-link" @click="large = true">
              {{ t(localImage(pic.id) ? 'fullImage' : 'artView') }}
            </button>
          </div>
          <div class="game-quote" v-if="memory">
            <small>{{ t('official') }}</small>
            <p>{{ bi(memory.hint) }}</p>
            <p class="fine">{{ other(memory.hint) }}</p>
          </div>
          <div class="also" v-if="together.length">
            <h3>{{ t('together') }}</h3>
            <div class="mini-strip">
              <button
                v-for="otherId in together"
                :key="otherId"
                @click="preview({ kind: 'memory', id: otherId })"
              >
                <img :src="galleryImage(otherId, true)" alt="" />{{ cell(otherId).pos }}
              </button>
            </div>
          </div>
          <button class="small-link" v-if="badge" @click="preview({ kind: 'memory', id: pic.id })">
            {{ t('related') }} <Glyph name="right" :size="14" />
          </button>
        </div>
        <div class="detail-copy">
          <img v-if="!pic" class="story-icon" :src="logo(group)" alt="" />
          <template v-if="note"
            ><h3>{{ other(note.title) }}</h3>
            <p>{{ bi(note.body) }}</p></template
          >
          <template v-if="badge">
            <p class="fine">{{ other(badge.title) }}</p>
            <div class="game-quote">
              <small>{{ t('official') }}</small>
              <p>{{ bi(badge.hint) }}</p>
            </div>
          </template>
          <template v-if="memory || badge">
            <h3>{{ t('unlock') }}</h3>
            <p class="goal-text">{{ bi((memory ?? badge)!.goal) }}</p>
            <details v-if="route.length" class="fold" :open="route.length <= 3">
              <summary>{{ t('entry') }} · {{ localName(group) }}</summary>
              <ol>
                <li v-for="(s, i) in route" :key="i">{{ bi(s.text) }}</li>
              </ol>
            </details>
            <p class="save-box">
              <Glyph name="bookmark" :size="16" />{{ bi(saveText(group, origin, prefs.level)) }}
            </p>
          </template>
          <div v-if="related.length" class="also">
            <h3>{{ t('associated') }}</h3>
            <button
              class="small-link"
              v-for="a in related"
              :key="a.id"
              @click="preview({ kind: 'achievement', id: a.id })"
            >
              {{ bi(a.title) }} <Glyph name="right" :size="14" />
            </button>
          </div>
          <details class="fold refs">
            <summary>{{ t('evidence') }}</summary>
            <code v-for="src in sources" :key="src">{{ src }}</code>
            <code v-if="memory"
              >gallery_staging.rpy · en {{ memory.source }} / zh-Hans {{ memory.translation }}</code
            >
            <code v-if="badge">{{ badge.id }}</code>
          </details>
        </div>
      </div>
    </div>
    <footer class="dialog-actions">
      <CheckMark
        v-if="memory || badge"
        :kind="memory ? 'images' : 'badges'"
        :id="target.id"
        :label="goalLabel(target)"
        full
      />
      <button class="action" @click="trace(target, 'guide')"><Glyph name="guide" />{{ t('guide') }}</button>
      <button class="action ink" @click="trace(target)"><Glyph name="map" />{{ t('jump') }}</button>
    </footer>
  </template>
</template>
