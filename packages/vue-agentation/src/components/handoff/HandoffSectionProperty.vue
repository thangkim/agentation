<script setup lang="ts">
// =============================================================================
// HandoffSectionProperty — inline key/value row with delete affordance.
//
// Tab from key → value; Enter from value → emit add-next so parent can
// call addProperty() for a new row after this one.
// =============================================================================

import type { HandoffSectionProperty } from '../../handoff/types'

const props = defineProps<{
  property: HandoffSectionProperty
}>()

const emit = defineEmits<{
  'update:property': [patch: HandoffSectionProperty]
  remove: []
  'add-next': []
}>()

function onKeyInput(field: 'key' | 'value', e: Event) {
  const target = e.target as HTMLInputElement
  emit('update:property', { ...props.property, [field]: target.value })
}

function onValueKeydown(e: KeyboardEvent) {
  if (e.key === 'Enter') {
    e.preventDefault()
    emit('add-next')
  }
}
</script>

<template>
  <div class="property-row" @click.stop>
    <input
      class="property-input property-key"
      type="text"
      placeholder="Key"
      :value="property.key"
      @input="onKeyInput('key', $event)"
      @keydown.stop
    />
    <span class="property-sep">:</span>
    <input
      class="property-input property-value"
      type="text"
      placeholder="Value"
      :value="property.value"
      @input="onKeyInput('value', $event)"
      @keydown.stop
      @keydown.enter="onValueKeydown"
    />
    <button
      class="property-remove"
      type="button"
      aria-label="Remove property"
      @click.stop="emit('remove')"
    >
      &times;
    </button>
  </div>
</template>

<style scoped>
.property-row {
  display: flex;
  align-items: center;
  gap: 4px;
}

.property-input {
  flex: 1;
  min-width: 0;
  padding: 3px 6px;
  font-size: 11px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  background: rgb(255 255 255 / 0.06);
  border: 1px solid rgb(255 255 255 / 0.10);
  border-radius: var(--ag-radius-sm, 4px);
  color: rgb(255 255 255 / 0.85);
  outline: none;
  transition:
    border-color var(--ag-duration-fast, 150ms) ease,
    background var(--ag-duration-fast, 150ms) ease;

  &::placeholder {
    color: rgb(255 255 255 / 0.25);
  }

  &:focus {
    border-color: rgb(255 255 255 / 0.25);
    background: rgb(255 255 255 / 0.08);
  }
}

.property-key {
  flex: 0 0 80px;
}

.property-sep {
  font-size: 11px;
  color: rgb(255 255 255 / 0.3);
  user-select: none;
}

.property-remove {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  flex-shrink: 0;
  padding: 0;
  border: none;
  border-radius: var(--ag-radius-sm, 4px);
  background: transparent;
  color: rgb(255 255 255 / 0.3);
  font-size: 14px;
  line-height: 1;
  cursor: pointer;
  transition:
    background var(--ag-duration-fast, 150ms) ease,
    color var(--ag-duration-fast, 150ms) ease;

  &:hover {
    background: rgb(255 255 255 / 0.08);
    color: rgb(255 255 255 / 0.75);
  }
}

/* --- Light theme overrides --- */
[data-agentation-theme='light'] .property-input {
  background: rgb(0 0 0 / 0.04);
  border-color: rgb(0 0 0 / 0.1);
  color: rgb(0 0 0 / 0.88);

  &::placeholder {
    color: rgb(0 0 0 / 0.3);
  }

  &:focus {
    border-color: rgb(0 0 0 / 0.25);
    background: rgb(0 0 0 / 0.06);
  }
}

[data-agentation-theme='light'] .property-sep {
  color: rgb(0 0 0 / 0.3);
}

[data-agentation-theme='light'] .property-remove {
  color: rgb(0 0 0 / 0.35);

  &:hover {
    background: rgb(0 0 0 / 0.06);
    color: rgb(0 0 0 / 0.75);
  }
}
</style>
