<script setup lang="ts">
// =============================================================================
// ToolbarMenuList — body of a toolbar menu (Shapes, Send/Copy, Thickness,
// Font size) rendered inside the shared AgentationPanel shell.
// Each row: optional icon or line preview, label, shortcut hint.
// =============================================================================

import type { Component } from 'vue'

export type ToolbarMenuItem = {
  key: string
  label: string
  shortcut?: string
  icon?: Component
  /** Draws a horizontal line of this width (px) instead of an icon. */
  lineWidth?: number
  active?: boolean
  disabled?: boolean
  /** Second line under the label, e.g. why the row is disabled. */
  hint?: string
}

defineProps<{
  title: string
  items: ToolbarMenuItem[]
}>()

const emit = defineEmits<{
  select: [key: string]
}>()
</script>

<template>
  <div class="toolbar-menu" data-agentation-root data-ag-pointer-gestures>
    <p class="toolbar-menu-title">{{ title }}</p>
    <ul class="toolbar-menu-list" role="menu">
      <li v-for="item in items" :key="item.key">
        <button
          type="button"
          role="menuitem"
          class="toolbar-menu-row"
          :data-active="item.active || undefined"
          :disabled="item.disabled"
          @click.stop="emit('select', item.key)"
        >
          <span class="toolbar-menu-glyph">
            <component :is="item.icon" v-if="item.icon" :size="20" />
            <svg v-else-if="item.lineWidth" width="20" height="20" viewBox="0 0 20 20" fill="none">
              <path d="M3 10H17" stroke="currentColor" :stroke-width="Math.min(item.lineWidth, 8)" stroke-linecap="round" />
            </svg>
          </span>
          <span class="toolbar-menu-text">
            <span class="toolbar-menu-label">{{ item.label }}</span>
            <span v-if="item.hint" class="toolbar-menu-hint">{{ item.hint }}</span>
          </span>
          <span v-if="item.shortcut" class="toolbar-menu-key">{{ item.shortcut }}</span>
        </button>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.toolbar-menu {
  padding: 0 var(--ag-space-3, 12px);
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
}

.toolbar-menu-title {
  margin: 0 0 4px;
  padding: 0 4px;
  font-size: 12px;
  line-height: 20px;
  font-weight: 500;
  color: rgb(255 255 255 / 0.5);

  [data-agentation-theme="light"] & {
    color: rgb(0 0 0 / 0.5);
  }
}

.toolbar-menu-list {
  display: flex;
  flex-direction: column;
  gap: 1px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.toolbar-menu-row {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-height: 30px;
  padding: 4px;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: rgb(255 255 255 / 0.85);
  font: inherit;
  font-size: 13px;
  line-height: 18px;
  text-align: left;
  cursor: pointer;
  transition: background-color 0.15s ease, color 0.15s ease;

  &:hover:not(:disabled) {
    background: rgb(255 255 255 / 0.08);
    color: #fff;
  }

  &[data-active] {
    color: var(--agentation-color-blue);
    background: color-mix(in srgb, var(--agentation-color-blue) 18%, transparent);
  }

  &:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  [data-agentation-theme="light"] & {
    color: rgb(0 0 0 / 0.8);

    &:hover:not(:disabled) {
      background: rgb(0 0 0 / 0.05);
      color: rgb(0 0 0 / 0.9);
    }

    &[data-active] {
      color: var(--agentation-color-blue);
      background: color-mix(in srgb, var(--agentation-color-blue) 12%, transparent);
    }
  }
}

.toolbar-menu-glyph {
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  width: 20px;
  height: 20px;
}

.toolbar-menu-text {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-width: 0;
}

.toolbar-menu-hint {
  font-size: 11px;
  line-height: 15px;
  color: rgb(255 255 255 / 0.45);

  [data-agentation-theme="light"] & {
    color: rgb(0 0 0 / 0.45);
  }
}

.toolbar-menu-key {
  flex-shrink: 0;
  padding-right: 4px;
  font-size: 11px;
  opacity: 0.5;
}
</style>
