<script setup lang="ts">
// =============================================================================
// TextControl — Simple text input control (1:1 port from Dialkit TextControl.tsx)
// `multiline`: a single truncated line at rest that wraps and grows to show
// the whole value while focused (used for the element's text content).
// =============================================================================

import { nextTick, ref } from 'vue'

const props = defineProps<{
  label: string
  modelValue: string
  placeholder?: string
  multiline?: boolean
  /** Blue dot: the value was edited in this session */
  edited?: boolean
  /** Right-align the value, like the numeric fields */
  mono?: boolean
}>()

const emit = defineEmits<{
  'update:modelValue': [value: string]
}>()

const EXPANDED_MAX_HEIGHT = 240

const inputRef = ref<HTMLInputElement | HTMLTextAreaElement | null>(null)
const isExpanded = ref(false)

function fitToContent() {
  const el = inputRef.value
  if (!props.multiline || !el) return
  if (!isExpanded.value) {
    el.style.height = ''
    return
  }
  el.style.height = 'auto'
  el.style.height = `${Math.min(el.scrollHeight, EXPANDED_MAX_HEIGHT)}px`
}

function handleInput(e: Event) {
  emit('update:modelValue', (e.target as HTMLInputElement | HTMLTextAreaElement).value)
  fitToContent()
}

function handleFocus() {
  if (!props.multiline) return
  isExpanded.value = true
  nextTick(fitToContent)
}

function handleBlur() {
  if (!props.multiline) return
  isExpanded.value = false
  nextTick(() => {
    fitToContent()
    if (inputRef.value) inputRef.value.scrollLeft = 0
  })
}

// Text content is a single run of text: Enter finishes editing instead of
// inserting a line break.
function handleKeydown(e: KeyboardEvent) {
  if (e.isComposing) return
  if (e.key === 'Enter') {
    e.preventDefault()
    inputRef.value?.blur()
  }
}

function focus() {
  inputRef.value?.focus()
  inputRef.value?.select()
}

defineExpose({ focus })
</script>

<template>
  <div :class="['text-control', { 'is-multiline': multiline, 'is-expanded': isExpanded, 'is-mono': mono }]" :data-edited="edited || undefined">
    <label class="text-label">{{ label }}</label>
    <textarea
      v-if="multiline"
      ref="inputRef"
      class="text-input"
      rows="1"
      :wrap="isExpanded ? 'soft' : 'off'"
      :value="modelValue"
      :placeholder="placeholder"
      @input="handleInput"
      @focus="handleFocus"
      @blur="handleBlur"
      @keydown="handleKeydown"
    />
    <input
      v-else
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
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  height: var(--cp-row-height);
  padding: 0 10px;
  background: var(--cp-surface);
  border: 1px solid var(--cp-border);
  border-radius: var(--cp-radius);

  &:focus-within {
    border-color: var(--cp-border-hover);
  }

  &[data-edited]::before {
    content: '';
    position: absolute;
    left: 3px;
    top: 50%;
    width: 4px;
    height: 4px;
    margin-top: -2px;
    border-radius: 50%;
    background: var(--cp-accent);
  }

  &.is-expanded {
    align-items: flex-start;
    height: auto;
    min-height: var(--cp-row-height);
    padding-top: 4px;
    padding-bottom: 4px;
  }
}

.text-label {
  font-size: 13px;
  font-weight: 500;
  color: var(--cp-text-secondary);
  flex-shrink: 0;
}

.is-expanded .text-label {
  line-height: 18px;
}

.text-input {
  flex: 1;
  min-width: 0;
  font-family: inherit;
  font-size: 13px;
  font-weight: 500;
  color: var(--cp-text-primary);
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

.is-mono .text-input {
  font-family: ui-monospace, 'SF Mono', 'Courier New', monospace;
}

textarea.text-input {
  display: block;
  height: 18px;
  line-height: 18px;
  resize: none;
  overflow: hidden;
  white-space: pre;
}

.is-expanded .is-mono .text-input {
  font-family: ui-monospace, 'SF Mono', 'Courier New', monospace;
}

textarea.text-input {
  text-align: left;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  overflow-y: auto;
  scrollbar-width: thin;
}
</style>
