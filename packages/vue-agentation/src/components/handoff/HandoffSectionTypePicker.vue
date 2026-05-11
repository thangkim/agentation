<script setup lang="ts">
// =============================================================================
// HandoffSectionTypePicker — floating menu for picking a section type.
//
// Displays all 5 section types with colored dots. Keyboard navigation:
// ArrowUp/Down to navigate, Enter to select, Esc to close.
// =============================================================================

import { ref, watch, nextTick } from 'vue'
import { HANDOFF_SECTION_TYPES, type HandoffSectionType } from '../../handoff/types'
import { SECTION_TONE_COLORS } from '../../handoff/section-tone'

const props = defineProps<{
  modelValue: HandoffSectionType
  open: boolean
}>()

const emit = defineEmits<{
  'update:modelValue': [value: HandoffSectionType]
  'update:open': [open: boolean]
}>()

// ---------------------------------------------------------------------------
// Type metadata
// ---------------------------------------------------------------------------

type TypeMeta = { type: HandoffSectionType; label: string; color: string }

// Colors come from the shared SECTION_TONE_COLORS map (`--agentation-color-*`
// CSS tokens), so dots, marker, connector, and section pill stay in lock-step.
const TYPE_LABELS: Record<HandoffSectionType, string> = {
  development:   'Development',
  accessibility: 'Accessibility',
  design:        'Design',
  question:      'Question',
  asset:         'Asset',
}

const TYPE_META: TypeMeta[] = HANDOFF_SECTION_TYPES.map((type) => ({
  type,
  label: TYPE_LABELS[type],
  color: SECTION_TONE_COLORS[type],
}))

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

const focusedIndex = ref(
  HANDOFF_SECTION_TYPES.indexOf(props.modelValue),
)
const listRef = ref<HTMLUListElement | null>(null)

watch(
  () => props.open,
  (isOpen) => {
    if (isOpen) {
      focusedIndex.value = HANDOFF_SECTION_TYPES.indexOf(props.modelValue)
      nextTick(() => {
        listRef.value?.focus()
      })
    }
  },
)

// ---------------------------------------------------------------------------
// Handlers
// ---------------------------------------------------------------------------

function select(type: HandoffSectionType) {
  emit('update:modelValue', type)
  emit('update:open', false)
}

function onKeydown(e: KeyboardEvent) {
  if (!props.open) return
  if (e.key === 'ArrowDown') {
    e.preventDefault()
    focusedIndex.value = (focusedIndex.value + 1) % TYPE_META.length
  } else if (e.key === 'ArrowUp') {
    e.preventDefault()
    focusedIndex.value = (focusedIndex.value - 1 + TYPE_META.length) % TYPE_META.length
  } else if (e.key === 'Enter') {
    e.preventDefault()
    select(TYPE_META[focusedIndex.value].type)
  } else if (e.key === 'Escape') {
    e.preventDefault()
    emit('update:open', false)
  }
}
</script>

<template>
  <Transition name="type-picker-fade">
    <div
      v-if="open"
      class="type-picker"
      @click.stop
    >
      <ul
        ref="listRef"
        class="type-picker-list"
        role="listbox"
        :aria-label="'Section type'"
        tabindex="0"
        @keydown="onKeydown"
        @blur="emit('update:open', false)"
      >
        <li
          v-for="(meta, idx) in TYPE_META"
          :key="meta.type"
          role="option"
          :aria-selected="modelValue === meta.type"
          class="type-picker-item"
          :class="{ 'is-focused': focusedIndex === idx, 'is-selected': modelValue === meta.type }"
          @mousedown.prevent
          @click.stop="select(meta.type)"
          @mouseenter="focusedIndex = idx"
        >
          <span class="type-dot" :style="{ backgroundColor: meta.color }" />
          <span class="type-label">{{ meta.label }}</span>
          <svg
            v-if="modelValue === meta.type"
            class="type-check"
            width="12"
            height="12"
            viewBox="0 0 12 12"
            fill="none"
          >
            <path
              d="M2 6L5 9L10 3"
              stroke="currentColor"
              stroke-width="1.5"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
        </li>
      </ul>
    </div>
  </Transition>
</template>

<style scoped>
.type-picker {
  position: absolute;
  top: calc(100% + 4px);
  left: 0;
  z-index: 10;
  background: #242424;
  border-radius: var(--ag-radius-lg, 8px);
  box-shadow:
    0 4px 16px rgb(0 0 0 / 0.4),
    0 0 0 1px rgb(255 255 255 / 0.08);
  overflow: hidden;
  min-width: 160px;
}

.type-picker-list {
  list-style: none;
  margin: 0;
  padding: 4px;
  outline: none;
}

.type-picker-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 8px;
  border-radius: var(--ag-radius-md, 6px);
  cursor: pointer;
  transition: background var(--ag-duration-fast, 150ms) ease;
  user-select: none;

  &.is-focused {
    background: rgb(255 255 255 / 0.08);
  }
}

.type-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex-shrink: 0;
}

.type-label {
  flex: 1;
  font-size: 12px;
  font-weight: 500;
  color: rgb(255 255 255 / 0.88);
}

.type-check {
  color: rgb(255 255 255 / 0.6);
  flex-shrink: 0;
}

/* Transition */
.type-picker-fade-enter-active,
.type-picker-fade-leave-active {
  transition:
    opacity var(--ag-duration-fast, 150ms) ease,
    transform var(--ag-duration-fast, 150ms) ease;
}

.type-picker-fade-enter-from,
.type-picker-fade-leave-to {
  opacity: 0;
  transform: translateY(-4px) scale(0.97);
}
</style>
