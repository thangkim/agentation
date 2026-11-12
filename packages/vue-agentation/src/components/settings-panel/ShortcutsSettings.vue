<script setup lang="ts">
// =============================================================================
// ShortcutsSettings — Settings sub-page to rebind every Agentation key.
// Click a key to record a new one; × leaves the action without a shortcut;
// ↻ restores the default. State lives in use-shortcut-bindings.ts, so the
// toolbar, Draw mode and every tooltip update live.
// =============================================================================

import { computed, onBeforeUnmount, ref } from 'vue'
import {
  SHORTCUTS,
  SHORTCUT_GROUPS,
  comboFromEvent,
  useShortcutBindings,
  type ShortcutDef,
  type ShortcutId,
} from '../../composables/use-shortcut-bindings'

const emit = defineEmits<{
  back: []
}>()

const bindings = useShortcutBindings()

const query = ref('')
const recordingId = ref<ShortcutId | null>(null)
const errors = ref<Partial<Record<ShortcutId, string>>>({})

// ---------------------------------------------------------------------------
// List
// ---------------------------------------------------------------------------

const groups = computed(() => {
  const q = query.value.trim().toLowerCase()
  return SHORTCUT_GROUPS.map((group) => ({
    group,
    items: SHORTCUTS.filter((def) => {
      if (def.group !== group) return false
      if (!q) return true
      return (
        def.label.toLowerCase().includes(q) ||
        group.toLowerCase().includes(q) ||
        bindings.label(def.id).toLowerCase().includes(q)
      )
    }),
  })).filter((g) => g.items.length > 0)
})

// ---------------------------------------------------------------------------
// Recording
// ---------------------------------------------------------------------------

function swallow(e: Event) {
  e.preventDefault()
  e.stopPropagation()
  e.stopImmediatePropagation()
}

function onRecordKeyDown(e: KeyboardEvent) {
  const id = recordingId.value
  if (!id) return
  swallow(e)
  if (e.repeat) return
  if (e.key === 'Escape' || e.key === 'Tab') {
    stopRecording()
    return
  }
  if (e.key === 'Backspace' || e.key === 'Delete') {
    bindings.clear(id)
    delete errors.value[id]
    stopRecording()
    return
  }
  const combo = comboFromEvent(e)
  if (!combo) {
    // A bare modifier is still on its way to a combo; Cmd/Ctrl never is.
    if (e.metaKey || e.ctrlKey) errors.value[id] = 'Cmd and Ctrl combos are left to the browser'
    return
  }
  const result = bindings.set(id, combo)
  if (result.ok) {
    delete errors.value[id]
    stopRecording()
  } else {
    errors.value[id] = result.reason
  }
}

/** Keys pressed while recording must not reach the page, and neither must their release. */
function onRecordKeyUp(e: KeyboardEvent) {
  if (recordingId.value) swallow(e)
}

function onOutsidePointerDown(e: PointerEvent) {
  const target = e.target as HTMLElement | null
  if (target?.closest?.(`[data-shortcut-key="${recordingId.value}"]`)) return
  stopRecording()
}

function startRecording(id: ShortcutId) {
  if (recordingId.value === id) return stopRecording()
  stopRecording()
  recordingId.value = id
  delete errors.value[id]
  bindings.recording.value = true
  window.addEventListener('keydown', onRecordKeyDown, true)
  window.addEventListener('keyup', onRecordKeyUp, true)
  window.addEventListener('pointerdown', onOutsidePointerDown, true)
  window.addEventListener('blur', stopRecording)
}

function stopRecording() {
  recordingId.value = null
  bindings.recording.value = false
  window.removeEventListener('keydown', onRecordKeyDown, true)
  window.removeEventListener('keyup', onRecordKeyUp, true)
  window.removeEventListener('pointerdown', onOutsidePointerDown, true)
  window.removeEventListener('blur', stopRecording)
}

onBeforeUnmount(stopRecording)

// ---------------------------------------------------------------------------
// Row actions
// ---------------------------------------------------------------------------

