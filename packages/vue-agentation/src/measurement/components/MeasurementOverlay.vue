<script setup lang="ts">
// =============================================================================
// MeasurementOverlay — Container for all measurement mode visuals
// =============================================================================
//
// Renders measurement boxes, guide lines, distance overlays, and hover preview.
// Handles click-to-measure and guide creation via double-click on edges.
//

import { ref, computed } from 'vue'
import type { Measurement, Guide, Distance } from '../types'
import MeasurementBox from './MeasurementBox.vue'
import DistanceOverlay from './DistanceOverlay.vue'
import { closestCrossingShadow } from '../../utils/element-identification'

const props = defineProps<{
  measurements: Measurement[]
  selectedMeasurementId: string | null
  guides: Guide[]
  distances: Distance[]
  hoveredRect: DOMRect | null
}>()

const emit = defineEmits<{
  'select-element': [element: HTMLElement]
  'select-measurement': [id: string]
  'remove-measurement': [id: string]
  'add-guide': [orientation: 'vertical' | 'horizontal', position: number]
  'remove-guide': [id: string]
}>()

const localHoverRect = ref<DOMRect | null>(null)

function handleOverlayClick(e: MouseEvent) {
  const target = e.target as HTMLElement
  // Don't capture clicks on agentation UI elements
  if (closestCrossingShadow(target, '[data-feedback-toolbar]')) return
  if (closestCrossingShadow(target, '[data-agentation-toolbar]')) return

  // Find the actual element under the overlay
  const overlayEl = (e.currentTarget as HTMLElement)
  overlayEl.style.pointerEvents = 'none'
  const element = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null
  overlayEl.style.pointerEvents = ''

  if (element && !closestCrossingShadow(element, '[data-feedback-toolbar]')) {
    emit('select-element', element)
  }
}

function handleOverlayMouseMove(e: MouseEvent) {
  const overlayEl = (e.currentTarget as HTMLElement)
  overlayEl.style.pointerEvents = 'none'
  const element = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null
  overlayEl.style.pointerEvents = ''

  if (element && !closestCrossingShadow(element, '[data-feedback-toolbar]')) {
    localHoverRect.value = element.getBoundingClientRect()
  } else {
    localHoverRect.value = null
  }
}

function handleOverlayMouseLeave() {
  localHoverRect.value = null
}

function handleDoubleClick(e: MouseEvent) {
  // Double-click near edges to create guides
  const threshold = 40
  const vw = window.innerWidth
  const vh = window.innerHeight

  if (e.clientX < threshold || e.clientX > vw - threshold) {
    // Near left/right edge — create horizontal guide
    emit('add-guide', 'horizontal', e.clientY)
  } else if (e.clientY < threshold || e.clientY > vh - threshold) {
    // Near top/bottom edge — create vertical guide
    emit('add-guide', 'vertical', e.clientX)
  } else {
    // Default: create guide at click position based on nearest axis
    const distToHEdge = Math.min(e.clientX, vw - e.clientX)
    const distToVEdge = Math.min(e.clientY, vh - e.clientY)
    if (distToHEdge < distToVEdge) {
      emit('add-guide', 'vertical', e.clientX)
    } else {
      emit('add-guide', 'horizontal', e.clientY)
    }
  }
}

const effectiveHoverRect = computed(() => props.hoveredRect ?? localHoverRect.value)

const hoverStyle = computed(() => {
  const rect = effectiveHoverRect.value
  if (!rect) return null
  return {
    left: `${rect.left}px`,
    top: `${rect.top}px`,
    width: `${rect.width}px`,
    height: `${rect.height}px`,
  }
})
</script>

<template>
  <div
    class="measurement-overlay"
    data-feedback-toolbar
    @click="handleOverlayClick"
    @dblclick="handleDoubleClick"
    @mousemove="handleOverlayMouseMove"
    @mouseleave="handleOverlayMouseLeave"
  >
    <!-- Hover preview -->
    <div
      v-if="hoverStyle"
      class="hover-preview"
      :style="hoverStyle"
    />

    <!-- Measurement boxes -->
    <MeasurementBox
      v-for="m in measurements"
      :key="m.id"
      :measurement="m"
      :is-selected="m.id === selectedMeasurementId"
      @select="(id) => emit('select-measurement', id)"
      @remove="(id) => emit('remove-measurement', id)"
    />

    <!-- Guide lines -->
    <div
      v-for="g in guides"
      :key="g.id"
      class="guide-line"
      :class="g.orientation"
      :style="g.orientation === 'vertical'
        ? { left: `${g.position}px` }
        : { top: `${g.position}px` }"
      @click.stop
    >
      <button
        class="guide-remove"
        @click.stop="emit('remove-guide', g.id)"
      >&times;</button>
    </div>

    <!-- Distance overlays -->
    <DistanceOverlay :distances="distances" />
  </div>
</template>

<style scoped>
.measurement-overlay {
  position: fixed;
  inset: 0;
  z-index: 99998;
  cursor: crosshair;
}

.hover-preview {
  position: fixed;
  border: 1px dashed rgba(0, 136, 255, 0.35);
  background: rgba(0, 136, 255, 0.03);
  pointer-events: none;
  transition: all 0.08s ease;
}

.guide-line {
  position: fixed;
  z-index: 99999;
  pointer-events: auto;
}

.guide-line.vertical {
  top: 0;
  bottom: 0;
  width: 1px;
  background: rgba(255, 180, 0, 0.5);
  cursor: col-resize;
  padding: 0 3px;
  margin-left: -3px;
}

.guide-line.horizontal {
  left: 0;
  right: 0;
  height: 1px;
  background: rgba(255, 180, 0, 0.5);
  cursor: row-resize;
  padding: 3px 0;
  margin-top: -3px;
}

.guide-remove {
  position: absolute;
  background: rgba(255, 180, 0, 0.8);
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
