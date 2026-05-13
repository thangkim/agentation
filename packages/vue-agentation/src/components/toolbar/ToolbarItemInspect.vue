<script setup lang="ts">
// =============================================================================
// ToolbarItemInspect — "Inspect element (DevMode)" button.
//
// Pulled out of AgentationToolbar.vue so the dev pill and the prod read-only
// toolbar share the same button. Visual chrome (icon, active outline) lives
// here once; tooltip text + shortcut hint are slotted in by the parent so
// dev and prod can phrase them differently.
//
// Click suppression of own-tooltip (the "just-clicked → don't re-hover" UX
// trick) stays with the parent — different toolbars handle it differently.
// =============================================================================

import { defineComponent, h } from 'vue'
import AgentationTooltip from '../AgentationTooltip.vue'

defineProps<{
  active: boolean
  disabled?: boolean
  /** Tooltip flip — top vs bottom of toolbar. */
  placement: 'top' | 'bottom'
  /** Suppress the tooltip while it's being hidden after a click. */
  tooltipDisabled?: boolean
  isDarkMode: boolean
}>()

const emit = defineEmits<{
  click: []
}>()

// Crosshair icon — same paths as the dev toolbar's inline IconCrosshair so the
// visual is identical pre/post-extraction.
const sw15NoJoin = { 'stroke-width': '1.5', 'stroke-linecap': 'round' }
const IconCrosshair = defineComponent({
  props: { size: { type: Number, default: 20 } },
  setup(props) {
    return () =>
      h('svg', { width: props.size, height: props.size, viewBox: '0 0 24 24', fill: 'none' }, [
        h('circle', { cx: 12, cy: 12, r: 7.25, stroke: 'currentColor', 'stroke-width': '1.5', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }),
        h('circle', { cx: 12, cy: 12, r: 1.5, fill: 'currentColor' }),
        h('path', { d: 'M12 4.75V3', stroke: 'currentColor', ...sw15NoJoin }),
        h('path', { d: 'M12 21L12 19.25', stroke: 'currentColor', ...sw15NoJoin }),
        h('path', { d: 'M19.25 12H21', stroke: 'currentColor', ...sw15NoJoin }),
        h('path', { d: 'M3 12H4.75', stroke: 'currentColor', ...sw15NoJoin }),
      ])
  },
})
</script>

<template>
  <AgentationTooltip
    class="button-wrapper"
    :placement="placement"
    :delay="200"
    :disabled="tooltipDisabled"
    :is-dark-mode="isDarkMode"
    content=""
  >
    <button
      class="control-button"
      data-toolbar-item="devmode"
      :data-active="active"
      :disabled="disabled"
      @click.stop="emit('click')"
    >
      <IconCrosshair :size="20" />
    </button>
    <template #content>
      <slot name="tooltip">
        Inspect element (DevMode)
        <span class="shortcut">D</span>
      </slot>
    </template>
  </AgentationTooltip>
</template>

<style scoped>
/* Mirror AgentationToolbar.vue's `.control-button` rules verbatim — scoped
   styles don't bleed into child components, so each extracted toolbar item
   carries its own copy. The cost is ~50 lines per item; the win is that
   ToolbarItemInspect is a drop-in replacement visually identical to the
   inline button it replaced. If a third item gets extracted, refactor into
   a shared base style file. */
.button-wrapper {
  display: inline-flex;
}

.control-button {
  position: relative;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  border-radius: 50%;
  border: none;
  background: transparent;
  color: rgba(255, 255, 255, 0.85);
  transition:
    background-color 0.15s ease,
    color 0.15s ease,
    transform 0.1s ease,
    opacity 0.2s ease;
}

.control-button:hover:not(:disabled):not([data-active="true"]) {
  background: rgba(255, 255, 255, 0.12);
  color: #fff;
}

.control-button:active:not(:disabled) {
  transform: scale(0.92);
}

.control-button:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}

.control-button[data-active="true"] {
  color: var(--agentation-color-blue);
  background-color: color-mix(in srgb, var(--agentation-color-blue) 25%, transparent);
}

/* Match AgentationToolbar.vue:1439 — every other button's shortcut hint
   is a plain 50% opacity character, no chip. Keep these in sync. */
.shortcut {
  margin-left: 4px;
  opacity: 0.5;
}
</style>
