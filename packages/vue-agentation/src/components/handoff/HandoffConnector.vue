<script setup lang="ts">
// =============================================================================
// HandoffConnector — dashed leader line from a target element's edge to a
// handoff marker (or popup corner).
//
// Renders two things on a full-viewport SVG overlay:
//   1. A small filled dot at the element-edge endpoint (visual anchor showing
//      which element the note belongs to — mirrors Figma's leader line dot).
//   2. A dashed line from the element edge to the marker.
//
// Geometry is computed by the parent (HandoffOverlay), so this component only
// renders two points. Keeps the math centralised next to marker positioning.
// =============================================================================

import { computed } from 'vue'
import type { CSSProperties } from 'vue'

export type ConnectorPoint = { x: number; y: number }

const props = withDefaults(
  defineProps<{
    /** Endpoint on the element edge — gets the dot. */
    from: ConnectorPoint
    /** Endpoint on the marker side. */
    to: ConnectorPoint
    /** CSS color for stroke + dot — accepts `var(--agentation-color-*)` tokens. */
    tone?: string
    /** Render the line dashed (idle, no popup); solid when popup is open. */
    dashed?: boolean
  }>(),
  { tone: 'var(--agentation-color-accent, #3c82f7)', dashed: true },
)

const svgStyle = computed<CSSProperties>(() => ({
  position: 'fixed',
  inset: '0',
  width: '100vw',
  height: '100vh',
  pointerEvents: 'none',
  zIndex: '100000',
}))

const pathStyle = computed<CSSProperties>(() => ({
  stroke: props.tone,
}))

const dotStyle = computed<CSSProperties>(() => ({
  fill: props.tone,
}))

const pathD = computed(
  () => `M ${props.from.x} ${props.from.y} L ${props.to.x} ${props.to.y}`,
)
</script>

<template>
  <svg :style="svgStyle" data-handoff-connector aria-hidden="true">
    <!-- Dashed leader line -->
    <path
      :d="pathD"
      :style="pathStyle"
      stroke-width="1.5"
      :stroke-dasharray="dashed ? '3 3' : undefined"
      fill="none"
      stroke-linecap="round"
      stroke-opacity="0.85"
    />
    <!-- Element-edge anchor dot -->
    <circle
      :cx="from.x"
      :cy="from.y"
      r="3"
      :style="dotStyle"
    />
  </svg>
</template>
