<script setup lang="ts">
// =============================================================================
// MeasurementBox — Reuses DesignMode placement styling for consistency
// =============================================================================

import { computed } from 'vue'
import type { Measurement } from '../types'
import styles from '../../styles/design-mode.module.scss'

const props = defineProps<{
  measurement: Measurement
  isSelected: boolean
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
  position: 'fixed' as const,
}))

const label = computed(() => {
  const dims = `${Math.round(props.measurement.rect.width)}×${Math.round(props.measurement.rect.height)}`
  return `${props.measurement.elementType} · ${dims}`
})
</script>

<template>
  <div
    :class="[styles.placement, isSelected ? styles.selected : '']"
    :style="style"
    data-feedback-toolbar
    @mousedown.stop="$emit('select', measurement.id)"
  >
    <!-- Label — same as placement label -->
    <span :class="styles.placementLabel">{{ label }}</span>

    <!-- Component path annotation -->
    <span
      v-if="isSelected && measurement.componentPath"
      :class="[styles.placementAnnotation, styles.annotationVisible]"
    >{{ measurement.componentPath }}</span>

    <!-- Delete button — same as placement delete -->
    <div
      :class="styles.deleteButton"
      @mousedown.stop
      @click.stop="$emit('remove', measurement.id)"
    >✕</div>
  </div>
</template>
