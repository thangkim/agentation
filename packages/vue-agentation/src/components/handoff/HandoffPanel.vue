<script setup lang="ts">
// =============================================================================
// HandoffPanel — content for the handoff dropdown.
// Chrome + animation come from AgentationPanel; this renders only the inner
// header / list / footer and uses local class names + scoped CSS.
//
// Mirrors AnnotationHistoryDropdown.vue 1:1 (per phase 7 red-team M15):
//   - same row chrome, hover-action SVG state-swap, inline-confirm pattern
//   - swapped data bindings: HandoffNote in place of AnnotationHistoryItem
// =============================================================================

import { ref, computed } from 'vue'
import type { HandoffNote } from '../../handoff/types'
import { dominantSectionTone, dominantSectionType } from '../../handoff/section-tone'
import AgentationTooltip from '../AgentationTooltip.vue'
import FloatingAnchoredMenu from '../FloatingAnchoredMenu.vue'
import FloatingMenuItem from '../FloatingMenuItem.vue'

const props = defineProps<{
  notes: HandoffNote[]
  /** Note ids whose target selector no longer resolves to a DOM element.
   *  Comes from useHandoffStaleness in Agentation.vue. Rows for stale ids
   *  render greyed + with a "stale" badge so the user can tell their target
   *  vanished (route change, conditional render, etc). */
  staleIds?: ReadonlySet<string>
}>()

function isStale(id: string): boolean {
  return props.staleIds?.has(id) ?? false
}

const emit = defineEmits<{
  jump: [id: string]
  'copy-spec': [id: string]
  'export-bands': [id: string]
  'export-screenshot': [id: string]
  delete: [id: string]
  'clear-all': []
  'copy-packet': []
}>()

const copiedId = ref<string | null>(null)
const exportingId = ref<string | null>(null)
const confirmingClearAll = ref(false)

// Export menu — single shared FloatingAnchoredMenu for all rows
const exportMenuNoteId = ref<string | null>(null)
const exportMenuAnchor = ref<HTMLElement | null>(null)

function toggleExportMenu(id: string, event: MouseEvent) {
  if (exportMenuNoteId.value === id) {
    exportMenuNoteId.value = null
    exportMenuAnchor.value = null
  } else {
    exportMenuNoteId.value = id
    exportMenuAnchor.value = event.currentTarget as HTMLElement
  }
}

function handleExportMenuSelect(index: number) {
  const id = exportMenuNoteId.value
  if (!id) return
  exportMenuNoteId.value = null
  exportMenuAnchor.value = null
  if (index === 0) emit('export-screenshot', id)
  else emit('export-bands', id)
  exportingId.value = id
  setTimeout(() => { exportingId.value = null }, 2500)
}

function handleCopy(id: string) {
  emit('copy-spec', id)
  copiedId.value = id
  setTimeout(() => { copiedId.value = null }, 2000)
}

function handleClearAllClick() {
  if (props.notes.length === 0) return
  confirmingClearAll.value = !confirmingClearAll.value
}

function confirmClearAll() {
  confirmingClearAll.value = false
  emit('clear-all')
}

