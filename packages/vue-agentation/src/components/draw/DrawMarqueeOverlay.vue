<script setup lang="ts">
// =============================================================================
// DrawMarqueeOverlay — the marquee rectangle
// =============================================================================
//
// Marching-ants rectangle for session.marquee, in stage px (scene × zoom +
// pan) so the dashes keep their size at any zoom. With the M tool it also
// shows resize handles. Visual only: the stage routes every pointer event to
// the marquee tool.
//

import { computed } from 'vue'
import { handleLocal, visibleHandles } from '../../composables/draw/geometry'
import { useDrawContext } from '../../composables/draw/use-draw-session'

const session = useDrawContext()
const { view, marquee, tool } = session

const HANDLE_SIZE = 8

const box = computed(() => {
  const m = marquee.value
  if (!m) return null
  const zoom = view.zoom.value
  return {
    left: m.x * zoom + view.panX.value,
    top: m.y * zoom + view.panY.value,
    width: Math.max(1, m.width * zoom),
    height: Math.max(1, m.height * zoom),
  }
})

/** Handle squares in the overlay's own px, only while M is the active tool. */
const handles = computed(() => {
  const m = marquee.value
  const b = box.value
  if (!m || !b || tool.value !== 'marquee') return []
  return visibleHandles(m, view.zoom.value, false).map(h => {
    const at = handleLocal({ x: 0, y: 0, width: b.width, height: b.height }, h)
    return { id: h, x: at.x - HANDLE_SIZE / 2, y: at.y - HANDLE_SIZE / 2 }
  })
})
</script>

<template>
  <svg
    v-if="box"
    class="draw-marquee-overlay"
    :style="{ left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px` }"
    :viewBox="`0 0 ${box.width} ${box.height}`"
    aria-hidden="true"
  >
    <rect class="draw-marquee-base" x="0.5" y="0.5" :width="Math.max(0, box.width - 1)" :height="Math.max(0, box.height - 1)" />
    <rect class="draw-marquee-ants" x="0.5" y="0.5" :width="Math.max(0, box.width - 1)" :height="Math.max(0, box.height - 1)" />
    <rect
      v-for="h in handles"
      :key="h.id"
      class="draw-marquee-handle"
      :x="h.x"
      :y="h.y"
      :width="HANDLE_SIZE"
      :height="HANDLE_SIZE"
    />
  </svg>
</template>

<style scoped>
.draw-marquee-overlay {
  position: absolute;
  overflow: visible;
  pointer-events: none;
}
.draw-marquee-base,
.draw-marquee-ants {
  fill: none;
  stroke-width: 1;
  shape-rendering: crispEdges;
}
.draw-marquee-base {
  stroke: #ffffff;
}
.draw-marquee-ants {
  stroke: #000000;
  stroke-dasharray: 4 4;
  animation: draw-marquee-march 0.4s linear infinite;
}
.draw-marquee-handle {
  fill: #ffffff;
  stroke: #000000;
  stroke-width: 1;
  shape-rendering: crispEdges;
}
@keyframes draw-marquee-march {
  to {
    stroke-dashoffset: -8;
  }
}
@media (prefers-reduced-motion: reduce) {
  .draw-marquee-ants {
    animation: none;
  }
}
</style>
