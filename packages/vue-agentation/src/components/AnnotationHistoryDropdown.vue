<script setup lang="ts">
// =============================================================================
// AnnotationHistoryDropdown — Reuses settings-panel structure and SCSS module
// =============================================================================
// Rendered inside AgentationToolbar as sibling of SettingsPanel.
// Uses identical container/layout classes for consistent design.
// Each history item has separate Copy (clipboard) and Restore (annotations) buttons.

import { ref, computed, onMounted, onUnmounted } from 'vue'
import type { AnnotationHistoryItem } from '../utils/storage'
import styles from '../styles/settings-panel.module.scss'
import iconStyles from '../styles/icon-transitions.module.scss'

const props = defineProps<{
  history: AnnotationHistoryItem[]
  isVisible: boolean
  toolbarNearBottom: boolean
  /** Current annotation count — shown in restore confirmation */
  currentAnnotationCount: number
}>()

const emit = defineEmits<{
  copy: [id: string]
  restore: [id: string]
  delete: [id: string]
  'clear-all': []
  close: []
}>()

const copiedId = ref<string | null>(null)
const confirmingRestoreId = ref<string | null>(null)

function handleCopy(id: string) {
  emit('copy', id)
  confirmingRestoreId.value = null
  copiedId.value = id
  setTimeout(() => { copiedId.value = null }, 2000)
}

function handleRestoreClick(id: string) {
  // If there are current annotations, ask for confirmation first
  if (props.currentAnnotationCount > 0) {
    confirmingRestoreId.value = confirmingRestoreId.value === id ? null : id
    return
  }
  // No current annotations — restore directly
  confirmRestore(id)
}

function confirmRestore(id: string) {
  confirmingRestoreId.value = null
  emit('restore', id)
}

