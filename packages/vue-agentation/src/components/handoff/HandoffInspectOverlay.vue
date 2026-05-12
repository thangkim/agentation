<script setup lang="ts">
// =============================================================================
// HandoffInspectOverlay — Figma DevMode-style spec card + selection highlights
//
// Renders three overlay surfaces on top of the page, teleported to <body>:
//   1. Hover highlight  — faint outline on the element under the cursor (only
//                         when nothing is selected; matches AgentationOverlay's
//                         `.hover-highlight` look).
//   2. Locked highlight — accent-blue outline on the currently selected element
//                         (matches `.single-select-outline`).
//   3. Spec card popup  — the HandoffSpecCard, anchored next to the selected
//                         element's right edge (flips to left when overflowing
//                         the viewport). Styled to match PopupShell: dark bg,
//                         16px radius, soft shadow, entrance animation.
//
// Both highlight rects follow the underlying element via the RAF registry from
// use-live-element-tracking, so scrolling and layout shifts keep them aligned.
// =============================================================================

import { ref, computed, watch, onUnmounted } from 'vue'
import type { InspectState } from '../../composables/use-inspect-mode'
import { register } from '../../measurement/composables/use-live-element-tracking'
import type { Rect } from '../../measurement/types'
import HandoffSpecCard from './HandoffSpecCard.vue'
import HandoffBandsOverlay from './HandoffBandsOverlay.vue'

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

const props = defineProps<{
  state: InspectState
  hoveredEl: HTMLElement | null
  /** Hide everything when feedback published overlay is active. */
  feedbackPublished?: boolean
  /** Show box-model bands on the locked element. Default true (phase 7b). */
  showBands?: boolean
}>()

const emit = defineEmits<{
  /** Designer clicked an ancestor chip in the spec card — re-lock onto the
   *  ancestor's el AND record the chip's name as the forced current label. */
  're-target': [ancestor: { el: HTMLElement; name: string }]
}>()

// ---------------------------------------------------------------------------
// RAF tracking — separate registry IDs for the locked (selected) element and
// the hover preview. Each callback updates its own rect ref.
// ---------------------------------------------------------------------------

const selectedRect = ref<Rect | null>(null)
const hoveredRect = ref<Rect | null>(null)

const SELECTED_ID = 'handoff-inspect-selected'
const HOVERED_ID = 'handoff-inspect-hovered'

const unregisterSelected = register(
  SELECTED_ID,
  () => (props.state.phase === 'selected' ? props.state.el : null),
  (r) => { selectedRect.value = r },
)

const unregisterHovered = register(
  HOVERED_ID,
  () => props.hoveredEl,
  (r) => { hoveredRect.value = r },
)

onUnmounted(() => {
  unregisterSelected?.()
  unregisterHovered?.()
})

// Reset selectedRect when state goes idle so we don't flash the old position
watch(() => props.state.phase, (phase) => {
  if (phase === 'idle') selectedRect.value = null
})

// ---------------------------------------------------------------------------
// Visibility
// ---------------------------------------------------------------------------

const isMounted = computed(() => !props.feedbackPublished)
const selectedEl = computed(() =>
  props.state.phase === 'selected' ? props.state.el : null,
)

/** Suppress hover preview when it's the same element as the locked selection. */
const showHoverPreview = computed(() => {
  if (!props.hoveredEl) return false
  if (selectedEl.value && props.hoveredEl === selectedEl.value) return false
  return true
})

const context = computed(() =>
  props.state.phase === 'idle' ? null : props.state.context,
)

const forcedCurrentName = computed(() =>
  props.state.phase === 'selected' ? props.state.forcedName ?? null : null,
)

// ---------------------------------------------------------------------------
// Geometry helpers
// ---------------------------------------------------------------------------

function rectFor(el: HTMLElement | null, tracked: Rect | null): Rect | null {
  if (tracked) return tracked
  if (!el) return null
  const d = el.getBoundingClientRect()
  return { left: d.left, top: d.top, width: d.width, height: d.height }
}

const lockedRect = computed(() =>
  selectedEl.value ? rectFor(selectedEl.value, selectedRect.value) : null,
)

const hoverPreviewRect = computed(() =>
  showHoverPreview.value ? rectFor(props.hoveredEl, hoveredRect.value) : null,
)

function rectToStyle(r: Rect | null) {
  if (!r) return { display: 'none' as const }
  return {
    left: `${r.left}px`,
    top: `${r.top}px`,
    width: `${r.width}px`,
    height: `${r.height}px`,
  }
}

const lockedStyle = computed(() => rectToStyle(lockedRect.value))
const hoverStyle = computed(() => rectToStyle(hoverPreviewRect.value))

// ---------------------------------------------------------------------------
// Spec card positioning — anchored next to the locked rect, with flip logic.
// ---------------------------------------------------------------------------

const CARD_WIDTH = 320
const CARD_OFFSET = 12

