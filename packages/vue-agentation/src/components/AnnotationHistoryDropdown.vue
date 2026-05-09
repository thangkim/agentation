<script setup lang="ts">
// =============================================================================
// AnnotationHistoryDropdown — content for the history panel.
// Chrome + animation come from AgentationPanel; this renders only the inner
// header / list / actions and uses local class names + scoped CSS.
// =============================================================================

import { ref, computed } from 'vue'
import type { AnnotationHistoryItem } from '../utils/storage'

const props = defineProps<{
  history: AnnotationHistoryItem[]
  /** Current annotation count — shown in the restore confirmation prompt. */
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
  if (props.currentAnnotationCount > 0) {
    confirmingRestoreId.value = confirmingRestoreId.value === id ? null : id
    return
  }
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

const isEmpty = computed(() => props.history.length === 0)
</script>

<template>
  <div class="history-dropdown" data-agentation-root>
    <!-- Header -->
    <div class="history-header">
      <span class="history-title">Annotation history</span>
      <button
        v-if="!isEmpty"
        class="history-clear"
        @click.stop="emit('clear-all')"
      >Clear all</button>
    </div>

    <div class="history-divider" />

    <!-- Content -->
    <div class="history-list">
      <div v-if="isEmpty" class="history-empty">
        <span class="history-label">No annotation history yet</span>
      </div>

      <div v-for="item in history" :key="item.id" class="history-item">
        <div class="history-row">
          <span class="history-summary" :title="item.summary">{{ item.summary }}</span>
          <span class="history-time">{{ formatRelativeTime(item.timestamp) }}</span>

          <!-- Copy -->
          <button
            v-if="item.annotations.length > 0"
            class="history-action"
            title="Copy to clipboard"
            @click.stop="handleCopy(item.id)"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
              <g :class="['ag-icon-state', copiedId === item.id ? 'ag-hidden-scaled' : 'ag-visible-scaled']">
                <path d="M4.75 11.25C4.75 10.4216 5.42157 9.75 6.25 9.75H12.75C13.5784 9.75 14.25 10.4216 14.25 11.25V17.75C14.25 18.5784 13.5784 19.25 12.75 19.25H6.25C5.42157 19.25 4.75 18.5784 4.75 17.75V11.25Z" stroke="currentColor" stroke-width="1.5" />
                <path d="M17.25 14.25H17.75C18.5784 14.25 19.25 13.5784 19.25 12.75V6.25C19.25 5.42157 18.5784 4.75 17.75 4.75H11.25C10.4216 4.75 9.75 5.42157 9.75 6.25V6.75" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
              </g>
              <g :class="['ag-icon-state', copiedId === item.id ? 'ag-visible-scaled' : 'ag-hidden-scaled']">
                <path d="M12 20C7.58172 20 4 16.4182 4 12C4 7.58172 7.58172 4 12 4C16.4182 4 20 7.58172 20 12C20 16.4182 16.4182 20 12 20Z" stroke="var(--agentation-color-green)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
                <path d="M15 10L11 14.25L9.25 12.25" stroke="var(--agentation-color-green)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
              </g>
            </svg>
          </button>

          <!-- Restore -->
          <button
            v-if="item.annotations.length > 0"
            class="history-action"
            :title="`Restore ${item.annotations.length} annotation${item.annotations.length > 1 ? 's' : ''}`"
            @click.stop="handleRestoreClick(item.id)"
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <polyline points="1 4 1 10 7 10" />
              <path d="M3.51 15a9 9 0 102.13-9.36L1 10" />
            </svg>
          </button>

          <!-- Delete -->
          <button
            class="history-action history-action-danger"
            title="Delete"
            @click.stop="emit('delete', item.id)"
          >
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        <!-- Restore confirmation row -->
        <div v-if="confirmingRestoreId === item.id" class="history-confirm">
          <span class="history-confirm-text">
            Replace {{ currentAnnotationCount }} current annotation{{ currentAnnotationCount > 1 ? 's' : '' }}?
          </span>
          <button class="history-confirm-yes" @click.stop="confirmRestore(item.id)">Yes</button>
          <button class="history-confirm-no" @click.stop="cancelRestore">No</button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
/* Outer wrapper is a layout-only div — chrome (bg/radius/shadow/font) and
   horizontal padding live in AgentationPanel. */
.history-dropdown {
  padding: 0 var(--ag-space-4);
}

.history-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: var(--ag-space-6);
}

