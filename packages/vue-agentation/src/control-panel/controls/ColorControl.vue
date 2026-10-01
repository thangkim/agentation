<script setup lang="ts">
// =============================================================================
// ColorControl — Color picker with hex input (1:1 port from Dialkit ColorControl.tsx)
// =============================================================================

import { ref, watch } from 'vue'

const props = defineProps<{
  label: string
  modelValue: string
}>()

const emit = defineEmits<{
  'update:modelValue': [value: string]
}>()

const HEX_COLOR_REGEX = /^#([0-9A-Fa-f]{3}|[0-9A-Fa-f]{6}|[0-9A-Fa-f]{8})$/

// Convert rgb/rgba string to hex (computed styles return rgb format)
function rgbToHex(color: string): string {
  const match = color.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/)
  if (!match) return color
  const r = parseInt(match[1]).toString(16).padStart(2, '0')
  const g = parseInt(match[2]).toString(16).padStart(2, '0')
  const b = parseInt(match[3]).toString(16).padStart(2, '0')
  return `#${r}${g}${b}`
}

// Normalize any color format to hex for display
function normalizeColor(color: string): string {
  if (!color) return '#000000'
  if (color.startsWith('#')) return color
  if (color.startsWith('rgb')) return rgbToHex(color)
  return color
}

const isEditing = ref(false)
const editValue = ref(normalizeColor(props.modelValue))
const colorInputRef = ref<HTMLInputElement | null>(null)

// Sync editValue when value changes externally
watch(() => props.modelValue, (newVal) => {
  if (!isEditing.value) {
    editValue.value = normalizeColor(newVal)
  }
})

function expandShorthandHex(hex: string): string {
  if (hex.length !== 4) return hex
  return `#${hex[1]}${hex[1]}${hex[2]}${hex[2]}${hex[3]}${hex[3]}`
}

function handleTextSubmit() {
  isEditing.value = false
  if (HEX_COLOR_REGEX.test(editValue.value)) {
    emit('update:modelValue', editValue.value)
  } else {
    editValue.value = props.modelValue
  }
}

function handleKeyDown(e: KeyboardEvent) {
  if (e.key === 'Enter') {
    handleTextSubmit()
  } else if (e.key === 'Escape') {
    isEditing.value = false
    editValue.value = props.modelValue
  }
}

function handleSwatchClick() {
  colorInputRef.value?.click()
}

function handleNativeColorChange(e: Event) {
  emit('update:modelValue', (e.target as HTMLInputElement).value)
}

// Compute value for native color picker (must be 7-char hex)
function getNativeColorValue(): string {
  const val = normalizeColor(props.modelValue)
  if (val.length === 4) return expandShorthandHex(val)
  return val.slice(0, 7)
}
</script>

<template>
  <div class="color-control">
    <span class="color-label">{{ label }}</span>
    <div class="color-inputs">
      <input
        v-if="isEditing"
        type="text"
        class="color-hex-input"
        v-model="editValue"
        @blur="handleTextSubmit"
        @keydown="handleKeyDown"
        autofocus
      />
      <span
        v-else
        class="color-hex"
        @click="isEditing = true"
      >
        {{ normalizeColor(modelValue ?? '').toUpperCase() }}
      </span>
      <button
        class="color-swatch"
        :style="{ backgroundColor: normalizeColor(modelValue) }"
        title="Pick color"
        @click="handleSwatchClick"
      />
      <input
        ref="colorInputRef"
        type="color"
        class="color-picker-native"
        :value="getNativeColorValue()"
        @input="handleNativeColorChange"
      />
    </div>
  </div>
</template>

<style scoped>
.color-control {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  height: var(--cp-row-height);
  padding: 0 10px;
  background: var(--cp-surface);
  border-radius: var(--cp-radius);
  min-width: 0;
}

.color-label {
  font-size: 13px;
  font-weight: 500;
  color: var(--cp-text-label);
  transform: translateY(-0.5px);
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.color-inputs {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}

.color-hex {
  font-size: 13px;
  font-weight: 500;
  font-family: ui-monospace, 'SF Mono', 'Courier New', monospace;
  color: var(--cp-text-label);
  cursor: text;
  transform: translateY(-0.5px);
  white-space: nowrap;
}

.color-hex-input {
  width: 9ch;
  font-size: 13px;
  font-weight: 500;
  font-family: ui-monospace, 'SF Mono', 'Courier New', monospace;
  color: var(--cp-text-label);
  background: transparent;
  border: none;
  padding: 0;
  outline: none;
  text-transform: uppercase;
  transform: translateY(-0.5px);

  &:focus {
    color: #fff;
  }
}

.color-swatch {
  width: 20px;
  min-width: 20px;
  height: 20px;
  aspect-ratio: 1;
  flex-shrink: 0;
  border-radius: 4px;
  border: 1px solid rgba(255, 255, 255, 0.2);
  cursor: pointer;
  transition: transform 0.15s;

  &:hover {
    transform: scale(1.1);
  }
}

.color-picker-native {
  position: absolute;
  width: 0;
  height: 0;
  opacity: 0;
  pointer-events: none;
}
</style>
