// =============================================================================
// useHandoffComposer — local ephemeral state for the handoff composer popup.
//
// Manages in-memory sections/properties for a single compose session.
// Does NOT talk to localStorage — persistence is handled by useHandoffDraft.
// =============================================================================

import { ref, computed, toRaw } from 'vue'
import type {
  HandoffSection,
  HandoffSectionType,
  HandoffSectionProperty,
  HandoffNote,
  HandoffElementContext,
} from '../handoff/types'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
}

function makeSection(type: HandoffSectionType): HandoffSection {
  return { id: makeId(), type, body: '', properties: [] }
}

// ---------------------------------------------------------------------------
// Composable
// ---------------------------------------------------------------------------

export function useHandoffComposer(input: {
  initial?: HandoffNote
  context: HandoffElementContext
  defaultType: HandoffSectionType
}) {
  const sections = ref<HandoffSection[]>(
    input.initial?.sections.length
      ? structuredClone(toRaw(input.initial.sections))
      : [makeSection(input.defaultType)],
  )

  // ---- Sections ----

  function addSection(type: HandoffSectionType) {
    sections.value.push(makeSection(type))
  }

  function removeSection(id: string) {
    if (sections.value.length <= 1) return
    sections.value = sections.value.filter((s) => s.id !== id)
  }

  function updateSection(
    id: string,
    patch: Partial<Omit<HandoffSection, 'id' | 'properties'>>,
  ) {
    const s = sections.value.find((s) => s.id === id)
    if (s) Object.assign(s, patch)
  }

  // ---- Properties ----

  function addProperty(sectionId: string) {
    const s = sections.value.find((s) => s.id === sectionId)
    if (s) s.properties.push({ key: '', value: '' })
  }

  function updateProperty(
    sectionId: string,
    index: number,
    patch: Partial<HandoffSectionProperty>,
  ) {
    const s = sections.value.find((s) => s.id === sectionId)
    if (s?.properties[index]) Object.assign(s.properties[index], patch)
  }

  function removeProperty(sectionId: string, index: number) {
    const s = sections.value.find((s) => s.id === sectionId)
    if (s) s.properties.splice(index, 1)
  }

  // ---- Derived state ----

  const allEmpty = computed(() =>
    sections.value.every((s) => !s.body.trim() && s.properties.length === 0),
  )

  const lastUsedType = computed(
    () => sections.value[sections.value.length - 1]?.type ?? input.defaultType,
  )

  return {
    sections,
    addSection,
    removeSection,
    updateSection,
    addProperty,
    updateProperty,
    removeProperty,
    allEmpty,
    lastUsedType,
  }
}

export type UseHandoffComposerReturn = ReturnType<typeof useHandoffComposer>
