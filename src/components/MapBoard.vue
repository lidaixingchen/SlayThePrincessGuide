<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import type { ComputedRef, Ref } from 'vue'
import { hitMap, paint, preload, redrawMapText } from '../map/drawing.ts'
import type { MapHit, MapLayout, Paint } from '../map/drawing.ts'
import { legendReadingScale, mapLegendBounds } from '../map/layout.ts'
import { mapLegend } from '../domain/map-notes.ts'
import type { MapNote } from '../domain/map-notes.ts'
import { positionIndex } from '../domain/map-positions.ts'
import { area, fromGroup, vertices } from '../domain/navigation.ts'
import type { Box, Vertex } from '../domain/navigation.ts'
import { chapterCover, START } from '../domain/catalog.ts'
import { galleryImage, pictures } from '../media.ts'
import { showPicture } from '../reading.ts'
import { openStar, pointAccess, readablePoint, starProgress } from '../map/access.ts'
import {
  branchHighlight,
  following,
  followingPoint,
  nextPoint,
  visitBranch,
  visitIndex,
} from '../map/tracking.ts'
import type { BranchHighlight } from '../map/tracking.ts'
import { routeOverviewStops } from '../map/overview.ts'
import type { OverviewStep, OverviewStop } from '../map/overview.ts'
import { clamp, cover } from '../map/geometry.ts'
import type { Point } from '../map/geometry.ts'
import {
  availableViewport,
  boxCenter,
  fitCamera,
  mapPoint,
  panCamera,
  revealCamera,
} from '../map/viewport.ts'
import { mapToolsText as labels } from '../i18n/map-tools.ts'
import { inspectorText } from '../i18n/inspector.ts'
import { walkLabels } from '../i18n/walk.ts'
import {
  bi,
  clearMapSelection,
  currentTrail,
  focusedAction,
  DESKTOP_SCALE,
  dismissMapSelection,
  hasMapSelection,
  home,
  inspect,
  localName,
  mapStepId,
  mobile,
  nodeTitle,
  prefs,
  routePlan,
  steps,
  t,
  ui,
  view,
} from '../state.ts'
import type { Camera } from '../state.ts'
import Inspector from './Inspector.vue'
import MapNotes from './MapNotes.vue'
import Glyph from './Glyph.vue'
import MapTools from './MapTools.vue'
import ToolButton from './ToolButton.vue'

type Overview = 'world' | 'route' | 'legend'
interface Gesture {
  at: Point
  cam: Camera
  span: number
  minScale: number
  dismissOverlay: boolean
}
interface Hint extends Point {
  id: number
  group: string
}

const MAX_SCALE: number = 2.8
const START_WIDTH: number = 1620
const START_HEIGHT: number = 1240
const PHONE_WIDTH: number = 1150
const SCALE_RATIO: number = 1.29
const ZOOM_SPEED: number = 0.0015
const OVERVIEW_PADDING: number = 0.9
const OVERVIEW_LIST_FRACTION: number = 0.28
const FOCUS_PADDING: number = 0.8
const VIEW_GAP: number = 10
const MINI_WIDTH: number = 182
const MINI_HEIGHT: number = Math.round((MINI_WIDTH * area.height) / area.width)
const MINI_MIN_BOARD_HEIGHT: number = 340
const MINI_TOOL_CLEARANCE: number = 40
const TOOLTIP_DELAY: number = 330
const TIP_WIDTH: number = 232
const TIP_HEIGHT: number = 202
const HINT_SHIFT: number = 16
const DRAG_DISTANCE: number = 5
const PAN_STEP: number = 90
const DPR_LIMIT: number = 2.5
const PERCENT: number = 100
const MIN_SPAN: number = 1
const REGULAR_TEXT_PX: number = 16
const ROOT_POINT: number = fromGroup(START)
const WORLD: Box = { x: 0, y: 0, w: area.width, h: area.height }
const MINI_BOX: Box = { x: 0, y: 0, w: MINI_WIDTH, h: MINI_HEIGHT }
const MINI_CAMERA: Camera = fitCamera(WORLD, MINI_BOX, MINI_BOX, 1, MAX_SCALE)
const KEYS: Readonly<Record<string, Point>> = {
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
}

