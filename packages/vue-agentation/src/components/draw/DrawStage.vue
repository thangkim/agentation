<script setup lang="ts">
// =============================================================================
// DrawStage — the frozen screenshot and every mark, zoomed and panned
// =============================================================================
//
// A fixed element right of the layers panel that takes every pointer and
// wheel event while Draw mode is on. One SVG holds a group transformed by the
// view (translate(panX, panY) scale(zoom)); each layer renders through
// DrawLayerView inside it. Overlays that need constant on-screen size (the
// transform box, the marquee) render above the SVG in stage px.
//
// Pointer routing: Space-drag (or middle-button drag) pans and the Zoom tool
// zooms (handled here); everything else goes to session.handlerFor(session.tool)
// in scene px. Hover moves are routed too, so tools can update their cursor.
// Events inside the in-place text editor ([data-draw-text-editor]) pass through.
//
// Wheel: Cmd+scroll and trackpad pinch (ctrlKey) zoom around the cursor; a
// plain scroll pans. Safari reports pinch as gesture events instead.
//

import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useDrawContext } from '../../composables/draw/use-draw-session'
import { wheelZoomFactor } from '../../composables/draw/use-draw-view'
import { DRAW_PANEL_WIDTH, type DrawToolHandler } from '../../composables/draw/types'
import DrawLayerView from './DrawLayerView.vue'
import DrawTransformBox from './DrawTransformBox.vue'
import DrawMarqueeOverlay from './DrawMarqueeOverlay.vue'

const session = useDrawContext()
const { view, scene } = session

let el: HTMLElement | null = null
function setEl(node: unknown) {
  el = node as HTMLElement | null
  view.stageEl.value = el
}

// ---------------------------------------------------------------------------
// Fit
// ---------------------------------------------------------------------------

/**
 * With the layers panel hidden the stage covers the viewport the screenshot was
 * taken from, so it shows at 1:1 and the frozen page does not move. Otherwise it
 * fits the room beside the panel.
 */
function refit(): void {
  const shot = scene.screenshot.value
  if (!shot) return
  const rect = el?.getBoundingClientRect()
  const overPage = !session.panelShown.value && rect && Math.abs(rect.width - shot.width) < 1 && Math.abs(rect.height - shot.height) < 1
  if (overPage) view.actualSize()
  else view.fit(shot.width, shot.height)
}

/** Window resize, dock changes, toolbar height: re-fit only while the user hasn't zoomed or panned. */
function refitIfAuto(): void {
  if (view.autoFit.value) refit()
}

// An empty src is the placeholder the stage opens on while the screenshot is
// still being taken: fit to it now, and only adjust (never reset the user's
// zoom) when the pixels arrive.
watch(() => scene.screenshot.value?.src, (src, previous) => {
  if (src === undefined) return
  if (src !== '' && previous === '') void nextTick(refitIfAuto)
  else void nextTick(refit)
}, { immediate: true })
watch(() => view.bottomGutter.value, refitIfAuto)
watch(() => session.panelShown.value, () => void nextTick(refitIfAuto))

// ---------------------------------------------------------------------------
// Pointer routing
// ---------------------------------------------------------------------------

type Gesture =
  | { kind: 'pan'; pointerId: number; lastX: number; lastY: number }
  | { kind: 'tool'; pointerId: number; handler: DrawToolHandler; opening?: boolean }

let gesture: Gesture | null = null
/** Bumped on every routed event: tools keep hover state in plain variables, so the cursor re-reads them. */
const cursorTick = ref(0)

function inTextEditor(e: Event): boolean {
  return !!(e.target as Element | null)?.closest?.('[data-draw-text-editor]')
}

function currentHandler(): DrawToolHandler | undefined {
  return session.handlerFor(session.tool.value)
}

function scenePoint(e: MouseEvent) {
  return view.screenToScene(e.clientX, e.clientY)
}

/** Clicking the stage should take focus away from panel inputs, so Draw keys work again. */
function blurOutsideFocus(): void {
  const active = document.activeElement as HTMLElement | null
  if (!active || active === document.body || active.closest?.('[data-draw-text-editor]')) return
  active.blur?.()
}

