<script setup lang="ts">
// =============================================================================
// CheckboxField — standalone checkbox OR labeled row (when label prop is set)
// Consolidates both the public CheckboxField and settings-panel/CheckboxField.
// =============================================================================

import { useId } from 'vue'
import HelpTooltip from './HelpTooltip.vue'

defineOptions({ inheritAttrs: false })

const props = withDefaults(defineProps<{
  /** When set, renders the full labeled row (label + optional tooltip). Without
   *  this prop the component renders only the bare checkbox widget. */
  label?: string
  /** Controlled checked state (labeled mode) */
  checked?: boolean
  /** Tooltip text shown next to the label (labeled mode only) */
  tooltip?: string
  /** Extra class forwarded to root element (bare-widget mode) */
  className?: string
}>(), { className: '' })

const emit = defineEmits<{
  change: [checked: boolean]
}>()

const id = useId()
</script>

<template>
  <!-- Labeled row mode -->
  <div v-if="label" class="checkbox-field-row" v-bind="$attrs">
    <div :class="['checkbox-container', className]">
      <input
        :id="id"
        type="checkbox"
        class="checkbox-input"
        :checked="checked"
        @change="(e) => emit('change', (e.target as HTMLInputElement).checked)"
      />
      <svg class="checkbox-check" width="14" height="14" viewBox="0 0 14 14" fill="none">
        <path
          class="checkbox-check-path"
          d="M3.94 7L6.13 9.19L10.5 4.81"
          stroke="currentColor"
          stroke-width="1.5"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </svg>
    </div>
    <label class="checkbox-label" :for="id">{{ label }}</label>
    <HelpTooltip v-if="tooltip" :content="tooltip" />
  </div>

  <!-- Bare widget mode (no label) -->
  <div v-else :class="['checkbox-container', className]" v-bind="$attrs">
    <input
      :id="id"
      v-bind="$attrs"
      type="checkbox"
      class="checkbox-input"
      @change="(e) => emit('change', (e.target as HTMLInputElement).checked)"
    />
    <svg class="checkbox-check" width="14" height="14" viewBox="0 0 14 14" fill="none">
      <path
        class="checkbox-check-path"
        d="M3.94 7L6.13 9.19L10.5 4.81"
        stroke="currentColor"
        stroke-width="1.5"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </svg>
  </div>
</template>

<style scoped>
/* Row wrapper for labeled mode */
.checkbox-field-row {
  display: flex;
  align-items: center;
  height: 24px;
}

/* Bare checkbox widget */
.checkbox-container {
  display: flex;
  justify-content: center;
  align-items: center;
  position: relative;
  border: 1px solid rgb(26 26 26 / 0.2);
  border-radius: 4px;
  width: 14px;
  height: 14px;
  background-color: #fff;
  transition: background-color 0.2s ease;

  [data-agentation-theme="dark"] & {
    border-color: rgb(255 255 255 / 0.2);
    background-color: #252525;
  }

  &:has(.checkbox-input:checked) {
    background-color: #1a1a1a;

    [data-agentation-theme="dark"] & {
      background-color: #fff;
    }
  }
}

.checkbox-input {
  position: absolute;
  z-index: 1;
  inset: -1px;
  border-radius: inherit;
  opacity: 0;
  cursor: pointer;
}

.checkbox-check {
  color: #fafafa;

  [data-agentation-theme="dark"] & {
    color: #1a1a1a;
  }
}

.checkbox-check-path {
  stroke-dasharray: 9.29px;
  stroke-dashoffset: 9.29px;
  color: #fafafa;
  transition: stroke-dashoffset 0.1s ease;

  [data-agentation-theme="dark"] & {
    color: #1a1a1a;
  }

  .checkbox-container:has(.checkbox-input:checked) & {
    transition-duration: 0.2s;
    stroke-dashoffset: 0;
  }
}

/* Label beside the checkbox */
.checkbox-label {
  padding-inline: 8px 2px;
  line-height: 20px;
  font-size: 13px;
  letter-spacing: -0.15px;
  color: rgb(26 26 26 / 0.5);
  cursor: pointer;

  [data-agentation-theme="dark"] & {
    color: rgb(255 255 255 / 0.5);
  }
}
</style>
