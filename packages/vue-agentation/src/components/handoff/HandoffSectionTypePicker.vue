<script setup lang="ts">
// =============================================================================
// HandoffSectionTypePicker — floating menu for picking a section type.
//
// Pure row markup over FloatingAnchoredMenu. The shared menu owns teleport,
// anchor tracking, keyboard nav, and dark-surface chrome — this file is just
// "5 types with colored dots".
// =============================================================================

import { HANDOFF_SECTION_TYPES, type HandoffSectionType } from '../../handoff/types'
import { SECTION_TONE_COLORS } from '../../handoff/section-tone'
import FloatingAnchoredMenu from '../FloatingAnchoredMenu.vue'

const props = defineProps<{
  modelValue: HandoffSectionType
  open: boolean
  /**
   * Trigger element. When provided, the menu teleports to <body>; without
   * it, falls back to absolute positioning under the parent.
   */
  anchorEl?: HTMLElement | null
}>()

const emit = defineEmits<{
  'update:modelValue': [value: HandoffSectionType]
  'update:open': [open: boolean]
}>()

// ---------------------------------------------------------------------------
// Type metadata
// ---------------------------------------------------------------------------

type TypeMeta = { type: HandoffSectionType; label: string; color: string }

const TYPE_LABELS: Record<HandoffSectionType, string> = {
  development:   'Development',
  accessibility: 'Accessibility',
  writing:       'UX writing',
  'edge-case':   'Edge case',
  question:      'Question',
  asset:         'Asset',
}

const TYPE_META: TypeMeta[] = HANDOFF_SECTION_TYPES.map((type) => ({
  type,
  label: TYPE_LABELS[type],
  color: SECTION_TONE_COLORS[type],
}))

// ---------------------------------------------------------------------------
// Handlers
// ---------------------------------------------------------------------------

function initialFocusIndex(): number {
  return Math.max(0, HANDOFF_SECTION_TYPES.indexOf(props.modelValue))
}

function onSelect(index: number) {
  const meta = TYPE_META[index]
  if (!meta) return
  emit('update:modelValue', meta.type)
  emit('update:open', false)
}
</script>

<template>
  <FloatingAnchoredMenu
    :open="open"
    :anchor-el="anchorEl"
    :row-count="TYPE_META.length"
    :initial-focus-index="initialFocusIndex()"
    aria-label="Section type"
    @select="onSelect"
    @update:open="emit('update:open', $event)"
  >
    <template #default="{ focusedIndex, setFocusedIndex, select }">
      <li
        v-for="(meta, idx) in TYPE_META"
        :key="meta.type"
        role="option"
        :aria-selected="modelValue === meta.type"
        class="type-picker-item"
        :class="{ 'is-focused': focusedIndex === idx, 'is-selected': modelValue === meta.type }"
        @mousedown.prevent
        @click.stop="select(idx)"
        @mouseenter="setFocusedIndex(idx)"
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
    </template>
  </FloatingAnchoredMenu>
</template>

<style scoped>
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

/* --- Light theme overrides --- */
[data-agentation-theme='light'] .type-picker-item.is-focused {
  background: rgb(0 0 0 / 0.05);
}

[data-agentation-theme='light'] .type-label {
  color: rgb(0 0 0 / 0.85);
}

[data-agentation-theme='light'] .type-check {
  color: rgb(0 0 0 / 0.55);
}
</style>
