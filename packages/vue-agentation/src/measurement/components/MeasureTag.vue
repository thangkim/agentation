<script setup lang="ts">
// =============================================================================
// MeasureTag — Dimension label (ported from mesurer)
// =============================================================================

import type { CSSProperties } from 'vue'

defineProps<{
  style?: CSSProperties
  class?: string
}>()
</script>

<template>
  <div
    :class="['measure-tag', $props.class]"
    :style="style"
  >
    <slot />
  </div>
</template>

<style scoped>
.measure-tag {
  position: absolute;
  padding: 2px 4px;
  border-radius: 3px;
  font-size: 10px;
  font-variant-numeric: tabular-nums;
  line-height: 1.2;
  white-space: nowrap;
  user-select: none;
  pointer-events: none;
  background: var(--agm-tag-bg);
  color: var(--agm-tag-text);
}
</style>
