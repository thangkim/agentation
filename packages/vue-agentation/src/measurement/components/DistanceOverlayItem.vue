<script setup lang="ts">
// =============================================================================
// DistanceOverlayItem — Distance lines between elements (ported from mesurer)
// =============================================================================

import { computed, type CSSProperties } from 'vue'
import type { DistanceOverlay } from '../types'
import { formatValue } from '../utils/helpers'
import { MEASURE_LABEL_OFFSET } from '../utils/constants'
import MeasureTag from './MeasureTag.vue'

const props = defineProps<{
  distance: DistanceOverlay
  onRemove?: (id: string) => void
}>()

const emit = defineEmits<{
  remove: [id: string]
}>()

const handleClick = (event: MouseEvent) => {
  if (props.onRemove) {
    event.stopPropagation()
    props.onRemove(props.distance.id)
  }
}

const rectAStyle = computed<CSSProperties>(() => ({
  left: `${props.distance.rectA.left}px`,
  top: `${props.distance.rectA.top}px`,
  width: `${props.distance.rectA.width}px`,
  height: `${props.distance.rectA.height}px`,
}))

const rectBStyle = computed<CSSProperties>(() => ({
  left: `${props.distance.rectB.left}px`,
  top: `${props.distance.rectB.top}px`,
  width: `${props.distance.rectB.width}px`,
  height: `${props.distance.rectB.height}px`,
}))

const horizontalLineStyle = computed<CSSProperties | null>(() => {
  if (!props.distance.horizontal || props.distance.horizontal.value <= 0) return null
  return {
    left: `${Math.min(props.distance.horizontal.x1, props.distance.horizontal.x2)}px`,
    width: `${Math.abs(props.distance.horizontal.x2 - props.distance.horizontal.x1)}px`,
    top: `${props.distance.horizontal.y}px`,
  }
})

const horizontalTagStyle = computed<CSSProperties | null>(() => {
  if (!props.distance.horizontal || props.distance.horizontal.value <= 0) return null
  return {
    left: `${(props.distance.horizontal.x1 + props.distance.horizontal.x2) / 2}px`,
    top: `${props.distance.horizontal.y + MEASURE_LABEL_OFFSET}px`,
    transform: 'translateX(-50%)',
  }
})

const verticalLineStyle = computed<CSSProperties | null>(() => {
  if (!props.distance.vertical || props.distance.vertical.value <= 0) return null
  return {
    top: `${Math.min(props.distance.vertical.y1, props.distance.vertical.y2)}px`,
    height: `${Math.abs(props.distance.vertical.y2 - props.distance.vertical.y1)}px`,
    left: `${props.distance.vertical.x}px`,
  }
})

const verticalTagStyle = computed<CSSProperties | null>(() => {
  if (!props.distance.vertical || props.distance.vertical.value <= 0) return null
  return {
    left: `${props.distance.vertical.x + MEASURE_LABEL_OFFSET}px`,
    top: `${(props.distance.vertical.y1 + props.distance.vertical.y2) / 2}px`,
    transform: 'translateY(-50%)',
  }
})
</script>

<template>
  <div
    :class="onRemove ? 'held-distance' : ''"
    :style="{ pointerEvents: onRemove ? 'auto' : 'none' }"
    @click="handleClick"
  >
    <!-- Rect A outline -->
    <div class="distance-rect-outline" :style="rectAStyle" />

    <!-- Rect B outline -->
    <div class="distance-rect-outline" :style="rectBStyle" />

    <!-- Connectors (dashed lines) -->
    <template v-for="(connector, index) in distance.connectors" :key="`connector-${index}`">
      <div
        v-if="Math.abs(connector.x1 - connector.x2) < 1"
        class="distance-connector vertical"
        :style="{
          left: `${connector.x1}px`,
          top: `${Math.min(connector.y1, connector.y2)}px`,
          height: `${Math.abs(connector.y2 - connector.y1)}px`,
        }"
      />
      <div
        v-else
        class="distance-connector horizontal"
        :style="{
          left: `${Math.min(connector.x1, connector.x2)}px`,
          top: `${connector.y1}px`,
          width: `${Math.abs(connector.x2 - connector.x1)}px`,
        }"
      />
    </template>

    <!-- Horizontal distance line -->
    <template v-if="horizontalLineStyle">
      <div class="distance-line horizontal" :style="horizontalLineStyle" />
      <MeasureTag :style="horizontalTagStyle!">
        {{ formatValue(distance.horizontal!.value) }}
      </MeasureTag>
    </template>

    <!-- Vertical distance line -->
    <template v-if="verticalLineStyle">
      <div class="distance-line vertical" :style="verticalLineStyle" />
      <MeasureTag :style="verticalTagStyle!">
        {{ formatValue(distance.vertical!.value) }}
      </MeasureTag>
    </template>
  </div>
</template>

<style scoped>
/* Held distance (clickable to remove) */
.held-distance {
  pointer-events: auto;
  cursor: pointer;

  &:hover .distance-rect-outline {
    border-color: var(--agm-distance);
  }
}

.distance-rect-outline {
  position: absolute;
  border: 1px solid var(--agm-distance-border);
  border-radius: 2px;
  pointer-events: none;
}

.distance-connector {
  position: absolute;
  pointer-events: none;

  &.horizontal {
    height: 0;
    border-top: 1px dashed var(--agm-distance-dash);
  }

  &.vertical {
    width: 0;
    border-left: 1px dashed var(--agm-distance-dash);
  }
}

.distance-line {
  position: absolute;
  background: var(--agm-distance);
  pointer-events: none;

  &.horizontal {
    height: 1px;
  }

  &.vertical {
    width: 1px;
  }
}
</style>
