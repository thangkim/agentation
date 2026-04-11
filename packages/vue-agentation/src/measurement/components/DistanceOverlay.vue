<script setup lang="ts">
// =============================================================================
// DistanceOverlay — Renders distance lines between measurements and guides
// =============================================================================

import type { Distance } from '../types'
import MeasureTag from './MeasureTag.vue'

defineProps<{
  distances: Distance[]
}>()
</script>

<template>
  <svg
    v-if="distances.length > 0"
    class="distance-svg"
    data-feedback-toolbar
  >
    <template v-for="d in distances" :key="d.id">
      <!-- Main distance line -->
      <line
        :x1="d.line.x1"
        :y1="d.line.y1"
        :x2="d.line.x2"
        :y2="d.line.y2"
        stroke="rgba(255, 90, 60, 0.7)"
        stroke-width="1"
        stroke-dasharray="3,3"
      />
      <!-- End caps -->
      <template v-if="d.axis === 'x'">
        <line :x1="d.line.x1" :y1="d.line.y1 - 4" :x2="d.line.x1" :y2="d.line.y1 + 4" stroke="rgba(255, 90, 60, 0.7)" stroke-width="1" />
        <line :x1="d.line.x2" :y1="d.line.y2 - 4" :x2="d.line.x2" :y2="d.line.y2 + 4" stroke="rgba(255, 90, 60, 0.7)" stroke-width="1" />
      </template>
      <template v-else>
        <line :x1="d.line.x1 - 4" :y1="d.line.y1" :x2="d.line.x1 + 4" :y2="d.line.y1" stroke="rgba(255, 90, 60, 0.7)" stroke-width="1" />
        <line :x1="d.line.x2 - 4" :y1="d.line.y2" :x2="d.line.x2 + 4" :y2="d.line.y2" stroke="rgba(255, 90, 60, 0.7)" stroke-width="1" />
      </template>
    </template>
  </svg>

  <!-- Distance value tags (rendered outside SVG for crisp text) -->
  <MeasureTag
    v-for="d in distances"
    :key="`tag-${d.id}`"
    :value="d.distance"
    :x="(d.line.x1 + d.line.x2) / 2"
    :y="(d.line.y1 + d.line.y2) / 2"
    :axis="d.axis"
  />
</template>

<style scoped>
.distance-svg {
  position: fixed;
  inset: 0;
  width: 100vw;
  height: 100vh;
  pointer-events: none;
  z-index: 99999;
  overflow: visible;
}
</style>
