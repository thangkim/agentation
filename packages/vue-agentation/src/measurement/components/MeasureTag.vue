<script setup lang="ts">
// =============================================================================
// MeasureTag — Inline dimension label for distance lines
// =============================================================================

defineProps<{
  value: number
  x: number
  y: number
  axis: 'x' | 'y'
}>()
</script>

<template>
  <div
    class="measure-tag-inline"
    :class="axis"
    :style="{ left: `${x}px`, top: `${y}px` }"
  >
    {{ value }}px
  </div>
</template>

<style scoped>
.measure-tag-inline {
  position: fixed;
  background: rgba(255, 90, 60, 0.85);
  color: white;
  padding: 1px 6px;
  border-radius: 3px;
  font-size: 10px;
  font-family: -apple-system, BlinkMacSystemFont, monospace;
  font-weight: 600;
  white-space: nowrap;
  pointer-events: none;
  z-index: 100001;
  transform: translate(-50%, -50%);
}

.measure-tag-inline.x {
  transform: translate(-50%, -100%);
  margin-top: -4px;
}

.measure-tag-inline.y {
  transform: translate(4px, -50%);
}
</style>