.history-title {
  font-size: 0.8125rem;
  font-weight: 600;
  letter-spacing: -0.0094em;
  color: #fff;

  [data-agentation-theme="light"] & {
    color: #E5484D;
  }
}

.history-clear {
  background: transparent;
  border: none;
  cursor: pointer;
  font-family: inherit;
  font-size: 11px;
  font-weight: 400;
  letter-spacing: -0.0094em;
  color: rgb(255 255 255 / 0.4);
  margin-left: auto;

  [data-agentation-theme="light"] & {
    color: rgb(0 0 0 / 0.4);
  }
}

.history-divider {
  margin-block: var(--ag-space-2);
  width: 100%;
  height: 1px;
  background-color: rgb(255 255 255 / 0.07);

  [data-agentation-theme="light"] & {
    background-color: rgb(26 26 26 / 0.07);
  }
}

.history-list {
  max-height: 320px;
  overflow-y: auto;
}

.history-empty {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0.75rem 0;
}

.history-item {
  position: relative;
}

.history-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  min-height: 28px;
}

.history-summary {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
  line-height: 20px;
  font-weight: 400;
  color: rgb(255 255 255 / 0.5);

  [data-agentation-theme="light"] & {
    color: rgb(0 0 0 / 0.5);
  }
}

.history-label {
  font-size: 13px;
  color: rgb(255 255 255 / 0.5);

  [data-agentation-theme="light"] & {
    color: rgb(0 0 0 / 0.5);
  }
}

.history-time {
  flex-shrink: 0;
  font-size: 10px;
  color: rgb(255 255 255 / 0.4);

  [data-agentation-theme="light"] & {
    color: rgb(0 0 0 / 0.4);
  }
}

.history-action {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border: none;
  border-radius: 5px;
  background: transparent;
  color: rgb(255 255 255 / 0.4);
  cursor: pointer;
  transition:
    background var(--ag-duration-fast) ease,
    color var(--ag-duration-fast) ease;

  &:hover {
    background: rgb(255 255 255 / 0.1);
    color: rgb(255 255 255 / 0.85);
  }

  [data-agentation-theme="light"] & {
    color: rgb(0 0 0 / 0.4);

    &:hover {
      background: rgb(0 0 0 / 0.06);
      color: rgb(0 0 0 / 0.7);
    }
  }
}

.history-action-danger {
  color: rgb(255 255 255 / 0.25);

  &:hover {
    background: rgb(255 80 80 / 0.12);
    color: rgb(255 100 100 / 0.9);
  }

  [data-agentation-theme="light"] & {
    color: rgb(0 0 0 / 0.25);

    &:hover {
      background: rgb(220 60 60 / 0.1);
      color: rgb(200 50 50 / 0.95);
    }
  }
}

.history-confirm {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px 0 6px;
  font-size: 11px;
}

.history-confirm-text {
  color: rgb(255 180 80 / 0.9);
  flex: 1;
  line-height: 1.3;
}

.history-confirm-yes,
.history-confirm-no {
  padding: 2px 8px;
  border: none;
  border-radius: 4px;
  font-size: 11px;
  font-family: inherit;
  cursor: pointer;
  transition: background var(--ag-duration-fast) ease;
}

.history-confirm-yes {
  background: rgb(255 180 80 / 0.2);
  color: rgb(255 200 120 / 0.95);
  font-weight: 500;

  &:hover {
    background: rgb(255 180 80 / 0.35);
  }
}

.history-confirm-no {
  background: rgb(255 255 255 / 0.06);
  color: rgb(255 255 255 / 0.5);
  font-weight: 400;

  &:hover {
    background: rgb(255 255 255 / 0.12);
  }
}
</style>
