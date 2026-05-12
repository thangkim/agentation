<script setup lang="ts">
// =============================================================================
// HandoffSectionList — layout wrapper: element-identity strip + sections +
// "+ Add section" control. All mutations are emitted up — pure layout.
//
// The full spec card (computed/Tailwind/HDS-token table) now lives only in
// inspect mode (toolbar shortcut: D). The composer is purely about *intent* —
// what the designer wants the engineer to do.
// =============================================================================

import { computed, ref, nextTick } from 'vue'
import type { HandoffSection, HandoffSectionType, HandoffSectionProperty, HandoffElementContext } from '../../handoff/types'
import HandoffSectionBlock from './HandoffSection.vue'
import HandoffAddSection from './HandoffAddSection.vue'

const props = defineProps<{
  sections: HandoffSection[]
  context: HandoffElementContext
  /** Suppress the identity strip — used by the composer popup when its
   *  breadcrumb already shows the component name above (avoids duplicating
   *  the same label with a noisier `context.elementName`). */
  hideIdentityStrip?: boolean
}>()

const emit = defineEmits<{
  'add-section': [type: HandoffSectionType]
  'remove-section': [id: string]
  'update-section': [id: string, patch: Partial<Omit<HandoffSection, 'id' | 'properties'>>]
  'add-property': [sectionId: string, prefill?: HandoffSectionProperty]
  'update-property': [sectionId: string, index: number, patch: Partial<HandoffSectionProperty>]
  'remove-property': [sectionId: string, index: number]
}>()

const rootRef = ref<HTMLDivElement | null>(null)

/** Identity strip label — prefers detected HDS component, falls back to tag. */
const identityLabel = computed(() => {
  const componentName = props.context.boxModel.component?.name
  return componentName ?? props.context.tagName
})

/** Pass detected user-defined component props down so each section's
 *  property picker can list them. */
const componentProps = computed(() => props.context.boxModel.component?.props)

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
    <!-- Element-identity strip — minimal "what am I annotating?" header.
         Suppressed when the parent (composer) already shows a breadcrumb
         with the same label above us. -->
    <div v-if="!hideIdentityStrip" class="identity-strip" :title="context.elementPath">
      <span class="identity-tag">{{ identityLabel }}</span>
      <span class="identity-name">{{ context.elementName }}</span>
    </div>

    <!-- Sections -->
    <HandoffSectionBlock
      v-for="section in sections"
      :key="section.id"
      :section="section"
      :is-only="sections.length === 1"
      :component-props="componentProps"
      @update="emit('update-section', section.id, $event)"
      @remove="emit('remove-section', section.id)"
      @add-property="(prefill) => emit('add-property', section.id, prefill)"
      @update-property="(idx, patch) => emit('update-property', section.id, idx, patch)"
      @remove-property="(idx) => emit('remove-property', section.id, idx)"
    />

    <!-- Add section -->
    <HandoffAddSection @add="emit('add-section', $event)" />
  </div>
</template>

<style scoped>
.section-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.identity-strip {
  display: flex;
  align-items: baseline;
  gap: 6px;
  padding: 4px 2px 8px;
  border-bottom: 1px solid rgb(255 255 255 / 0.07);
  font-size: 11px;
  line-height: 1.3;
  color: rgb(255 255 255 / 0.55);
  overflow: hidden;
}

.identity-tag {
  flex-shrink: 0;
  font-family: ui-monospace, SFMono-Regular, 'SF Mono', Menlo, Consolas, monospace;
  font-size: 10px;
  font-weight: 600;
  padding: 1px 5px;
  border-radius: 4px;
  background: rgb(255 255 255 / 0.08);
  color: rgb(255 255 255 / 0.72);
}

.identity-name {
  flex: 1;
  min-width: 0;
  font-weight: 500;
  color: rgb(255 255 255 / 0.78);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

[data-agentation-theme='light'] .identity-strip {
  border-bottom-color: rgb(0 0 0 / 0.07);
  color: rgb(0 0 0 / 0.55);
}

[data-agentation-theme='light'] .identity-tag {
  background: rgb(0 0 0 / 0.06);
  color: rgb(0 0 0 / 0.72);
}

[data-agentation-theme='light'] .identity-name {
  color: rgb(0 0 0 / 0.78);
}
</style>
