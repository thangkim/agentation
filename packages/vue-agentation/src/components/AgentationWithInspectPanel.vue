<script setup lang="ts">
// =============================================================================
// AgentationWithInspectPanel — the full Agentation experience
// =============================================================================
//
// The toolbar plus the inspect panel (tabs, HDS token dropdowns), wired so the
// panel's CSS changes land on annotations. The prototype app and the browser
// extension both mount this component, so they always run the same code.
//

import { computed } from 'vue'
import Agentation from './Agentation.vue'
import ControlPanel from '../control-panel/panel.vue'
import { getControlPanelStore } from '../control-panel/composables/use-control-panel-store'
import { useCssManipulation } from '../control-panel/composables/use-css-manipulation'

const cpStore = getControlPanelStore()
const manipulation = useCssManipulation()

function handleAnnotationsClear() {
  cpStore.clearAll()
  manipulation.deselectElement()
}

// Derive CSS changes for the currently inspected element
const cssChangesForPopup = computed(() => {
  const path = manipulation.selectedPath.value
  if (!path) return []
  const latest = cpStore
    .getChangesForElement(path)
    .reduce((map, change) => map.set(change.property, {
      property: change.property,
      value: change.newValue,
    }), new Map<string, { property: string; value: string }>())
  return Array.from(latest.values())
})
</script>

<template>
  <Agentation :css-changes="cssChangesForPopup" @annotations-clear="handleAnnotationsClear">
    <template #inspect-panel="{ isOpen, element, close, isMultiSelect, toolbarNearBottom, dragToolbar, isDraggingToolbar }">
      <ControlPanel
        :element="element"
        :is-open="isOpen"
        :popover="true"
        :is-multi-select="isMultiSelect"
        :toolbar-near-bottom="toolbarNearBottom"
        :drag-toolbar="dragToolbar"
        :is-dragging-toolbar="isDraggingToolbar"
        @close="close"
      />
    </template>
  </Agentation>
</template>
