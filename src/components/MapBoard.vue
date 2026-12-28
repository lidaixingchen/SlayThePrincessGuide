<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted, watch, nextTick } from 'vue'
import type { Ref, ComputedRef } from 'vue'
import { paint, hitNode, inside, viewport, preload, redrawMapText } from '../map/drawing.ts'
import type { Paint } from '../map/drawing.ts'
import { vertices, area, center, edges, fromGroup, visible } from '../domain/navigation.ts'
import type { Box, Edge, Vertex } from '../domain/navigation.ts'
import { chapterCover, START } from '../domain/catalog.ts'
import { galleryImage, pictures } from '../media.ts'
import { showPicture } from '../reading.ts'
import {
  ui,
  view,
  prefs,
  currentTrail,
  t,
  localName,
  inspect,
  home,
  mobile,
  hasBack,
  hasNext,
  historyStep,
  closeTrace,
  nodeTitle,
  trackText,
  DESKTOP_SCALE,
} from '../state.ts'
import type { Camera } from '../state.ts'
import ToolButton from './ToolButton.vue'
import ShareButton from './ShareButton.vue'
import Glyph from './Glyph.vue'
import Inspector from './Inspector.vue'

interface Point {
  x: number
  y: number
}
interface Gesture {
  at: Point
  cam: Camera
  span: number
}
interface Hint extends Point {
  id: number
  group: string
}
const board: Ref<HTMLElement | null> = ref(null)
const screen: Ref<HTMLCanvasElement | null> = ref(null)
const mini: Ref<HTMLCanvasElement | null> = ref(null)
const width: Ref<number> = ref(0)
const height: Ref<number> = ref(0)
const dragging: Ref<boolean> = ref(false)
const hover: Ref<number> = ref(-1)
const tooltip: Ref<Hint | null> = ref(null)
const MIN_SCALE: number = 0.008
const MAX_SCALE: number = 2.8
const START_WIDTH: number = 1620
const START_HEIGHT: number = 1240
const PHONE_WIDTH: number = 1150
const SCALE_RATIO: number = 1.29
const ZOOM_SPEED: number = 0.0015
const VIEW_PADDING: number = 0.85
const FOCUS_FRACTION: number = 0.72
const SIDEBAR_WIDTH: number = 340
const DRAWER_FRACTION: number = 0.45
const MINIMAP_SIZE: number = 182
const MINI_H: number = Math.round((MINIMAP_SIZE * area.height) / area.width)
const TOOLTIP_DELAY: number = 330
const MAX_TIP: number = 232
const STROKE_DELTA: number = 5
const PAN_STEP: number = 90
const DPR_LIMIT: number = 2.5
const FIRST_CHOICE: number = 0
const FOCAL: number = vertices.findIndex((v: Vertex): boolean => v.key === START && v.n === FIRST_CHOICE)
const HINT_SHIFT: number = 16
const DISPLAY_SHIFT: number = 12
const POINTS: Map<number, Point> = new Map()
const cap = (s: number): number => Math.min(MAX_SCALE, Math.max(MIN_SCALE, s))
const ratio = (): number => Math.min(window.devicePixelRatio || 1, DPR_LIMIT)
const cam: ComputedRef<Camera> = computed((): Camera => {
  if (view.camera.scale) return view.camera
  const [x, y]: [number, number] = center(vertices[FOCAL]!)
  return {
    x,
    y: y + DISPLAY_SHIFT,
    scale: cap(
      Math.min(
        width.value / (mobile.value ? PHONE_WIDTH : START_WIDTH),
        height.value / START_HEIGHT,
        DESKTOP_SCALE,
      ),
    ),
  }
})
const overview: ComputedRef<boolean> = computed((): boolean => prefs.mini && !mobile.value)
const scalePercent: ComputedRef<number> = computed((): number => Math.round(cam.value.scale * 100))
const boxOnMini: ComputedRef<Record<string, string>> = computed((): Record<string, string> => {
  const rect: Box = viewport(cam.value, width.value, height.value)
  const percent = (v: number, den: number): string => (v / den) * 100 + '%'
  return {
    left: percent(rect.x, area.width),
    top: percent(rect.y, area.height),
    width: percent(rect.w, area.width),
    height: percent(rect.h, area.height),
  }
})
const fork: ComputedRef<number> = computed((): number => {
  const path: number[] = currentTrail.value.nodes
  const before: number = path.indexOf(view.focus)
  return (
    path
      .slice(0, before)
      .reverse()
      .find((id: number): boolean => edges.filter((e: Edge): boolean => e[0] === id).length > 1) ?? -1
  )
})
let observer: ResizeObserver | undefined
let frame: number = 0
let timer: number | undefined
let gesture: Gesture | undefined
let moved: boolean = false