const board: Ref<HTMLElement | null> = ref(null)
const screen: Ref<HTMLCanvasElement | null> = ref(null)
const mini: Ref<HTMLCanvasElement | null> = ref(null)
const overviewPanel: Ref<HTMLDetailsElement | null> = ref(null)
const overviewSummary: Ref<HTMLElement | null> = ref(null)
const bounds: Ref<Box> = ref({ x: 0, y: 0, w: 0, h: 0 })
const available: Ref<Box> = ref({ x: 0, y: 0, w: 0, h: 0 })
const dragging: Ref<boolean> = ref(false)
const hover: Ref<MapHit | undefined> = ref()
const highlightedOption: Ref<number | undefined> = ref()
const highlightedBranch: ComputedRef<BranchHighlight | undefined> = computed(
  (): BranchHighlight | undefined => (view.inspect ? branchHighlight(highlightedOption.value) : undefined),
)
const tooltip: Ref<Hint | null> = ref(null)
const overview: Ref<Overview | undefined> = ref()
const fullscreen: Ref<boolean> = ref(false)
const readingScale: Ref<number> = ref(1)
const miniRoom: Ref<boolean> = ref(false)
const pointers: Map<number, Point> = new Map()
let observer: ResizeObserver | undefined
let resolution: MediaQueryList | undefined
let frame: number = 0
let timer: number | undefined
let gesture: Gesture | undefined
let moved: boolean = false
let pointer: Point | undefined
let layout: MapLayout | undefined
let obstacles: Box[] = []
let overviewBase: Box | undefined
let miniDirty: boolean = true

const usable: ComputedRef<Box> = computed(
  (): Box => (available.value.w && available.value.h ? available.value : bounds.value),
)
const routeBounds: ComputedRef<Box | undefined> = computed((): Box | undefined => {
  let box: Box | undefined
  for (const point of currentTrail.value.nodes) {
    const v: Vertex | undefined = vertices[point]
    if (!v || !readablePoint(point)) continue
    box = box ? cover(box, v.box ?? v) : (v.box ?? v)
  }
  return box
})
const firstLegend: ComputedRef<number | undefined> = computed((): number | undefined =>
  mapLegend
    .map((note: MapNote): number | undefined => positionIndex(note.id))
    .find((id: number | undefined): boolean => id !== undefined && readablePoint(id)),
)
const legendCamera: ComputedRef<Camera | undefined> = computed((): Camera | undefined => {
  const box: Box | undefined = mapLegendBounds(prefs.level, pointAccess.value)
  if (box && usable.value.w && usable.value.h)
    return fitCamera(box, bounds.value, usable.value, OVERVIEW_PADDING, DESKTOP_SCALE)
})
const fitLegend: ComputedRef<boolean> = computed(
  (): boolean =>
    overview.value === 'legend' ||
    (!mobile.value && (legendCamera.value?.scale ?? 0) >= legendReadingScale),
)
const overviewStops: ComputedRef<OverviewStop[]> = computed((): OverviewStop[] => {
  if (overview.value !== 'route') return []
  return routeOverviewStops(routePlan.value, {
    level: prefs.level,
    mode: prefs.reading.mode,
    steps: steps.value,
    following: following.value.index,
    complete: following.value.complete,
    allowed: pointAccess.value,
  })
})
const cam: ComputedRef<Camera> = computed((): Camera => {
  const region: Box = usable.value
  if (region.w && region.h) {
    if (overview.value) {
      if (overview.value === 'legend' && legendCamera.value) return legendCamera.value
      const box: Box = (overview.value === 'route' && routeBounds.value) || WORLD
      return fitCamera(box, bounds.value, region, OVERVIEW_PADDING, DESKTOP_SCALE)
    }
    if (view.camera.scale) return view.camera
    const origin: Point = boxCenter(vertices[ROOT_POINT]!)
    const w: number = mobile.value ? PHONE_WIDTH : START_WIDTH
    return fitCamera(
      { x: origin.x - w / 2, y: origin.y - START_HEIGHT / 2, w, h: START_HEIGHT },
      bounds.value,
      region,
      1,
      DESKTOP_SCALE,
    )
  }
  return { ...boxCenter(WORLD), scale: DESKTOP_SCALE }
})
const miniAllowed: ComputedRef<boolean> = computed(
  (): boolean => !mobile.value && miniRoom.value && bounds.value.h >= MINI_MIN_BOARD_HEIGHT,
)
const showMini: ComputedRef<boolean> = computed((): boolean => miniAllowed.value && prefs.mini)
const scalePercent: ComputedRef<number> = computed((): number => Math.round(cam.value.scale * PERCENT))
const focusPoint: ComputedRef<number> = computed((): number =>
  view.focus >= 0 && readablePoint(view.focus) ? view.focus : -1,
)
const targetPoint: ComputedRef<number | undefined> = computed((): number | undefined => {
  if (!view.track) return undefined
  const point: number = routePlan.value.target
  return readablePoint(point) ? point : undefined
})
const boxOnMini: ComputedRef<Record<string, string>> = computed((): Record<string, string> => {
  const region: Box = usable.value
  const start: Point = mapPoint(cam.value, bounds.value, { x: region.x, y: region.y })
  return {
    left: (start.x - MINI_CAMERA.x) * MINI_CAMERA.scale + MINI_WIDTH / 2 + 'px',
    top: (start.y - MINI_CAMERA.y) * MINI_CAMERA.scale + MINI_HEIGHT / 2 + 'px',
    width: (region.w / cam.value.scale) * MINI_CAMERA.scale + 'px',
    height: (region.h / cam.value.scale) * MINI_CAMERA.scale + 'px',
  }
})

