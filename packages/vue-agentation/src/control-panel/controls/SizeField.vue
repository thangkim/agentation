<script setup lang="ts">
// =============================================================================
// SizeField — width/height row: measured px on the left, Hug / Fixed / Fill
// on the right. Typing a number pins the size (Fixed).
// =============================================================================

import { computed, nextTick, ref, watch } from 'vue'
import PillToggle from './PillToggle.vue'

export type SizeMode = 'hug' | 'fixed' | 'fill'

const props = defineProps<{
  label: string
  /** Rendered size in px */
  size: number
  mode: SizeMode
  edited?: boolean
}>()

const emit = defineEmits<{
  'update:mode': [mode: SizeMode]
  'update:size': [px: number]
}>()

const MODES: { value: SizeMode; label: string }[] = [
  { value: 'hug', label: 'Hug' },
  { value: 'fixed', label: 'Fixed' },
  { value: 'fill', label: 'Fill' },
]

const shown = computed(() => String(Math.round(props.size)))
const draft = ref(shown.value)
const focused = ref(false)
const inputRef = ref<HTMLInputElement | null>(null)
watch(shown, (v) => { if (!focused.value) draft.value = v })

// Hug and Fill show the measured size too, so typing that same number is still
// a request to pin it. Only a Fixed size that already matches has nothing to do.
function commit() {
  focused.value = false
  const n = parseFloat(draft.value)
  const changes = String(Math.round(n)) !== shown.value || props.mode !== 'fixed'
  if (Number.isFinite(n) && n >= 0 && changes) {
    emit('update:size', n)
    // A size the page refuses to honour leaves the measurement as it was, so
    // `shown` never changes and the typed text would stay on screen
    nextTick(() => { if (!focused.value) draft.value = shown.value })
  } else {
    draft.value = shown.value
  }
}

function handleKeydown(e: KeyboardEvent) {
  if (e.isComposing) return
  if (e.key === 'Enter') {
    commit()
    inputRef.value?.blur()
  } else if (e.key === 'Escape') {
    draft.value = shown.value
    inputRef.value?.blur()
  } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
    e.preventDefault()
    const next = Math.max(0, Math.round(props.size) + (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 10 : 1))
    draft.value = String(next)
    emit('update:size', next)
  }
}
</script>

<template>
  <div class="size-field" :data-edited="edited || undefined" @click="inputRef?.focus()">
    <span class="size-label">{{ label }}</span>
    <span class="size-value">
      <input
        ref="inputRef"
        v-model="draft"
        type="text"
        class="size-input"
        :style="{ width: `${Math.max(2, draft.length)}ch` }"
        :aria-label="label"
        spellcheck="false"
        @focus="focused = true"
        @blur="commit"
        @keydown="handleKeydown"
        @click.stop
      >
      <span class="size-unit">px</span>
    </span>
    <PillToggle
      class="size-modes"
      variant="inline"
      :aria-label="`${label} sizing`"
      :options="MODES"
      :model-value="mode"
      @update:model-value="emit('update:mode', $event)"
    />
  </div>
</template>

<style scoped>
.size-field {
  position: relative;
  display: flex;
  align-items: center;
  gap: 10px;
  height: var(--cp-row-height);
  padding: 0 4px 0 10px;
  background: var(--cp-surface);
  border: 1px solid var(--cp-border);
  border-radius: var(--cp-radius);
  cursor: text;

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
}

.size-label {
  flex-shrink: 0;
  width: 44px;
  font-size: 13px;
  font-weight: 500;
  color: var(--cp-text-secondary);
}

.size-value {
  display: flex;
  align-items: baseline;
  gap: 2px;
  flex: 1;
  min-width: 0;
}

.size-input {
  min-width: 0;
  padding: 0;
  font-family: ui-monospace, 'SF Mono', 'Courier New', monospace;
  font-size: 13px;
  color: var(--cp-text-tertiary);
  background: transparent;
  border: none;
  outline: none;

  &:focus {
    color: #fff;
  }
}

.size-unit {
  font-family: ui-monospace, 'SF Mono', 'Courier New', monospace;
  font-size: 13px;
  color: var(--cp-text-tertiary);
}
</style>