function render(
  target: HTMLCanvasElement | null,
  w: number,
  h: number,
  camera: Camera,
  miniMode: boolean,
): void {
  if (!target || !w || !h) return
  const ctx: CanvasRenderingContext2D | null = target.getContext('2d')
  if (!ctx) return
  const dpr: number = ratio()
  const px: number = Math.round(w * dpr)
  const py: number = Math.round(h * dpr)
  if (target.width !== px || target.height !== py) {
    target.width = px
    target.height = py
  }
  const props: Paint = {
    cam: camera,
    w,
    h,
    dpr,
    lang: prefs.lang,
    tier: prefs.level,
    dark: prefs.dark,
    route: currentTrail.value,
    active: view.focus,
    hover: hover.value,
    mini: miniMode,
  }
  paint(ctx, props)
}
function draw(): void {
  frame = 0
  render(screen.value, width.value, height.value, cam.value, false)
}
function schedule(): void {
  if (!frame) frame = requestAnimationFrame(draw)
}
function drawMini(): void {
  render(
    mini.value,
    MINIMAP_SIZE,
    MINI_H,
    { x: area.width / 2, y: area.height / 2, scale: MINIMAP_SIZE / area.width },
    true,
  )
}
function resize(): void {
  if (!board.value) return
  width.value = board.value.clientWidth
  height.value = board.value.clientHeight
  schedule()
}
function inspectFocus(): void {
  view.inspect = true
  focus()
}
function focus(): void {
  ui.pendingFocus = false
  const v: Vertex | undefined = vertices[view.focus]
  if (!v) return
  const b: Box = v.box ?? v
  const margin: number =
    view.inspect && !mobile.value ? Math.min(width.value * DRAWER_FRACTION, SIDEBAR_WIDTH) : 0
  const lower: number = view.inspect && mobile.value ? height.value * DRAWER_FRACTION : 0
  const w: number = width.value - margin
  const h: number = height.value - lower
  const scale: number = cap(
    Math.min(
      (w * FOCUS_FRACTION) / b.w,
      (h * FOCUS_FRACTION) / b.h,
      mobile.value ? DESKTOP_SCALE : Math.max(DESKTOP_SCALE, cam.value.scale),
    ),
  )
  const [x, y]: [number, number] = center(b)
  view.camera = inside({ x: x + margin / (2 * scale), y: y + lower / (2 * scale), scale })
}
function hideTip(): void {
  window.clearTimeout(timer)
  tooltip.value = null
  hover.value = -1
}
function point(ev: PointerEvent | WheelEvent, el: HTMLElement = screen.value!): Point {
  const rect: DOMRect = el.getBoundingClientRect()
  return { x: ev.clientX - rect.left, y: ev.clientY - rect.top }
}
function identify(at: Point): number {
  const c: Camera = cam.value
  return hitNode(
    c.x + (at.x - width.value / 2) / c.scale,
    c.y + (at.y - height.value / 2) / c.scale,
    c.scale,
    prefs.level,
  )
}
const midpoint = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
const distance = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y)
function layoutGesture(): { at: Point; span: number } {
  const [a, b]: Point[] = Array.from(POINTS.values())
  return b ? { at: midpoint(a!, b), span: Math.max(1, distance(a!, b)) } : { at: a!, span: 0 }
}
function begin(ev: PointerEvent): void {
  if (ev.button !== 0) return
  ui.popover = false
  hideTip()
  screen.value?.setPointerCapture(ev.pointerId)
  POINTS.set(ev.pointerId, point(ev))
  moved = POINTS.size > 1
  gesture = { ...layoutGesture(), cam: { ...cam.value } }
  dragging.value = true
}
function panZoom(before: Camera, at: Point, to: Point, scale: number): void {
  const dx: number = width.value / 2
  const dy: number = height.value / 2
  view.camera = inside({
    x: before.x + (at.x - dx) / before.scale - (to.x - dx) / scale,
    y: before.y + (at.y - dy) / before.scale - (to.y - dy) / scale,
    scale,
  })
}
function move(ev: PointerEvent): void {
  const at: Point = point(ev)
  if (!gesture || !POINTS.has(ev.pointerId)) {
    if (ev.pointerType !== 'mouse') return
    const id: number = identify(at)
    if (id === hover.value) return
    hideTip()
    hover.value = id
    if (id < 0) return
    const v: Vertex = vertices[id]!
    const key: string = v.key
    timer = window.setTimeout((): void => {
      if (!visible(id, prefs.level) || id !== hover.value) return
      tooltip.value = {
        id,
        group: fromGroup(key) === id ? key : '',
        x: Math.max(HINT_SHIFT, Math.min(width.value - MAX_TIP - HINT_SHIFT, at.x + HINT_SHIFT)),
        y: Math.max(HINT_SHIFT, Math.min(height.value - MAX_TIP, at.y + HINT_SHIFT)),
      }
    }, TOOLTIP_DELAY)
    return
  }
  POINTS.set(ev.pointerId, at)
  const now: { at: Point; span: number } = layoutGesture()
  if (distance(now.at, gesture.at) > STROKE_DELTA || POINTS.size > 1) moved = true
  if (!moved) return
  const anchor: Camera = gesture.cam
  const scale: number = gesture.span ? cap((anchor.scale * now.span) / gesture.span) : anchor.scale
  panZoom(anchor, gesture.at, now.at, scale)
}
function end(ev: PointerEvent): void {
  if (!POINTS.has(ev.pointerId)) return
  POINTS.delete(ev.pointerId)
  if (POINTS.size) {
    gesture = { ...layoutGesture(), cam: { ...cam.value } }
    return
  }
  dragging.value = false
  gesture = undefined
  if (moved || ev.type !== 'pointerup') return
  const id: number = identify(point(ev))
  if (id >= 0) inspect(id)
  else if (view.inspect) view.inspect = false
}
function zoom(factor: number, at: Point = { x: width.value / 2, y: height.value / 2 }): void {
  hideTip()
  panZoom(cam.value, at, at, cap(cam.value.scale * factor))
}
function wheel(ev: WheelEvent): void {
  zoom(Math.exp(-ev.deltaY * ZOOM_SPEED), point(ev))
}
function fit(route: boolean = false): void {
  if (!route || !currentTrail.value.nodes.length) {
    view.camera = {
      x: area.width / 2,
      y: area.height / 2,
      scale: cap(Math.min(width.value / area.width, height.value / area.height) * VIEW_PADDING),
    }
    return
  }
  const points: Vertex[] = currentTrail.value.nodes.map((id: number): Vertex => vertices[id]!)
  const x: number = Math.min(...points.map((v: Vertex): number => v.x))
  const y: number = Math.min(...points.map((v: Vertex): number => v.y))
  const w: number = Math.max(...points.map((v: Vertex): number => v.x + v.w)) - x
  const h: number = Math.max(...points.map((v: Vertex): number => v.y + v.h)) - y
  view.inspect = false
  view.camera = {
    x: x + w / 2,
    y: y + h / 2,
    scale: Math.min(DESKTOP_SCALE, cap(Math.min(width.value / w, height.value / h) * VIEW_PADDING)),
  }
}
function miniature(ev: PointerEvent): void {
  if (ev.type === 'pointermove' && !ev.buttons) return
  mini.value!.setPointerCapture(ev.pointerId)
  const pos: Point = point(ev, mini.value!)
  view.camera = inside({
    x: (area.width * pos.x) / MINIMAP_SIZE,
    y: (area.height * pos.y) / MINI_H,
    scale: Math.max(DESKTOP_SCALE, cam.value.scale),
  })
}
async function fullScreen(): Promise<void> {
  if (document.fullscreenElement) await document.exitFullscreen()
  else await document.documentElement.requestFullscreen()
}
function keys(ev: KeyboardEvent): void {
  if (
    ui.modal ||
    ui.menu ||
    ui.popover ||
    ev.ctrlKey ||
    ev.altKey ||
    ev.metaKey ||
    (ev.target instanceof HTMLElement && ev.target.matches('input,select,button,textarea'))
  )
    return
  const deltas: Record<string, [number, number]> = {
    ArrowLeft: [-1, 0],
    ArrowRight: [1, 0],
    ArrowUp: [0, -1],
    ArrowDown: [0, 1],
  }
  const dir: [number, number] | undefined = deltas[ev.key]
  if (dir) {
    const c: Camera = cam.value
    view.camera = inside({
      ...c,
      x: c.x + (dir[0] * PAN_STEP) / c.scale,
      y: c.y + (dir[1] * PAN_STEP) / c.scale,
    })
  } else if (ev.key === '+' || ev.key === '=') zoom(SCALE_RATIO)
  else if (ev.key === '-') zoom(1 / SCALE_RATIO)
  else if (ev.key === '0') fit()
  else if (ev.key === 'Home') home()
  else return
  ev.preventDefault()
}
watch([cam, hover], schedule)
watch((): boolean => prefs.reading.clearType, redrawMapText, { flush: 'post' })
watch(pictures, (): void => preload(schedule))
watch(
  [currentTrail, prefs, overview, mini],
  (): void => {
    schedule()
    void nextTick(drawMini)
  },
  { deep: true },
)
watch(
  (): number => ui.revision,
  (): void => {
    hideTip()
    focus()
  },
  { flush: 'post' },
)
onMounted((): void => {
  resize()
  observer = new ResizeObserver(resize)
  observer.observe(board.value!)
  if (ui.pendingFocus && view.focus >= 0) focus()
  preload(schedule)
  redrawMapText()
  drawMini()
  window.addEventListener('keydown', keys)
})
onUnmounted((): void => {
  observer?.disconnect()
  cancelAnimationFrame(frame)
  window.clearTimeout(timer)
  window.removeEventListener('keydown', keys)
})
</script>

