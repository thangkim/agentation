<script setup lang="ts">
// =============================================================================
// EditSection — titled block of the inspect panel. Sections are separated by
// full-bleed dividers; `collapsible` adds a chevron to the title.
// =============================================================================

import { ref } from 'vue'

const props = defineProps<{
  title: string
  collapsible?: boolean
  /** Starts collapsed (only when collapsible) */
  collapsed?: boolean
}>()

const open = ref(!props.collapsed)
</script>

<template>
  <section class="edit-section">
    <header class="edit-section-header">
      <button
        v-if="collapsible"
        type="button"
        class="edit-section-title is-toggle"
        :aria-expanded="open"
        @click="open = !open"
      >
        {{ title }}
        <svg class="edit-section-chevron" :class="{ 'is-closed': !open }" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M6 9.5L12 15.5L18 9.5" />
        </svg>
      </button>
      <h3 v-else class="edit-section-title">{{ title }}</h3>
      <div class="edit-section-actions">
        <slot name="actions" />
      </div>
    </header>
    <div v-if="open" class="edit-section-body">
      <slot />
    </div>
  </section>
</template>

<style scoped>
.edit-section {
  padding: 12px 16px 14px;
  border-top: 1px solid var(--cp-border);

  &:first-child {
    border-top: none;
  }
}

.edit-section-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 24px;
  margin-bottom: 8px;
}

.edit-section-title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  padding: 0;
  font-family: inherit;
  font-size: 14px;
  font-weight: 600;
  letter-spacing: -0.01em;
  color: var(--cp-text-secondary);
  background: none;
  border: none;

  &.is-toggle {
    cursor: pointer;

    &:hover {
      color: var(--cp-text-primary);
    }
  }
}

.edit-section-chevron {
  width: 14px;
  height: 14px;
  opacity: 0.7;
  transition: transform 0.15s;

  &.is-closed {
    transform: rotate(-90deg);
  }
}

.edit-section-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.edit-section-body {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
</style>
