<script setup lang="ts">
// =============================================================================
// ValueField — boxed field: label left, editable value right. Numbers show in
// mono with a dim unit; keywords (auto, none) show dim. Dragging the label
// scrubs a numeric value.
// =============================================================================

import { computed, ref, watch } from 'vue'

const props = withDefaults(defineProps<{
  label: string
  /** CSS value, e.g. "16px", "1.5", "auto" */
  modelValue: string
  /** 'text' skips number parsing — the value is a free-form string */
  kind?: 'number' | 'text'
  /** Unit appended when a bare number is typed */
  unit?: string
  step?: number
  min?: number
  max?: number
  /** Blue dot: the value was edited in this session */
  edited?: boolean
}>(), {
  kind: 'number',
  unit: 'px',
  step: 1,
})

const emit = defineEmits<{
  'update:modelValue': [value: string]
}>()

const NUMERIC = /^(-?\d*\.?\d+)([a-z%]*)$/i

const parsed = computed(() => {
  if (props.kind === 'text') return null
  const m = props.modelValue.trim().match(NUMERIC)
  return m ? { num: parseFloat(m[1]), unit: m[2] } : null
})

const unitText = computed(() => parsed.value?.unit ?? '')
const shown = computed(() => (parsed.value ? String(round(parsed.value.num)) : props.modelValue))
const isKeyword = computed(() => !parsed.value)

const draft = ref(shown.value)
const focused = ref(false)
watch(shown, (v) => { if (!focused.value) draft.value = v })

const inputRef = ref<HTMLInputElement | null>(null)

function round(n: number) {
  return parseFloat(n.toFixed(2))
}

function clamp(n: number) {
  return Math.min(props.max ?? Infinity, Math.max(props.min ?? -Infinity, n))
}

function commit() {
  const text = draft.value.trim()
  focused.value = false
  if (text === shown.value) return
  if (props.kind === 'number' && /^-?\d*\.?\d+$/.test(text)) {
    emit('update:modelValue', `${round(clamp(parseFloat(text)))}${unitText.value || props.unit}`)
  } else if (text) {
    emit('update:modelValue', text)
  } else {
    draft.value = shown.value
  }
}

function stepBy(direction: 1 | -1, big: boolean) {
  if (!parsed.value) return
  const next = round(clamp(parsed.value.num + direction * props.step * (big ? 10 : 1)))
  draft.value = String(next)
  emit('update:modelValue', `${next}${parsed.value.unit}`)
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
    stepBy(e.key === 'ArrowUp' ? 1 : -1, e.shiftKey)
  }
}

// Scrub: dragging the label changes the number, one step per 2px
let scrub: { x: number; start: number } | null = null

function handleScrubStart(e: PointerEvent) {
  if (!parsed.value) return
  e.preventDefault()
  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  scrub = { x: e.clientX, start: parsed.value.num }
}

function handleScrubMove(e: PointerEvent) {
  if (!scrub || !parsed.value) return
  const steps = Math.round((e.clientX - scrub.x) / 2) * (e.shiftKey ? 10 : 1)
  const next = round(clamp(scrub.start + steps * props.step))
  if (next !== parsed.value.num) emit('update:modelValue', `${next}${parsed.value.unit}`)
}

function handleScrubEnd() {
  scrub = null
}
</script>

<template>
  <div class="value-field" :data-edited="edited || undefined" @click="inputRef?.focus()">
    <span
      class="value-label"
      :class="{ 'is-scrubbable': !!parsed }"
      data-ag-pointer-gestures
      @pointerdown="handleScrubStart"
      @pointermove="handleScrubMove"
      @pointerup="handleScrubEnd"
      @pointercancel="handleScrubEnd"
      @click.stop
    >{{ label }}</span>
    <span class="value-right">
      <input
        ref="inputRef"
        v-model="draft"
        type="text"
        class="value-input"
        :class="{ 'is-keyword': isKeyword }"
        :style="{ width: `${Math.max(2, draft.length)}ch` }"
        :aria-label="label"
        spellcheck="false"
        @focus="focused = true"
        @blur="commit"
        @keydown="handleKeydown"
      >
      <span v-if="unitText" class="value-unit">{{ unitText }}</span>
    </span>
  </div>
</template>

<style scoped>
.value-field {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  height: var(--cp-row-height);
  padding: 0 10px;
  min-width: 0;
  background: var(--cp-surface);
  border: 1px solid var(--cp-border);
  border-radius: var(--cp-radius);
  cursor: text;
  transition: background 0.15s, border-color 0.15s;

  &:hover {
    background: var(--cp-surface-hover);
  }

  &:focus-within {
    border-color: var(--cp-border-hover);
    background: var(--cp-surface-hover);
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

.value-label {
  flex-shrink: 0;
  font-size: 13px;
  font-weight: 500;
  color: var(--cp-text-secondary);
  white-space: nowrap;
  user-select: none;

  &.is-scrubbable {
    cursor: ew-resize;
  }
}

.value-right {
  display: flex;
  align-items: baseline;
  justify-content: flex-end;
  gap: 2px;
  min-width: 0;
}

.value-input {
  min-width: 0;
  max-width: 100%;
  padding: 0;
  font-family: ui-monospace, 'SF Mono', 'Courier New', monospace;
  font-size: 13px;
  font-weight: 500;
  color: var(--cp-text-primary);
  text-align: right;
  background: transparent;
  border: none;
  outline: none;

  &.is-keyword {
    color: var(--cp-text-tertiary);
  }

  &:focus {
    color: #fff;
  }
}

.value-unit {
  font-family: ui-monospace, 'SF Mono', 'Courier New', monospace;
  font-size: 13px;
  color: var(--cp-text-tertiary);
}
</style>
