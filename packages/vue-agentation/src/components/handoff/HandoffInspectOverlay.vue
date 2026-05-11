<script setup lang="ts">
// =============================================================================
// HandoffInspectOverlay — Figma DevMode-style floating spec card overlay
//
// Renders HandoffSpecCard anchored to the hovered/pinned element.
// Uses the module-level registry from use-live-element-tracking to follow
// scroll/resize via RAF without coupling to measurement internals.
// =============================================================================

import { ref, computed, watch, onUnmounted } from 'vue'
import type { InspectState } from '../../composables/use-inspect-mode'
import { register } from '../../measurement/composables/use-live-element-tracking'
import type { Rect } from '../../measurement/types'
import HandoffSpecCard from './HandoffSpecCard.vue'

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

const props = defineProps<{
  state: InspectState
  /** When true, hides the overlay entirely (feedback published state). */
  feedbackPublished?: boolean
}>()

// ---------------------------------------------------------------------------
// Reactive element rect — updated by RAF registry on scroll/resize
// ---------------------------------------------------------------------------

const trackedRect = ref<Rect | null>(null)

// Unique stable ID for the registry entry
const REGISTRY_ID = 'handoff-inspect-overlay'

let unregisterFn: (() => void) | null = null

function elementSource(): HTMLElement | null {
  const s = props.state
  if (s.phase === 'idle') return null
  return s.el
}

function onRect(rect: Rect | null) {
  trackedRect.value = rect
}

// Register once; the elementSource() closure always returns the current el.
// This avoids re-registering on every hover (the RAF loop reads elementSource
// on every tick so it naturally follows el changes).
unregisterFn = register(REGISTRY_ID, elementSource, onRect)

onUnmounted(() => {
  unregisterFn?.()
  unregisterFn = null
})

// Clear rect when returning to idle so the card doesn't flash old position
watch(
  () => props.state.phase,
  (phase) => {
    if (phase === 'idle') trackedRect.value = null
  },
)

// ---------------------------------------------------------------------------
// Computed visibility & position
// ---------------------------------------------------------------------------

const isVisible = computed(() => {
  if (props.feedbackPublished) return false
  return props.state.phase === 'hovering' || props.state.phase === 'pinned'
})

const isPinned = computed(() => props.state.phase === 'pinned')
const isLocked = computed(() => props.state.phase === 'pinned' && props.state.locked)

const context = computed(() => {
  const s = props.state
  if (s.phase === 'idle') return null
  return s.context
})

// Card dimensions assumed for flip logic
const CARD_WIDTH = 320
const CARD_HEIGHT = 400
const CARD_OFFSET = 12 // gap between element edge and card

const cardStyle = computed(() => {
  // Fall back to live getBoundingClientRect if RAF hasn't fired yet
  let rectLeft = 0
  let rectTop = 0
  let rectRight = 0
  let rectBottom = 0
  let hasRect = false

  if (trackedRect.value) {
    const r = trackedRect.value
    rectLeft = r.left
    rectTop = r.top
    rectRight = r.left + r.width
    rectBottom = r.top + r.height
    hasRect = true
  } else {
    const s = props.state
    if (s.phase !== 'idle') {
      const domRect = s.el.getBoundingClientRect()
      rectLeft = domRect.left
      rectTop = domRect.top
      rectRight = domRect.right
      rectBottom = domRect.bottom
      hasRect = true
    }
  }

  if (!hasRect) return { display: 'none' }

  const vw = window.innerWidth
  const vh = window.innerHeight

  // Prefer right of element; flip left if card would overflow viewport
  let left = rectRight + CARD_OFFSET
  if (left + CARD_WIDTH > vw) {
    left = rectLeft - CARD_WIDTH - CARD_OFFSET
  }
  // Clamp: don't go off left edge either
  left = Math.max(8, left)

  // Prefer aligned to element top; flip up if card overflows bottom
  let top = rectTop
  if (top + CARD_HEIGHT > vh) {
    top = rectBottom - CARD_HEIGHT
  }
  // Clamp: don't go above viewport
  top = Math.max(8, top)

  return {
    position: 'fixed' as const,
    left: `${left}px`,
    top: `${top}px`,
    width: `${CARD_WIDTH}px`,
    zIndex: '99999',
    pointerEvents: 'auto' as const,
  }
})
</script>

<template>
  <Teleport to="body">
    <div
      v-if="isVisible && context"
      class="handoff-inspect-overlay"
      data-agentation-root
      :style="cardStyle"
    >
      <!-- Pinned / Locked status chips -->
      <div v-if="isPinned" class="inspect-chips">
        <span class="inspect-chip inspect-chip--pinned">Pinned</span>
        <span v-if="isLocked" class="inspect-chip inspect-chip--locked">Locked</span>
      </div>

      <HandoffSpecCard
        :context="context"
        :collapsible="false"
      />
    </div>
  </Teleport>
</template>

<style scoped>
.handoff-inspect-overlay {
  font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  filter: drop-shadow(0 4px 16px rgba(0, 0, 0, 0.25));
  animation: inspect-overlay-enter 0.12s ease-out;
}

@keyframes inspect-overlay-enter {
  from {
    opacity: 0;
    transform: translateY(4px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

.inspect-chips {
  display: flex;
  gap: 4px;
  margin-bottom: 6px;
  justify-content: flex-end;
}

.inspect-chip {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  border-radius: 10px;
  font-size: 10px;
  font-weight: 600;
  letter-spacing: 0.02em;
  text-transform: uppercase;
  line-height: 16px;
}

.inspect-chip--pinned {
  background: rgba(0, 122, 255, 0.18);
  color: #4da3ff;
  border: 1px solid rgba(77, 163, 255, 0.3);
}

.inspect-chip--locked {
  background: rgba(255, 149, 0, 0.18);
  color: #ffb340;
  border: 1px solid rgba(255, 179, 64, 0.3);
}
</style>
