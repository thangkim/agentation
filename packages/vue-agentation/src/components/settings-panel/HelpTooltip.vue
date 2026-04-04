<script setup lang="ts">
// =============================================================================
// HelpTooltip — question-mark icon with hover tooltip popup
// =============================================================================
// Ported from React help-tooltip/index.tsx + tooltip/index.tsx.
// Uses native title for accessibility; CSS handles hover styling.

import { ref, onUnmounted } from 'vue'
import styles from '../../styles/help-tooltip.module.scss'
import { originalSetTimeout } from '../../utils/freeze-animations'

const props = defineProps<{
  content: string
}>()

const visible = ref(false)
const shouldRender = ref(false)
const position = ref({ top: 0, right: 0 })
const triggerRef = ref<HTMLSpanElement | null>(null)
let enterTimer: ReturnType<typeof originalSetTimeout> | null = null
let exitTimer: ReturnType<typeof originalSetTimeout> | null = null

function updatePosition() {
  if (!triggerRef.value) return
  const rect = triggerRef.value.getBoundingClientRect()
  position.value = {
    top: rect.top + rect.height / 2,
    right: window.innerWidth - rect.left + 8,
  }
}

function handleMouseEnter() {
  shouldRender.value = true
  if (exitTimer) { clearTimeout(exitTimer); exitTimer = null }
  updatePosition()
  enterTimer = originalSetTimeout(() => { visible.value = true }, 500)
}

function handleMouseLeave() {
  if (enterTimer) { clearTimeout(enterTimer); enterTimer = null }
  visible.value = false
  exitTimer = originalSetTimeout(() => { shouldRender.value = false }, 150)
}

onUnmounted(() => {
  if (enterTimer) clearTimeout(enterTimer)
  if (exitTimer) clearTimeout(exitTimer)
})
</script>

<template>
  <span
    ref="triggerRef"
    :class="styles.tooltip"
    @mouseenter="handleMouseEnter"
    @mouseleave="handleMouseLeave"
  >
    <!-- IconHelp — exact copy from React icons.tsx (20x20 viewBox) -->
    <svg
      :class="styles.tooltipIcon"
      width="20"
      height="20"
      viewBox="0 0 20 20"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      <circle cx="10" cy="10" r="5.375" stroke="currentColor" stroke-width="1.25" />
      <path
        d="M8.5 8.5C8.73 7.85 9.31 7.49 10 7.5C10.86 7.51 11.5 8.13 11.5 9C11.5 10.08 10 10.5 10 10.5V10.75"
        stroke="currentColor"
        stroke-width="1.25"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
      <circle cx="10" cy="12.625" r="0.625" fill="currentColor" />
    </svg>
  </span>

  <!-- Tooltip popup (teleported to body, like React createPortal) -->
  <Teleport to="body">
    <div
      v-if="shouldRender"
      data-feedback-toolbar
      :style="{
        position: 'fixed',
        top: `${position.top}px`,
        right: `${position.right}px`,
        transform: 'translateY(-50%)',
        padding: '6px 10px',
        background: '#383838',
        color: 'rgba(255, 255, 255, 0.7)',
        fontSize: '11px',
        fontWeight: 400,
        lineHeight: '14px',
        borderRadius: '10px',
        width: '180px',
        textAlign: 'left',
        zIndex: 100020,
        pointerEvents: 'none',
        boxShadow: '0px 1px 8px rgba(0, 0, 0, 0.28)',
        opacity: visible ? 1 : 0,
        transition: 'opacity 0.15s ease',
      }"
    >{{ content }}</div>
  </Teleport>
</template>