function cancelRestore() {
  confirmingRestoreId.value = null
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
          <span :class="styles.settingsBrand">Annotation history</span>
          <button
            v-if="!isEmpty"
            :class="styles.settingsVersion"
            style="cursor: pointer;"
            @click.stop="emit('clear-all')"
          >Clear all</button>
        </div>

        <div :class="styles.divider" />

        <!-- Content section -->
        <div :class="styles.settingsSection" style="max-height: 320px; overflow-y: auto;">

          <!-- Empty state -->
          <div v-if="isEmpty" :class="styles.settingsRow" style="justify-content: center; padding: 0.75rem 0;">
            <span :class="styles.settingsLabel">No annotation history yet</span>
          </div>

          <!-- History items -->
          <div
            v-for="item in history"
            :key="item.id"
            style="position: relative;"
          >
            <!-- Main row: summary + time + action buttons -->
            <div
              :class="styles.settingsRow"
              style="gap: 6px; min-height: 28px;"
            >
              <!-- Summary text -->
              <span
                :class="styles.settingsLabel"
                style="flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px;"
                :title="item.summary"
              >
                {{ item.summary }}
              </span>

              <!-- Relative time -->
              <span :class="styles.settingsVersion" style="flex-shrink: 0; font-size: 10px;">
                {{ formatRelativeTime(item.timestamp) }}
              </span>

              <!-- Copy to clipboard — exact same animated icon as toolbar -->
              <button
                v-if="item.fullOutput"
                style="flex-shrink: 0; display: flex; align-items: center; justify-content: center; width: 22px; height: 22px; border: none; border-radius: 5px; background: transparent; color: rgba(255,255,255,0.4); cursor: pointer; transition: background 0.15s, color 0.15s;"
                title="Copy to clipboard"
                @click.stop="handleCopy(item.id)"
                @mouseenter="($event.target as HTMLElement).style.background = 'rgba(255,255,255,0.1)'; ($event.target as HTMLElement).style.color = 'rgba(255,255,255,0.85)'"
                @mouseleave="($event.target as HTMLElement).style.background = 'transparent'; ($event.target as HTMLElement).style.color = 'rgba(255,255,255,0.4)'"
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
                  <g :class="[iconStyles.iconState, copiedId === item.id ? iconStyles.hiddenScaled : iconStyles.visibleScaled]">
                    <path d="M4.75 11.25C4.75 10.4216 5.42157 9.75 6.25 9.75H12.75C13.5784 9.75 14.25 10.4216 14.25 11.25V17.75C14.25 18.5784 13.5784 19.25 12.75 19.25H6.25C5.42157 19.25 4.75 18.5784 4.75 17.75V11.25Z" stroke="currentColor" stroke-width="1.5" />
                    <path d="M17.25 14.25H17.75C18.5784 14.25 19.25 13.5784 19.25 12.75V6.25C19.25 5.42157 18.5784 4.75 17.75 4.75H11.25C10.4216 4.75 9.75 5.42157 9.75 6.25V6.75" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
                  </g>
                  <g :class="[iconStyles.iconState, copiedId === item.id ? iconStyles.visibleScaled : iconStyles.hiddenScaled]">
                    <path d="M12 20C7.58172 20 4 16.4182 4 12C4 7.58172 7.58172 4 12 4C16.4182 4 20 7.58172 20 12C20 16.4182 16.4182 20 12 20Z" stroke="var(--agentation-color-green)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
                    <path d="M15 10L11 14.25L9.25 12.25" stroke="var(--agentation-color-green)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
                  </g>
                </svg>
              </button>

              <!-- Restore annotations button -->
              <button
                v-if="item.annotations.length > 0"
                style="flex-shrink: 0; display: flex; align-items: center; justify-content: center; width: 22px; height: 22px; border: none; border-radius: 5px; background: transparent; color: rgba(255,255,255,0.4); cursor: pointer; transition: background 0.15s, color 0.15s;"
                :title="`Restore ${item.annotations.length} annotation${item.annotations.length > 1 ? 's' : ''}`"
                @click.stop="handleRestoreClick(item.id)"
                @mouseenter="($event.target as HTMLElement).style.background = 'rgba(255,255,255,0.1)'; ($event.target as HTMLElement).style.color = 'rgba(255,255,255,0.85)'"
                @mouseleave="($event.target as HTMLElement).style.background = 'transparent'; ($event.target as HTMLElement).style.color = 'rgba(255,255,255,0.4)'"
              >
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <polyline points="1 4 1 10 7 10" />
                  <path d="M3.51 15a9 9 0 102.13-9.36L1 10" />
                </svg>
              </button>

              <!-- Delete button -->
              <button
                style="flex-shrink: 0; display: flex; align-items: center; justify-content: center; width: 22px; height: 22px; border: none; border-radius: 5px; background: transparent; color: rgba(255,255,255,0.25); cursor: pointer; transition: background 0.15s, color 0.15s;"
                title="Delete"
                @click.stop="emit('delete', item.id)"
                @mouseenter="($event.target as HTMLElement).style.background = 'rgba(255,80,80,0.12)'; ($event.target as HTMLElement).style.color = 'rgba(255,100,100,0.9)'"
                @mouseleave="($event.target as HTMLElement).style.background = 'transparent'; ($event.target as HTMLElement).style.color = 'rgba(255,255,255,0.25)'"
              >
                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>

            <!-- Restore confirmation row (slides in below the item) -->
            <div
              v-if="confirmingRestoreId === item.id"
              style="display: flex; align-items: center; gap: 6px; padding: 4px 0 6px; font-size: 11px;"
            >
              <span style="color: rgba(255,180,80,0.9); flex: 1; line-height: 1.3;">
                Replace {{ currentAnnotationCount }} current annotation{{ currentAnnotationCount > 1 ? 's' : '' }}?
              </span>
              <button
                style="padding: 2px 8px; border: none; border-radius: 4px; background: rgba(255,180,80,0.2); color: rgba(255,200,120,0.95); font-size: 11px; font-weight: 500; cursor: pointer; transition: background 0.15s;"
                @click.stop="confirmRestore(item.id)"
                @mouseenter="($event.target as HTMLElement).style.background = 'rgba(255,180,80,0.35)'"
                @mouseleave="($event.target as HTMLElement).style.background = 'rgba(255,180,80,0.2)'"
              >Yes</button>
              <button
                style="padding: 2px 8px; border: none; border-radius: 4px; background: rgba(255,255,255,0.06); color: rgba(255,255,255,0.5); font-size: 11px; font-weight: 400; cursor: pointer; transition: background 0.15s;"
                @click.stop="cancelRestore"
                @mouseenter="($event.target as HTMLElement).style.background = 'rgba(255,255,255,0.12)'"
                @mouseleave="($event.target as HTMLElement).style.background = 'rgba(255,255,255,0.06)'"
              >No</button>
            </div>

          </div>
        </div>
      </div>
    </div>
  </div>
</template>
