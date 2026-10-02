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

import { ref, computed, watch, onMounted, onBeforeUnmount, onUnmounted } from 'vue'
import type { InspectState } from '../../composables/use-inspect-mode'
import { register } from '../../measurement/composables/use-live-element-tracking'
import type { Rect } from '../../measurement/types'
import { computeSpecCardPlacement } from '../../utils/spec-card-placement'
import HandoffSpecCard from './HandoffSpecCard.vue'
import HandoffBandsOverlay from './HandoffBandsOverlay.vue'
import FloatingAnchoredMenu from '../FloatingAnchoredMenu.vue'
import FloatingMenuItem from '../FloatingMenuItem.vue'

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

const props = defineProps<{
  state: InspectState
  hoveredEl: HTMLElement | null
  isDarkMode?: boolean
}>()

const emit = defineEmits<{
  /** Designer clicked an ancestor chip in the spec card — re-lock onto the
   *  ancestor's el AND record the chip's name as the forced current label. */
  're-target': [ancestor: { el: HTMLElement; name: string }]
  /** Export the locked element as a PNG with spacing bands baked in. No
   *  handoff note is created; the export is ephemeral. */
  'export-bands': [el: HTMLElement]
  /** Export the locked element as a clean PNG (no overlay/bands). */
  'export-screenshot': [el: HTMLElement]
  /** Copy the locked element's subtree as a FigmaExportPacket to the
   *  clipboard. The host pastes it into the Holistics Design Figma plugin. */
  'copy-to-figma': [el: HTMLElement]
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

// "Show spacing" toggle — persisted only for the session (no draft storage
// needed; defaulting ON is the right baseline).
const showSpacing = ref(true)

// Export menu — opens beneath the "Export" button with two options
const exportMenuOpen = ref(false)
const exportMenuAnchor = ref<HTMLElement | null>(null)

function toggleExportMenu(event: MouseEvent) {
  if (exportMenuOpen.value) {
    exportMenuOpen.value = false
    exportMenuAnchor.value = null
  } else {
    exportMenuAnchor.value = event.currentTarget as HTMLElement
    exportMenuOpen.value = true
  }
}

function handleExportMenuSelect(index: number) {
  const el = selectedEl.value
  exportMenuOpen.value = false
  exportMenuAnchor.value = null
  if (!el) return
  if (index === 0) emit('export-screenshot', el)
  else emit('export-bands', el)
}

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
// Spec card positioning — viewport-aware placement via computeSpecCardPlacement.
//
// CRITICAL: width stays FIXED at CARD_WIDTH; the measured natural size is
// used ONLY to decide placement (which side fits, whether to flip). We do
// NOT apply the measured width/height back as inline styles — combined with
// border-box + overflow-y:auto scrollbar that creates a feedback loop where
// each ResizeObserver measurement is slightly smaller than the previously
// set width, shrinking the card to zero over a few frames.
//
// We use offsetWidth/offsetHeight (border-box, no transform scaling) for
// the natural-size measurement so the placement math sees the actual
// rendered box, not the content-box (which would be smaller than the set
// width when Tailwind's preflight applies border-box universally).
// ---------------------------------------------------------------------------

const CARD_WIDTH = 320

const cardEl = ref<HTMLDivElement | null>(null)
const cardNaturalSize = ref({ width: CARD_WIDTH, height: 400 })
const viewportTick = ref(0)

let cardResizeObserver: ResizeObserver | null = null

watch(cardEl, (el, _old, onCleanup) => {
  if (!el || typeof ResizeObserver === 'undefined') return
  cardResizeObserver?.disconnect()
  cardResizeObserver = new ResizeObserver(() => {
    // Read offsetWidth/offsetHeight (border-box) rather than entry.contentRect
    // (content-box) so the measured natural size reflects the rendered outer
    // box. The value drives placement decisions only — it is never written
    // back to the card's inline style.
    if (!el) return
    cardNaturalSize.value = {
      width: el.offsetWidth || CARD_WIDTH,
      height: el.offsetHeight || 400,
    }
  })
  cardResizeObserver.observe(el)
  onCleanup(() => { cardResizeObserver?.disconnect(); cardResizeObserver = null })
})

function onViewportResize() { viewportTick.value++ }
onMounted(() => {
  if (typeof window !== 'undefined') window.addEventListener('resize', onViewportResize)
})
onBeforeUnmount(() => {
  if (typeof window !== 'undefined') window.removeEventListener('resize', onViewportResize)
  cardResizeObserver?.disconnect()
})

const cardStyle = computed(() => {
  // Touch viewportTick so resize listener re-triggers the computed.
  void viewportTick.value
  const r = lockedRect.value
  if (!r) return { display: 'none' as const }

  const viewport = {
    width: typeof window !== 'undefined' ? window.innerWidth : 1024,
    height: typeof window !== 'undefined' ? window.innerHeight : 768,
  }

  const placement = computeSpecCardPlacement(
    { left: r.left, top: r.top, width: r.width, height: r.height },
    viewport,
    cardNaturalSize.value,
  )

  // Cap maxHeight at viewport (not the measured natural height) so the card
  // grows freely to fit its content up to that ceiling. Applying the
  // measured height back as maxHeight would clamp the card to whatever it
  // happened to be on the previous frame, preventing growth.
  const viewportMaxHeight = Math.max(120, viewport.height - 16)

  return {
    position: 'fixed' as const,
    left: `${placement.left}px`,
    top: `${placement.top}px`,
    width: `${CARD_WIDTH}px`,
    maxHeight: `${viewportMaxHeight}px`,
    zIndex: '100001',
  }
})
</script>

<template>
  <Teleport to="body">
    <div
      class="handoff-inspect-overlay"
      data-agentation-root
      :data-agentation-theme="isDarkMode === false ? 'light' : 'dark'"
    >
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

      <!-- Spacing overlay (padding/margin/gap bands) on the locked element.
           Toggle via the "Show spacing" button in the spec card footer. -->
      <HandoffBandsOverlay
        v-if="lockedRect && showSpacing"
        :target="selectedEl"
        mode="locked"
      />

      <!-- Spec card popup -->
      <div
        v-if="context && lockedRect"
        ref="cardEl"
        class="inspect-card"
        data-agentation-root
        :style="cardStyle"
      >
        <HandoffSpecCard
          :context="context"
          :target-el="selectedEl"
          :forced-current-name="forcedCurrentName"
          :collapsible="false"
          :light-mode="isDarkMode === false"
          @re-target="(ancestor) => emit('re-target', ancestor)"
        />
        <!-- Footer actions: show/hide spacing overlay + export PNG -->
        <div class="inspect-spacing-toggle">
          <button
            class="inspect-spacing-btn"
            :class="{ active: showSpacing }"
            :title="showSpacing ? 'Hide spacing overlay' : 'Show spacing overlay'"
            @click.stop="showSpacing = !showSpacing"
          >
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <rect x="3" y="3" width="18" height="18" rx="2" />
              <path d="M3 9h18M3 15h18M9 3v18" />
            </svg>
            Spacing
          </button>
          <div class="inspect-spacing-actions">
            <button
              v-if="selectedEl"
              class="inspect-spacing-btn active"
              :class="{ 'menu-open': exportMenuOpen }"
              title="Export a PNG of this element"
              @click.stop="toggleExportMenu($event)"
            >
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                <polyline points="7 10 12 15 17 10" />
                <line x1="12" y1="15" x2="12" y2="3" />
              </svg>
              Export
            </button>
            <button
              v-if="selectedEl"
              class="inspect-spacing-btn active"
              title="Copy to Figma — paste into the Holistics Design Figma plugin"
              @click.stop="selectedEl && emit('copy-to-figma', selectedEl)"
            >
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <rect x="9" y="9" width="13" height="13" rx="2" />
                <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
              </svg>
              Copy to Figma
            </button>
          </div>
        </div>

        <!-- Export menu — clean or with-spacing -->
        <FloatingAnchoredMenu
          :open="exportMenuOpen"
          :row-count="2"
          :anchor-el="exportMenuAnchor"
          aria-label="Export options"
          @update:open="(v) => { if (!v) { exportMenuOpen = false; exportMenuAnchor = null } }"
          @select="handleExportMenuSelect"
        >
          <template #default="{ focusedIndex, setFocusedIndex, select }">
            <FloatingMenuItem
              :focused="focusedIndex === 0"
              @mouseenter="setFocusedIndex(0)"
              @click.stop="select(0)"
            >
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <rect x="3" y="3" width="18" height="18" rx="2" />
              </svg>
              Screenshot
            </FloatingMenuItem>
            <FloatingMenuItem
              :focused="focusedIndex === 1"
              @mouseenter="setFocusedIndex(1)"
              @click.stop="select(1)"
            >
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <rect x="3" y="3" width="18" height="18" rx="2" />
                <path d="M3 9h18M3 15h18M9 3v18" />
              </svg>
              With spacing
            </FloatingMenuItem>
          </template>
        </FloatingAnchoredMenu>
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

/* ---------------------------------------------------------------------------
   Show / hide spacing overlay toggle — sits at the foot of the spec card.
   Matches the spec-collapse / handoff-action button pattern (same font,
   same colour ramp, same light-theme overrides).
---------------------------------------------------------------------------- */

.inspect-spacing-toggle {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 4px 10px 8px;
}

.inspect-spacing-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  background: transparent;
  border: none;
  cursor: pointer;
  font-family: inherit;
  font-size: 11px;
  font-weight: 400;
  letter-spacing: -0.005em;
  padding: 3px 7px 3px 5px;
  border-radius: 4px;
  color: rgb(255 255 255 / 0.4);
  transition:
    background var(--ag-duration-fast, 150ms) ease,
    color var(--ag-duration-fast, 150ms) ease;
}

