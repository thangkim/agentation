<script setup lang="ts">
// =============================================================================
// HelpTooltip — question-mark icon with native title tooltip
// =============================================================================

import styles from '../../styles/help-tooltip.module.scss'

defineProps<{
  content: string
}>()
</script>

<template>
  <span :class="styles.tooltip" :title="content" role="img" aria-label="Help">
    <svg
      :class="styles.tooltipIcon"
      width="12"
      height="12"
      viewBox="0 0 12 12"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      <circle cx="6" cy="6" r="5.5" stroke="currentColor" />
      <path
        d="M5.25 4.5C5.25 4.08579 5.58579 3.75 6 3.75C6.41421 3.75 6.75 4.08579 6.75 4.5C6.75 4.91421 6.41421 5.25 6 5.25"
        stroke="currentColor"
        stroke-linecap="round"
      />
      <path d="M6 6.75V8.25" stroke="currentColor" stroke-linecap="round" />
    </svg>
  </span>
</template>