const cardStyle = computed(() => {
  const r = lockedRect.value
  if (!r) return { display: 'none' as const }

  const vw = typeof window !== 'undefined' ? window.innerWidth : 1024
  const vh = typeof window !== 'undefined' ? window.innerHeight : 768

  // Prefer right of the element; flip to the left if overflowing
  let left = r.left + r.width + CARD_OFFSET
  if (left + CARD_WIDTH > vw - 8) {
    left = r.left - CARD_WIDTH - CARD_OFFSET
  }
  left = Math.max(8, left)

  // Top-align to the element; clamp inside viewport
  const top = Math.max(8, Math.min(r.top, vh - 80))

  return {
    position: 'fixed' as const,
    left: `${left}px`,
    top: `${top}px`,
    width: `${CARD_WIDTH}px`,
    maxHeight: `${vh - 16}px`,
    zIndex: '100001',
  }
})
</script>

<template>
  <Teleport to="body">
    <div v-if="isMounted" class="handoff-inspect-overlay">
      <!-- Hover preview highlight — only when nothing selected (or hovering a different element) -->
      <div
        v-if="hoverPreviewRect"
        class="inspect-overlay-rect inspect-overlay-rect--hover"
        :style="hoverStyle"
      />

      <!-- Locked (selected) highlight — kept as a 1px outline so the lock is
           always visible even when the element has zero padding/margin/border
           (i.e. when bands would render nothing). -->
      <div
        v-if="lockedRect"
        class="inspect-overlay-rect inspect-overlay-rect--locked"
        :style="lockedStyle"
      />

      <!-- Box-model bands on the locked element (phase 7b). Mounted AFTER the
           locked outline so its strips paint above the outline's tint at the
           same z-index. Has its own internal Teleport to body. -->
      <HandoffBandsOverlay
        v-if="lockedRect && (showBands ?? true)"
        :target="selectedEl"
        mode="locked"
        :feedback-published="feedbackPublished"
      />

      <!-- Spec card popup -->
      <div
        v-if="context && lockedRect"
        class="inspect-card"
        data-agentation-root
        :style="cardStyle"
      >
        <HandoffSpecCard
          :context="context"
          :target-el="selectedEl"
          :forced-current-name="forcedCurrentName"
          :collapsible="false"
          @re-target="(ancestor) => emit('re-target', ancestor)"
        />
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
/* ---------------------------------------------------------------------------
   Element highlights — mirror AgentationOverlay.vue conventions so the visual
   language matches the rest of the toolbar (same accent colour, border radius,
   tint opacity).
---------------------------------------------------------------------------- */

.inspect-overlay-rect {
  position: fixed;
  border-radius: 4px;
  pointer-events: none;
  box-sizing: border-box;
  z-index: 100000;
  will-change: opacity, transform;
  contain: layout style;
  animation: inspect-rect-enter 0.12s ease-out;
}

.inspect-overlay-rect--hover {
  border: 2px solid color-mix(in srgb, var(--agentation-color-accent, #3c82f7) 45%, transparent);
  background-color: color-mix(in srgb, var(--agentation-color-accent, #3c82f7) 4%, transparent);
}

.inspect-overlay-rect--locked {
  border: 2px solid color-mix(in srgb, var(--agentation-color-blue, #3c82f7) 70%, transparent);
  background-color: color-mix(in srgb, var(--agentation-color-blue, #3c82f7) 6%, transparent);
}

@keyframes inspect-rect-enter {
  from { opacity: 0; }
  to   { opacity: 1; }
}

/* ---------------------------------------------------------------------------
   Spec card container — matches PopupShell visual language (16px radius,
   dark bg, soft shadow, system font, hairline border).
---------------------------------------------------------------------------- */

.inspect-card {
  background: #1a1a1a;
  border-radius: 16px;
  box-shadow:
    0 4px 24px rgba(0, 0, 0, 0.3),
    0 0 0 1px rgba(255, 255, 255, 0.08);
  overflow-y: auto;
  overscroll-behavior: contain;
  font-family:
    system-ui,
    -apple-system,
    BlinkMacSystemFont,
    "Segoe UI",
    Roboto,
    sans-serif;
  animation: inspect-card-enter 0.18s cubic-bezier(0.34, 1.56, 0.64, 1);
  /* Smooth position transition when the locked target changes — matches
     the handoff composer so retarget feels consistent across modes. */
  transition: left 180ms cubic-bezier(0.4, 0, 0.2, 1), top 180ms cubic-bezier(0.4, 0, 0.2, 1);
  pointer-events: auto;
}

.inspect-card::-webkit-scrollbar { width: 6px; }
.inspect-card::-webkit-scrollbar-track { background: transparent; }
.inspect-card::-webkit-scrollbar-thumb {
  background: rgba(255, 255, 255, 0.18);
  border-radius: 3px;
}

@keyframes inspect-card-enter {
  from { opacity: 0; transform: scale(0.96) translateY(4px); }
  to   { opacity: 1; transform: scale(1) translateY(0); }
}
</style>