.inspect-spacing-btn:hover {
  background: rgb(255 255 255 / 0.08);
  color: rgb(255 255 255 / 0.85);
}

.inspect-spacing-actions {
  display: inline-flex;
  align-items: center;
  gap: 2px;
}

.inspect-spacing-btn.active {
  color: rgb(255 255 255 / 0.6);
}

.inspect-spacing-btn.active:hover {
  color: rgb(255 255 255 / 0.85);
}

[data-agentation-theme="light"] .inspect-card {
  background: #fff;
  box-shadow:
    0 4px 24px rgba(0, 0, 0, 0.1),
    0 0 0 1px rgba(0, 0, 0, 0.06);
}

[data-agentation-theme="light"] .inspect-card::-webkit-scrollbar-thumb {
  background: rgba(0, 0, 0, 0.15);
}

[data-agentation-theme="light"] .inspect-spacing-btn {
  color: rgb(0 0 0 / 0.4);
}

[data-agentation-theme="light"] .inspect-spacing-btn:hover {
  background: rgb(0 0 0 / 0.05);
  color: rgb(0 0 0 / 0.75);
}

[data-agentation-theme="light"] .inspect-spacing-btn.active {
  color: rgb(0 0 0 / 0.55);
}

.inspect-spacing-btn.menu-open {
  background: rgb(255 255 255 / 0.1);
  color: rgb(255 255 255 / 0.85);
}

[data-agentation-theme="light"] .inspect-spacing-btn.menu-open {
  background: rgb(0 0 0 / 0.06);
  color: rgb(0 0 0 / 0.85);
}

</style>
