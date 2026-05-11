<script setup lang="ts">
// =============================================================================
// HandoffComposerPopup — the handoff compose UI mounted inside PopupShell.
//
// Wires useHandoffComposer to HandoffSectionList. Save builds a HandoffNote
// from current sections; if everything is empty it shakes the shell instead.
// Cancel delegates to shell.cancel() for the exit animation.
//
// Does NOT talk to Agentation.vue — that wiring is Phase 5's responsibility.
// =============================================================================

import { ref, nextTick, onMounted, onUnmounted, type CSSProperties } from 'vue'
import type { HandoffNote, HandoffElementContext, HandoffPreferences, HandoffSectionType } from '../../handoff/types'
import { useHandoffComposer } from '../../composables/use-handoff-composer'
import PopupShell from '../PopupShell.vue'
import HandoffSectionList from './HandoffSectionList.vue'

// ---------------------------------------------------------------------------
// Props / Emits
// ---------------------------------------------------------------------------

const props = defineProps<{
  context: HandoffElementContext
  initial?: HandoffNote
  preferences: HandoffPreferences
  show: boolean
  style?: CSSProperties
}>()

const emit = defineEmits<{
  save: [note: HandoffNote]
  cancel: []
}>()

// ---------------------------------------------------------------------------
// Composer state
// ---------------------------------------------------------------------------

const composer = useHandoffComposer({
  initial: props.initial,
  context: props.context,
  defaultType: props.preferences.defaultSectionType,
})

const specCardOpen = ref(props.preferences.showSpecCard)

// ---------------------------------------------------------------------------
// Shell ref — used to trigger shake() on empty save
// ---------------------------------------------------------------------------

const shellRef = ref<InstanceType<typeof PopupShell> | null>(null)
const sectionListRef = ref<InstanceType<typeof HandoffSectionList> | null>(null)

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

function handleSave() {
  if (composer.allEmpty.value) {
    shellRef.value?.shake()
    return
  }

  const now = Date.now()
  const note: HandoffNote = {
    id: props.initial?.id ?? `handoff-${now.toString(36)}`,
    x: props.initial?.x ?? 0,
    y: props.initial?.y ?? 0,
    element: props.context,
    sections: composer.sections.value.map((s) => ({ ...s })),
    createdAt: props.initial?.createdAt ?? now,
    updatedAt: now,
  }

  emit('save', note)
}

function handleCancel() {
  shellRef.value?.cancel()
}

// PopupShell emits 'cancel' after its exit animation completes.
function onShellCancel() {
  emit('cancel')
}

function handleAddSection(type: HandoffSectionType) {
  composer.addSection(type)
  nextTick(() => sectionListRef.value?.focusLastTextarea())
}

// Cmd/Ctrl+Enter to save — must use capture phase to fire before @keydown.stop in child textareas.
function onCmdEnter(e: KeyboardEvent) {
  if (!props.show) return
  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
    e.preventDefault()
    handleSave()
  }
}

onMounted(() => document.addEventListener('keydown', onCmdEnter, { capture: true }))
onUnmounted(() => document.removeEventListener('keydown', onCmdEnter, { capture: true }))
</script>

<template>
  <PopupShell
    v-if="show"
    ref="shellRef"
    submit-label="Save"
    cancel-label="Cancel"
    :style="style"
    @submit="handleSave"
    @cancel="onShellCancel"
  >
    <template #body>
      <HandoffSectionList
        ref="sectionListRef"
        :sections="composer.sections.value"
        :context="context"
        :spec-card-open="specCardOpen"
        @add-section="handleAddSection"
        @remove-section="composer.removeSection"
        @update-section="composer.updateSection"
        @add-property="composer.addProperty"
        @update-property="composer.updateProperty"
        @remove-property="composer.removeProperty"
        @update:spec-card-open="specCardOpen = $event"
      />
    </template>

    <template #footer>
      <div class="composer-actions">
        <button class="action-cancel" type="button" @click.stop="handleCancel">
          Cancel
        </button>
        <button class="action-save" type="button" @click.stop="handleSave">
          Save
        </button>
      </div>
    </template>
  </PopupShell>
</template>

<style scoped>
.composer-actions {
  display: flex;
  justify-content: flex-end;
  gap: 6px;
  padding-top: 8px;
  border-top: 1px solid rgb(255 255 255 / 0.07);
  margin-top: 4px;
}

.action-cancel,
.action-save {
  padding: 5px 14px;
  font-size: 12px;
  font-weight: 500;
  border-radius: var(--ag-radius-pill, 999px);
  border: none;
  cursor: pointer;
  transition:
    background var(--ag-duration-fast, 150ms) ease,
    color var(--ag-duration-fast, 150ms) ease,
    opacity var(--ag-duration-fast, 150ms) ease;
}

.action-cancel {
  background: transparent;
  color: rgb(255 255 255 / 0.5);

  &:hover {
    background: rgb(255 255 255 / 0.08);
    color: rgb(255 255 255 / 0.8);
  }
}

.action-save {
  background: var(--agentation-color-accent, #3c82f7);
  color: #fff;

  &:hover {
    filter: brightness(0.9);
  }
}
</style>
