<script setup lang="ts">
// =============================================================================
// HandoffMarker — numbered circle tinted by dominant section type.
//
// Standalone marker, NOT a wrapper around AnnotationMarker (which has no tone
// prop — per red team H14). Reuses only the data attribute selector hygiene
// and the entrance animation shape.
//
// Rendered absolute, positioned via :style by the parent overlay so it can
// follow the tracked element rect each frame.
// =============================================================================

import { computed, ref } from 'vue'
import type { CSSProperties } from 'vue'
import type { HandoffNote } from '../../handoff/types'
import { dominantSectionTone } from '../../handoff/section-tone'

// ---------------------------------------------------------------------------
// Props / emits
// ---------------------------------------------------------------------------

const props = defineProps<{
  note: HandoffNote
  index: number
  /** Marker position in viewport-fixed coords (top-right of target rect). */
  x: number
  y: number
  /** True when the composer is open editing this note — keep marker subdued. */
  active?: boolean
  /**
   * Flash this marker briefly — used when a left-click on the target element
   * redirected to editing this existing note (instead of creating a duplicate).
   * Set transiently by useHandoffMode and reset after ~900ms.
   */
  pulse?: boolean
  /**
   * Hide the built-in mini tooltip — set when the overlay renders a richer
   * HandoffReadCard on hover and the tooltip would just duplicate it.
   */
  suppressTooltip?: boolean
}>()

const emit = defineEmits<{
  markerClick: [note: HandoffNote]
  hoverStart: [note: HandoffNote]
  hoverEnd: [note: HandoffNote]
}>()

// ---------------------------------------------------------------------------
// Tone — dominant section type drives the marker color (shared helper).
// ---------------------------------------------------------------------------

const markerColor = computed(() => dominantSectionTone(props.note))

const markerStyle = computed<CSSProperties>(() => ({
  left: `${props.x}px`,
  top: `${props.y}px`,
  backgroundColor: markerColor.value,
}))

// ---------------------------------------------------------------------------
// Tooltip on hover
// ---------------------------------------------------------------------------

const hovered = ref(false)

const tooltipLabel = computed(() => {
  const name = props.note.element.elementName
  const count = props.note.sections.length
  return `${name} · ${count} section${count === 1 ? '' : 's'}`
})

const tooltipPreview = computed(() => {
  const first = props.note.sections[0]
  if (!first) return ''
  return first.body.length > 60 ? first.body.slice(0, 60) + '…' : first.body
})

const ariaLabel = computed(() => {
  // "Handoff note N for element X" — N = 1-based marker index, X = elementName
  return `Handoff note ${props.index + 1} for ${props.note.element.elementName}`
})

function onClick(e: MouseEvent): void {
  e.preventDefault()
  e.stopPropagation()
  emit('markerClick', props.note)
}

function onHoverStart(): void {
  hovered.value = true
  emit('hoverStart', props.note)
}

function onHoverEnd(): void {
  hovered.value = false
  emit('hoverEnd', props.note)
}
</script>

<template>
  <div
    class="handoff-marker"
    :class="{ active, pulse }"
    data-handoff-marker
    data-annotation-marker
    role="button"
    tabindex="0"
    :aria-label="ariaLabel"
    :aria-pressed="active ? 'true' : 'false'"
    :style="markerStyle"
    @click="onClick"
    @mouseenter="onHoverStart"
    @mouseleave="onHoverEnd"
  >
    <span class="marker-index" aria-hidden="true">{{ index + 1 }}</span>

    <div v-if="hovered && !active && !suppressTooltip" class="marker-tooltip">
      <span class="tooltip-quote">{{ tooltipLabel }}</span>
      <span v-if="tooltipPreview" class="tooltip-body">{{ tooltipPreview }}</span>
    </div>
  </div>
</template>

<style scoped>
.handoff-marker {
  position: fixed;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  color: #fff;
  font-size: 11px;
  font-weight: 600;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  user-select: none;
  pointer-events: auto;
  transform: translate(-50%, -50%);
  box-shadow:
    0 2px 6px rgba(0, 0, 0, 0.25),
    inset 0 0 0 1px rgba(0, 0, 0, 0.06);
  z-index: 100001;
  animation: handoff-marker-in 0.22s cubic-bezier(0.22, 1, 0.36, 1) both;
  transition:
    transform 0.1s ease,
    opacity 0.15s ease,
    filter 0.15s ease;
}