function render(
  target: HTMLCanvasElement | null,
  size: Box,
  camera: Camera,
  isMini: boolean,
): MapLayout | undefined {
  if (!target || !size.w || !size.h) return
  const context: CanvasRenderingContext2D | null = target.getContext('2d')
  if (!context) return
  const dpr: number = Math.min(window.devicePixelRatio || 1, DPR_LIMIT)
  const pixelWidth: number = Math.round(size.w * dpr)
  const pixelHeight: number = Math.round(size.h * dpr)
  if (target.width !== pixelWidth || target.height !== pixelHeight) {
    target.width = pixelWidth
    target.height = pixelHeight
  }
  const options: Paint = {
    cam: camera,
    w: size.w,
    h: size.h,
    dpr,
    lang: prefs.lang,
    tier: prefs.level,
    dark: prefs.dark,
    route: currentTrail.value,
    branch: highlightedBranch.value,
    active: focusPoint.value,
    sceneLabel:
      !isMini && !overview.value && prefs.reading.mode === 'full' && focusedAction.value
        ? bi(focusedAction.value.action.title)
        : undefined,
    hover: isMini ? -1 : (hover.value?.id ?? -1),
    following: followingPoint.value,
    target: targetPoint.value,
    next: nextPoint.value,
    readingScale: readingScale.value,
    obstacles: isMini ? undefined : obstacles,
    canSee: pointAccess.value,
    stars: starProgress.value,
    mini: isMini,
  }
  return paint(context, options)
}
function draw(): void {
  frame = 0
  layout = render(screen.value, bounds.value, cam.value, false)
  updateHover()
  if (miniDirty) {
    render(mini.value, MINI_BOX, MINI_CAMERA, true)
    miniDirty = false
  }
}
function schedule(): void {
  if (!frame && board.value) frame = requestAnimationFrame(draw)
}
function refresh(): void {
  miniDirty = true
  schedule()
}
function sameBox(a: Box, b: Box): boolean {
  return a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h
}
function localBox(rect: DOMRect, origin: DOMRect): Box {
  return { x: rect.left - origin.left, y: rect.top - origin.top, w: rect.width, h: rect.height }
}

