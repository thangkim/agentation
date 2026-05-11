<script setup lang="ts">
// =============================================================================
// HandoffPropertyPicker — floating list of detected component props.
//
// Designer clicks "+ Property" on a section; this menu lists props the parent
// template explicitly bound (filtered to user-defined values — defaulted
// booleans / unset optionals are excluded by extractUserDefinedProps).
//
// Layout mirrors HandoffSectionTypePicker: absolute drop, dark surface,
// keyboard nav, click-outside-to-close via @blur on the listbox.
// =============================================================================

import { nextTick, ref, watch } from 'vue'
import type { HandoffSectionProperty } from '../../handoff/types'

export type AvailableProp = { key: string; value: string }

const props = defineProps<{
  open: boolean
  available: AvailableProp[]
}>()

const emit = defineEmits<{
  pick: [property: HandoffSectionProperty]
  'pick-custom': []
  'update:open': [open: boolean]
}>()

const listRef = ref<HTMLUListElement | null>(null)
const focusedIndex = ref(0)

watch(
  () => props.open,
  (isOpen) => {
    if (isOpen) {
      focusedIndex.value = 0
      nextTick(() => listRef.value?.focus())
    }
  },
)

function rowCount(): number {
  // +1 for the always-present "Custom property" row at the bottom.
  return props.available.length + 1
}

function selectAt(idx: number) {
  if (idx < props.available.length) {
    const item = props.available[idx]
    emit('pick', { key: item.key, value: item.value })
  } else {
    emit('pick-custom')
  }
}

function onKeydown(e: KeyboardEvent) {
  if (!props.open) return
  const total = rowCount()
  if (e.key === 'ArrowDown') {
    e.preventDefault()
    focusedIndex.value = (focusedIndex.value + 1) % total
  } else if (e.key === 'ArrowUp') {
    e.preventDefault()
    focusedIndex.value = (focusedIndex.value - 1 + total) % total
  } else if (e.key === 'Enter') {
    e.preventDefault()
    selectAt(focusedIndex.value)
  } else if (e.key === 'Escape') {
    e.preventDefault()
    emit('update:open', false)
  }
}

function truncate(value: string, max = 28): string {
  if (value.length <= max) return value
  return value.slice(0, max - 1) + '…'
}
</script>

<template>
  <Transition name="property-picker-fade">
    <div v-if="open" class="property-picker" @click.stop>
      <ul
        ref="listRef"
        class="property-picker-list"
        role="listbox"
        aria-label="Pick a component prop"
        tabindex="0"
        @keydown="onKeydown"
        @blur="emit('update:open', false)"
      >
        <li
          v-for="(item, idx) in available"
          :key="item.key"
          role="option"
          :aria-selected="focusedIndex === idx"
          class="property-picker-item"
          :class="{ 'is-focused': focusedIndex === idx }"
          @mousedown.prevent
          @click.stop="selectAt(idx)"
          @mouseenter="focusedIndex = idx"
        >
          <span class="prop-key">{{ item.key }}</span>
          <span class="prop-value" :title="item.value">{{ truncate(item.value) }}</span>
        </li>

        <li v-if="available.length === 0" class="property-picker-empty">
          No detected component props
        </li>

        <li
          role="option"
          :aria-selected="focusedIndex === available.length"
          class="property-picker-item property-picker-custom"
          :class="{ 'is-focused': focusedIndex === available.length }"
          @mousedown.prevent
          @click.stop="selectAt(available.length)"
          @mouseenter="focusedIndex = available.length"
        >
          <span class="prop-key">Custom property…</span>
        </li>
      </ul>
    </div>
  </Transition>
</template>

<style scoped>
.property-picker {
  position: absolute;
  top: calc(100% + 4px);
  left: 0;
  z-index: 10;
  min-width: 220px;
  max-width: 320px;
  background: #242424;
  border-radius: var(--ag-radius-lg, 8px);
  box-shadow:
    0 4px 16px rgb(0 0 0 / 0.4),
    0 0 0 1px rgb(255 255 255 / 0.08);
  overflow: hidden;
}

.property-picker-list {
  list-style: none;
  margin: 0;
  padding: 4px;
  outline: none;
  max-height: 240px;
  overflow-y: auto;
}

.property-picker-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 6px 8px;
  border-radius: var(--ag-radius-md, 6px);
  cursor: pointer;
  transition: background var(--ag-duration-fast, 150ms) ease;
  user-select: none;

  &.is-focused {
    background: rgb(255 255 255 / 0.08);
  }
}

.property-picker-custom {
  margin-top: 2px;
  border-top: 1px solid rgb(255 255 255 / 0.07);
  padding-top: 8px;
  color: rgb(255 255 255 / 0.6);
  font-style: italic;
}

.prop-key {
  flex: 0 0 auto;
  font-family: ui-monospace, SFMono-Regular, 'SF Mono', Menlo, Consolas, monospace;
  font-size: 11px;
  font-weight: 600;
  color: rgb(255 255 255 / 0.88);
}

.prop-value {
  flex: 1;
  min-width: 0;
  font-family: ui-monospace, SFMono-Regular, 'SF Mono', Menlo, Consolas, monospace;
  font-size: 11px;
  color: rgb(255 255 255 / 0.55);
  text-align: right;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.property-picker-empty {
  padding: 8px 10px;
  font-size: 11px;
  color: rgb(255 255 255 / 0.4);
  font-style: italic;
  text-align: center;
  cursor: default;
}

.property-picker-fade-enter-active,
.property-picker-fade-leave-active {
  transition:
    opacity var(--ag-duration-fast, 150ms) ease,
    transform var(--ag-duration-fast, 150ms) ease;
}

.property-picker-fade-enter-from,
.property-picker-fade-leave-to {
  opacity: 0;
  transform: translateY(-4px) scale(0.97);
}
</style>