.handoff-marker:hover {
  transform: translate(-50%, -50%) scale(1.1);
}

.handoff-marker.active {
  outline: 2px solid rgba(255, 255, 255, 0.85);
  outline-offset: 2px;
}

/* Light theme — pure-white outline disappears on a light background. Switch
   to a dark outline at the same opacity so the "active" ring stays visible. */
[data-agentation-theme='light'] .handoff-marker.active {
  outline-color: rgba(0, 0, 0, 0.55);
}

/* Brief pulse when the user clicked the underlying element and we redirected
   them to this existing note instead of creating a duplicate. */
.handoff-marker.pulse {
  animation:
    handoff-marker-in 0.22s cubic-bezier(0.22, 1, 0.36, 1) both,
    handoff-marker-pulse 0.9s ease-out;
}

@keyframes handoff-marker-pulse {
  0% {
    box-shadow:
      0 0 0 0 currentColor,
      0 2px 6px rgba(0, 0, 0, 0.25),
      inset 0 0 0 1px rgba(0, 0, 0, 0.06);
  }
  60% {
    box-shadow:
      0 0 0 8px transparent,
      0 2px 6px rgba(0, 0, 0, 0.25),
      inset 0 0 0 1px rgba(0, 0, 0, 0.06);
  }
  100% {
    box-shadow:
      0 0 0 0 transparent,
      0 2px 6px rgba(0, 0, 0, 0.25),
      inset 0 0 0 1px rgba(0, 0, 0, 0.06);
  }
}

.marker-index {
  display: block;
  line-height: 1;
}

@keyframes handoff-marker-in {
  0% {
    opacity: 0;
    transform: translate(-50%, -50%) scale(0.4);
  }
  100% {
    opacity: 1;
    transform: translate(-50%, -50%) scale(1);
  }
}

.marker-tooltip {
  position: absolute;
  top: calc(100% + 8px);
  left: 50%;
  transform: translateX(-50%);
  background: #1a1a1a;
  border-radius: 10px;
  padding: 7px 10px;
  min-width: 140px;
  max-width: 240px;
  box-shadow:
    0 4px 20px rgba(0, 0, 0, 0.3),
    0 0 0 1px rgba(255, 255, 255, 0.08);
  pointer-events: none;
  color: #fff;
  z-index: 100002;
  animation: handoff-tooltip-in 0.12s ease-out;
}

@keyframes handoff-tooltip-in {
  from { opacity: 0; transform: translateX(-50%) translateY(2px); }
  to { opacity: 1; transform: translateX(-50%) translateY(0); }
}

.tooltip-quote {
  display: block;
  font-size: 11px;
  font-style: italic;
  color: rgba(255, 255, 255, 0.6);
  margin-bottom: 3px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.tooltip-body {
  display: block;
  font-size: 12px;
  line-height: 1.4;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

[data-agentation-theme='light'] .marker-tooltip {
  background: #fff;
  box-shadow:
    0 4px 20px rgba(0, 0, 0, 0.12),
    0 0 0 1px rgba(0, 0, 0, 0.06);
}

[data-agentation-theme='light'] .tooltip-quote {
  color: rgba(0, 0, 0, 0.5);
}

[data-agentation-theme='light'] .tooltip-body {
  color: rgba(0, 0, 0, 0.88);
}

/* Reduced motion — drop the entrance scale and pulse keyframes, keep a
   subtle opacity fade-in only. Matches the toolbar's other motion-v gated
   surfaces. */
@media (prefers-reduced-motion: reduce) {
  .handoff-marker,
  .handoff-marker.pulse {
    animation: handoff-marker-fade 0.12s ease-out both;
  }
  .marker-tooltip {
    animation: none;
  }
}

@keyframes handoff-marker-fade {
  from { opacity: 0; }
  to   { opacity: 1; }
}
</style>