function measure(): void {
  const host: HTMLElement | null = board.value
  const canvas: DOMRect | undefined = screen.value?.getBoundingClientRect()
  if (!host || !canvas || !canvas.width || !canvas.height) return
  const size: Box = { x: 0, y: 0, w: canvas.width, h: canvas.height }
  if (!sameBox(bounds.value, size)) bounds.value = size
  const inspector: DOMRect | undefined = host.querySelector('.inspector')?.getBoundingClientRect()
  const panel: DOMRect | undefined = inspector?.width && inspector.height ? inspector : undefined
  const drawer: boolean = !!panel && panel.width / size.w > panel.height / size.h
  const sideInset: number = panel && !drawer ? Math.max(0, canvas.right - panel.left) : 0
  host.style.setProperty('--map-side-inset', sideInset + 'px')
  host.style.setProperty('--map-drawer-inset', panel && drawer ? canvas.bottom - panel.top + 'px' : '0px')
  const bottomTools: DOMRect | undefined = host.querySelector('.map-bottom')?.getBoundingClientRect()
  const bottomWidth: number = bottomTools?.width ?? 0
  miniRoom.value = !drawer && size.w - sideInset >= MINI_WIDTH + bottomWidth + MINI_TOOL_CLEARANCE

  const drawerTop: number = panel && drawer ? panel.top : canvas.bottom
  const summary: DOMRect | undefined = overviewSummary.value?.getBoundingClientRect()
  if (summary && overviewPanel.value?.open) {
    const toolTop: number =
      bottomTools && summary.left < bottomTools.right && summary.right > bottomTools.left
        ? bottomTools.top
        : canvas.bottom
    const space: number = Math.min(
      size.h * OVERVIEW_LIST_FRACTION,
      Math.min(drawerTop, toolTop) - summary.bottom - VIEW_GAP,
    )
    host.style.setProperty('--map-overview-size', Math.max(0, space) + 'px')
  }

  const boxes: Box[] = Array.from(
    host.querySelectorAll<HTMLElement>(
      '.map-controls, .map-tracking, .pinned-goal, .map-bottom, .minimap, .mini-opener, .map-route-overview',
    ),
  )
    .map((element: HTMLElement): Box => localBox(element.getBoundingClientRect(), canvas))
    .filter((box: Box): boolean => box.w > 0 && box.h > 0)
  if (panel && panel.width && panel.height) boxes.push(localBox(panel, canvas))
  obstacles = boxes
  const usableRegion: Box = availableViewport(size, boxes, VIEW_GAP)
  const changed: boolean = !sameBox(available.value, usableRegion)
  if (changed) {
    available.value = usableRegion
    clearHover()
  }
  const restore: Box | undefined = overview.value ? undefined : overviewBase
  if (!overview.value) overviewBase = undefined
  autoFocus(changed && (!restore || !sameBox(restore, usableRegion)))
  schedule()
}

function observe(): void {
  const host: HTMLElement | null = board.value
  if (!host || !observer) return
  observer.disconnect()
  observer.observe(host)
  for (const item of host.querySelectorAll(
    '.map-top, .map-controls, .map-tracking, .map-bottom, .minimap, .mini-opener, .inspector, .map-route-overview',
  ))
    observer.observe(item)
  measure()
}

function autoFocus(center: boolean = false): void {
  if (overview.value || !bounds.value.w || !usable.value.w || !usable.value.h) return
  const v: Vertex | undefined = vertices[focusPoint.value]
  if (!v || (view.mapReading.manual && !ui.pendingFocus)) return
  const box: Box = v.box ?? v
  const region: Box = usable.value
  const camera: Camera =
    center ||
    ui.pendingFocus ||
    !view.camera.scale ||
    box.w * view.camera.scale > region.w ||
    box.h * view.camera.scale > region.h
      ? fitCamera(box, bounds.value, usable.value, FOCUS_PADDING, DESKTOP_SCALE)
      : revealCamera(view.camera, box, bounds.value, usable.value)
  if (camera.x !== view.camera.x || camera.y !== view.camera.y || camera.scale !== view.camera.scale) {
    view.camera = camera
  }
  ui.pendingFocus = false
}

function sameHit(a: MapHit | undefined, b: MapHit | undefined): boolean {
  return a?.id === b?.id && a?.kind === b?.kind
}
function clearHover(): void {
  pointer = undefined
  window.clearTimeout(timer)
  tooltip.value = null
  hover.value = undefined
}
function point(ev: PointerEvent | WheelEvent, element: HTMLElement): Point {
  const box: DOMRect = element.getBoundingClientRect()
  return { x: ev.clientX - box.left, y: ev.clientY - box.top }
}
function identify(at: Point, touch: boolean = false): MapHit | undefined {
  if (!layout) return undefined
  return hitMap(
    layout,
    layout.clip.x + at.x / layout.scale,
    layout.clip.y + at.y / layout.scale,
    touch ? 'touch' : 'mouse',
  )
}
function updateHover(): void {
  const at: Point | undefined = pointer
  const hit: MapHit | undefined = at && identify(at)
  if (sameHit(hover.value, hit)) return
  window.clearTimeout(timer)
  tooltip.value = null
  hover.value = hit
  if (!at || !hit || hit.kind === 'action') return
  timer = window.setTimeout((): void => {
    if (!pointer || !sameHit(hit, identify(pointer))) return
    const key: string = vertices[hit.id]!.key
    tooltip.value = {
      id: hit.id,
      group: hit.kind === 'node' && fromGroup(key) === hit.id ? key : '',
      x: clamp(at.x + HINT_SHIFT, VIEW_GAP, bounds.value.w - TIP_WIDTH - VIEW_GAP),
      y: clamp(at.y + HINT_SHIFT, VIEW_GAP, bounds.value.h - TIP_HEIGHT - VIEW_GAP),
    }
  }, TOOLTIP_DELAY)
}

