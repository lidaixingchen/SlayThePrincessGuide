<script setup lang="ts">
import { computed, ref, watch, nextTick, onMounted, onUnmounted } from 'vue'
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
import { albumAdjacent, albumEntryReadable, albumScope, previewAlbumEntry } from '../album.ts'
import type { AlbumDirection } from '../domain/album.ts'
import { albumLabels } from '../i18n/album.ts'
import { reading } from '../reading.ts'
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
const revealedArt: Ref<Set<string>> = ref(new Set<string>())
const revealedAnswers: Ref<Set<string>> = ref(new Set<string>())
const pictureControl: Ref<HTMLElement | null> = ref(null)
const answerTitle: Ref<HTMLElement | null> = ref(null)
const answerVisible: ComputedRef<boolean> = computed((): boolean => {
  const { kind, id }: Target = target.value
  return kind === 'fact' || albumEntryReadable(kind, id, revealedAnswers.value.has(id))
})
function artVisible(id: string): boolean {
  return albumEntryReadable('memory', id, revealedArt.value.has(id))
}
async function revealArt(id: string): Promise<void> {
  revealedArt.value.add(id)
  await nextTick()
  pictureControl.value?.focus()
}
async function revealAnswer(id: string): Promise<void> {
  revealedAnswers.value.add(id)
  await nextTick()
  answerTitle.value?.focus()
}
const pic: ComputedRef<Memory | null> = computed(
  (): Memory | null =>
    memory.value ??
    (answerVisible.value && badge.value?.cell && visibleMemory(cell(badge.value.cell), prefs.level)
      ? cell(badge.value.cell)
      : null),
)
const pictureVisible: ComputedRef<boolean> = computed(
  (): boolean => !!pic.value && artVisible(pic.value.id),
)
const previewChapter: ComputedRef<string> = computed((): string =>
  memory.value && !answerVisible.value ? chapterKey(memory.value.id) : group.value,
)
const scope: ComputedRef<ReturnType<typeof albumScope>> = computed(
  (): ReturnType<typeof albumScope> => albumScope(target.value),
)
const allowed: ComputedRef<Memory[]> = computed((): Memory[] =>
  !scope.value && memory.value
    ? chapter(chapterKey(memory.value.id)).cells.filter((c: Memory): boolean =>
        visibleMemory(c, prefs.level),
      )
    : [],
)
const related: ComputedRef<Achievement[]> = computed((): Achievement[] =>
  answerVisible.value && memory.value
    ? relatedAwards(memory.value.id).filter(
        (a: Achievement): boolean =>
          visibleAward(a, prefs.level) &&
          albumEntryReadable('achievement', a.id, revealedAnswers.value.has(a.id)),
      )
    : [],
)
const together: ComputedRef<string[]> = computed((): string[] =>
  answerVisible.value
    ? (memory.value?.together ?? []).filter(
        (id: string): boolean => visibleMemory(cell(id), prefs.level) && artVisible(id),
      )
    : [],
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
function neighbor(direction: AlbumDirection): Target | undefined {
  if (scope.value) return albumAdjacent(target.value, direction)
  const next: Memory | undefined = allowed.value[index.value + direction]
  return next ? { kind: 'memory', id: next.id, origin: origin.value } : undefined
}
const previous: ComputedRef<Target | undefined> = computed((): Target | undefined => neighbor(-1))
const next: ComputedRef<Target | undefined> = computed((): Target | undefined => neighbor(1))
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
  if (!pictureVisible.value) return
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
function turn(direction: AlbumDirection): void {
  const adjacent: Target | undefined = direction === -1 ? previous.value : next.value
  if (!adjacent) return
  if (scope.value && adjacent.kind !== 'fact') {
    const relatedOrigin: string | undefined = goalGroup(adjacent) === group.value ? origin.value : undefined
    previewAlbumEntry({ ...adjacent, kind: adjacent.kind, origin: relatedOrigin }, scope.value)
  } else preview(adjacent)
}
function navigate(e: KeyboardEvent): void {
  if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return
  const element: EventTarget | null = e.target
  if (
    element instanceof HTMLElement &&
    element.closest('input, textarea, select, [contenteditable], .manual-link')
  )
    return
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
  moving = false
  reset()
  if (!pic.value) large.value = false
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
        v-if="pictureVisible"
        ref="pictureControl"
        class="art-pan"
        tabindex="-1"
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
      <div v-else class="album-cover">
        <button type="button" class="action" data-reveal-art @click="revealArt(pic.id)">
          <Glyph name="eye" />{{ bi(albumLabels.revealArt) }}
        </button>
      </div>
      <h2 id="dialog-title" class="preview-art-title" aria-live="polite">{{ goalLabel(target) }}</h2>
      <div class="art-controls">
        <ToolButton
          v-if="memory || scope"
          :label="t('previous')"
          icon="left"
          :disabled="!previous"
          @click="turn(-1)"
        />
        <ToolButton
          :label="t('zoomOut')"
          icon="minus"
          :disabled="!pictureVisible || scale === BASE"
          @click="zoom(-ZOOM_STEP)"
        />
        <button class="percent" :title="t('fitImage')" :disabled="!pictureVisible" @click="reset">
          {{ scale * 100 }}%
        </button>
        <ToolButton
          :label="t('zoomIn')"
          icon="plus"
          :disabled="!pictureVisible || scale === MAXIMUM"
          @click="zoom(ZOOM_STEP)"
        />
        <ToolButton
          v-if="memory || scope"
          :label="t('next')"
          icon="right"
          :disabled="!next"
          @click="turn(1)"
        />
        <ToolButton :label="t('close')" icon="close" @click="large = false" />
      </div>
    </section>
  </template>
  <template v-else>
    <div class="dialog-heading preview-heading">
      <div class="preview-title">
        <small>{{ t(target.kind) }} · {{ localName(previewChapter) }}</small>
        <h2 id="dialog-title" aria-live="polite">{{ goalLabel(target) }}</h2>
      </div>
      <div class="tools">
        <ShareButton :item="target" />
        <button class="language-link" :aria-label="t('language')" @click="changeLanguage">
          {{ prefs.lang === 'zh' ? 'EN' : '中' }}
        </button>
        <template v-if="memory || scope"
          ><ToolButton
            :label="t('previous')"
            icon="left"
            :disabled="!previous"
            @click="turn(-1)" /><ToolButton
            :label="t('next')"
            icon="right"
            :disabled="!next"
            @click="turn(1)"
        /></template>
        <ToolButton :label="t('close')" icon="close" @click="closeOverlay" />
      </div>
    </div>
    <div class="detail-scroll scrollable">
      <div class="detail-layout" :class="{ compact: !pic, 'covered-preview': pic && !pictureVisible }">
        <div v-if="pic" class="detail-media">
          <template v-if="pictureVisible">
            <button
              :aria-label="t(localImage(pic.id) ? 'fullImage' : 'artView')"
              ref="pictureControl"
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
          </template>
          <div v-else class="album-cover detail-cover">
            <button type="button" class="action" data-reveal-art @click="revealArt(pic.id)">
              <Glyph name="eye" />{{ bi(albumLabels.revealArt) }}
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
          <img v-if="!pic && reading.mode === 'full'" class="story-icon" :src="logo(group)" alt="" />
          <template v-if="note"
            ><h3>{{ other(note.title) }}</h3>
            <p>{{ bi(note.body) }}</p></template
          >
          <template v-if="badge">
            <p class="fine">{{ other(badge.title) }}</p>
            <div class="game-quote">
              <small>{{ t('official') }}</small>
              <p>{{ bi(badge.hint) }}</p>
              <p class="fine">{{ other(badge.hint) }}</p>
            </div>
          </template>
          <template v-if="(memory || badge) && answerVisible">
            <h3 ref="answerTitle" tabindex="-1">{{ t('unlock') }}</h3>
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
          <button
            v-else-if="memory || badge"
            type="button"
            class="action preview-reveal-answer"
            data-reveal-answer
            @click="revealAnswer(target.id)"
          >
            <Glyph name="guide" />{{ bi(albumLabels.revealAnswer) }}
          </button>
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
          <details v-if="answerVisible" class="fold refs">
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
      <template v-if="answerVisible">
        <button class="action" @click="trace(target, 'guide')">
          <Glyph name="guide" />{{ t('guide') }}
        </button>
        <button class="action ink" @click="trace(target)"><Glyph name="map" />{{ t('jump') }}</button>
      </template>
    </footer>
  </template>
</template>
