<script setup lang="ts">
// =============================================================================
// HandoffSection — single note section with type picker, textarea, properties.
//
// Props:
//   section  — the HandoffSection data (id, type, body, properties)
//   isOnly   — when true the remove button is hidden (can't remove last section)
//
// Emits:
//   update(patch)  — partial section update (type or body change)
//   remove()       — request removal from parent
// =============================================================================

import { computed, ref } from 'vue'
import type { HandoffSection, HandoffSectionType, HandoffSectionProperty } from '../../handoff/types'
import { SECTION_TONE_COLORS } from '../../handoff/section-tone'
import HandoffSectionTypePicker from './HandoffSectionTypePicker.vue'
import HandoffSectionPropertyRow from './HandoffSectionProperty.vue'
import HandoffPropertyPicker from './HandoffPropertyPicker.vue'

const props = defineProps<{
  section: HandoffSection
  isOnly: boolean
  /** User-defined component props on the annotated element. The picker
   *  lists these so designers can attach a known prop instead of typing
   *  a freeform key. */
  componentProps?: Record<string, unknown>
}>()

const emit = defineEmits<{
  update: [patch: Partial<Omit<HandoffSection, 'id' | 'properties'>>]
  remove: []
  'add-property': [prefill?: HandoffSectionProperty]
  'update-property': [index: number, patch: Partial<HandoffSectionProperty>]
  'remove-property': [index: number]
}>()

// ---------------------------------------------------------------------------
// Property picker — list of detected props minus those already added
// ---------------------------------------------------------------------------

const propertyPickerOpen = ref(false)
// Anchor for the teleported property picker — without this the picker
// renders absolute inside the popover and bloats its scroll height.
const addPropertyBtnRef = ref<HTMLButtonElement | null>(null)

/** Picker entries: detected component props that aren't already attached. */
const availableProps = computed(() => {
  if (!props.componentProps) return []
  const used = new Set(props.section.properties.map((p) => p.key))
  return Object.entries(props.componentProps)
    .filter(([key]) => !used.has(key))
    .map(([key, value]) => ({ key, value: formatPropValue(value) }))
})

function formatPropValue(value: unknown): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  try {
    return JSON.stringify(value)
  } catch {
    return String(value)
  }
}

function onPickProperty(prefill: HandoffSectionProperty) {
  emit('add-property', prefill)
  // Keep picker open — designer can rapid-pick multiple props without
  // re-clicking "+ Property". The picker auto-closes when `available`
  // empties (watched in HandoffPropertyPicker).
}

function onPickAll() {
  // Snapshot availableProps before emitting — each add mutates props.section,
  // which feeds back through componentProps → availableProps. Iterating the
  // live computed during emit risks skipping entries.
  const snapshot = availableProps.value.slice()
  for (const item of snapshot) {
    emit('add-property', { key: item.key, value: item.value })
  }
  // No more props left → close.
  propertyPickerOpen.value = false
}

function onPickCustom() {
  emit('add-property')
  propertyPickerOpen.value = false
}

function onAddPropertyClick() {
  // No props detected → fall back to immediate freeform add (keeps the old
  // behaviour for non-component elements).
  if (availableProps.value.length === 0 && !props.componentProps) {
    emit('add-property')
    return
  }
  propertyPickerOpen.value = !propertyPickerOpen.value
}

// ---------------------------------------------------------------------------
// Type picker
// ---------------------------------------------------------------------------

const typePickerOpen = ref(false)
// Anchor element for the teleported type picker — refs the section's type
// pill button so the menu floats over the composer rather than expanding it.
const typePillRef = ref<HTMLButtonElement | null>(null)

function onTypeChange(type: HandoffSectionType) {
  emit('update', { type })
}

// ---------------------------------------------------------------------------
// Type metadata
// ---------------------------------------------------------------------------

const TYPE_COLORS = SECTION_TONE_COLORS

const TYPE_LABELS: Record<HandoffSectionType, string> = {
  development:   'Development',
  accessibility: 'Accessibility',
  writing:       'UX writing',
  'edge-case':   'Edge case',
  question:      'Question',
  asset:         'Asset',
}

const TYPE_PLACEHOLDERS: Record<HandoffSectionType, string> = {
  development:   'Describe component specs, props, or implementation notes...',
  accessibility: 'Describe ARIA requirements, focus order, or keyboard behavior...',
  writing:       'Note copy, labels, button text, or tone requirements...',
  'edge-case':   'Describe overflow, empty state, cardinality, or concurrency behavior...',
  question:      'Ask a question for the team...',
  asset:         'Describe the asset, icon name, or where to find it...',
}

// ---------------------------------------------------------------------------
// Textarea auto-grow
// ---------------------------------------------------------------------------

function onTextareaInput(e: Event) {
  const el = e.target as HTMLTextAreaElement
  emit('update', { body: el.value })
  autoGrow(el)
}

function autoGrow(el: HTMLTextAreaElement) {
  el.style.height = 'auto'
  el.style.height = `${Math.min(el.scrollHeight, 200)}px`
}

function onTextareaMount(el: Element | null) {
  if (el instanceof HTMLTextAreaElement) autoGrow(el)
}
</script>

