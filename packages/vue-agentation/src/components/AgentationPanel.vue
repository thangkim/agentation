<script setup lang="ts">
// =============================================================================
// AgentationPanel — single shared shell for all toolbar dropdowns.
// SHELL owns chrome (bg, radius, shadow, padding, font), open/close anim, and
// height animation. CONTENT slotted inside owns nothing about appearance.
//
// Animations:
//   - SHELL on first open / final close: fade + slide-y + scale + blur,
//     direction-aware on nearBottom (panel above → slide down to leave; below
//     → slide up). transform-origin = toolbar edge.
//   - CONTENT on swap (e.g. settings → history): horizontal slide that's
//     direction-aware on slot ORDER. Going to a later slot, new enters from
//     the right and old leaves to the left. Going back, new from left, old to
//     right. Plus a small blur to bridge the visual gap. The FIRST content
//     of an open does NOT animate (`:initial="false"` on inner AnimatePresence)
//     — only the shell entrance plays.
//   - HEIGHT: ResizeObserver on the live content node feeds `measuredHeight`;
//     the resize wrapper animates `height` to that number. With
//     AnimatePresence mode="popLayout" the exiting child becomes
//     position:absolute (no layout impact), so the new child's natural
//     height drives the wrapper and the tween flows old→new while exit/enter
//     run concurrently. On a fresh open, the first measurement is applied
//     instantly (duration: 0) so the shell locks to the first content size
//     without a height tween.
//   - prefers-reduced-motion → opacity fade only.
// =============================================================================

import { computed, onBeforeUnmount, ref, useTemplateRef, watch } from 'vue'
import { AnimatePresence, motion, useReducedMotion } from 'motion-v'
import {
  AG_DURATION_BASE,
  AG_DURATION_FAST,
  AG_DURATION_SLOW,
  AG_EASING_OUT,
} from '../styles/motion-tokens'

interface Props {
  activeKey: string | null
  nearBottom?: boolean
  isLight?: boolean
  /** Slot order — drives directional content slide on swap. Earlier in the
   *  array = "left", later = "right". Must include all keys you pass via
   *  named slots. */
  slotOrder?: readonly string[]
}

const props = withDefaults(defineProps<Props>(), {
  nearBottom: false,
  isLight: false,
  slotOrder: () => ['settings', 'history', 'handoff', 'more', 'measure', 'palette'] as const,
})

const reduce = useReducedMotion()

// ─── Shell slide direction (vertical, near-bottom aware) ─────────────────────

const exitY = computed(() => (props.nearBottom ? -8 : 8))
const transformOrigin = computed(() => (props.nearBottom ? 'top center' : 'bottom center'))

// ─── Content slide direction (horizontal, slot-order aware) ──────────────────

// +1 = going to a later slot (new enters from right, old exits to left)
// -1 = going to an earlier slot (new enters from left, old exits to right)
const slideDirection = ref<1 | -1>(1)

// True until the first content measurement of the current open has been
// committed. While true, height changes are applied with duration: 0 so the
// shell locks to the first content size instead of tweening from a stale value.
const isFirstHeightTween = ref(true)

watch(
  () => props.activeKey,
  (next, prev) => {
    if (next === null) return // closing — shell exit handles it
    const isOpening = prev === null || prev === undefined
    if (isOpening) {
      isFirstHeightTween.value = true
      slideDirection.value = 1
      // Reset the cached height so the first paint of this open is content-
      // natural ('auto') rather than locked to the previous open's measurement.
      measuredHeight.value = 'auto'
      return
    }
    const order = props.slotOrder
    slideDirection.value =
      order.indexOf(next) >= order.indexOf(prev as string) ? 1 : -1
  },
)

// ─── Measure container (parent of AnimatePresence) ──────────────────────────
// IMPORTANT: ResizeObserver is on the PARENT of AnimatePresence, NOT on the
// transitioning child. With mode="popLayout", motion flips the exiting child
// to position:absolute, so this parent's intrinsic height reflects only the
// new in-flow child. That's how the height tween stays clean.

