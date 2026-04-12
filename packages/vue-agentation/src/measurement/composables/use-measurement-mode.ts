// =============================================================================
// Measurement Mode Composable — Core orchestrator for handoff measurements
// Ported from mesurer's hook architecture, adapted for Vue
// =============================================================================

import { ref, computed, watch, onMounted, onUnmounted, type Ref } from 'vue'
import type {
  DistanceOverlay,
  Guide,
  InspectMeasurement,
  Measurement,
  MeasurementState,
  Point,
  Rect,
  ToolMode,
  GuidePreview,
} from '../types'
import { toExportFormat } from '../types'
import { useMeasurementPointer } from './use-measurement-pointer'
import { useMeasurementDerived } from './use-measurement-derived'
import { useLiveElementTracking } from './use-live-element-tracking'
import { useResizeSync } from './use-resize-sync'
import { useMeasurementHistory } from './use-measurement-history'
import { calculateDistancesToGuides, calculateDistanceBetween } from '../utils/distances'

const STORAGE_KEY = 'agentation-measurements'

export type UseMeasurementModeOptions = {
  isMeasurementMode: Ref<boolean>
  pathname: string
}

export function useMeasurementMode(options: UseMeasurementModeOptions) {
  const { isMeasurementMode, pathname } = options

  // ==========================================================================
  // Core state refs (from mesurer's multiple hooks)
  // ==========================================================================

  // Tool toggles
  const altPressed = ref(false)
  const toolMode = ref<ToolMode>('select')
  const guidesEnabled = computed(() => toolMode.value === 'guides')
  const snapEnabled = ref(true)
  const snapGuidesEnabled = ref(true)
  const hoverHighlightEnabled = ref(true)
  const guideOrientation = ref<'vertical' | 'horizontal'>('vertical')

  // Drag state
  const start = ref<Point | null>(null)
  const end = ref<Point | null>(null)
  const isDragging = ref(false)

  // Measurement state
  const activeMeasurement = ref<Measurement | null>(null)
  const measurements = ref<Measurement[]>([])
  const selectedMeasurement = ref<InspectMeasurement | null>(null)
  const selectedMeasurements = ref<InspectMeasurement[]>([])
  const hoverRect = ref<Rect | null>(null)
  const heldDistances = ref<DistanceOverlay[]>([])

  // Guide state
  const guides = ref<Guide[]>([])
  const draggingGuideId = ref<string | null>(null)
  const selectedGuideIds = ref<string[]>([])

  // Local state
  const selectionOriginRect = ref<Rect | null>(null)
  const hoverPointer = ref<Point | null>(null)
  const hoverElement = ref<HTMLElement | null>(null)
  const selectedElement = ref<HTMLElement | null>(null)
  const guidePreview = ref<GuidePreview | null>(null)

  // Refs
  const overlayRef = ref<HTMLDivElement | null>(null)
  const selectionRectRef = ref<Rect | null>(null)

  // ==========================================================================
  // Derived state (computed)
  // ==========================================================================

  const derived = useMeasurementDerived({
    start,
    end,
    selectedMeasurements,
    selectedMeasurement,
    selectionOriginRect,
    guides,
    selectedGuideIds,
    hoverPointer,
    hoverRect,
    hoverElement,
    selectedElement,
    altPressed,
    guidesEnabled,
    guidePreview,
    displayedMeasurements: measurements,
    hoverHighlightEnabled,
  })

  // ==========================================================================
  // Pointer handling
  // ==========================================================================

  // Late-bound ref — history is created after pointer but the callback
  // is only invoked at interaction time, so the reference is always valid.
  let recordSnapshot: (() => void) | null = null

  const pointer = useMeasurementPointer({
    enabled: isMeasurementMode,
    toolMode,
    guidesEnabled,
    snapEnabled,
    snapGuidesEnabled,
    altPressed,
    guideOrientation,
    hoverHighlightEnabled,
    start,
    end,
    isDragging,
    selectedMeasurements,
    selectedMeasurement,
    selectedGuideIds,
    guides,
    draggingGuideId,
    optionPairOverlay: derived.optionPairOverlay,
    overlayRef,
    selectionRectRef,
    guidePreview,
    selectionOriginRect,
    hoverRect,
    hoverElement,
    hoverPointer,
    selectedElement,
    heldDistances,
    activeMeasurement,
    measurements,
    recordSnapshot: () => recordSnapshot?.(),
  })

  // ==========================================================================
  // Live element tracking (RAF loop — keeps rects in sync with DOM)
  // ==========================================================================

  useLiveElementTracking({
    enabled: isMeasurementMode,
    selectedElement,
    hoverElement,
    selectedMeasurement,
    selectedMeasurements,
    hoverRect,
    measurements,
    activeMeasurement,
    heldDistances,
  })

  // ==========================================================================
  // Resize sync (updates measurements + guides on viewport resize)
  // ==========================================================================

  useResizeSync({
    measurements,
    activeMeasurement,
    heldDistances,
    selectedMeasurement,
    guides,
    selectedElement,
  })

  // ==========================================================================
  // History (undo/redo with Ctrl+Z / Ctrl+Shift+Z)
  // ==========================================================================

  const history = useMeasurementHistory({
    toolMode,
    guideOrientation,
    measurements,
    activeMeasurement,
    selectedMeasurements,
    selectedMeasurement,
    heldDistances,
    guides,
    selectedGuideIds,
    draggingGuideId,
    start,
    end,
    isDragging,
    guidePreview,
    hoverRect,
    hoverElement,
    selectedElement,
    selectionOriginRect,
    selectionRectRef,
  })

  // Wire up the late-bound snapshot callback now that history exists
  recordSnapshot = () => history.recordSnapshot()

  // ==========================================================================
  // Legacy distance calculation (for export format compatibility)
  // ==========================================================================

  const distances = computed(() => {
    const result: ReturnType<typeof calculateDistancesToGuides> = []

    // Distances between selected measurement and guides
    const selected = derived.primarySelectedMeasurement.value
    if (selected && guides.value.length > 0) {
      // Create a compatible measurement object
      const legacyMeasurement = {
        id: selected.id,
        rect: selected.rect,
      } as any
      result.push(...calculateDistancesToGuides(legacyMeasurement, guides.value))
    }

    // Distances between selected and other selected measurements
    if (selected && selectedMeasurements.value.length > 1) {
      for (const other of selectedMeasurements.value) {
        if (other.id === selected.id) continue
        const a = { id: selected.id, rect: selected.rect } as any
        const b = { id: other.id, rect: other.rect } as any
        result.push(...calculateDistanceBetween(a, b))
      }
    }

    return result
  })

  const state = computed<MeasurementState>(() => ({
    measurements: selectedMeasurements.value,
    guides: guides.value,
    distances: distances.value,
  }))

  // ==========================================================================
  // Actions
  // ==========================================================================

  function removeHeldDistance(id: string) {
    heldDistances.value = heldDistances.value.filter((d) => d.id !== id)
  }

  function removeSelectedGuides() {
    if (selectedGuideIds.value.length === 0) return
    guides.value = guides.value.filter(
      (g) => !selectedGuideIds.value.includes(g.id)
    )
    selectedGuideIds.value = []
  }

  function clearAll() {
    selectedMeasurements.value = []
    selectedMeasurement.value = null
    selectedElement.value = null
    guides.value = []
    selectedGuideIds.value = []
    heldDistances.value = []
    measurements.value = []
    activeMeasurement.value = null
    pointer.clearSelectionRect()
  }

  function setToolMode(mode: ToolMode) {
    toolMode.value = mode
  }

  function toggleGuideOrientation() {
    guideOrientation.value =
      guideOrientation.value === 'vertical' ? 'horizontal' : 'vertical'
  }

  // ==========================================================================
  // Export
  // ==========================================================================

  function getExportData(): string {
    const exported = toExportFormat(state.value, pathname)
    return JSON.stringify(exported, null, 2)
  }

  function getExportMarkdown(): string {
    const exported = toExportFormat(state.value, pathname)
    let md = `# Measurement Export: ${pathname}\n\n`
    md += `**Generated:** ${new Date(exported.timestamp).toISOString()}\n`
    md += `**Elements:** ${exported.measurements.length}\n`
    md += `**Guides:** ${exported.guides.length}\n\n`

    if (exported.measurements.length > 0) {
      md += `## Measurements\n\n`
      for (const m of exported.measurements) {
        md += `- **${m.elementType}** \`${m.componentPath || 'unknown'}\`: `
        md += `${m.rect.width}x${m.rect.height}px at (${Math.round(m.rect.left)}, ${Math.round(m.rect.top)})\n`
        if (m.textContent) md += `  - Content: "${m.textContent}"\n`
      }
    }

    if (exported.distances.length > 0) {
      md += `\n## Distances\n\n`
      for (const d of exported.distances) {
        md += `- ${d.from} → ${d.to}: **${d.distance}px** (${d.axis})\n`
      }
    }

    return md
  }

  // ==========================================================================
  // Persistence
  // ==========================================================================

  function save(): void {
    if (typeof window === 'undefined') return
    try {
      const data = {
        measurements: selectedMeasurements.value.map(
          ({ elementRef, ...rest }) => rest
        ),
        guides: guides.value,
      }
      localStorage.setItem(`${STORAGE_KEY}-${pathname}`, JSON.stringify(data))
    } catch {
      /* ignore */
    }
  }

  function load(): void {
    if (typeof window === 'undefined') return
    try {
      const stored = localStorage.getItem(`${STORAGE_KEY}-${pathname}`)
      if (!stored) return
      const data = JSON.parse(stored)
      if (data.measurements) selectedMeasurements.value = data.measurements
      if (data.guides) guides.value = data.guides
    } catch {
      /* ignore */
    }
  }

  // Auto-save on changes
  watch(
    [selectedMeasurements, guides],
    () => save(),
    { deep: true }
  )

  // Clear state when leaving measurement mode
  watch(isMeasurementMode, (active) => {
    if (!active) {
      selectedMeasurement.value = null
      hoverElement.value = null
      hoverRect.value = null
      guidePreview.value = null
      start.value = null
      end.value = null
      isDragging.value = false
    }
  })

  // Keyboard shortcuts (ported 1:1 from mesurer's use-hotkeys)
  function handleKeyDown(event: KeyboardEvent) {
    if (!isMeasurementMode.value) return

    if (event.key === 'Alt') {
      altPressed.value = true
    }

    if (event.key === 'Escape') {
      history.recordSnapshot()
      clearAll()
      return
    }

    const key = event.key.toLowerCase()

    // Note: S/G handled by agentation's useKeyboardShortcuts — not here (double-fire would undo each other)

    // H = horizontal guide orientation
    if (key === 'h' && !event.ctrlKey && !event.metaKey) {
      guideOrientation.value = 'horizontal'
    }

    // V = vertical guide orientation
    if (key === 'v' && !event.ctrlKey && !event.metaKey) {
      guideOrientation.value = 'vertical'
    }

    // Ctrl/Cmd+A to select all guides
    if (key === 'a' && (event.ctrlKey || event.metaKey)) {
      if (guides.value.length > 0) {
        selectedGuideIds.value = guides.value.map(g => g.id)
        event.preventDefault()
      }
    }

    // Delete/Backspace to remove selected guides
    if (event.key === 'Backspace' || event.key === 'Delete') {
      if (selectedGuideIds.value.length > 0) {
        history.recordSnapshot()
        removeSelectedGuides()
        event.preventDefault()
      }
    }
  }

  function handleKeyUp(event: KeyboardEvent) {
    if (event.key === 'Alt') {
      altPressed.value = false
    }
  }

  onMounted(() => {
    load()
    window.addEventListener('keydown', handleKeyDown)
    window.addEventListener('keyup', handleKeyUp)
  })

  onUnmounted(() => {
    window.removeEventListener('keydown', handleKeyDown)
    window.removeEventListener('keyup', handleKeyUp)
  })

  // ==========================================================================
  // Return public API
  // ==========================================================================

  return {
    // State
    altPressed,
    toolMode,
    guidesEnabled,
    snapEnabled,
    snapGuidesEnabled,
    hoverHighlightEnabled,
    guideOrientation,
    start,
    end,
    isDragging,
    activeMeasurement,
    measurements,
    selectedMeasurement,
    selectedMeasurements,
    hoverRect,
    heldDistances,
    guides,
    draggingGuideId,
    selectedGuideIds,
    selectionOriginRect,
    hoverPointer,
    hoverElement,
    selectedElement,
    guidePreview,
    overlayRef,
    selectionRectRef,

    // Derived
    ...derived,
    distances,
    state,

    // Pointer handlers
    handlePointerDown: pointer.handlePointerDown,
    handlePointerMove: pointer.handlePointerMove,
    handlePointerUp: pointer.handlePointerUp,
    handlePointerLeave: pointer.handlePointerLeave,
    handleGuidePointerDown: pointer.handleGuidePointerDown,
    handleGuidePointerUp: pointer.handleGuidePointerUp,

    // Actions
    removeHeldDistance,
    removeSelectedGuides,
    clearAll,
    setToolMode,
    toggleGuideOrientation,
    getExportData,
    getExportMarkdown,
  }
}