<template>
  <div class="section-block">
    <!-- Header row: type pill + remove -->
    <div class="section-header">
      <div class="type-pill-wrapper">
        <button
          ref="typePillRef"
          class="type-pill"
          type="button"
          :style="{ '--pill-color': TYPE_COLORS[section.type] }"
          :aria-label="`Section type: ${TYPE_LABELS[section.type]}. Click to change.`"
          @click.stop="typePickerOpen = !typePickerOpen"
        >
          <span class="type-dot" />
          <span class="type-text">{{ TYPE_LABELS[section.type] }}</span>
          <svg class="type-caret" width="8" height="8" viewBox="0 0 8 8" fill="none">
            <path d="M2 3L4 5L6 3" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
        </button>
        <HandoffSectionTypePicker
          :model-value="section.type"
          :open="typePickerOpen"
          :anchor-el="typePillRef"
          @update:model-value="onTypeChange"
          @update:open="typePickerOpen = $event"
        />
      </div>

      <button
        v-if="!isOnly"
        class="remove-section"
        type="button"
        aria-label="Remove section"
        @click.stop="emit('remove')"
      >
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
          <path d="M2 2L10 10M10 2L2 10" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
        </svg>
      </button>
    </div>

    <!-- Body textarea -->
    <textarea
      class="section-textarea"
      :placeholder="TYPE_PLACEHOLDERS[section.type]"
      :value="section.body"
      rows="2"
      :ref="(el) => onTextareaMount(el as Element | null)"
      @input="onTextareaInput"
      @keydown.stop
    />

    <!-- Properties list -->
    <div v-if="section.properties.length > 0" class="properties-list">
      <HandoffSectionPropertyRow
        v-for="(prop, idx) in section.properties"
        :key="idx"
        :property="prop"
        @update:property="emit('update-property', idx, $event)"
        @remove="emit('remove-property', idx)"
        @add-next="emit('add-property')"
      />
    </div>

    <!-- Add property — opens picker when component props are detected, falls
         back to immediate freeform add otherwise. -->
    <div class="property-picker-wrapper">
      <button
        ref="addPropertyBtnRef"
        class="add-property-btn"
        type="button"
        @click.stop="onAddPropertyClick"
      >
        + Property
      </button>
      <HandoffPropertyPicker
        :open="propertyPickerOpen"
        :available="availableProps"
        :anchor-el="addPropertyBtnRef"
        @pick="onPickProperty"
        @pick-all="onPickAll"
        @pick-custom="onPickCustom"
        @update:open="propertyPickerOpen = $event"
      />
    </div>
  </div>
</template>

<style scoped>
.section-block {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px;
  background: rgb(255 255 255 / 0.04);
  border: 1px solid rgb(255 255 255 / 0.07);
  border-radius: var(--ag-radius-lg, 8px);
}

/* --- Header --- */

.section-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.type-pill-wrapper {
  position: relative;
}

.type-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 8px 3px 6px;
  border: none;
  border-radius: var(--ag-radius-pill, 999px);
  background: color-mix(in srgb, var(--pill-color) 18%, transparent);
  color: var(--pill-color);
  cursor: pointer;
  transition: background var(--ag-duration-fast, 150ms) ease;

  &:hover {
    background: color-mix(in srgb, var(--pill-color) 28%, transparent);
  }
}

.type-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
  flex-shrink: 0;
}

.type-text {
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.01em;
}

.type-caret {
  opacity: 0.6;
}

.remove-section {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  padding: 0;
  border: none;
  border-radius: var(--ag-radius-sm, 4px);
  background: transparent;
  color: rgb(255 255 255 / 0.3);
  cursor: pointer;
  transition:
    background var(--ag-duration-fast, 150ms) ease,
    color var(--ag-duration-fast, 150ms) ease;

  &:hover {
    background: rgb(255 255 255 / 0.08);
    color: rgb(255 255 255 / 0.7);
  }
}

/* --- Textarea --- */

.section-textarea {
  width: 100%;
  min-height: 48px;
  max-height: 200px;
  padding: 6px 8px;
  font-size: 12px;
  font-family: inherit;
  line-height: 1.5;
  color: rgb(255 255 255 / 0.88);
  background: transparent;
  border: none;
  border-radius: var(--ag-radius-sm, 4px);
  outline: none;
  resize: none;
  box-sizing: border-box;
  overflow-y: auto;

  &::placeholder {
    color: rgb(255 255 255 / 0.25);
  }

  &:focus {
    background: rgb(255 255 255 / 0.04);
  }
}

/* --- Properties --- */

.properties-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.property-picker-wrapper {
  position: relative;
  align-self: flex-start;
}

.add-property-btn {
  align-self: flex-start;
  padding: 2px 6px;
  font-size: 11px;
  font-weight: 500;
  color: rgb(255 255 255 / 0.4);
  background: transparent;
  border: none;
  border-radius: var(--ag-radius-sm, 4px);
  cursor: pointer;
  transition:
    color var(--ag-duration-fast, 150ms) ease,
    background var(--ag-duration-fast, 150ms) ease;

  &:hover {
    color: rgb(255 255 255 / 0.75);
    background: rgb(255 255 255 / 0.06);
  }
}

/* --- Light theme overrides --- */
[data-agentation-theme='light'] .section-block {
  background: rgb(0 0 0 / 0.03);
  border-color: rgb(0 0 0 / 0.07);
}

[data-agentation-theme='light'] .remove-section {
  color: rgb(0 0 0 / 0.35);

  &:hover {
    background: rgb(0 0 0 / 0.06);
    color: rgb(0 0 0 / 0.7);
  }
}

[data-agentation-theme='light'] .section-textarea {
  color: rgb(0 0 0 / 0.88);

  &::placeholder {
    color: rgb(0 0 0 / 0.3);
  }

  &:focus {
    background: rgb(0 0 0 / 0.03);
  }
}

[data-agentation-theme='light'] .add-property-btn {
  color: rgb(0 0 0 / 0.45);

  &:hover {
    color: rgb(0 0 0 / 0.75);
    background: rgb(0 0 0 / 0.05);
  }
}
</style>