<template>
  <div ref="board" class="map-board" :class="{ inspecting: view.inspect }">
    <canvas
      ref="screen"
      class="world"
      tabindex="0"
      :aria-label="t('map') + ' · ' + t('mapHint')"
      :class="{ dragging, clickable: hover >= 0 }"
      @wheel.prevent="wheel"
      @pointerdown="begin"
      @pointermove="move"
      @pointerup="end"
      @pointercancel="end"
      @pointerleave="hideTip"
      @contextmenu.prevent
    />
    <div class="map-tools map-top">
      <div class="tools">
        <ToolButton :label="t('back')" icon="back" :disabled="!hasBack" @click="historyStep(-1)" />
        <ToolButton :label="t('forward')" icon="forward" :disabled="!hasNext" @click="historyStep(1)" />
        <ShareButton />
      </div>
      <button class="map-home" @click="home"><Glyph name="locate" :size="16" />{{ t('home') }}</button>
      <button v-if="fork >= 0 && !mobile" class="map-home" @click="inspect(fork)">
        <Glyph name="plan" :size="16" />{{ t('returnFork') }}
      </button>
    </div>
    <div v-if="view.focus >= 0 && !view.inspect" class="pinned-goal">
      <button @click="inspectFocus"><Glyph name="pin" />{{ trackText }}</button>
      <ToolButton :label="t('exitTrack')" icon="close" @click="closeTrace" />
    </div>
    <div
      v-if="tooltip && !dragging"
      class="hover-note"
      :style="{ left: tooltip.x + 'px', top: tooltip.y + 'px' }"
    >
      <img
        v-if="tooltip.group && showPicture(chapterCover(tooltip.group, '', prefs.level))"
        :src="galleryImage(chapterCover(tooltip.group, '', prefs.level), true)"
        alt=""
      />
      <small>{{ localName(vertices[tooltip.id]!.key) }}</small>
      <span>{{ nodeTitle(tooltip.id) }}</span>
    </div>
    <div v-if="overview" class="minimap">
      <div class="mini-surface">
        <canvas
          ref="mini"
          :aria-label="t('minimap')"
          :style="{ width: MINIMAP_SIZE + 'px', height: MINI_H + 'px' }"
          @pointerdown="miniature"
          @pointermove="miniature"
        /><span :style="boxOnMini" />
      </div>
      <ToolButton :label="t('miniClose')" icon="minus" :size="13" @click="prefs.mini = false" />
    </div>
    <ToolButton
      v-else-if="!mobile"
      class="mini-opener"
      :label="t('miniOpen')"
      icon="map"
      @click="prefs.mini = true"
    />
    <p v-if="!view.inspect && view.key === START && view.focus < 0" class="map-hint">
      {{ t(mobile ? 'mobileHint' : 'mapHint') }}
    </p>
    <div class="tools map-tools map-bottom">
      <ToolButton :label="t('zoomOut')" icon="minus" @click="zoom(1 / SCALE_RATIO)" />
      <button class="percent" :title="t('fit')" @click="fit()">{{ scalePercent }}%</button>
      <ToolButton :label="t('zoomIn')" icon="plus" @click="zoom(SCALE_RATIO)" />
      <ToolButton :label="t('fit')" icon="fit" @click="fit()" />
      <ToolButton v-if="!mobile" :label="t('fullscreen')" icon="full" @click="fullScreen" />
    </div>
    <Inspector v-if="view.inspect" :key="view.focus" @fit="fit(true)" />
  </div>
</template>
