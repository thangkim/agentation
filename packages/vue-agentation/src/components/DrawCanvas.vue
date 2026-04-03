<script setup lang="ts">
// =============================================================================
// DrawCanvas — Freehand drawing overlay
// =============================================================================
//
// Renders a full-viewport canvas over the page for freehand stroke capture.
// Delegates all state to useDrawMode composable — this component only owns
// the canvas DOM element and the pointer events on it.
//
// Props wire the canvas ref and stroke color from the parent (Agentation.vue).
// Emits are intentionally absent — the composable's reactive state is shared
// via props/inject rather than events, keeping the interface minimal.
//

import { onMounted, onUnmounted, watch, useTemplateRef } from 'vue'
import type { Ref } from 'vue'

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

const props = defineProps<{
  /** Whether draw mode is currently active — canvas is only interactive when true */
  isDrawMode: boolean
  /** Accent color for new strokes (CSS color string) */
  strokeColor: string
  /** Shared canvas ref from useDrawMode — set here so the composable can access it */
  canvasRef: Ref<HTMLCanvasElement | null>
  /** Stroke recording callbacks from useDrawMode */
  onStrokeStart: (x: number, y: number, fixed: boolean, color: string) => void
  onStrokeContinue: (x: number, y: number, fixed: boolean, color: string) => void
  onStrokeEnd: (fixed: boolean, color: string) => void
  /** Redraw callback — called on scroll and resize to re-render scroll-offset strokes */
  onRedraw: (color: string) => void
}>()

// ---------------------------------------------------------------------------
// Canvas element
// ---------------------------------------------------------------------------

const canvasEl = useTemplateRef<HTMLCanvasElement>('canvas')

// Sync template ref → shared ref from useDrawMode so the composable can draw
onMounted(() => {
  props.canvasRef.value = canvasEl.value
  resizeCanvas()
})

onUnmounted(() => {
  props.canvasRef.value = null
})

// ---------------------------------------------------------------------------
// Canvas sizing — match viewport exactly (fixed overlay)
// ---------------------------------------------------------------------------

function resizeCanvas() {
  const canvas = canvasEl.value
  if (!canvas) return
  const dpr = window.devicePixelRatio || 1
  canvas.width = window.innerWidth * dpr
  canvas.height = window.innerHeight * dpr
  canvas.style.width = `${window.innerWidth}px`
  canvas.style.height = `${window.innerHeight}px`
  const ctx = canvas.getContext('2d')
  if (ctx) ctx.scale(dpr, dpr)
  props.onRedraw(props.strokeColor)
}

function handleResize() {
  resizeCanvas()
}

function handleScroll() {
  // Redraw strokes at new scroll position (non-fixed strokes shift with document)
  props.onRedraw(props.strokeColor)
}

onMounted(() => {
  window.addEventListener('resize', handleResize)
  window.addEventListener('scroll', handleScroll, { passive: true })
})

onUnmounted(() => {
  window.removeEventListener('resize', handleResize)
  window.removeEventListener('scroll', handleScroll)
})

// Redraw when draw mode is toggled on (canvas may have been cleared)
watch(
  () => props.isDrawMode,
  (active) => {
    if (active) resizeCanvas()
  },
)

// ---------------------------------------------------------------------------
// Pointer event handlers — only active during draw mode
// ---------------------------------------------------------------------------

function isFixed(): boolean {
  // The canvas itself is fixed, so strokes are always in viewport coords.
  // We record them as fixed so they don't drift on scroll.
  return true
}

function handleMouseDown(e: MouseEvent) {
  if (!props.isDrawMode) return
  // Ignore right-click / middle-click
  if (e.button !== 0) return
  e.preventDefault()
  props.onStrokeStart(e.clientX, e.clientY, isFixed(), props.strokeColor)
}

function handleMouseMove(e: MouseEvent) {
  if (!props.isDrawMode) return
  props.onStrokeContinue(e.clientX, e.clientY, isFixed(), props.strokeColor)
}

function handleMouseUp(e: MouseEvent) {
  if (!props.isDrawMode) return
  if (e.button !== 0) return
  props.onStrokeEnd(isFixed(), props.strokeColor)
}

function handleMouseLeave() {
  if (!props.isDrawMode) return
  // End stroke if pointer leaves canvas (e.g. moves into toolbar)
  props.onStrokeEnd(isFixed(), props.strokeColor)
}

// Touch support — registered manually (non-passive) so preventDefault works
function handleTouchStart(e: TouchEvent) {
  if (!props.isDrawMode) return
  e.preventDefault()
  const touch = e.touches[0]
  if (touch) props.onStrokeStart(touch.clientX, touch.clientY, isFixed(), props.strokeColor)
}

function handleTouchMove(e: TouchEvent) {
  if (!props.isDrawMode) return
  e.preventDefault()
  const touch = e.touches[0]
  if (touch) props.onStrokeContinue(touch.clientX, touch.clientY, isFixed(), props.strokeColor)
}

function handleTouchEnd(e: TouchEvent) {
  if (!props.isDrawMode) return
  e.preventDefault()
  props.onStrokeEnd(isFixed(), props.strokeColor)
}

// Manually register touch listeners as non-passive so e.preventDefault() works.
// Capture canvas element in a local variable — template refs are cleared before onUnmounted fires.
let _touchCanvas: HTMLCanvasElement | null = null

onMounted(() => {
  _touchCanvas = canvasEl.value
  if (!_touchCanvas) return
  _touchCanvas.addEventListener('touchstart', handleTouchStart, { passive: false })
  _touchCanvas.addEventListener('touchmove', handleTouchMove, { passive: false })
  _touchCanvas.addEventListener('touchend', handleTouchEnd, { passive: false })
})

onUnmounted(() => {
  if (!_touchCanvas) return
  _touchCanvas.removeEventListener('touchstart', handleTouchStart)
  _touchCanvas.removeEventListener('touchmove', handleTouchMove)
  _touchCanvas.removeEventListener('touchend', handleTouchEnd)
  _touchCanvas = null
})
</script>

<template>
  <canvas
    ref="canvas"
    :class="[$style.drawCanvas, isDrawMode && $style.active]"
    @mousedown="handleMouseDown"
    @mousemove="handleMouseMove"
    @mouseup="handleMouseUp"
    @mouseleave="handleMouseLeave"
  />
</template>

<style module>
/* Full-viewport fixed overlay — sits above page content, below toolbar */
.drawCanvas {
  position: fixed;
  inset: 0;
  width: 100vw;
  height: 100vh;
  pointer-events: none;
  z-index: 2147483630; /* below toolbar (2147483640) */
  touch-action: none;
}

/* Enable pointer events only in draw mode */
.drawCanvas.active {
  pointer-events: all;
  cursor: crosshair;
}
</style>
