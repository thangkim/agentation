// =============================================================================
// Design Mode Composable
// =============================================================================
//
// Manages design/layout mode state: placements, active component, blank canvas
// (wireframe mode), and rearrange state. Includes localStorage persistence and
// mode transition animations. Ported from React source ~lines 437-480, 1236-1336.
//

import { ref, watch, onMounted } from 'vue'
import type { Ref } from 'vue'
import type { ComponentType, DesignPlacement, RearrangeState } from '../utils/design-mode-types'
import {
  loadDesignPlacements,
  saveDesignPlacements,
  clearDesignPlacements,
  loadRearrangeState,
  saveRearrangeState,
  clearRearrangeState,
  loadWireframeState,
  saveWireframeState,
  clearWireframeState,
} from '../utils/storage'

// Re-export for consumers that imported from here
export type { ComponentType, DesignPlacement }

// ---------------------------------------------------------------------------
// Composable
// ---------------------------------------------------------------------------

export function useDesignMode(options: {
  pathname: string
  isActive: Ref<boolean>
}) {
  const { pathname, isActive } = options

  // Mode state
  const isDesignMode = ref(false)
  const designOverlayExiting = ref(false)

  // Placements
  const designPlacements = ref<DesignPlacement[]>([])
  const activeDesignComponent = ref<ComponentType | null>(null)

  // Blank canvas / wireframe mode
  const blankCanvas = ref(false)
  const wireframePurpose = ref('')

  // Rearrange state
  const rearrangeState = ref<RearrangeState | null>(null)
  let rearrangeLoaded = false

  // Stash explore/wireframe state for full isolation (React 452-453)
  let exploreStash: { rearrange: RearrangeState | null; placements: DesignPlacement[] } = { rearrange: null, placements: [] }
  let wireframeStash: { rearrange: RearrangeState | null; placements: DesignPlacement[] } = { rearrange: null, placements: [] }

  // Clear/deselect signals — bump to broadcast to child overlays
  const designClearSignal = ref(0)
  const designDeselectSignal = ref(0)
  const rearrangeClearSignal = ref(0)
  const rearrangeDeselectSignal = ref(0)

  // Internal: prevent double-loading from localStorage
  let placementsLoaded = false

  // Exit animation timer handle
  let designExitTimer: ReturnType<typeof setTimeout> | null = null

  // ---------------------------------------------------------------------------
  // localStorage persistence
  // ---------------------------------------------------------------------------

  onMounted(() => {
    if (!placementsLoaded) {
      placementsLoaded = true
      const stored = loadDesignPlacements<DesignPlacement>(pathname)
      if (stored.length > 0) designPlacements.value = stored
    }
  })

  watch(
    designPlacements,
    (placements) => {
      if (!placementsLoaded || blankCanvas.value) return
      if (placements.length > 0) {
        saveDesignPlacements(pathname, placements)
      } else {
        clearDesignPlacements(pathname)
      }
    },
    { deep: true },
  )

  // Load rearrange state from localStorage on mount
  onMounted(() => {
    if (!rearrangeLoaded) {
      rearrangeLoaded = true
      const stored = loadRearrangeState<RearrangeState>(pathname)
      if (stored) {
        // Migrate old state that lacks currentRect
        const migrated = {
          ...stored,
          sections: stored.sections.map((s: any) => ({
            ...s,
            currentRect: s.currentRect ?? { ...s.originalRect },
          })),
        }
        rearrangeState.value = migrated
      }
    }

    // Load wireframe stash
    const wireStored = loadWireframeState<RearrangeState>(pathname)
    if (wireStored) {
      wireframeStash = {
        rearrange: wireStored.rearrange ?? null,
        placements: (wireStored.placements || []) as DesignPlacement[],
      }
      if ((wireStored as any).purpose) wireframePurpose.value = (wireStored as any).purpose
    }
  })

  // Save rearrange state (only explore-mode data)
  watch(rearrangeState, (state) => {
    if (!rearrangeLoaded || blankCanvas.value) return
    if (state) { saveRearrangeState(pathname, state) } else { clearRearrangeState(pathname) }
  }, { deep: true })

  // ---------------------------------------------------------------------------
  // Wireframe stash/restore (React 3888-3903)
  // ---------------------------------------------------------------------------

  function toggleBlankCanvas(on: boolean) {
    const emptyRearrange: RearrangeState = { sections: [], originalOrder: [], detectedAt: Date.now() }
    if (on) {
      // Entering wireframe: stash explore state, restore wireframe state
      exploreStash = { rearrange: rearrangeState.value, placements: designPlacements.value }
      rearrangeState.value = wireframeStash.rearrange || emptyRearrange
      designPlacements.value = wireframeStash.placements
      activeDesignComponent.value = null
    } else {
      // Leaving wireframe: stash wireframe state, restore explore state
      wireframeStash = { rearrange: rearrangeState.value, placements: designPlacements.value }
      rearrangeState.value = exploreStash.rearrange || emptyRearrange
      designPlacements.value = exploreStash.placements
    }
    blankCanvas.value = on
  }

  // ---------------------------------------------------------------------------
  // Mode transitions
  // ---------------------------------------------------------------------------

  function enterDesignMode() {
    isDesignMode.value = true
  }

  function closeDesignMode() {
    designOverlayExiting.value = true
    isDesignMode.value = false
    activeDesignComponent.value = null
    if (designExitTimer !== null) clearTimeout(designExitTimer)
    designExitTimer = setTimeout(() => {
      designOverlayExiting.value = false
      designExitTimer = null
    }, 300)
  }

  function toggleDesignMode() {
    if (isDesignMode.value) {
      closeDesignMode()
    } else {
      enterDesignMode()
    }
  }

  // ---------------------------------------------------------------------------
  // Placement CRUD
  // ---------------------------------------------------------------------------

  function addPlacement(placement: DesignPlacement) {
    designPlacements.value = [...designPlacements.value, placement]
  }

  function updatePlacement(id: string, patch: Partial<DesignPlacement>) {
    designPlacements.value = designPlacements.value.map(p =>
      p.id === id ? { ...p, ...patch } : p,
    )
  }

  function removePlacement(id: string) {
    designPlacements.value = designPlacements.value.filter(p => p.id !== id)
  }

  function clearPlacements() {
    designClearSignal.value += 1
    setTimeout(() => {
      designPlacements.value = []
    }, 200)
  }

  // ---------------------------------------------------------------------------
  // Reset stashes (called from clearAll)
  // ---------------------------------------------------------------------------

  function resetStashes() {
    exploreStash = { rearrange: null, placements: [] }
    wireframeStash = { rearrange: null, placements: [] }
  }

  // ---------------------------------------------------------------------------
  // Reset when toolbar deactivates
  // ---------------------------------------------------------------------------

  // Auto-initialize rearrangeState when entering design mode (React lines 1326-1336)
  watch(isDesignMode, (active) => {
    if (active && !rearrangeState.value) {
      rearrangeState.value = { sections: [], originalOrder: [], detectedAt: Date.now() }
    }
  })

  watch(isActive, (active) => {
    if (!active && isDesignMode.value) {
      closeDesignMode()
    }
  })

  // ─── Placement annotations (Phase 4) ──────────────────────────────────────

  function annotatePlacement(id: string, text: string): void {
    designPlacements.value = designPlacements.value.map(p =>
      p.id === id
        ? { ...p, annotation: { text, timestamp: Date.now() } }
        : p,
    )
  }

  function clearPlacementAnnotation(id: string): void {
    designPlacements.value = designPlacements.value.map(p =>
      p.id === id
        ? { ...p, annotation: undefined }
        : p,
    )
  }

  return {
    isDesignMode,
    designOverlayExiting,
    designPlacements,
    activeDesignComponent,
    blankCanvas,
    wireframePurpose,
    rearrangeState,
    designClearSignal,
    designDeselectSignal,
    rearrangeClearSignal,
    rearrangeDeselectSignal,
    enterDesignMode,
    closeDesignMode,
    toggleDesignMode,
    toggleBlankCanvas,
    addPlacement,
    updatePlacement,
    removePlacement,
    clearPlacements,
    resetStashes,
    annotatePlacement,
    clearPlacementAnnotation,
  }
}
