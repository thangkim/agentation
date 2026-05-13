// =============================================================================
// useHandoffSource — draft notes in dev, sidecar notes in prod read-only
// =============================================================================

import { computed, onBeforeUnmount, ref, watch } from 'vue'
import type { Ref } from 'vue'
import type { HandoffNote } from '../handoff/types'
import { hasProdHandoffDocForPathname, loadProdNotesForPathname } from '../handoff/load-prod-notes'
import type { UseHandoffDraftReturn } from './use-handoff-draft'

export type UseHandoffSourceOptions = {
  initialPathname: string
  draft: UseHandoffDraftReturn
  readOnly: Ref<boolean>
  active: Ref<boolean>
}

export function useHandoffSource(options: UseHandoffSourceOptions) {
  const { draft, readOnly, active } = options
  const currentPathname = ref(options.initialPathname)
  const prodNotes = ref<HandoffNote[]>([])
  const hasDoc = ref(false)
  const loading = ref(false)

  const notes = computed(() => (readOnly.value ? prodNotes.value : draft.notes.value))

  async function refresh(): Promise<void> {
    if (!readOnly.value) return
    loading.value = true
    try {
      const [nextNotes, nextHasDoc] = await Promise.all([
        loadProdNotesForPathname(currentPathname.value),
        hasProdHandoffDocForPathname(currentPathname.value),
      ])
      prodNotes.value = nextNotes
      hasDoc.value = nextHasDoc
    } finally {
      loading.value = false
    }
  }

  function reloadForCurrentRoute(): void {
    if (typeof window === 'undefined') return
    const next = window.location.pathname
    if (next === currentPathname.value) return
    currentPathname.value = next
    void refresh()
  }

  watch(readOnly, (isReadOnly) => {
    if (isReadOnly) {
      void refresh()
    } else {
      prodNotes.value = []
      hasDoc.value = false
    }
  }, { immediate: true })

  watch(active, (isActive) => {
    if (readOnly.value && isActive) void refresh()
  })

  if (typeof window !== 'undefined') {
    window.addEventListener('popstate', reloadForCurrentRoute)
    window.addEventListener('agentation:routechange', reloadForCurrentRoute)
    onBeforeUnmount(() => {
      window.removeEventListener('popstate', reloadForCurrentRoute)
      window.removeEventListener('agentation:routechange', reloadForCurrentRoute)
    })
  }

  return {
    notes,
    hasDoc,
    loading,
    refresh,
  }
}