function gesturePosition(): { at: Point; span: number } {
  const [a, b]: Point[] = Array.from(pointers.values())
  return b
    ? {
        at: { x: (a!.x + b.x) / 2, y: (a!.y + b.y) / 2 },
        span: Math.max(MIN_SPAN, Math.hypot(a!.x - b.x, a!.y - b.y)),
      }
    : { at: a!, span: 0 }
}
function startGesture(): Gesture {
  return {
    ...gesturePosition(),
    cam: { ...cam.value },
    minScale: minimumScale(),
    dismissOverlay: ui.popover || !!ui.search,
  }
}
function begin(ev: PointerEvent): void {
  if (ev.button !== 0 || !screen.value) return
  clearHover()
  screen.value.setPointerCapture(ev.pointerId)
  pointers.set(ev.pointerId, point(ev, screen.value))
  moved = pointers.size > 1
  gesture = startGesture()
  ui.popover = false
  dragging.value = true
}
function setCamera(camera: Camera): void {
  overview.value = undefined
  overviewBase = undefined
  view.mapReading.manual = true
  view.camera = camera
}
function minimumScale(): number {
  return fitCamera(WORLD, bounds.value, usable.value, OVERVIEW_PADDING, MAX_SCALE).scale
}
function move(ev: PointerEvent): void {
  if (!screen.value) return
  const at: Point = point(ev, screen.value)
  if (!gesture || !pointers.has(ev.pointerId)) {
    if (ev.pointerType === 'mouse') {
      pointer = at
      updateHover()
    }
    return
  }
  pointers.set(ev.pointerId, at)
  const now: { at: Point; span: number } = gesturePosition()
  if (Math.hypot(now.at.x - gesture.at.x, now.at.y - gesture.at.y) > DRAG_DISTANCE || now.span) moved = true
  if (!moved) return
  const before: Camera = gesture.cam
  const scale: number = gesture.span
    ? clamp((before.scale * now.span) / gesture.span, gesture.minScale, MAX_SCALE)
    : before.scale
  setCamera(panCamera(before, bounds.value, gesture.at, now.at, scale))
}
function end(ev: PointerEvent): void {
  if (!pointers.has(ev.pointerId)) return
  pointers.delete(ev.pointerId)
  if (pointers.size) {
    gesture = startGesture()
    return
  }
  if (!moved && gesture && screen.value && ev.type === 'pointerup') {
    const at: Point = point(ev, screen.value)
    moved = Math.hypot(at.x - gesture.at.x, at.y - gesture.at.y) > DRAG_DISTANCE
  }
  dragging.value = false
  const dismissOverlay: boolean = gesture?.dismissOverlay ?? false
  gesture = undefined
  if (moved || ev.type !== 'pointerup' || !screen.value || !layout) return
  const hit: MapHit | undefined = identify(point(ev, screen.value), ev.pointerType !== 'mouse')
  if (hit?.kind === 'action') view.inspect = true
  else if (hit?.kind === 'star') openStar(hit.id)
  else if (hit) {
    overview.value = undefined
    overviewBase = undefined
    inspect(hit.id)
  } else if (!dismissOverlay) dismissMapSelection(cam.value)
}
function clearSelection(): void {
  clearHover()
  clearMapSelection(cam.value)
  screen.value?.focus({ preventScroll: true })
}
function zoom(factor: number, at: Point = boxCenter(usable.value)): void {
  clearHover()
  const before: Camera = cam.value
  setCamera(
    panCamera(before, bounds.value, at, at, clamp(before.scale * factor, minimumScale(), MAX_SCALE)),
  )
}
function wheel(ev: WheelEvent): void {
  if (screen.value) zoom(Math.exp(-ev.deltaY * ZOOM_SPEED), point(ev, screen.value))
}
function fit(mode: Overview): void {
  clearHover()
  if (mode === 'route' && !routeBounds.value) return
  if (!overview.value) overviewBase = available.value
  overview.value = overview.value === mode ? undefined : mode
  layout = undefined
  if (overview.value === 'route') {
    void nextTick((): void => overviewSummary.value?.focus({ preventScroll: true }))
  }
}
function stopLabel(row: OverviewStep, point: number): string {
  const title: string =
    row.step.title && (!row.step.action || prefs.reading.mode === 'full')
      ? bi(row.step.title)
      : prefs.reading.mode === 'full'
        ? bi(row.step.text)
        : nodeTitle(point)
  return bi(inspectorText.stepTitle)
    .replace('{number}', String(row.index + 1))
    .replace('{title}', title.split('\n', 1)[0]!)
}
function selectStop(stop: OverviewStop, step?: OverviewStep): void {
  overview.value = undefined
  overviewBase = undefined
  if (step) inspect(stop.point, { visit: stop.index, stepId: step.step.id })
  else if (stop.branch) visitBranch(stop.branch)
  else inspect(stop.point, { visit: stop.index })
  screen.value?.focus({ preventScroll: true })
}
function closeOverviewList(): void {
  if (overviewPanel.value?.open) {
    overviewPanel.value.open = false
    overviewSummary.value?.focus({ preventScroll: true })
  } else {
    fit('route')
    board.value?.querySelector<HTMLButtonElement>('[data-map-fit-route]')?.focus({ preventScroll: true })
  }
}
function miniature(ev: PointerEvent): void {
  const target: HTMLCanvasElement | null = mini.value
  if (!target || (ev.type === 'pointermove' && !target.hasPointerCapture(ev.pointerId))) return
  if (ev.type === 'pointerdown') {
    if (ev.button !== 0) return
    target.setPointerCapture(ev.pointerId)
  }
  const pos: Point = point(ev, target)
  const center: Point = mapPoint(MINI_CAMERA, MINI_BOX, pos)
  const scale: number = Math.max(DESKTOP_SCALE, cam.value.scale)
  setCamera(
    panCamera({ ...center, scale }, bounds.value, boxCenter(bounds.value), boxCenter(usable.value), scale),
  )
}
async function fullScreen(): Promise<void> {
  if (document.fullscreenElement) await document.exitFullscreen()
  else if (document.fullscreenEnabled) await document.documentElement.requestFullscreen()
}
function escapeMap(ev: KeyboardEvent): void {
  const target: EventTarget | null = ev.target
  if (
    ev.key !== 'Escape' ||
    ev.defaultPrevented ||
    !hasMapSelection.value ||
    view.inspect ||
    view.track ||
    ui.modal ||
    ui.menu ||
    ui.search ||
    ui.popover ||
    document.fullscreenElement ||
    document.querySelector('dialog[open]') ||
    !(target instanceof HTMLElement) ||
    (target !== document.body && !board.value?.contains(target)) ||
    target.closest('input,textarea,select,[contenteditable],.map-more[open],.map-route-overview[open]')
  )
    return

  ev.preventDefault()
  ev.stopPropagation()
  clearSelection()
}
function keys(ev: KeyboardEvent): void {
  if (
    ui.modal ||
    ui.menu ||
    ui.popover ||
    ev.defaultPrevented ||
    ev.ctrlKey ||
    ev.altKey ||
    ev.metaKey ||
    (ev.target !== document.body && ev.target !== screen.value)
  )
    return
  const dir: Point | undefined = KEYS[ev.key]
  if (dir) {
    const camera: Camera = cam.value
    clearHover()
    setCamera({
      ...camera,
      x: camera.x + (dir.x * PAN_STEP) / camera.scale,
      y: camera.y + (dir.y * PAN_STEP) / camera.scale,
    })
  } else if (ev.key === '+' || ev.key === '=') zoom(SCALE_RATIO)
  else if (ev.key === '-') zoom(1 / SCALE_RATIO)
  else if (ev.key === '0') fit('world')
  else if (ev.key === 'Home') home()
  else if (ev.key === 'Enter' && ev.target === screen.value && focusPoint.value >= 0) view.inspect = true
  else return
  ev.preventDefault()
}

