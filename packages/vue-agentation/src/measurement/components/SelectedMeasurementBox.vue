<script setup lang="ts">
// =============================================================================
// SelectedMeasurementBox — Selected element box (ported from mesurer)
// =============================================================================

import { ref, watch, onMounted, computed, type CSSProperties } from 'vue'
import type { EdgeVisibility } from '../utils/edge-visibility'
import type { InspectMeasurement, Rect } from '../types'
import { formatValue } from '../utils/helpers'
import { MEASURE_LABEL_OFFSET, MEASURE_TRANSITION_MS } from '../utils/constants'
import MeasureTag from './MeasureTag.vue'

const props = defineProps<{
  measurement: InspectMeasurement
  edgeVisibility?: EdgeVisibility
  /** When true, uses unified green selection style (matching default mode) */
  multiSelect?: boolean
}>()

const rect = ref<Rect>(props.measurement.originRect ?? props.measurement.rect)

watch(
  () => props.measurement,
  (newMeasurement) => {
    if (!newMeasurement.originRect) {
      rect.value = newMeasurement.rect
      return
    }
    requestAnimationFrame(() => {
      rect.value = newMeasurement.rect
    })
  },
  { immediate: false }
)

onMounted(() => {
  if (props.measurement.originRect) {
    requestAnimationFrame(() => {
      rect.value = props.measurement.rect
    })
  }
})

const edges = computed<EdgeVisibility>(() =>
  props.edgeVisibility ?? { top: true, right: true, bottom: true, left: true }
)

const displayRect = computed(() =>
  props.measurement.originRect ? rect.value : props.measurement.rect
)

const boxStyle = computed<CSSProperties>(() => ({
  left: `${displayRect.value.left}px`,
  top: `${displayRect.value.top}px`,
  width: `${displayRect.value.width}px`,
  height: `${displayRect.value.height}px`,
  transition: props.measurement.originRect
    ? `left ${MEASURE_TRANSITION_MS}ms ease, top ${MEASURE_TRANSITION_MS}ms ease, width ${MEASURE_TRANSITION_MS}ms ease, height ${MEASURE_TRANSITION_MS}ms ease`
    : undefined,
}))

const tagStyle = computed<CSSProperties>(() => ({
  left: `${displayRect.value.left + displayRect.value.width / 2}px`,
  top: `${displayRect.value.top + displayRect.value.height + MEASURE_LABEL_OFFSET}px`,
  transform: 'translateX(-50%)',
  transition: props.measurement.originRect
    ? `left ${MEASURE_TRANSITION_MS}ms ease, top ${MEASURE_TRANSITION_MS}ms ease`
    : undefined,
}))
</script>

<template>
  <div style="pointer-events: none;">
    <div :class="['measure-box', multiSelect && 'selected']" :style="boxStyle">
      <div v-if="edges.top" class="edge-line top" />
      <div v-if="edges.right" class="edge-line right" />
      <div v-if="edges.bottom" class="edge-line bottom" />
      <div v-if="edges.left" class="edge-line left" />
    </div>
    <MeasureTag :style="tagStyle">
      {{ formatValue(displayRect.width) }} × {{ formatValue(displayRect.height) }}
    </MeasureTag>
  </div>
</template>

<style scoped>
.measure-box {
  position: absolute;
  pointer-events: none;
  background: var(--agm-fill);

  /* Marquee-selected boxes use unified green styling (matching default mode) */
  &.selected {
    border: 2px dashed var(--agm-select-stroke);
    border-radius: 4px;
    background: color-mix(in srgb, var(--agentation-color-green) 5%, transparent);

    .edge-line {
      display: none;
    }
  }
}

.edge-line {
  position: absolute;
  background: var(--agm-stroke);

  &.top {
    top: 0;
    left: 0;
    right: 0;
    height: 1px;
  }

  &.right {
    top: 0;
    right: 0;
    bottom: 0;
    width: 1px;
  }

  &.bottom {
    bottom: 0;
    left: 0;
    right: 0;
    height: 1px;
  }

  &.left {
    top: 0;
    left: 0;
    bottom: 0;
    width: 1px;
  }
}
</style>
