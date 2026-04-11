<script setup lang="ts">
// =============================================================================
// MeasurementBox — Selection rectangle with dimension display
// =============================================================================

import { computed } from 'vue'
import type { Measurement } from '../types'

const props = defineProps<{
  measurement: Measurement
  isSelected: boolean
  isHovered?: boolean
}>()

defineEmits<{
  select: [id: string]
  remove: [id: string]
}>()

const style = computed(() => ({
  left: `${props.measurement.rect.left}px`,
  top: `${props.measurement.rect.top}px`,
  width: `${props.measurement.rect.width}px`,
  height: `${props.measurement.rect.height}px`,
}))

const dimensions = computed(() =>
  `${Math.round(props.measurement.rect.width)} × ${Math.round(props.measurement.rect.height)}`,
)
</script>

<template>
  <div
    class="measurement-box"
    :class="{ selected: isSelected, hovered: isHovered }"
    :style="style"
    @click.stop="$emit('select', measurement.id)"
  >
    <!-- Dimension tag -->
    <div class="measure-tag" :class="{ 'tag-above': measurement.rect.top > 24 }">
      <span class="tag-text">{{ dimensions }}</span>
      <button
        v-if="isSelected"
        class="tag-remove"
        @click.stop="$emit('remove', measurement.id)"
      >&times;</button>
    </div>

    <!-- Element type label -->
    <div v-if="isSelected" class="element-label">
      {{ measurement.elementType }}
      <span v-if="measurement.componentPath" class="component-path">
        {{ measurement.componentPath }}
      </span>
    </div>
  </div>
</template>

<style scoped>
.measurement-box {
  position: fixed;
  border: 1.5px solid rgba(0, 136, 255, 0.6);
  background: rgba(0, 136, 255, 0.06);
  pointer-events: auto;
  cursor: pointer;
  transition: border-color 0.15s, background 0.15s;
  z-index: 100000;
}

.measurement-box.selected {
  border-color: rgba(0, 136, 255, 0.9);
  background: rgba(0, 136, 255, 0.1);
  border-width: 2px;
}

.measurement-box.hovered {
  border-color: rgba(0, 136, 255, 0.4);
  background: rgba(0, 136, 255, 0.04);
}

.measure-tag {
  position: absolute;
  bottom: calc(100% + 4px);
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  align-items: center;
  gap: 4px;
  background: rgba(0, 136, 255, 0.9);
  color: white;
  padding: 2px 8px;
  border-radius: 4px;
  font-size: 11px;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, monospace;
  font-weight: 600;
  white-space: nowrap;
  pointer-events: auto;
  z-index: 1;
}

.measure-tag.tag-above {
  bottom: calc(100% + 4px);
  top: auto;
}

.tag-text {
  letter-spacing: 0.3px;
}

.tag-remove {
  background: none;
  border: none;
  color: rgba(255, 255, 255, 0.7);
  font-size: 14px;
  cursor: pointer;
  padding: 0 2px;
  line-height: 1;
  margin-left: 2px;
}

.tag-remove:hover {
  color: white;
}

.element-label {
  position: absolute;
  top: calc(100% + 4px);
  left: 50%;
  transform: translateX(-50%);
  background: rgba(28, 28, 30, 0.9);
  color: rgba(255, 255, 255, 0.8);
  padding: 2px 8px;
  border-radius: 4px;
  font-size: 10px;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, monospace;
  white-space: nowrap;
  z-index: 1;
}

.component-path {
  color: rgba(255, 255, 255, 0.45);
  margin-left: 4px;
}
</style>
