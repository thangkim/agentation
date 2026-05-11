<script setup lang="ts">
// =============================================================================
// HandoffAddSection — "+ Add section" button with inline type picker.
//
// Emits `add(type)` when a type is selected. Picker closes after selection.
// =============================================================================

import { ref } from 'vue'
import type { HandoffSectionType } from '../../handoff/types'
import HandoffSectionTypePicker from './HandoffSectionTypePicker.vue'

const emit = defineEmits<{
  add: [type: HandoffSectionType]
}>()

const pickerOpen = ref(false)
// Picker needs a modelValue; default to 'development' — not reflected as "selected"
const pickerValue = ref<HandoffSectionType>('development')
// Anchor for the teleported picker so it floats over the popup instead of
// stretching its scroll height.
const triggerRef = ref<HTMLButtonElement | null>(null)

function onTypePick(type: HandoffSectionType) {
  pickerValue.value = type
  emit('add', type)
  pickerOpen.value = false
}
</script>

<template>
  <div class="add-section-wrapper">
    <button
      ref="triggerRef"
      class="add-section-btn"
      type="button"
      @click.stop="pickerOpen = !pickerOpen"
    >
      <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
        <path d="M6 2V10M2 6H10" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
      </svg>
      Add section
    </button>
    <HandoffSectionTypePicker
      :model-value="pickerValue"
      :open="pickerOpen"
      :anchor-el="triggerRef"
      @update:model-value="onTypePick"
      @update:open="pickerOpen = $event"
    />
  </div>
</template>

<style scoped>
.add-section-wrapper {
  position: relative;
  display: inline-flex;
}

.add-section-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 5px 10px;
  font-size: 11px;
  font-weight: 500;
  color: rgb(255 255 255 / 0.45);
  background: transparent;
  border: 1px dashed rgb(255 255 255 / 0.12);
  border-radius: var(--ag-radius-pill, 999px);
  cursor: pointer;
  transition:
    color var(--ag-duration-fast, 150ms) ease,
    border-color var(--ag-duration-fast, 150ms) ease,
    background var(--ag-duration-fast, 150ms) ease;

  &:hover {
    color: rgb(255 255 255 / 0.75);
    border-color: rgb(255 255 255 / 0.25);
    background: rgb(255 255 255 / 0.05);
  }
}

/* --- Light theme override --- */
[data-agentation-theme='light'] .add-section-btn {
  color: rgb(0 0 0 / 0.5);
  border-color: rgb(0 0 0 / 0.15);

  &:hover {
    color: rgb(0 0 0 / 0.8);
    border-color: rgb(0 0 0 / 0.3);
    background: rgb(0 0 0 / 0.04);
  }
}
</style>