function clearShortcut(def: ShortcutDef) {
  stopRecording()
  delete errors.value[def.id]
  bindings.clear(def.id)
}

function resetShortcut(def: ShortcutDef) {
  stopRecording()
  delete errors.value[def.id]
  bindings.reset(def.id)
}

function resetAll() {
  stopRecording()
  errors.value = {}
  bindings.resetAll()
}
</script>

<template>
  <div class="shortcuts" data-agentation-settings-panel>
    <div class="shortcuts-head">
      <button type="button" class="shortcuts-back" @click="emit('back')">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
          <path d="M8.5 3.5L4 8L8.5 12.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
        <span>Shortcuts</span>
      </button>
      <button type="button" class="shortcuts-reset-all" :disabled="!bindings.hasCustom()" @click="resetAll">
        Reset all
      </button>
    </div>

    <input
      v-model="query"
      type="search"
      class="shortcuts-search"
      placeholder="Search shortcuts"
      aria-label="Search shortcuts"
      autocomplete="off"
      spellcheck="false"
    />

    <div class="shortcuts-scroll">
      <section v-for="g in groups" :key="g.group" class="shortcuts-group">
        <h3 class="shortcuts-group-title">{{ g.group }}</h3>
        <ul class="shortcuts-list">
          <li v-for="def in g.items" :key="def.id" class="shortcuts-row">
            <div class="shortcuts-main">
              <span class="shortcuts-label">
                {{ def.label }}
                <span v-if="bindings.isCustom(def.id)" class="shortcuts-custom">Custom</span>
              </span>
              <div class="shortcuts-controls">
                <button
                  type="button"
                  class="shortcuts-key"
                  :class="{ recording: recordingId === def.id, unassigned: !bindings.bindingOf(def.id) && recordingId !== def.id }"
                  :data-shortcut-key="def.id"
                  :aria-label="`Change shortcut for ${def.label}`"
                  @click="startRecording(def.id)"
                >
                  {{ recordingId === def.id ? 'Press a key' : bindings.label(def.id) || 'Unassigned' }}
                </button>
                <button
                  type="button"
                  class="shortcuts-icon-button"
                  :disabled="!bindings.bindingOf(def.id)"
                  :aria-label="`Remove shortcut for ${def.label}`"
                  title="Remove shortcut"
                  @click="clearShortcut(def)"
                >
                  <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                    <path d="M4.5 4.5l7 7M11.5 4.5l-7 7" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
                  </svg>
                </button>
                <button
                  type="button"
                  class="shortcuts-icon-button"
                  :disabled="!bindings.isCustom(def.id)"
                  :aria-label="`Reset shortcut for ${def.label}`"
                  title="Reset to default"
                  @click="resetShortcut(def)"
                >
                  <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                    <path d="M3.5 8a4.5 4.5 0 1 0 1.4-3.25" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
                    <path d="M3 2.75v2.5h2.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
                  </svg>
                </button>
              </div>
            </div>
            <p v-if="errors[def.id]" class="shortcuts-error">{{ errors[def.id] }}</p>
          </li>
        </ul>
      </section>

      <p v-if="groups.length === 0" class="shortcuts-empty">No shortcuts match</p>
    </div>

    <p class="shortcuts-note">Click a key, then press the new one. Shift and Option can be added.</p>
  </div>
</template>

<style scoped>
.shortcuts {
  min-width: 100%;
  padding-bottom: 2px;
  animation: shortcuts-in 0.2s ease-out;
}

@keyframes shortcuts-in {
  from { opacity: 0; transform: translateX(24px); }
  to { opacity: 1; transform: translateX(0); }
}

.shortcuts-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 24px;
}

.shortcuts-back {
  display: flex;
  align-items: center;
  gap: 4px;
  height: 24px;
  padding: 0;
  border: none;
  background: transparent;
  font-family: inherit;
  font-size: 13px;
  line-height: 20px;
  font-weight: 500;
  letter-spacing: -0.15px;
  color: #fff;
  cursor: pointer;

  & svg {
    opacity: 0.4;
    transition: opacity 0.15s ease;
  }

  &:hover svg {
    opacity: 1;
  }

  [data-agentation-theme="light"] & {
    color: rgba(0, 0, 0, 0.85);
  }
}