function cancelClearAll() {
  confirmingClearAll.value = false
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

function summaryFor(note: HandoffNote): string {
  const name = note.element.elementName || note.element.tagName || 'element'
  const firstBody = note.sections.find((s) => s.body.trim().length > 0)?.body.trim()
  if (firstBody) {
    const truncated = firstBody.length > 60 ? `${firstBody.slice(0, 60)}…` : firstBody
    return `${name} — ${truncated}`
  }
  return name
}

const isEmpty = computed(() => props.notes.length === 0)
</script>

<template>
  <div class="handoff-panel" data-agentation-root>
    <!-- Header -->
    <div class="handoff-header">
      <span class="handoff-title">Handoff</span>
      <span class="handoff-status">Local draft</span>
      <span v-if="!isEmpty" class="handoff-count">
        {{ notes.length }} {{ notes.length === 1 ? 'item' : 'items' }}
      </span>
      <button
        v-if="!isEmpty"
        class="handoff-clear"
        @click.stop="handleClearAllClick"
      >Clear all</button>
    </div>

    <div class="handoff-divider" />

    <!-- Content -->
    <div class="handoff-list">
      <div v-if="isEmpty" class="handoff-empty">
        <span class="handoff-label">No handoff notes yet</span>
      </div>

      <div
        v-for="note in notes"
        :key="note.id"
        class="handoff-item"
        :class="{ 'handoff-item--stale': isStale(note.id) }"
      >
        <div class="handoff-row">
          <span
            class="handoff-tone"
            :style="{ background: dominantSectionTone(note) }"
            :title="dominantSectionType(note)"
          />
          <span class="handoff-summary" :title="summaryFor(note)">{{ summaryFor(note) }}</span>
          <span
            v-if="isStale(note.id)"
            class="handoff-stale-badge"
            title="Target element no longer in the DOM — note still saved, marker hidden until it returns"
          >stale</span>
          <span class="handoff-time">{{ formatRelativeTime(note.createdAt) }}</span>

          <!-- Jump to element -->
          <AgentationTooltip content="Jump to element" placement="top" :delay="200">
            <button
              class="handoff-action"
              @click.stop="emit('jump', note.id)"
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <circle cx="12" cy="12" r="7.5" />
                <circle cx="12" cy="12" r="1.5" fill="currentColor" />
                <path d="M12 2v3M12 19v3M2 12h3M19 12h3" />
              </svg>
            </button>
          </AgentationTooltip>

          <!-- Copy note (intent + properties + spec) -->
          <AgentationTooltip content="Copy note" placement="top" :delay="200">
            <button
              class="handoff-action"
              @click.stop="handleCopy(note.id)"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none">
                <g :class="['ag-icon-state', copiedId === note.id ? 'ag-hidden-scaled' : 'ag-visible-scaled']">
                  <path d="M4.75 11.25C4.75 10.4216 5.42157 9.75 6.25 9.75H12.75C13.5784 9.75 14.25 10.4216 14.25 11.25V17.75C14.25 18.5784 13.5784 19.25 12.75 19.25H6.25C5.42157 19.25 4.75 18.5784 4.75 17.75V11.25Z" stroke="currentColor" stroke-width="1.5" />
                  <path d="M17.25 14.25H17.75C18.5784 14.25 19.25 13.5784 19.25 12.75V6.25C19.25 5.42157 18.5784 4.75 17.75 4.75H11.25C10.4216 4.75 9.75 5.42157 9.75 6.25V6.75" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
                </g>
                <g :class="['ag-icon-state', copiedId === note.id ? 'ag-visible-scaled' : 'ag-hidden-scaled']">
                  <path d="M12 20C7.58172 20 4 16.4182 4 12C4 7.58172 7.58172 4 12 4C16.4182 4 20 7.58172 20 12C20 16.4182 16.4182 20 12 20Z" stroke="var(--agentation-color-green)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
                  <path d="M15 10L11 14.25L9.25 12.25" stroke="var(--agentation-color-green)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
                </g>
              </svg>
            </button>
          </AgentationTooltip>

          <!-- Export screenshot (opens menu: clean / with spacing) -->
          <AgentationTooltip content="Export screenshot" placement="top" :delay="200">
            <button
              class="handoff-action"
              :class="{ 'handoff-action--active': exportMenuNoteId === note.id }"
              @click.stop="toggleExportMenu(note.id, $event)"
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <g :class="['ag-icon-state', exportingId === note.id ? 'ag-hidden-scaled' : 'ag-visible-scaled']">
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                  <polyline points="7 10 12 15 17 10" />
                  <line x1="12" y1="15" x2="12" y2="3" />
                </g>
                <g :class="['ag-icon-state', exportingId === note.id ? 'ag-visible-scaled' : 'ag-hidden-scaled']">
                  <path d="M12 20C7.58172 20 4 16.4182 4 12C4 7.58172 7.58172 4 12 4C16.4182 4 20 7.58172 20 12C20 16.4182 16.4182 20 12 20Z" stroke="var(--agentation-color-green)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
                  <path d="M15 10L11 14.25L9.25 12.25" stroke="var(--agentation-color-green)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
                </g>
              </svg>
            </button>
          </AgentationTooltip>

          <!-- Delete -->
          <AgentationTooltip content="Delete" placement="top" :delay="200">
            <button
              class="handoff-action handoff-action-danger"
              @click.stop="emit('delete', note.id)"
            >
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round">
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            </button>
          </AgentationTooltip>
        </div>
      </div>

      <!-- Clear-all confirmation row -->
      <div v-if="confirmingClearAll" class="handoff-confirm">
        <span class="handoff-confirm-text">
          Clear {{ notes.length }} note{{ notes.length > 1 ? 's' : '' }}?
        </span>
        <button class="handoff-confirm-yes" @click.stop="confirmClearAll">Yes</button>
        <button class="handoff-confirm-no" @click.stop="cancelClearAll">No</button>
      </div>
    </div>

    <!-- Export menu — shared across all rows, teleported to body -->
    <FloatingAnchoredMenu
      :open="exportMenuNoteId !== null"
      :row-count="2"
      :anchor-el="exportMenuAnchor"
      aria-label="Export options"
      @update:open="(v) => { if (!v) { exportMenuNoteId = null; exportMenuAnchor = null } }"
      @select="handleExportMenuSelect"
    >
      <template #default="{ focusedIndex, setFocusedIndex, select }">
        <FloatingMenuItem
          :focused="focusedIndex === 0"
          @mouseenter="setFocusedIndex(0)"
          @click.stop="select(0)"
        >
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <rect x="3" y="3" width="18" height="18" rx="2" />
          </svg>
          Screenshot
        </FloatingMenuItem>
        <FloatingMenuItem
          :focused="focusedIndex === 1"
          @mouseenter="setFocusedIndex(1)"
          @click.stop="select(1)"
        >
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <rect x="3" y="3" width="18" height="18" rx="2" />
            <path d="M3 9h18M3 15h18M9 3v18" />
          </svg>
          With spacing
        </FloatingMenuItem>
      </template>
    </FloatingAnchoredMenu>

    <!-- Footer -->
    <div v-if="!isEmpty" class="handoff-footer">
      <button
        class="handoff-footer-action handoff-footer-primary"
        @click.stop="emit('copy-packet')"
      >Copy packet</button>
    </div>
  </div>
</template>

<style scoped>
.handoff-panel {
  padding: 0 var(--ag-space-4);
}

.handoff-header {
  display: flex;
  align-items: center;
  gap: 6px;
  height: var(--ag-space-6);
}

.handoff-title {
  font-size: 0.8125rem;
  font-weight: 600;
  letter-spacing: -0.0094em;
  color: #fff;

  [data-agentation-theme="light"] & {
    color: #1a1a1a;
  }
}

.handoff-status {
  font-size: 10px;
  padding: 2px 6px;
  border-radius: 999px;
  background: rgb(255 255 255 / 0.08);
  color: rgb(255 255 255 / 0.6);
  font-weight: 500;
  letter-spacing: 0.01em;

  [data-agentation-theme="light"] & {
    background: rgb(0 0 0 / 0.06);
    color: rgb(0 0 0 / 0.55);
  }
}

.handoff-count {
  font-size: 10px;
  color: rgb(255 255 255 / 0.45);

  [data-agentation-theme="light"] & {
    color: rgb(0 0 0 / 0.45);
  }
}

.handoff-clear {
  margin-left: auto;
  background: transparent;
  border: none;
  cursor: pointer;
  font-family: inherit;
  font-size: 11px;
  font-weight: 400;
  letter-spacing: -0.0094em;
  color: rgb(255 255 255 / 0.4);

  [data-agentation-theme="light"] & {
    color: rgb(0 0 0 / 0.4);
  }
}

.handoff-divider {
  margin-block: var(--ag-space-2);
  width: 100%;
  height: 1px;
  background-color: rgb(255 255 255 / 0.07);

  [data-agentation-theme="light"] & {
    background-color: rgb(26 26 26 / 0.07);
  }
}

.handoff-list {
  max-height: 320px;
  overflow-y: auto;
}

.handoff-empty {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0.75rem 0;
}

.handoff-item {
  position: relative;
}

/* Stale row — target element no longer resolves. Note still saved (in case
   element returns later), but tone dot, summary, and time read dimmer so the
   user can tell at a glance. Actions stay full opacity — user may still want
   to copy, export, or delete. */
.handoff-item--stale .handoff-tone,
.handoff-item--stale .handoff-summary,
.handoff-item--stale .handoff-time {
  opacity: 0.45;
}

.handoff-stale-badge {
  flex-shrink: 0;
  padding: 1px 6px;
  border-radius: 8px;
  background: rgb(255 255 255 / 0.08);
  color: rgb(255 255 255 / 0.55);
  font-size: 9px;
  font-weight: 500;
  letter-spacing: 0.02em;
  text-transform: lowercase;
  cursor: help;
}

[data-agentation-theme="light"] .handoff-stale-badge {
  background: rgb(0 0 0 / 0.06);
  color: rgb(0 0 0 / 0.55);
}

.handoff-row {
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 28px;
}

.handoff-tone {
  flex-shrink: 0;
  width: 8px;
  height: 8px;
  border-radius: 50%;
}

.handoff-summary {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
  line-height: 20px;
  font-weight: 400;
  color: rgb(255 255 255 / 0.55);

  [data-agentation-theme="light"] & {
    color: rgb(0 0 0 / 0.55);
  }
}

.handoff-label {
  font-size: 13px;
  color: rgb(255 255 255 / 0.5);

  [data-agentation-theme="light"] & {
    color: rgb(0 0 0 / 0.5);
  }
}

.handoff-time {
  flex-shrink: 0;
  font-size: 10px;
  color: rgb(255 255 255 / 0.4);

  [data-agentation-theme="light"] & {
    color: rgb(0 0 0 / 0.4);
  }
}

.handoff-action {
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

.handoff-action-danger {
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

.handoff-confirm {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px 0 6px;
  font-size: 11px;
}

.handoff-confirm-text {
  color: rgb(255 180 80 / 0.9);
  flex: 1;
  line-height: 1.3;
}

.handoff-confirm-yes,
.handoff-confirm-no {
  padding: 2px 8px;
  border: none;
  border-radius: 4px;
  font-size: 11px;
  font-family: inherit;
  cursor: pointer;
  transition: background var(--ag-duration-fast) ease;
}

.handoff-confirm-yes {
  background: rgb(255 180 80 / 0.2);
  color: rgb(255 200 120 / 0.95);
  font-weight: 500;

  &:hover {
    background: rgb(255 180 80 / 0.35);
  }
}

.handoff-confirm-no {
  background: rgb(255 255 255 / 0.06);
  color: rgb(255 255 255 / 0.5);
  font-weight: 400;

  &:hover {
    background: rgb(255 255 255 / 0.12);
  }
}

.handoff-action--active {
  background: rgb(255 255 255 / 0.12);
  color: rgb(255 255 255 / 0.85);

  [data-agentation-theme="light"] & {
    background: rgb(0 0 0 / 0.08);
    color: rgb(0 0 0 / 0.7);
  }
}

.handoff-footer {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: var(--ag-space-2) 0 0;
  margin-top: var(--ag-space-2);
  border-top: 1px solid rgb(255 255 255 / 0.07);

  [data-agentation-theme="light"] & {
    border-top-color: rgb(26 26 26 / 0.07);
  }
}

.handoff-footer-action {
  flex: 1;
  padding: 5px 10px;
  border: none;
  border-radius: 6px;
  font-family: inherit;
  font-size: 11px;
  font-weight: 500;
  cursor: pointer;
  background: rgb(255 255 255 / 0.06);
  color: rgb(255 255 255 / 0.75);
  transition:
    background var(--ag-duration-fast) ease,
    color var(--ag-duration-fast) ease;

  &:hover {
    background: rgb(255 255 255 / 0.12);
    color: rgb(255 255 255 / 0.95);
  }

  [data-agentation-theme="light"] & {
    background: rgb(0 0 0 / 0.05);
    color: rgb(0 0 0 / 0.7);

    &:hover {
      background: rgb(0 0 0 / 0.08);
      color: rgb(0 0 0 / 0.9);
    }
  }
}

.handoff-footer-primary {
  background: var(--agentation-color-blue, #3c82f7);
  color: #fff;

  &:hover {
    filter: brightness(1.08);
    background: var(--agentation-color-blue, #3c82f7);
    color: #fff;
  }

  [data-agentation-theme="light"] & {
    background: var(--agentation-color-blue, #3c82f7);
    color: #fff;

    &:hover {
      filter: brightness(0.95);
      background: var(--agentation-color-blue, #3c82f7);
      color: #fff;
    }
  }
}
</style>
