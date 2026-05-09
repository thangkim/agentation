import { ref, type Ref } from 'vue'
import type { DesignPlacement, RearrangeState } from '../../utils/design-mode-types'

export interface UseDesignRearrangeCoordinatorOptions {
  designPlacements: Ref<DesignPlacement[]>
  rearrangeState: Ref<RearrangeState | null>
  designDeselectSignal: Ref<number>
  rearrangeDeselectSignal: Ref<number>
}

/**
 * Coordinates selection + drag state across the DesignMode and RearrangeOverlay
 * surfaces. When the user shift-selects across both, dragging in one moves the
 * other's selected items in lockstep.
 */
export function useDesignRearrangeCoordinator(opts: UseDesignRearrangeCoordinatorOptions) {
  const designSelectedIds = ref<Set<string>>(new Set())
  const rearrangeSelectedIds = ref<Set<string>>(new Set())
  let crossDragStart: Map<string, { x: number; y: number }> | null = null

  function handleDesignSelectionChange(ids: Set<string>, isShift: boolean) {
    designSelectedIds.value = ids
    if (!isShift) {
      rearrangeSelectedIds.value = new Set()
      opts.rearrangeDeselectSignal.value += 1
    }
  }

  function handleDesignDragMove(dx: number, dy: number) {
    const selIds = rearrangeSelectedIds.value
    if (!selIds.size || !opts.rearrangeState.value) return
    if (!crossDragStart) {
      crossDragStart = new Map()
      for (const s of opts.rearrangeState.value.sections) {
        if (selIds.has(s.id)) crossDragStart.set(s.id, { x: s.currentRect.x, y: s.currentRect.y })
      }
    }
    for (const s of opts.rearrangeState.value.sections) {
      if (!selIds.has(s.id)) continue
      const outlineEl = document.querySelector(`[data-rearrange-section="${s.id}"]`) as HTMLElement | null
      if (outlineEl) outlineEl.style.transform = `translate(${dx}px, ${dy}px)`
    }
  }

  function handleDesignDragEnd(dx: number, dy: number, committed: boolean) {
    const selIds = rearrangeSelectedIds.value
    const starts = crossDragStart
    crossDragStart = null
    if (!selIds.size || !opts.rearrangeState.value || !starts) return
    for (const id of selIds) {
      const el = document.querySelector(`[data-rearrange-section="${id}"]`) as HTMLElement | null
      if (el) el.style.transform = ''
    }
    if (committed) {
      opts.rearrangeState.value = {
        ...opts.rearrangeState.value,
        sections: opts.rearrangeState.value.sections.map(s => {
          const start = starts.get(s.id)
          if (!start) return s
          return { ...s, currentRect: { ...s.currentRect, x: Math.max(0, start.x + dx), y: Math.max(0, start.y + dy) } }
        }),
      }
    }
  }

  function handleRearrangeSelectionChange(ids: Set<string>, isShift: boolean) {
    rearrangeSelectedIds.value = ids
    if (!isShift) {
      designSelectedIds.value = new Set()
      opts.designDeselectSignal.value += 1
    }
  }

  function handleRearrangeDragMove(dx: number, dy: number) {
    const selIds = designSelectedIds.value
    if (!selIds.size) return
    if (!crossDragStart) {
      crossDragStart = new Map()
      for (const p of opts.designPlacements.value) {
        if (selIds.has(p.id)) crossDragStart.set(p.id, { x: p.x, y: p.y })
      }
    }
    for (const id of selIds) {
      const el = document.querySelector(`[data-design-placement="${id}"]`) as HTMLElement | null
      if (el) el.style.transform = `translate(${dx}px, ${dy}px)`
    }
  }

  function handleRearrangeDragEnd(dx: number, dy: number, committed: boolean) {
    const selIds = designSelectedIds.value
    const starts = crossDragStart
    crossDragStart = null
    if (!selIds.size || !starts) return
    for (const id of selIds) {
      const el = document.querySelector(`[data-design-placement="${id}"]`) as HTMLElement | null
      if (el) el.style.transform = ''
    }
    if (committed) {
      opts.designPlacements.value = opts.designPlacements.value.map(p => {
        const start = starts.get(p.id)
        if (!start) return p
        return { ...p, x: Math.max(0, start.x + dx), y: Math.max(0, start.y + dy) }
      })
    }
  }

  return {
    designSelectedIds,
    rearrangeSelectedIds,
    handleDesignSelectionChange,
    handleDesignDragMove,
    handleDesignDragEnd,
    handleRearrangeSelectionChange,
    handleRearrangeDragMove,
    handleRearrangeDragEnd,
  }
}
