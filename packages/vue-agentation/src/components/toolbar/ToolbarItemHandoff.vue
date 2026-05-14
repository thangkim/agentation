<script setup lang="ts">
// =============================================================================
// ToolbarItemHandoff — "Handoff notes" button + count badge.
//
// Shared between AgentationToolbar (dev) and AgentationProdToolbar (read-only).
// Click semantics differ between dev (compose vs panel toggle) and prod
// (markers on/off) so the item only emits `click`; the parent decides what
// that means in context. Tooltip text + shortcut hint flow in via the
// `#tooltip` slot for the same reason.
//
// Count badge styling is co-located here so dev + prod can't drift visually.
// =============================================================================

import { defineComponent, h } from 'vue'
import AgentationTooltip from '../AgentationTooltip.vue'

defineProps<{
  active: boolean
  disabled?: boolean
  /** Notes-on-current-page count. Renders the badge when > 0. */
  count: number
  placement: 'top' | 'bottom'
  tooltipDisabled?: boolean
  isDarkMode: boolean
}>()

const emit = defineEmits<{
  click: []
}>()

const sw15 = { 'stroke-width': '1.5', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }
const sw15NoJoin = { 'stroke-width': '1.5', 'stroke-linecap': 'round' }
const IconNote = defineComponent({
  props: { size: { type: Number, default: 20 } },
  setup(props) {
    return () =>
      h('svg', { width: props.size, height: props.size, viewBox: '0 0 24 24', fill: 'none' }, [
        h('path', {
          d: 'M14.25 4.75H6.75C5.92 4.75 5.25 5.42 5.25 6.25V17.75C5.25 18.58 5.92 19.25 6.75 19.25H17.25C18.08 19.25 18.75 18.58 18.75 17.75V9.25L14.25 4.75Z',
          stroke: 'currentColor',
          ...sw15,
        }),
        h('path', { d: 'M14.25 4.75V9.25H18.75', stroke: 'currentColor', ...sw15 }),
        h('path', { d: 'M8.5 12.5H15', stroke: 'currentColor', ...sw15NoJoin }),
        h('path', { d: 'M8.5 15.5H13', stroke: 'currentColor', ...sw15NoJoin }),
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
      data-toolbar-item="handoff"
      :data-active="active"
      :disabled="disabled"
      @click.stop="emit('click')"
    >
      <IconNote :size="20" />
      <span
        v-if="count > 0"
        class="handoff-count-badge"
      >{{ count }}</span>
    </button>
    <template #content>
      <slot name="tooltip">
        Handoff notes
        <span class="shortcut">N</span>
      </slot>
    </template>
  </AgentationTooltip>
</template>

<style scoped>
/* Scoped duplicate of AgentationToolbar's `.control-button` and badge rules.
   See ToolbarItemInspect.vue for the rationale — same `button.control-button`
   specificity bump applies here so the dev pill's parent button-reset at
   AgentationToolbar.vue:1143 can't beat us when CSS ordering across SFCs
   is bundler-dependent. Keep in sync with the dev originals at
   AgentationToolbar.vue:1279 (badge) and 1303 (control-button). */
.button-wrapper {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
}

button.control-button {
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

button.control-button:hover:not(:disabled):not([data-active="true"]) {
  background: rgba(255, 255, 255, 0.12);
  color: #fff;
}

button.control-button:active:not(:disabled) {
  transform: scale(0.92);
}

button.control-button:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}

button.control-button[data-active="true"] {
  color: var(--agentation-color-blue);
  background-color: color-mix(in srgb, var(--agentation-color-blue) 25%, transparent);
}

.handoff-count-badge {
  position: absolute;
  top: 2px;
  right: 2px;
  min-width: 14px;
  height: 14px;
  padding: 0 4px;
  border-radius: 7px;
  background: var(--agentation-color-accent, #3c82f7);
  color: #fff;
  font-size: 9px;
  font-weight: 600;
  line-height: 14px;
  text-align: center;
  pointer-events: none;
  box-shadow: 0 0 0 1.5px #1a1a1a;
}

[data-agentation-theme="light"] .handoff-count-badge {
  box-shadow: 0 0 0 1.5px #fff;
}

[data-agentation-theme="light"] button.control-button {
  color: rgba(0, 0, 0, 0.5);
}

[data-agentation-theme="light"] button.control-button:hover:not(:disabled):not([data-active="true"]) {
  background: rgba(0, 0, 0, 0.06);
  color: rgba(0, 0, 0, 0.85);
}

[data-agentation-theme="light"] button.control-button[data-active="true"] {
  color: var(--agentation-color-blue);
  background-color: color-mix(in srgb, var(--agentation-color-blue) 15%, transparent);
}

/* Match AgentationToolbar.vue:1439 — plain 50% opacity character, no chip.
   Used only for the item's fallback tooltip content; when the parent fills
   the #tooltip slot the parent's scoped style applies instead. */
.shortcut {
  margin-left: 4px;
  opacity: 0.5;
}
</style>
