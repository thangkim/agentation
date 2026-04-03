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
import {
  loadDesignPlacements,
  saveDesignPlacements,
  clearDesignPlacements,
} from '../utils/storage'

// ---------------------------------------------------------------------------
// Types (mirrors design-mode/types from React package)
// ---------------------------------------------------------------------------

export type ComponentType =
  | 'button'
  | 'card'
  | 'input'
  | 'badge'
  | 'alert'
  | 'image'
  | 'text'
  | 'divider'

export type DesignPlacement = {
  id: string
  type: ComponentType
  x: number
  y: number
  width: number
  height: number
  scrollY: number
  timestamp: number
  text?: string
}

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
  // Reset when toolbar deactivates
  // ---------------------------------------------------------------------------

  watch(isActive, (active) => {
    if (!active && isDesignMode.value) {
      closeDesignMode()
    }
  })

  return {
    isDesignMode,
    designOverlayExiting,
    designPlacements,
    activeDesignComponent,
    blankCanvas,
    designClearSignal,
    designDeselectSignal,
    rearrangeClearSignal,
    rearrangeDeselectSignal,
    enterDesignMode,
    closeDesignMode,
    toggleDesignMode,
    addPlacement,
    updatePlacement,
    removePlacement,
    clearPlacements,
  }
}
