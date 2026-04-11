<script setup lang="ts">
// =============================================================================
// CopyHistoryDropdown — Shows past copy operations with one-click restore
// =============================================================================

import { ref, computed, onMounted, onUnmounted } from 'vue'
import type { CopyHistoryItem } from '../utils/storage'

const props = defineProps<{
  history: CopyHistoryItem[]
  isVisible: boolean
  isDarkMode: boolean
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
  setTimeout(() => { restoredId.value = null }, 1500)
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

// Close on click outside
const dropdownRef = ref<HTMLElement | null>(null)

function handleClickOutside(e: MouseEvent) {
  if (!props.isVisible) return
  const target = e.target as HTMLElement
  if (dropdownRef.value && !dropdownRef.value.contains(target)) {
    // Don't close if clicking the history button itself (parent handles toggle)
    if (target.closest('[data-history-button]')) return
    emit('close')
  }
}

onMounted(() => document.addEventListener('pointerdown', handleClickOutside, true))
onUnmounted(() => document.removeEventListener('pointerdown', handleClickOutside, true))

const isEmpty = computed(() => props.history.length === 0)
</script>

<template>
  <div
    v-if="isVisible"
    ref="dropdownRef"
    :class="['history-dropdown', toolbarNearBottom ? 'below' : 'above']"
    data-agentation-root
  >
    <div class="history-header">
      <span class="history-title">Copy history</span>
      <button
        v-if="!isEmpty"
        class="history-clear-btn"
        @click.stop="emit('clear-all')"
      >
        Clear all
      </button>
    </div>

    <div v-if="isEmpty" class="history-empty">
      No copy history yet
    </div>

    <div v-else class="history-list">
      <div
        v-for="item in history"
        :key="item.id"
        class="history-item"
        @click="handleRestore(item.id)"
      >
        <div class="history-item-main">
          <span class="history-item-summary">{{ item.summary }}</span>
          <span class="history-item-time">{{ formatRelativeTime(item.timestamp) }}</span>
        </div>
        <div class="history-item-meta">
          <span v-if="item.annotationCount > 0" class="history-badge">
            {{ item.annotationCount }} ann.
          </span>
          <span v-if="item.placementCount > 0" class="history-badge">
            {{ item.placementCount }} plc.
          </span>
          <span v-if="item.hasRearrange" class="history-badge">rearr.</span>
        </div>
        <!-- Restored feedback overlay -->
        <div
          v-if="restoredId === item.id"
          class="history-item-restored"
        >
          Copied!
        </div>
        <button
          class="history-item-delete"
          title="Delete"
          @click.stop="emit('delete', item.id)"
        >
          &times;
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.history-dropdown {
  position: absolute;
  right: 0;
  width: 280px;
  max-height: 320px;
  background: rgba(28, 28, 30, 0.95);
  backdrop-filter: blur(20px);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 12px;
  overflow: hidden;
  z-index: 10;
  box-shadow: 0 8px 32px rgba(0, 0, 0, 0.4);
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
  font-size: 12px;
  color: rgba(255, 255, 255, 0.9);
}

.history-dropdown.above {
  bottom: calc(100% + 8px);
}

.history-dropdown.below {
  top: calc(100% + 8px);
}

.history-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 12px 8px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
}

.history-title {
  font-weight: 600;
  font-size: 11px;
  text-transform: uppercase;
  letter-spacing: 0.5px;
  color: rgba(255, 255, 255, 0.5);
}

.history-clear-btn {
  background: none;
  border: none;
  color: rgba(255, 100, 100, 0.7);
  font-size: 11px;
  cursor: pointer;
  padding: 2px 6px;
  border-radius: 4px;
  transition: background 0.15s, color 0.15s;
}

.history-clear-btn:hover {
  background: rgba(255, 100, 100, 0.15);
  color: rgba(255, 100, 100, 0.9);
}

.history-empty {
  padding: 24px 12px;
  text-align: center;
  color: rgba(255, 255, 255, 0.35);
  font-size: 12px;
}

.history-list {
  overflow-y: auto;
  max-height: 270px;
  padding: 4px;
}

.history-item {
  position: relative;
  padding: 8px 28px 8px 10px;
  border-radius: 8px;
  cursor: pointer;
  transition: background 0.15s;
}

.history-item:hover {
  background: rgba(255, 255, 255, 0.08);
}

.history-item-main {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 8px;
}

.history-item-summary {
  flex: 1;
  font-size: 12px;
  line-height: 1.4;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.history-item-time {
  flex-shrink: 0;
  font-size: 10px;
  color: rgba(255, 255, 255, 0.35);
  white-space: nowrap;
}

.history-item-meta {
  display: flex;
  gap: 4px;
  margin-top: 4px;
}

.history-badge {
  font-size: 10px;
  padding: 1px 5px;
  border-radius: 4px;
  background: rgba(255, 255, 255, 0.08);
  color: rgba(255, 255, 255, 0.45);
}

.history-item-restored {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(52, 199, 89, 0.2);
  border-radius: 8px;
  color: rgba(52, 199, 89, 0.9);
  font-weight: 600;
  font-size: 12px;
  animation: fadeInOut 1.5s ease;
  pointer-events: none;
}

@keyframes fadeInOut {
  0% { opacity: 0; }
  15% { opacity: 1; }
  70% { opacity: 1; }
  100% { opacity: 0; }
}

.history-item-delete {
  position: absolute;
  right: 6px;
  top: 50%;
  transform: translateY(-50%);
  background: none;
  border: none;
  color: rgba(255, 255, 255, 0.25);
  font-size: 16px;
  cursor: pointer;
  padding: 2px 4px;
  border-radius: 4px;
  opacity: 0;
  transition: opacity 0.15s, color 0.15s, background 0.15s;
  line-height: 1;
}

.history-item:hover .history-item-delete {
  opacity: 1;
}

.history-item-delete:hover {
  color: rgba(255, 100, 100, 0.9);
  background: rgba(255, 100, 100, 0.15);
}
</style>
