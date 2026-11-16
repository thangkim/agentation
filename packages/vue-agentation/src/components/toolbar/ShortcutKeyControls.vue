<script setup lang="ts">
// =============================================================================
// ShortcutKeyControls — one shortcut's key button plus its remove and reset
// buttons. Recording state is owned by the page, so only one key records at a
// time; this component only displays and reports clicks.
// =============================================================================

import { useShortcutBindings, type ShortcutId } from '../../composables/use-shortcut-bindings'

defineProps<{
  id: ShortcutId
  label: string
  recording: boolean
}>()

const emit = defineEmits<{
  record: []
  remove: []
  reset: []
}>()

const bindings = useShortcutBindings()
</script>

<template>
  <span class="shortcut-controls">
    <button
      type="button"
      :class="['shortcut-key', { recording, unassigned: !bindings.bindingOf(id) && !recording }]"
      :data-shortcut-key="id"
      :aria-label="`Change shortcut for ${label}`"
      @click="emit('record')"
    >
      {{ recording ? 'Press a key' : bindings.label(id) || 'None' }}
    </button>
    <button
      type="button"
      class="shortcut-icon-button"
      :disabled="!bindings.bindingOf(id)"
      :aria-label="`Remove shortcut for ${label}`"
      title="Remove shortcut"
      @click="emit('remove')"
    >
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
        <path d="M4.5 4.5l7 7M11.5 4.5l-7 7" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
      </svg>
    </button>
    <button
      type="button"
      class="shortcut-icon-button"
      :disabled="!bindings.isCustom(id)"
      :aria-label="`Reset shortcut for ${label}`"
      title="Reset to default"
      @click="emit('reset')"
    >
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
        <path d="M3.5 8a4.5 4.5 0 1 0 1.4-3.25" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
        <path d="M3 2.75v2.5h2.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
      </svg>
    </button>
  </span>
</template>

<style scoped>
.shortcut-controls {
  display: flex;
  align-items: center;
  flex-shrink: 0;
  gap: 2px;
}

.shortcut-key {
  min-width: 52px;
  height: 22px;
  margin-right: 2px;
  padding: 0 8px;
  border: 1px solid rgb(255 255 255 / 0.15);
  border-radius: 6px;
  background: transparent;
  font-family: inherit;
  font-size: 12px;
  line-height: 20px;
  color: rgb(255 255 255 / 0.85);
  white-space: nowrap;
  cursor: pointer;
  transition: border-color 0.15s ease, color 0.15s ease;

  &:hover {
    border-color: rgb(255 255 255 / 0.35);
  }

  &.unassigned {
    color: rgb(255 255 255 / 0.4);
  }

  &.recording {
    border-color: var(--agentation-color-blue, #3c82f7);
    color: var(--agentation-color-blue, #3c82f7);
  }

  [data-agentation-theme="light"] & {
    border-color: rgb(0 0 0 / 0.15);
    color: rgba(0, 0, 0, 0.8);

    &:hover {
      border-color: rgb(0 0 0 / 0.35);
    }

    &.unassigned {
      color: rgba(0, 0, 0, 0.4);
    }

    &.recording {
      border-color: var(--agentation-color-blue, #3c82f7);
      color: var(--agentation-color-blue, #3c82f7);
    }
  }
}

.shortcut-icon-button {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 22px;
  padding: 0;
  border: none;
  background: transparent;
  color: rgb(255 255 255 / 0.55);
  cursor: pointer;
  transition: color 0.15s ease;

  &:hover:not(:disabled) {
    color: #fff;
  }

  &:disabled {
    opacity: 0.3;
    cursor: default;
  }

  [data-agentation-theme="light"] & {
    color: rgba(0, 0, 0, 0.5);

    &:hover:not(:disabled) {
      color: rgba(0, 0, 0, 0.85);
    }
  }
}
</style>