function fontChange(): void {
  if (!board.value) return
  redrawMapText()
  const fontSize: number = Number.parseFloat(
    getComputedStyle(board.value).getPropertyValue('--reading-size'),
  )
  readingScale.value = (fontSize || REGULAR_TEXT_PX) / REGULAR_TEXT_PX
  measure()
  refresh()
}
function watchResolution(): void {
  resolution?.removeEventListener('change', watchResolution)
  resolution = window.matchMedia('(resolution: ' + window.devicePixelRatio + 'dppx)')
  resolution.addEventListener('change', watchResolution)
  refresh()
}

watch([cam, hover], schedule)
watch(highlightedBranch, refresh)
watch([(): number => view.focus, (): boolean => view.inspect], (): void => {
  highlightedOption.value = undefined
})
watch(
  [currentTrail, focusedAction, focusPoint, targetPoint, followingPoint, nextPoint, starProgress, prefs],
  refresh,
  {
    deep: true,
  },
)
watch([(): boolean => prefs.reading.clearType, (): string => prefs.reading.scale], fontChange, {
  flush: 'post',
})
watch(pictures, (): void => preload(schedule))
watch(
  [(): number => ui.revision, (): boolean => view.inspect, focusPoint, showMini, miniAllowed, overview],
  (): void => {
    clearHover()
    observe()
    refresh()
  },
  { flush: 'post' },
)
watch(
  [
    (): Camera => view.camera,
    (): string => view.key,
    (): string => view.origin,
    (): number => view.focus,
    (): string | undefined => view.track?.id,
  ],
  (): void => {
    if (overview.value) overviewBase = undefined
    overview.value = undefined
  },
)
watch([(): number => prefs.level, (): string => prefs.reading.mode], (): void => {
  overview.value = undefined
  overviewBase = undefined
})
watch([(): number => prefs.level, (): string => prefs.reading.mode, (): string => prefs.lang], (): void => {
  layout = undefined
  clearHover()
})
onMounted((): void => {
  fullscreen.value = document.fullscreenEnabled
  observer = new ResizeObserver(measure)
  observe()
  preload(schedule)
  fontChange()
  watchResolution()
  void document.fonts.ready.then(fontChange)
  document.fonts.addEventListener('loadingdone', fontChange)
  document.addEventListener('fullscreenchange', measure)
  window.addEventListener('resize', measure)
  window.addEventListener('keydown', escapeMap, true)
  window.addEventListener('keydown', keys)
  void nextTick(observe)
})
onUnmounted((): void => {
  observer?.disconnect()
  resolution?.removeEventListener('change', watchResolution)
  cancelAnimationFrame(frame)
  window.clearTimeout(timer)
  document.fonts.removeEventListener('loadingdone', fontChange)
  document.removeEventListener('fullscreenchange', measure)
  window.removeEventListener('resize', measure)
  window.removeEventListener('keydown', escapeMap, true)
  window.removeEventListener('keydown', keys)
})
</script>