function onPointerDown(e: PointerEvent): void {
  if (inTextEditor(e)) return
  e.preventDefault()
  if (session.capturing.value || gesture) return
  if (e.button !== 0 && e.button !== 1) return
  blurOutsideFocus()
  el?.setPointerCapture?.(e.pointerId)

  if (view.spaceHeld.value || e.button === 1) {
    gesture = { kind: 'pan', pointerId: e.pointerId, lastX: e.clientX, lastY: e.clientY }
    view.panning.value = true
    return
  }
  if (session.tool.value === 'zoom') {
    view.zoomStep(e.clientX, e.clientY, view.altHeld.value || e.altKey ? -1 : 1)
    return
  }
  const handler = currentHandler()
  if (!handler) return
  gesture = { kind: 'tool', pointerId: e.pointerId, handler }
  handler.onPointerDown?.(e, scenePoint(e))
  cursorTick.value++
}

/**
 * The press that armed Draw froze the page and opened this stage; it carries on
 * here as the first stroke. A press already released is replayed as a click.
 */
function startOpeningPress(): void {
  const press = session.takePendingPress()
  if (!press) return
  const e = press.event
  const handler = currentHandler()
  if (!handler || session.tool.value === 'zoom') {
    session.settleLayersPanel()
    return
  }
  const p = scenePoint(e)
  handler.onPointerDown?.(e, p)
  cursorTick.value++
  if (press.released) {
    handler.onPointerUp?.(e, p)
    session.settleLayersPanel()
    return
  }
  gesture = { kind: 'tool', pointerId: e.pointerId, handler, opening: true }
  try {
    el?.setPointerCapture?.(e.pointerId)
  } catch {
    // The pointer is gone already: the release below never comes, so settle now.
    gesture = null
    handler.onPointerUp?.(e, p)
    session.settleLayersPanel()
  }
}

function onPointerMove(e: PointerEvent): void {
  if (session.capturing.value) return
  if (gesture) {
    if (e.pointerId !== gesture.pointerId) return
    if (gesture.kind === 'pan') {
      view.panBy(e.clientX - gesture.lastX, e.clientY - gesture.lastY)
      gesture.lastX = e.clientX
      gesture.lastY = e.clientY
    } else {
      gesture.handler.onPointerMove?.(e, scenePoint(e))
      cursorTick.value++
    }
    return
  }
  // Hover: let the tool track handles under the pointer (not while panning or zooming applies).
  if (inTextEditor(e) || view.spaceHeld.value || session.tool.value === 'zoom') return
  currentHandler()?.onPointerMove?.(e, scenePoint(e))
  cursorTick.value++
}

function endGesture(e: PointerEvent): void {
  if (!gesture || e.pointerId !== gesture.pointerId) return
  const g = gesture
  gesture = null
  view.panning.value = false
  if (el?.hasPointerCapture?.(e.pointerId)) el.releasePointerCapture(e.pointerId)
  if (g.kind === 'tool') {
    g.handler.onPointerUp?.(e, scenePoint(e))
    cursorTick.value++
    if (g.opening) session.settleLayersPanel()
  }
}

function onDoubleClick(e: MouseEvent): void {
  if (inTextEditor(e) || session.capturing.value) return
  e.preventDefault()
  if (view.spaceHeld.value || session.tool.value === 'zoom') return
  currentHandler()?.onDoubleClick?.(e, scenePoint(e))
  cursorTick.value++
}

// ---------------------------------------------------------------------------
// Wheel and Safari pinch
// ---------------------------------------------------------------------------

function onWheel(e: WheelEvent): void {
  if (inTextEditor(e)) return
  e.preventDefault()
  if (session.capturing.value) return
  if (e.ctrlKey || e.metaKey) {
    view.zoomAt(e.clientX, e.clientY, wheelZoomFactor(e.deltaY, e.deltaMode, e.ctrlKey && !e.metaKey))
    return
  }
  const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? window.innerHeight : 1
  let dx = e.deltaX * unit
  let dy = e.deltaY * unit
  // Windows mouse wheels send Shift+wheel as vertical delta.
  if (e.shiftKey && dx === 0) {
    dx = dy
    dy = 0
  }
  view.panBy(-dx, -dy)
}

