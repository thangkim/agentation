<script setup lang="ts">
import { defineComponent, h } from 'vue'
import AgentationTooltip from '../AgentationTooltip.vue'

defineProps<{
  disabled?: boolean
  placement: 'top' | 'bottom'
  isDarkMode: boolean
}>()

const emit = defineEmits<{
  click: []
}>()

const sw15 = { 'stroke-width': '1.5', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }
const IconDocs = defineComponent({
  props: { size: { type: Number, default: 20 } },
  setup(props) {
    return () =>
      h('svg', { width: props.size, height: props.size, viewBox: '0 0 24 24', fill: 'none' }, [
        h('path', { d: 'M7 4.75H15.5L19 8.25V19.25H7V4.75Z', stroke: 'currentColor', ...sw15 }),
        h('path', { d: 'M15.5 4.75V8.25H19', stroke: 'currentColor', ...sw15 }),
        h('path', { d: 'M9.75 12H16.25', stroke: 'currentColor', ...sw15 }),
        h('path', { d: 'M9.75 15H14.5', stroke: 'currentColor', ...sw15 }),
      ])
  },
})
</script>

<template>
  <AgentationTooltip
    class="button-wrapper"
    :placement="placement"
    :delay="200"
    :is-dark-mode="isDarkMode"
    content=""
  >
    <button
      class="control-button"
      data-toolbar-item="handoff-docs"
      :disabled="disabled"
      @click.stop="emit('click')"
    >
      <IconDocs :size="20" />
    </button>
    <template #content>
      <slot name="tooltip">Open handoff docs</slot>
    </template>
  </AgentationTooltip>
</template>

<style scoped>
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

button.control-button:hover:not(:disabled) {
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

[data-agentation-theme="light"] button.control-button {
  color: rgba(0, 0, 0, 0.5);
}

[data-agentation-theme="light"] button.control-button:hover:not(:disabled) {
  background: rgba(0, 0, 0, 0.06);
  color: rgba(0, 0, 0, 0.85);
}
</style>