const measureRef = useTemplateRef<HTMLElement>('measureRef')
const measuredHeight = ref<number | 'auto'>('auto')
let observer: ResizeObserver | null = null
watch(measureRef, (el) => {
  observer?.disconnect()
  if (!el) return
  observer = new ResizeObserver(([entry]) => {
    if (!entry) return
    measuredHeight.value = entry.contentRect.height
    if (isFirstHeightTween.value) {
      queueMicrotask(() => { isFirstHeightTween.value = false })
    }
  })
  observer.observe(el)
})
onBeforeUnmount(() => {
  observer?.disconnect()
  observer = null
})

// ─── Animation states ────────────────────────────────────────────────────────

const shellInitial = computed(() => reduce.value
  ? { opacity: 0 }
  : { opacity: 0, y: exitY.value, scale: 0.95, filter: 'blur(5px)' })

const shellAnimate = computed(() => reduce.value
  ? { opacity: 1 }
  : { opacity: 1, y: 0, scale: 1, filter: 'blur(0px)' })

// Content variants — direction-aware via `custom`. Slide a FULL width (110%)
// so the old content fully clears the panel before the new arrives. Anything
// less (24px / 40px) is barely visible on a 200px-wide panel.
const contentVariants = {
  enter: (custom: unknown) => {
    const dir = (custom === -1 ? -1 : 1) as 1 | -1
    return reduce.value
      ? { opacity: 0 }
      : { opacity: 0, x: dir === 1 ? '110%' : '-110%', filter: 'blur(6px)' }
  },
  center: () => reduce.value
    ? { opacity: 1 }
    : { opacity: 1, x: '0%', filter: 'blur(0px)' },
  exit: (custom: unknown) => {
    const dir = (custom === -1 ? -1 : 1) as 1 | -1
    return reduce.value
      ? { opacity: 0 }
      : { opacity: 0, x: dir === 1 ? '-110%' : '110%', filter: 'blur(6px)' }
  },
}

const heightAnimate = computed(() => ({
  height: reduce.value ? 'auto' : measuredHeight.value,
}))

// Shared spring transition for height + slide + shell — matches the canonical
// multi-step pattern (Vercel/Linear). `bounce: 0` = critically damped, no
// overshoot. Perceptual duration sourced from the design tokens.
const SPRING = { type: 'spring' as const, bounce: 0, duration: AG_DURATION_SLOW }
// Tween fallback for prefers-reduced-motion (and where spring would feel off).
const TWEEN_OUT = { duration: AG_DURATION_BASE, ease: AG_EASING_OUT }
const reducedT = { duration: AG_DURATION_FAST }

const shellTransition = computed(() => reduce.value ? reducedT : TWEEN_OUT)
const contentTransition = computed(() => reduce.value ? reducedT : SPRING)
const heightT = computed(() => {
  if (isFirstHeightTween.value) return { duration: 0 }
  return reduce.value ? reducedT : SPRING
})

const shellStyle = computed(() => ({
  transformOrigin: transformOrigin.value,
  ...(props.nearBottom ? { bottom: 'auto', top: 'calc(100% + 0.5rem)' } : {}),
}))

const slotKey = computed(() => props.activeKey ?? '__none__')
</script>