<template>
  <div ref="board" class="map-board">
    <canvas
      ref="screen"
      class="world"
      tabindex="0"
      :aria-label="t('map') + ' · ' + t(mobile ? 'mobileHint' : 'mapHint')"
      :class="{ dragging, clickable: hover && !dragging }"
      @wheel.prevent="wheel"
      @pointerdown="begin"
      @pointermove="move"
      @pointerup="end"
      @pointercancel="end"
      @lostpointercapture="end"
      @pointerleave="clearHover"
      @contextmenu.prevent
    />
    <MapTools @clear-selection="clearSelection">
      <template #overview>
        <details
          v-if="overview === 'route'"
          ref="overviewPanel"
          class="map-route-overview"
          data-map-route-overview
          @toggle="measure"
          @keydown.escape.stop.prevent="closeOverviewList"
        >
          <summary ref="overviewSummary">
            <Glyph name="plan" :size="16" />
            <span>{{ bi(labels.routeStops) }}</span>
            <small>{{ overviewStops.length }}</small>
            <Glyph class="map-route-chevron" name="down" :size="14" />
          </summary>
          <ol
            v-if="overviewStops.length"
            class="map-route-stops scrollable"
            data-map-route-list
            :aria-label="bi(labels.routeStops)"
          >
            <li v-for="stop in overviewStops" :key="stop.index" :data-map-route-stop="stop.index">
              <button
                type="button"
                class="map-route-location"
                :aria-current="visitIndex === stop.index ? 'location' : undefined"
                :data-map-route-fork="stop.branch ? '' : undefined"
                @click="selectStop(stop)"
              >
                <span>{{ nodeTitle(stop.point) }}</span>
                <small>
                  <span class="map-route-chapter">{{ localName(vertices[stop.point]!.key) }}</span>
                  <span v-if="stop.branch"><Glyph name="plan" :size="14" />{{ bi(labels.routeFork) }}</span>
                  <span v-if="stop.save" data-map-route-save
                    ><Glyph name="bookmark" :size="14" />{{ bi(labels.routeSave) }}</span
                  >
                </small>
              </button>
              <p v-if="stop.saveBefore" class="map-route-note">{{ bi(stop.saveBefore) }}</p>
              <ul v-if="stop.steps.length" class="map-route-steps">
                <li v-for="row in stop.steps" :key="row.step.id">
                  <button
                    type="button"
                    :data-map-route-step="row.step.id"
                    :aria-current="mapStepId === row.step.id ? 'step' : undefined"
                    @click="selectStop(stop, row)"
                  >
                    <span>{{ stopLabel(row, stop.point) }}</span>
                    <small v-if="row.following">{{ bi(walkLabels.follow) }}</small>
                    <small v-if="row.complete">{{ bi(walkLabels.completed) }}</small>
                  </button>
                </li>
              </ul>
            </li>
          </ol>
          <p v-else class="map-route-empty">{{ bi(labels.visibleStops) }}</p>
        </details>
      </template>
    </MapTools>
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
    <div v-if="showMini" class="minimap">
      <div class="mini-surface">
        <canvas
          ref="mini"
          :aria-label="t('minimap')"
          :style="{ width: MINI_WIDTH + 'px', height: MINI_HEIGHT + 'px' }"
          @pointerdown="miniature"
          @pointermove="miniature"
        /><span :style="boxOnMini" />
      </div>
      <ToolButton :label="t('miniClose')" icon="minus" :size="13" @click="prefs.mini = false" />
    </div>
    <ToolButton
      v-else-if="miniAllowed"
      class="mini-opener"
      :label="t('miniOpen')"
      icon="map"
      @click="prefs.mini = true"
    />
    <p
      v-if="!view.inspect && !view.track && view.key === START && view.focus < 0 && !overview"
      class="map-hint"
    >
      {{ t(mobile ? 'mobileHint' : 'mapHint') }}
    </p>
    <div class="tools map-bottom" role="group" :aria-label="bi(labels.views)">
      <ToolButton :label="t('zoomOut')" icon="minus" @click="zoom(1 / SCALE_RATIO)" />
      <button class="percent" type="button" :title="bi(labels.worldOverview)" @click="fit('world')">
        {{ scalePercent }}%
      </button>
      <ToolButton :label="t('zoomIn')" icon="plus" @click="zoom(SCALE_RATIO)" />
      <ToolButton
        :label="bi(overview === 'world' ? labels.restoreView : labels.worldOverview)"
        icon="fit"
        :aria-pressed="overview === 'world'"
        @click="fit('world')"
      />
      <ToolButton
        v-if="routeBounds"
        :label="bi(overview === 'route' ? labels.restoreView : labels.routeOverview)"
        icon="plan"
        :aria-pressed="overview === 'route'"
        data-map-fit-route
        @click="fit('route')"
      />
      <template v-if="firstLegend !== undefined">
        <ToolButton
          v-if="fitLegend"
          :label="bi(overview === 'legend' ? labels.restoreView : labels.legendOverview)"
          icon="guide"
          :aria-pressed="overview === 'legend'"
          data-map-fit-legend
          @click="fit('legend')"
        />
        <MapNotes v-else :point="firstLegend" toolbar @locate="inspect" />
      </template>
      <ToolButton v-if="fullscreen && !mobile" :label="t('fullscreen')" icon="full" @click="fullScreen" />
    </div>
    <Inspector
      v-if="view.inspect"
      :key="[view.focus, view.mapReading.scene?.action].join('/')"
      @highlight="highlightedOption = $event"
    />
  </div>
</template>

<style src="../styles/map-overview.css"></style>
