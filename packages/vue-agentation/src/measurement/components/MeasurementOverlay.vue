<script setup lang="ts">
// =============================================================================
// MeasurementOverlay — Pure rendering layer for measurement mode visuals
// =============================================================================
//
// This component ONLY renders — it does NOT handle clicks or hover.
// All interaction goes through agentation's existing useOverlayInteraction,
// which routes clicks to measurementMode.selectElement() when measurement
// mode is active. Marquee, shift+click, cmd+click all work unchanged.
//
// Wraps in .overlay class from design-mode so delete button dark/light
// theming works identically to DesignMode placements.
//

import type { Measurement, Guide, Distance } from '../types'
import MeasurementBox from './MeasurementBox.vue'
import DistanceOverlay from './DistanceOverlay.vue'
import designStyles from '../../styles/design-mode.module.scss'

const props = defineProps<{
  measurements: Measurement[]
  selectedMeasurementId: string | null
  guides: Guide[]
  distances: Distance[]
  guideSubMode: boolean
  isDarkMode: boolean
}>()

defineEmits<{
  'select-measurement': [id: string]
  'remove-measurement': [id: string]
  'remove-guide': [id: string]
}>()
</script>

<template>
  <!-- Wrapper with .overlay class for dark/light theme inheritance on delete buttons -->
  <div
    :class="[designStyles.overlay, !isDarkMode ? designStyles.light : '']"
    style="position: fixed; inset: 0; pointer-events: none; z-index: 99997;"
    data-feedback-toolbar
  >
    <!-- Measurement boxes -->
    <MeasurementBox
      v-for="m in measurements"
      :key="m.id"
      :measurement="m"
      :is-selected="m.id === selectedMeasurementId"
      @select="(id) => $emit('select-measurement', id)"
      @remove="(id) => $emit('remove-measurement', id)"
    />

    <!-- Guide lines — thin 1px, remove button on hover -->
    <template v-for="g in guides" :key="g.id">
      <div
        class="guide-line"
        :class="g.orientation"
        :style="g.orientation === 'vertical'
          ? { left: `${g.position}px` }
          : { top: `${g.position}px` }"
        data-feedback-toolbar
      >
        <button
          class="guide-remove"
          @click.stop="$emit('remove-guide', g.id)"
          @mousedown.stop
        >&times;</button>
      </div>
    </template>

    <!-- Distance overlays -->
    <DistanceOverlay :distances="distances" />
  </div>
</template>

<style scoped>
.guide-line {
  position: fixed;
  pointer-events: auto;
}

.guide-line.vertical {
  top: 0;
  bottom: 0;
  width: 1px;
  background: rgba(255, 150, 0, 0.35);
  cursor: col-resize;
  padding: 0 2px;
  margin-left: -2px;
}

.guide-line.horizontal {
  left: 0;
  right: 0;
  height: 1px;
  background: rgba(255, 150, 0, 0.35);
  cursor: row-resize;
  padding: 2px 0;
  margin-top: -2px;
}

.guide-line:hover {
  background: rgba(255, 150, 0, 0.6);
}

.guide-remove {
  position: absolute;
  background: rgba(255, 150, 0, 0.85);
  border: none;
  color: white;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  font-size: 10px;
  line-height: 1;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  opacity: 0;
  transition: opacity 0.15s;
  pointer-events: auto;
}

.guide-line:hover .guide-remove {
  opacity: 1;
}

.guide-line.vertical .guide-remove {
  top: 8px;
  left: -6px;
}

.guide-line.horizontal .guide-remove {
  left: 8px;
  top: -6px;
}
</style>