<template>
  <AnimatePresence>
    <motion.div
      v-if="activeKey !== null"
      key="ag-shell"
      :class="['ag-panel', isLight ? 'ag-panel-light' : '']"
      :style="shellStyle"
      :initial="shellInitial"
      :animate="shellAnimate"
      :exit="shellInitial"
      :transition="shellTransition"
    >
      <!-- Outer height-tween wrapper: motion drives `height` to the measured
           value. The very first measurement of an open is committed with
           duration:0 (heightT) so the panel locks to the initial content
           size without a height animation; subsequent swaps tween. -->
      <motion.div
        class="ag-panel-resize"
        :initial="false"
        :animate="heightAnimate"
        :transition="heightT"
      >
        <!-- Plain measure node — ResizeObserver lives on THIS, not on the
             AnimatePresence child. With mode="popLayout", motion makes the
             exiting child position:absolute so this node's intrinsic height
             reflects only the new in-flow child → clean height tween. -->
        <div ref="measureRef" class="ag-panel-measure">
          <AnimatePresence mode="popLayout" :initial="false" :custom="slideDirection">
            <motion.div
              :key="slotKey"
              class="ag-panel-content"
              :variants="contentVariants"
              :custom="slideDirection"
              initial="enter"
              animate="center"
              exit="exit"
              :transition="contentTransition"
            >
              <slot v-if="activeKey" :name="activeKey" />
            </motion.div>
          </AnimatePresence>
        </div>
      </motion.div>
    </motion.div>
  </AnimatePresence>
</template>

<style>
.ag-panel {
  position: absolute;
  right: 0;
  left: 0;
  bottom: calc(100% + 0.5rem);
  z-index: 1;
  width: 100%;
  min-width: 205px;
  cursor: default;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
  background: #1c1c1c;
  border-radius: var(--ag-radius-2xl);
  box-shadow:
    0 1px 8px rgb(0 0 0 / 0.25),
    0 0 0 1px rgb(0 0 0 / 0.04);
  /* Clip ::before/::after edge gradients (and overflowing content) at the
     rounded corners. */
  overflow: hidden;
  will-change: transform, opacity, filter;
}

.ag-panel::before,
.ag-panel::after {
  content: "";
  position: absolute;
  top: 0;
  bottom: 0;
  width: var(--ag-space-4);
  z-index: 2;
  pointer-events: none;
}
.ag-panel::before {
  left: 0;
  background: linear-gradient(to right, #1c1c1c 0%, transparent 100%);
}
.ag-panel::after {
  right: 0;
  background: linear-gradient(to left, #1c1c1c 0%, transparent 100%);
}

[data-agentation-theme="dark"] .ag-panel {
  background: #1a1a1a;
  box-shadow:
    0 4px 20px rgb(0 0 0 / 0.3),
    0 0 0 1px rgb(255 255 255 / 0.08);
}

.ag-panel-light,
[data-agentation-theme="light"] .ag-panel {
  background: #fff;
  box-shadow:
    0 2px 8px rgb(0 0 0 / 0.08),
    0 4px 16px rgb(0 0 0 / 0.06),
    0 0 0 1px rgb(0 0 0 / 0.04);
}
.ag-panel-light::before,
[data-agentation-theme="light"] .ag-panel::before {
  background: linear-gradient(to right, #fff 0%, transparent 100%);
}
.ag-panel-light::after,
[data-agentation-theme="light"] .ag-panel::after {
  background: linear-gradient(to left, #fff 0%, transparent 100%);
}

/* Height wrapper — overflow:hidden clips during height transitions, and
   `position: relative` lets the popLayout exiting child position:absolute
   relative to this wrapper instead of the page. */
.ag-panel-resize {
  position: relative;
  overflow: hidden;
}

/* Measure node — parent of AnimatePresence. position:relative so motion's
   popLayout-injected absolute exit child anchors here. ResizeObserver on this
   element drives the wrapper's height tween. */
.ag-panel-measure {
  position: relative;
}

.ag-panel-content {
  padding: var(--ag-space-3) 0;
  will-change: transform, opacity, filter;
}

.ag-panel .settings-header,
.ag-panel .settings-brand,
.ag-panel .settings-version,
.ag-panel .settings-section,
.ag-panel .settings-label,
.ag-panel .cycle-button,
.ag-panel .cycle-dot,
.ag-panel .theme-toggle {
  transition:
    background-color 0.25s ease,
    color 0.25s ease,
    border-color 0.25s ease;
}
</style>
