<script setup lang="ts">
// =============================================================================
// CopyHistoryDropdown — Reuses settings-panel structure and SCSS module
// =============================================================================
// Rendered inside AgentationToolbar as sibling of SettingsPanel.
// Uses identical container/layout classes for consistent design.

import { ref, computed, onMounted, onUnmounted } from 'vue'
import type { CopyHistoryItem } from '../utils/storage'
import styles from '../styles/settings-panel.module.scss'
import { originalSetTimeout } from '../utils/freeze-animations'

const props = defineProps<{
  history: CopyHistoryItem[]
  isVisible: boolean
  toolbarNearBottom: boolean
}>()

const emit = defineEmits<{
  restore: [id: string]
  delete: [id: string]
  'clear-all': []
  close: []
}>()

const restoredId = ref<string | null>(null)

function handleRestore(id: string) {
  emit('restore', id)
  restoredId.value = id
  originalSetTimeout(() => { restoredId.value = null }, 1500)
}

function formatRelativeTime(timestamp: number): string {
  const diff = Date.now() - timestamp
  const seconds = Math.floor(diff / 1000)
  if (seconds < 60) return 'just now'
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.floor(hours / 24)
  return `${days}d ago`
}

const dropdownRef = ref<HTMLElement | null>(null)

function handleClickOutside(e: MouseEvent) {
  if (!props.isVisible) return
  const target = e.target as HTMLElement
  if (dropdownRef.value && !dropdownRef.value.contains(target)) {
    if (target.closest('[data-history-button]')) return
    emit('close')
  }
}

onMounted(() => document.addEventListener('pointerdown', handleClickOutside, true))
onUnmounted(() => document.removeEventListener('pointerdown', handleClickOutside, true))

const isEmpty = computed(() => props.history.length === 0)
</script>

<template>
  <!-- Same container class as SettingsPanel -->
  <div
    ref="dropdownRef"
    :class="[styles.settingsPanel, isVisible ? styles.enter : styles.exit]"
    :style="toolbarNearBottom ? { bottom: 'auto', top: 'calc(100% + 0.5rem)' } : undefined"
    data-agentation-root
  >
    <div :class="styles.settingsPanelContainer">
      <div :class="styles.settingsPage">

        <!-- Header -->
        <div :class="styles.settingsHeader">
          <span :class="styles.settingsBrand">Copy history</span>
          <button
            v-if="!isEmpty"
            :class="styles.settingsVersion"
            style="cursor: pointer;"
            @click.stop="emit('clear-all')"
          >Clear all</button>
        </div>

        <div :class="styles.divider" />

        <!-- Content section -->
        <div :class="styles.settingsSection" style="max-height: 280px; overflow-y: auto;">

          <!-- Empty state -->
          <div v-if="isEmpty" :class="styles.settingsRow" style="justify-content: center; padding: 0.75rem 0;">
            <span :class="styles.settingsLabel">No copy history yet</span>
          </div>

          <!-- History items -->
          <div
            v-for="item in history"
            :key="item.id"
            :class="styles.settingsRow"
            style="cursor: pointer; position: relative;"
            @click="handleRestore(item.id)"
          >
            <span :class="styles.settingsLabel" style="color: rgba(255,255,255,0.85); flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">
              {{ item.summary }}
            </span>
            <span :class="styles.settingsVersion" style="margin-left: 8px; flex-shrink: 0;">
              {{ formatRelativeTime(item.timestamp) }}
            </span>

            <!-- Restored feedback -->
            <div
              v-if="restoredId === item.id"
              style="position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; background: rgba(52,199,89,0.15); border-radius: 4px; color: var(--agentation-color-green); font-weight: 500; font-size: 11px; pointer-events: none;"
            >Copied!</div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
