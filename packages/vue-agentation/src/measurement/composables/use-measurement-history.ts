// =============================================================================
// Measurement History — Ported from mesurer's use-measurer-history.ts
// Undo/redo with Ctrl+Z / Ctrl+Shift+Z
// =============================================================================

import { onMounted, onUnmounted, type Ref } from 'vue'
import type {
  DistanceOverlay,
  Guide,
  GuidePreview,
  InspectMeasurement,
  Measurement,
  Point,
  Rect,
  ToolMode,
} from '../types'

type MeasurerSnapshot = {
  toolMode: ToolMode
  guideOrientation: 'vertical' | 'horizontal'
  measurements: Measurement[]
  activeMeasurement: Measurement | null
  selectedMeasurements: InspectMeasurement[]
  selectedMeasurement: InspectMeasurement | null
  heldDistances: DistanceOverlay[]
  guides: Guide[]
  selectedGuideIds: string[]
  draggingGuideId: string | null
}

export type UseMeasurementHistoryOptions = {
  toolMode: Ref<ToolMode>
  guideOrientation: Ref<'vertical' | 'horizontal'>
  measurements: Ref<Measurement[]>
  activeMeasurement: Ref<Measurement | null>
  selectedMeasurements: Ref<InspectMeasurement[]>
  selectedMeasurement: Ref<InspectMeasurement | null>
  heldDistances: Ref<DistanceOverlay[]>
  guides: Ref<Guide[]>
  selectedGuideIds: Ref<string[]>
  draggingGuideId: Ref<string | null>
  // Transient state to clear on undo/redo
  start: Ref<Point | null>
  end: Ref<Point | null>
  isDragging: Ref<boolean>
  guidePreview: Ref<GuidePreview | null>
  hoverRect: Ref<Rect | null>
  hoverElement: Ref<HTMLElement | null>
  selectedElement: Ref<HTMLElement | null>
  selectionOriginRect: Ref<Rect | null>
  selectionRectRef: Ref<Rect | null>
}

const HISTORY_LIMIT = 50

export function useMeasurementHistory(options: UseMeasurementHistoryOptions) {
  const history: MeasurerSnapshot[] = []
  const future: MeasurerSnapshot[] = []
  let lastSignature: string | null = null

  function captureSnapshot(): MeasurerSnapshot {
    return {
      toolMode: options.toolMode.value,
      guideOrientation: options.guideOrientation.value,
      measurements: [...options.measurements.value],
      activeMeasurement: options.activeMeasurement.value,
      selectedMeasurements: [...options.selectedMeasurements.value],
      selectedMeasurement: options.selectedMeasurement.value,
      heldDistances: [...options.heldDistances.value],
      guides: [...options.guides.value],
      selectedGuideIds: [...options.selectedGuideIds.value],
      draggingGuideId: options.draggingGuideId.value,
    }
  }

  function getSignature(snapshot: MeasurerSnapshot): string {
    const serializeRect = (rect: Rect) =>
      `${Math.round(rect.left)}:${Math.round(rect.top)}:${Math.round(rect.width)}:${Math.round(rect.height)}`
    return [
      snapshot.toolMode,
      snapshot.guideOrientation,
      snapshot.measurements.map((m) => `${m.id}@${serializeRect(m.rect)}`).join(','),
      snapshot.activeMeasurement ? `${snapshot.activeMeasurement.id}@${serializeRect(snapshot.activeMeasurement.rect)}` : '',
      snapshot.selectedMeasurements.map((m) => `${m.id}@${serializeRect(m.rect)}`).join(','),
      snapshot.selectedMeasurement ? `${snapshot.selectedMeasurement.id}@${serializeRect(snapshot.selectedMeasurement.rect)}` : '',
      snapshot.heldDistances.map((d) => d.id).join(','),
      snapshot.guides.map((g) => `${g.id}:${g.position}`).join(','),
      snapshot.selectedGuideIds.join(','),
      snapshot.draggingGuideId ?? '',
    ].join('|')
  }

  function recordSnapshot() {
    const snapshot = captureSnapshot()
    const signature = getSignature(snapshot)
    if (lastSignature === signature) return
    history.push(snapshot)
    future.length = 0
    lastSignature = signature
    if (history.length > HISTORY_LIMIT) history.shift()
  }

  function restoreSnapshot(snapshot: MeasurerSnapshot) {
    options.toolMode.value = snapshot.toolMode
    options.guideOrientation.value = snapshot.guideOrientation
    options.measurements.value = snapshot.measurements
    options.activeMeasurement.value = snapshot.activeMeasurement
    options.selectedMeasurements.value = snapshot.selectedMeasurements
    options.selectedMeasurement.value = snapshot.selectedMeasurement
    options.heldDistances.value = snapshot.heldDistances
    options.guides.value = snapshot.guides
    options.selectedGuideIds.value = snapshot.selectedGuideIds
    options.draggingGuideId.value = snapshot.draggingGuideId
    // Clear transient state
    options.start.value = null
    options.end.value = null
    options.isDragging.value = false
    options.guidePreview.value = null
    options.hoverRect.value = null
    options.hoverElement.value = null
    options.selectionOriginRect.value = null
    options.selectionRectRef.value = null
    const nextSelected =
      snapshot.selectedMeasurement?.elementRef ??
      snapshot.selectedMeasurements[snapshot.selectedMeasurements.length - 1]?.elementRef ??
      null
    options.selectedElement.value = nextSelected
  }

  function undo() {
    const prev = history.pop()
    if (!prev) return
    future.push(captureSnapshot())
    if (future.length > HISTORY_LIMIT) future.shift()
    lastSignature = null
    restoreSnapshot(prev)
  }

  function redo() {
    const next = future.pop()
    if (!next) return
    history.push(captureSnapshot())
    if (history.length > HISTORY_LIMIT) history.shift()
    lastSignature = null
    restoreSnapshot(next)
  }

  /** Returns a one-shot commit function. Call before mutating state. */
  function createActionCommit() {
    let committed = false
    return () => {
      if (committed) return
      recordSnapshot()
      committed = true
    }
  }

  function handleKeyDown(event: KeyboardEvent) {
    if (!(event.metaKey || event.ctrlKey)) return
    if (event.key.toLowerCase() !== 'z') return
    if (event.shiftKey) {
      if (future.length === 0) return
      event.preventDefault()
      redo()
    } else {
      if (history.length === 0) return
      event.preventDefault()
      undo()
    }
  }

  onMounted(() => {
    window.addEventListener('keydown', handleKeyDown)
  })

  onUnmounted(() => {
    window.removeEventListener('keydown', handleKeyDown)
  })

  return {
    recordSnapshot,
    createActionCommit,
  }
}
