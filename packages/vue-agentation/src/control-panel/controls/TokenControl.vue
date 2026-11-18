<script setup lang="ts">
// =============================================================================
// TokenControl — HDS token dropdown with a "Custom" escape hatch
// Token mode: pick a design-system class. Custom mode: the raw slider/color
// control, plus a button to return to tokens.
// A field with no tokens stays a token field: the raw control works as usual,
// and the token side says why there is nothing to pick.
// =============================================================================

import { ref, computed } from 'vue'
import PanelIcon from '../PanelIcon.vue'
import SelectControl from './SelectControl.vue'
import ValueField from './ValueField.vue'
import ColorControl from './ColorControl.vue'
import TextControl from './TextControl.vue'

const CUSTOM = '__custom__'
const NOTE = '__note__'
const EMPTY = '__empty__'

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
  /** Header line above the tokens saying where they come from */
  note?: string
  /** Why there are no tokens, shown in their place */
  empty?: string
}>()

const emit = defineEmits<{
  'token': [className: string]
  'custom': [value: number | string]
}>()

// Decided once per mount — the editor re-keys controls when the element changes.
// Not re-derived from currentToken, so dragging a custom slider onto a token
// value doesn't swap the slider out mid-drag.
const mode = ref<'token' | 'custom'>(props.currentToken || props.custom === 'none' ? 'token' : 'custom')

const hasTokens = computed(() => props.tokens.length > 0)
const emptyReason = computed(() => props.empty || 'No tokens for this property.')

// Text style has no raw control, so without tokens there is nothing to choose
const offersCustom = computed(() => props.custom !== 'none' || hasTokens.value)

const options = computed(() => [
  ...(props.note ? [{ value: NOTE, label: props.note, disabled: true }] : []),
  ...(hasTokens.value ? props.tokens : [{ value: EMPTY, label: emptyReason.value, disabled: true }]),
  ...(offersCustom.value ? [{ value: CUSTOM, label: 'Custom' }] : []),
])

// '' matches no option, so the trigger shows the muted "None"
const selected = computed(() => {
  if (mode.value === 'token' && props.currentToken) return props.currentToken
  return offersCustom.value ? CUSTOM : ''
})

const switchTitle = computed(() => hasTokens.value ? 'Use a design token' : `No tokens: ${emptyReason.value}`)

function handleSelect(value: string) {
  if (value === CUSTOM) {
    mode.value = 'custom'
    return
  }
  // Only a listed token is ever applied
  if (!props.tokens.some(token => token.value === value)) return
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
      :searchable="hasTokens"
      placeholder="None"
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
        :data-empty="!hasTokens || undefined"
        :aria-label="switchTitle"
        :title="switchTitle"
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

  /* Still clickable: the token side explains why there is nothing to pick */
  &[data-empty] {
    opacity: 0.45;

    &:hover {
      opacity: 0.8;
    }
  }
}
</style>