.shortcuts-reset-all {
  padding: 0;
  border: none;
  background: transparent;
  font-family: inherit;
  font-size: 12px;
  line-height: 20px;
  color: rgb(255 255 255 / 0.5);
  cursor: pointer;
  transition: color 0.15s ease;

  &:hover:not(:disabled) {
    color: #fff;
  }

  &:disabled {
    opacity: 0.35;
    cursor: default;
  }

  [data-agentation-theme="light"] & {
    color: rgba(0, 0, 0, 0.5);

    &:hover:not(:disabled) {
      color: rgba(0, 0, 0, 0.85);
    }
  }
}

.shortcuts-search {
  box-sizing: border-box;
  width: 100%;
  height: 28px;
  margin-top: 8px;
  padding: 0 8px;
  border: 1px solid rgb(255 255 255 / 0.12);
  border-radius: 6px;
  background: transparent;
  font-family: inherit;
  font-size: 12px;
  color: #fff;
  outline: none;
  transition: border-color 0.15s ease;

  &::placeholder {
    color: rgb(255 255 255 / 0.35);
  }

  &:focus {
    border-color: rgb(255 255 255 / 0.3);
  }

  [data-agentation-theme="light"] & {
    border-color: rgb(0 0 0 / 0.12);
    color: rgba(0, 0, 0, 0.85);

    &::placeholder {
      color: rgba(0, 0, 0, 0.35);
    }

    &:focus {
      border-color: rgb(0 0 0 / 0.3);
    }
  }
}

.shortcuts-scroll {
  max-height: 264px;
  margin-top: 4px;
  overflow-y: auto;
  scrollbar-width: thin;
}

.shortcuts-group-title {
  margin: 10px 0 2px;
  font-size: 11px;
  line-height: 16px;
  font-weight: 500;
  color: rgb(255 255 255 / 0.35);

  [data-agentation-theme="light"] & {
    color: rgba(0, 0, 0, 0.4);
  }
}

.shortcuts-list {
  display: flex;
  flex-direction: column;
  margin: 0;
  padding: 0;
  list-style: none;
}

.shortcuts-row {
  min-height: 28px;
}

.shortcuts-main {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 28px;
}

.shortcuts-label {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 2px 6px;
  min-width: 0;
  font-size: 13px;
  line-height: 18px;
  color: rgb(255 255 255 / 0.85);

  [data-agentation-theme="light"] & {
    color: rgba(0, 0, 0, 0.8);
  }
}

.shortcuts-custom {
  padding: 0 5px;
  border: 1px solid rgb(255 255 255 / 0.15);
  border-radius: 4px;
  font-size: 10px;
  line-height: 14px;
  color: rgb(255 255 255 / 0.5);

  [data-agentation-theme="light"] & {
    border-color: rgb(0 0 0 / 0.15);
    color: rgba(0, 0, 0, 0.5);
  }
}

.shortcuts-controls {
  display: flex;
  align-items: center;
  flex-shrink: 0;
  gap: 2px;
}

.shortcuts-key {
  min-width: 56px;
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

.shortcuts-icon-button {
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

.shortcuts-error {
  margin: 0 0 4px;
  font-size: 11px;
  line-height: 16px;
  color: var(--agentation-color-red, #ff3b30);
}

.shortcuts-empty {
  margin: 12px 0;
  font-size: 12px;
  color: rgb(255 255 255 / 0.4);

  [data-agentation-theme="light"] & {
    color: rgba(0, 0, 0, 0.4);
  }
}

.shortcuts-note {
  margin: 8px 0 0;
  font-size: 11px;
  line-height: 16px;
  color: rgb(255 255 255 / 0.35);

  [data-agentation-theme="light"] & {
    color: rgba(0, 0, 0, 0.35);
  }
}
</style>
