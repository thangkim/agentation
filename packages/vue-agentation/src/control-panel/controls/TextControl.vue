<script setup lang="ts">
// =============================================================================
// TextControl — Simple text input control (1:1 port from Dialkit TextControl.tsx)
// =============================================================================

import { ref } from 'vue'

const props = defineProps<{
  label: string
  modelValue: string
  placeholder?: string
}>()

const emit = defineEmits<{
  'update:modelValue': [value: string]
}>()

const inputRef = ref<HTMLInputElement | null>(null)

function handleInput(e: Event) {
  emit('update:modelValue', (e.target as HTMLInputElement).value)
}

function focus() {
  inputRef.value?.focus()
  inputRef.value?.select()
}

defineExpose({ focus })
</script>

<template>
  <div class="text-control">
    <label class="text-label">{{ label }}</label>
    <input
      ref="inputRef"
      type="text"
      class="text-input"
      :value="modelValue"
      :placeholder="placeholder"
      @input="handleInput"
    />
  </div>
</template>

<style scoped>
.text-control {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  height: var(--cp-row-height);
  padding: 0 12px;
  background: var(--cp-surface);
  border-radius: var(--cp-radius);
}

.text-label {
  font-size: 13px;
  font-weight: 500;
  color: var(--cp-text-label);
  flex-shrink: 0;
}

.text-input {
  flex: 1;
  min-width: 0;
  font-family: inherit;
  font-size: 13px;
  font-weight: 500;
  color: var(--cp-text-label);
  background: transparent;
  border: none;
  padding: 0;
  outline: none;
  text-align: right;
  cursor: text;

  &:focus {
    color: #fff;
  }

  &::placeholder {
    color: var(--cp-text-tertiary);
  }
}
</style>
