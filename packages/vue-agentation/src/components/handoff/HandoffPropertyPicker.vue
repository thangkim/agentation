<script setup lang="ts">
// =============================================================================
// HandoffPropertyPicker — floating list of detected component props.
//
// Designer clicks "+ Property" on a section; this menu lists props the parent
// template explicitly bound (filtered to user-defined values — defaulted
// booleans / unset optionals are excluded by extractUserDefinedProps).
//
// Pick UX: stays open after each pick so the designer can rapid-fire multiple
// props without re-clicking "+ Property" between each one. A leading
// "Add all properties" row batch-adds every detected prop at once. The picker
// auto-closes when nothing remains to pick (handled by the shared shell when
// rowCount drops to 0).
//
// All chrome (teleport, anchor tracking, keyboard nav, transition) lives in
// FloatingAnchoredMenu — this file is purely row markup + index mapping.
// =============================================================================

import { computed } from 'vue'
import type { HandoffSectionProperty } from '../../handoff/types'
import FloatingAnchoredMenu from '../FloatingAnchoredMenu.vue'

export type AvailableProp = { key: string; value: string }

const props = defineProps<{
  open: boolean
  available: AvailableProp[]
  /** Trigger element (the "+ Property" button) — enables teleport. */
  anchorEl?: HTMLElement | null
}>()

const emit = defineEmits<{
  pick: [property: HandoffSectionProperty]
  'pick-all': []
  'pick-custom': []
  'update:open': [open: boolean]
}>()

// ---------------------------------------------------------------------------
// Row layout
//   with available.length >= 2:  [Add all] [...props] [Custom]
//   with available.length == 1:  [the prop] [Custom]
//   with available.length == 0:  [Custom]
// ---------------------------------------------------------------------------

const hasAddAll = computed(() => props.available.length >= 2)

const rowCount = computed(() => {
  if (props.available.length === 0) return 1 // Just "Custom"
  return (hasAddAll.value ? 1 : 0) + props.available.length + 1
})

const customIndex = computed(() => rowCount.value - 1)

// Skip past the "Add all" header on open — focus first concrete pick instead.
const initialFocusIndex = computed(() => (hasAddAll.value ? 1 : 0))

function propIndexFromRow(rowIdx: number): number {
  return hasAddAll.value ? rowIdx - 1 : rowIdx
}

function rowFromPropIndex(propIdx: number): number {
  return hasAddAll.value ? propIdx + 1 : propIdx
}

function onSelect(index: number) {
  if (hasAddAll.value && index === 0) {
    emit('pick-all')
    return
  }
  if (index === customIndex.value) {
    emit('pick-custom')
    return
  }
  const propIdx = propIndexFromRow(index)
  const item = props.available[propIdx]
  if (item) emit('pick', { key: item.key, value: item.value })
}

function truncate(value: string, max = 28): string {
  if (value.length <= max) return value
  return value.slice(0, max - 1) + '…'
}
</script>

<template>
  <FloatingAnchoredMenu
    :open="open"
    :anchor-el="anchorEl"
    :row-count="rowCount"
    :initial-focus-index="initialFocusIndex"
    aria-label="Pick a component prop"
    @select="onSelect"
    @update:open="emit('update:open', $event)"
  >
    <template #default="{ focusedIndex, setFocusedIndex, select }">
      <!-- Batch-add header — present only when there are ≥2 props to add. -->
      <li
        v-if="hasAddAll"
        role="option"
        :aria-selected="focusedIndex === 0"
        class="property-picker-item property-picker-add-all"
        :class="{ 'is-focused': focusedIndex === 0 }"
        @mousedown.prevent
        @click.stop="select(0)"
        @mouseenter="setFocusedIndex(0)"
      >
        <span class="prop-key">
          <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
            <path d="M5 1V9M1 5H9" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
          </svg>
          Add all properties
        </span>
        <span class="prop-value">{{ available.length }}</span>
      </li>

      <li
        v-for="(item, propIdx) in available"
        :key="item.key"
        role="option"
        :aria-selected="focusedIndex === rowFromPropIndex(propIdx)"
        class="property-picker-item"
        :class="{ 'is-focused': focusedIndex === rowFromPropIndex(propIdx) }"
        @mousedown.prevent
        @click.stop="select(rowFromPropIndex(propIdx))"
        @mouseenter="setFocusedIndex(rowFromPropIndex(propIdx))"
      >
        <span class="prop-key">{{ item.key }}</span>
        <span class="prop-value" :title="item.value">{{ truncate(item.value) }}</span>
      </li>

      <li v-if="available.length === 0" class="property-picker-empty">
        No detected component props
      </li>

      <li
        role="option"
        :aria-selected="focusedIndex === customIndex"
        class="property-picker-item property-picker-custom"
        :class="{ 'is-focused': focusedIndex === customIndex }"
        @mousedown.prevent
        @click.stop="select(customIndex)"
        @mouseenter="setFocusedIndex(customIndex)"
      >
        <span class="prop-key">Custom property…</span>
      </li>
    </template>
  </FloatingAnchoredMenu>
</template>

<style scoped>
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

.property-picker-add-all {
  margin-bottom: 2px;
  border-bottom: 1px solid rgb(255 255 255 / 0.07);
  padding-bottom: 8px;
  color: rgb(255 255 255 / 0.85);

  .prop-key {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-family: inherit;
    font-style: normal;
    color: inherit;
  }

  .prop-value {
    flex: 0 0 auto;
    padding: 1px 6px;
    border-radius: 999px;
    background: rgb(255 255 255 / 0.08);
    color: rgb(255 255 255 / 0.65);
    font-size: 10px;
    text-align: center;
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

/* --- Light theme overrides --- */
[data-agentation-theme='light'] .property-picker-item.is-focused {
  background: rgb(0 0 0 / 0.05);
}

[data-agentation-theme='light'] .property-picker-add-all {
  border-bottom-color: rgb(0 0 0 / 0.07);
  color: rgb(0 0 0 / 0.85);

  .prop-value {
    background: rgb(0 0 0 / 0.06);
    color: rgb(0 0 0 / 0.6);
  }
}

[data-agentation-theme='light'] .property-picker-custom {
  border-top-color: rgb(0 0 0 / 0.07);
  color: rgb(0 0 0 / 0.55);
}

[data-agentation-theme='light'] .prop-key {
  color: rgb(0 0 0 / 0.85);
}

[data-agentation-theme='light'] .prop-value {
  color: rgb(0 0 0 / 0.55);
}

[data-agentation-theme='light'] .property-picker-empty {
  color: rgb(0 0 0 / 0.4);
}
</style>
