<script setup lang="ts">
// =============================================================================
// HandoffSectionList — layout wrapper: sections + add button + spec card.
//
// Sections go first, then the "+ Add section" control, then a collapsible
// HandoffSpecCard driven by `specCardOpen`. All mutations are emitted up —
// this component is pure layout/delegation.
// =============================================================================

import { ref, nextTick } from 'vue'
import type { HandoffSection, HandoffSectionType, HandoffSectionProperty, HandoffElementContext } from '../../handoff/types'
import HandoffSectionBlock from './HandoffSection.vue'
import HandoffAddSection from './HandoffAddSection.vue'
import HandoffSpecCard from './HandoffSpecCard.vue'

const props = defineProps<{
  sections: HandoffSection[]
  context: HandoffElementContext
  specCardOpen: boolean
}>()

const emit = defineEmits<{
  'update:spec-card-open': [open: boolean]
  'add-section': [type: HandoffSectionType]
  'remove-section': [id: string]
  'update-section': [id: string, patch: Partial<Omit<HandoffSection, 'id' | 'properties'>>]
  'add-property': [sectionId: string]
  'update-property': [sectionId: string, index: number, patch: Partial<HandoffSectionProperty>]
  'remove-property': [sectionId: string, index: number]
}>()

const rootRef = ref<HTMLDivElement | null>(null)

/** Focus the textarea in the last section — called after addSection(). */
function focusLastTextarea() {
  nextTick(() => {
    const textareas = rootRef.value?.querySelectorAll<HTMLTextAreaElement>('textarea')
    if (textareas?.length) textareas[textareas.length - 1].focus()
  })
}

defineExpose({ focusLastTextarea })
</script>

<template>
  <div ref="rootRef" class="section-list">
    <!-- Sections -->
    <HandoffSectionBlock
      v-for="section in sections"
      :key="section.id"
      :section="section"
      :is-only="sections.length === 1"
      @update="emit('update-section', section.id, $event)"
      @remove="emit('remove-section', section.id)"
      @add-property="emit('add-property', section.id)"
      @update-property="(idx, patch) => emit('update-property', section.id, idx, patch)"
      @remove-property="(idx) => emit('remove-property', section.id, idx)"
    />

    <!-- Add section -->
    <HandoffAddSection @add="emit('add-section', $event)" />

    <!-- Spec card (collapsible) -->
    <div class="spec-card-wrapper">
      <HandoffSpecCard
        :context="context"
        collapsible
        :initially-collapsed="!specCardOpen"
        @click.stop
      />
    </div>
  </div>
</template>

<style scoped>
.section-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.spec-card-wrapper {
  margin-top: 4px;
}
</style>