type GestureEvent = UIEvent & { scale: number; clientX: number; clientY: number }
let gestureStartZoom = 1

function onGestureStart(e: Event): void {
  e.preventDefault()
  gestureStartZoom = view.zoom.value
}

function onGestureChange(e: Event): void {
  e.preventDefault()
  if (session.capturing.value) return
  const g = e as GestureEvent
  view.zoomAt(g.clientX, g.clientY, (gestureStartZoom * g.scale) / view.zoom.value)
}

// ---------------------------------------------------------------------------
// Cursor
// ---------------------------------------------------------------------------

const cursor = computed(() => {
  void cursorTick.value
  if (session.capturing.value) return 'progress'
  if (view.panning.value) return 'grabbing'
  if (view.spaceHeld.value) return 'grab'
  if (session.tool.value === 'zoom') return view.altHeld.value ? 'zoom-out' : 'zoom-in'
  return currentHandler()?.cursor?.() ?? 'default'
})

// ---------------------------------------------------------------------------
// Screenshot frame (shadow under the image, in stage px)
// ---------------------------------------------------------------------------

const frameStyle = computed(() => {
  const shot = scene.screenshot.value
  if (!shot) return null
  const z = view.zoom.value
  return {
    left: `${view.panX.value + shot.x * z}px`,
    top: `${view.panY.value + shot.y * z}px`,
    width: `${shot.width * z}px`,
    height: `${shot.height * z}px`,
  }
})

// ---------------------------------------------------------------------------
// Lifecycle
// ---------------------------------------------------------------------------

let resizeObserver: ResizeObserver | null = null

onMounted(() => {
  view.stageEl.value = el
  if (!el) return
  refit()
  startOpeningPress()
  el.addEventListener('wheel', onWheel, { passive: false })
  el.addEventListener('gesturestart', onGestureStart)
  el.addEventListener('gesturechange', onGestureChange)
  resizeObserver = new ResizeObserver(refitIfAuto)
  resizeObserver.observe(el)
})

onBeforeUnmount(() => {
  el?.removeEventListener('wheel', onWheel)
  el?.removeEventListener('gesturestart', onGestureStart)
  el?.removeEventListener('gesturechange', onGestureChange)
  resizeObserver?.disconnect()
  resizeObserver = null
  gesture = null
  view.panning.value = false
  view.stageEl.value = null
})
</script>

<template>
  <div
    :ref="setEl"
    class="draw-stage"
    :class="{ 'is-pending': scene.shotPending.value && !session.panelShown.value }"
    data-agentation-draw-stage
    :style="{ cursor, left: session.panelShown.value ? `${DRAW_PANEL_WIDTH}px` : '0' }"
    @pointerdown="onPointerDown"
    @pointermove="onPointerMove"
    @pointerup="endGesture"
    @pointercancel="endGesture"
    @lostpointercapture="endGesture"
    @dblclick="onDoubleClick"
    @contextmenu.prevent
  >
    <div v-if="frameStyle" class="draw-stage-frame" :style="frameStyle" />
    <svg class="draw-stage-svg">
      <g :transform="`translate(${view.panX.value} ${view.panY.value}) scale(${view.zoom.value})`">
        <DrawLayerView v-for="layer in scene.layers.value" :key="layer.id" :layer="layer" />
      </g>
    </svg>
    <DrawMarqueeOverlay />
    <DrawTransformBox />
  </div>
</template>

<style scoped>
.draw-stage {
  position: fixed;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  z-index: 100004;
  overflow: hidden;
  background: #e5e5e5;
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
  overscroll-behavior: none;
}
/* Screenshot still being taken: the live page shows through, so the stage looks the same as armed. */
.draw-stage.is-pending {
  background: transparent;
}
.draw-stage.is-pending .draw-stage-frame {
  background: transparent;
  box-shadow: none;
}
.draw-stage-frame {
  position: absolute;
  background: #ffffff;
  box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.06), 0 4px 24px rgba(0, 0, 0, 0.12);
  pointer-events: none;
}
.draw-stage-svg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  overflow: hidden;
  pointer-events: none;
}
</style>
