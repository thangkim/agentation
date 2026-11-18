<script setup lang="ts">
// =============================================================================
// TokenControl — HDS token dropdown with a "Custom" escape hatch
// Token mode: pick a design-system class. Custom mode: the raw slider/color
// control, plus a button to return to tokens.
// =============================================================================

import { ref, computed } from 'vue'
import PanelIcon from '../PanelIcon.vue'
import SelectControl from './SelectControl.vue'
import ValueField from './ValueField.vue'
import ColorControl from './ColorControl.vue'
import TextControl from './TextControl.vue'

const CUSTOM = '__custom__'

const props = defineProps<{
  label: string
  /** Token the element currently uses, or null when its value matches none */
  currentToken: string | null
  tokens: { value: string; label: string; hint?: string }[]
  /** Raw control shown in custom mode; 'none' when the property has no raw control */
  custom: 'slider' | 'color' | 'text' | 'none'
  numericValue?: number
  /** Raw value for the color and text controls */
  rawValue?: string
  min?: number
  max?: number
  step?: number
  unit?: string
  /** Blue dot: the value was edited in this session */
  edited?: boolean
  /** The color control accepts and shows "none" (a fill) */
  allowNone?: boolean
}>()

const emit = defineEmits<{
  'token': [className: string]
  'custom': [value: number | string]
}>()

// Decided once per mount — the editor re-keys controls when the element changes.
// Not re-derived from currentToken, so dragging a custom slider onto a token
// value doesn't swap the slider out mid-drag.
const mode = ref<'token' | 'custom'>(props.currentToken || props.custom === 'none' ? 'token' : 'custom')

const options = computed(() => [...props.tokens, { value: CUSTOM, label: 'Custom' }])

const selected = computed(() => (mode.value === 'token' && props.currentToken) ? props.currentToken : CUSTOM)

function handleSelect(value: string) {
  if (value === CUSTOM) {
    mode.value = 'custom'
    return
  }
  mode.value = 'token'
  emit('token', value)
}
</script>

<template>
  <div class="token-control">
    <SelectControl
      v-if="mode === 'token' || custom === 'none'"
      :label="label"
      :model-value="selected"
      :options="options"
      :edited="edited"
      searchable
      @update:model-value="handleSelect"
    />
    <div v-else class="token-custom-row">
      <ValueField
        v-if="custom === 'slider'"
        class="token-custom-control"
        :label="label"
        :model-value="`${numericValue ?? 0}${unit ?? ''}`"
        :unit="unit || 'px'"
        :step="step ?? 1"
        :min="min"
        :max="max"
        :edited="edited"
        @update:model-value="emit('custom', $event)"
      />
      <ColorControl
        v-else-if="custom === 'color'"
        class="token-custom-control"
        :label="label"
        :model-value="rawValue ?? ''"
        :allow-none="allowNone"
        :edited="edited"
        @update:model-value="emit('custom', $event)"
      />
      <TextControl
        v-else
        class="token-custom-control"
        :label="label"
        :model-value="rawValue ?? ''"
        :edited="edited"
        mono
        @update:model-value="emit('custom', $event)"
      />
      <button
        type="button"
        class="token-switch"
        aria-label="Use a design token"
        title="Use a design token"
        @click="mode = 'token'"
      >
        <PanelIcon name="variable" />
      </button>
    </div>
  </div>
</template>

<style scoped>
.token-custom-row {
  display: flex;
  align-items: center;
  gap: 4px;
}

.token-custom-control {
  flex: 1;
  min-width: 0;
}

.token-switch {
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  width: var(--cp-row-height);
  height: var(--cp-row-height);
  padding: 0;
  color: var(--cp-text-label);
  background: var(--cp-surface);
  border: 1px solid var(--cp-border);
  border-radius: var(--cp-radius);
  cursor: pointer;
  transition: background 0.15s, color 0.15s;

  &:hover {
    background: var(--cp-surface-hover);
    color: var(--cp-text-primary);
  }
}
</style>
