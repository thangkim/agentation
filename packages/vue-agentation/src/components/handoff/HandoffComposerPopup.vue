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

import { ref, computed, nextTick, onMounted, onUnmounted, type CSSProperties } from 'vue'
import type { HandoffNote, HandoffElementContext, HandoffPreferences, HandoffSectionType } from '../../handoff/types'
import { useHandoffComposer } from '../../composables/use-handoff-composer'
import PopupShell from '../PopupShell.vue'
import HandoffSectionList from './HandoffSectionList.vue'
import ComponentBreadcrumb from './ComponentBreadcrumb.vue'
import type { ComponentAncestor } from '../../utils/component-boundary'
import { getBreadcrumbView } from '../../utils/breadcrumb-view'

// ---------------------------------------------------------------------------
// Props / Emits
// ---------------------------------------------------------------------------

const props = defineProps<{
  context: HandoffElementContext
  initial?: HandoffNote
  preferences: HandoffPreferences
  show: boolean
  style?: CSSProperties
  /** Live DOM element the composer is anchored to — drives the ancestor
   *  breadcrumb. Pass only when creating (not editing), so chips are hidden
   *  in edit mode (re-anchoring a saved note isn't supported). */
  targetEl?: HTMLElement | null
  /** When the composer was re-anchored via a breadcrumb chip click, the
   *  chip's name. Used to force the current chip label. */
  forcedCurrentName?: string | null
  /** True when mounted on a light-mode toolbar — passed down to ComponentBreadcrumb. */
  lightMode?: boolean
}>()

const emit = defineEmits<{
  save: [note: HandoffNote]
  cancel: []
  delete: []
  /** Designer clicked a breadcrumb chip — caller should re-anchor the
   *  in-flight composer onto the ancestor (el + name). */
  're-target': [ancestor: ComponentAncestor]
}>()

/** True when this composer is editing an existing note (vs. creating a new one). */
const isEditing = computed(() => !!props.initial)

// Breadcrumb view — same shared helper inspect + annotation consume.
// Create-mode only: edit mode hides chips so a designer can't accidentally
// re-anchor a saved note onto a different element (which would invalidate
// cssSelector / box-model snapshots).
const breadcrumb = computed(() => {
  if (isEditing.value || !props.targetEl) return { ancestors: [], current: '' }
  return getBreadcrumbView(props.targetEl, {
    forcedCurrentName: props.forcedCurrentName ?? null,
  })
})

function onChipClick(ancestor: ComponentAncestor) {
  emit('re-target', ancestor)
}

function handleDelete() {
  emit('delete')
}

// ---------------------------------------------------------------------------
// Composer state
// ---------------------------------------------------------------------------

const composer = useHandoffComposer({
  initial: props.initial,
  context: props.context,
  defaultType: props.preferences.defaultSectionType,
})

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

// Exposed so the orchestrator can refuse mode switches during compose by
// shaking the popup, mirroring the AnnotationPopup shake UX.
defineExpose({
  shake: () => shellRef.value?.shake(),
})
</script>

<template>
  <PopupShell
    v-if="show"
    ref="shellRef"
    submit-label="Save"
    cancel-label="Cancel"
    :show-delete="isEditing"
    :style="style"
    @submit="handleSave"
    @cancel="onShellCancel"
    @delete="handleDelete"
  >
    <template #body>
      <ComponentBreadcrumb
        :ancestors="breadcrumb.ancestors"
        :current="breadcrumb.current"
        :light-mode="lightMode"
        @chip-click="onChipClick"
      />
      <HandoffSectionList
        ref="sectionListRef"
        :sections="composer.sections.value"
        :context="context"
        :hide-identity-strip="true"
        @add-section="handleAddSection"
        @remove-section="composer.removeSection"
        @update-section="composer.updateSection"
        @add-property="composer.addProperty"
        @update-property="composer.updateProperty"
        @remove-property="composer.removeProperty"
      />
    </template>
  </PopupShell>
</template>

