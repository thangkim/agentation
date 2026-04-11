<script setup lang="ts">
// =============================================================================
// MeasureTag — Dimension label (ported from mesurer)
// =============================================================================

import type { CSSProperties } from 'vue'
import styles from '../../styles/measurement-mode.module.scss'

defineProps<{
  style?: CSSProperties
  class?: string
}>()
</script>

<template>
  <div
    :class="[styles.measureTag, $props.class]"
    :style="style"
  >
    <slot />
  </div>
</template>
