import type { Ref } from 'vue'
import { detectPageSections } from '../../utils/design-mode-section-detection'
import { clearWireframeState } from '../../utils/storage'
import {
  DEFAULT_SIZES,
  type ComponentType,
  type DesignPlacement,
  type RearrangeState,
} from '../../utils/design-mode-types'
/* Global class names for the drag-preview element injected into document.body.
   Rules live in DesignPalette.vue's non-scoped <style> block.
   Prefixed with ag- to avoid host-page collisions. */
const AG_DRAG_PREVIEW = 'ag-drag-preview'
const AG_DRAG_PREVIEW_WIREFRAME = 'ag-drag-preview-wireframe'

export interface UseDesignPaletteActionsOptions {
  pathname: string
  designPlacements: Ref<DesignPlacement[]>
  rearrangeState: Ref<RearrangeState | null>
  blankCanvas: Ref<boolean>
  wireframePurpose: Ref<string>
  activeDesignComponent: Ref<ComponentType | null>
  designClearSignal: Ref<number>
  rearrangeClearSignal: Ref<number>
  designDeselectSignal: Ref<number>
  resetStashes: () => void
  /** Called after a successful palette drop to clear cross-overlay selection */
  clearDesignSelection: () => void
}

export function useDesignPaletteActions(opts: UseDesignPaletteActionsOptions) {
  function detectSections() {
    const sections = detectPageSections()
    const existing = opts.rearrangeState.value?.sections ?? []
    const existingSelectors = new Set(existing.map(s => s.selector))
    const newSections = sections.filter(s => !existingSelectors.has(s.selector))
    const merged = [...existing, ...newSections]
    const mergedOrder = [
      ...(opts.rearrangeState.value?.originalOrder ?? []),
      ...newSections.map(s => s.id),
    ]
    opts.rearrangeState.value = {
      sections: merged,
      originalOrder: mergedOrder,
      detectedAt: Date.now(),
    }
  }

  function clearDesignPlacements() {
    opts.designClearSignal.value += 1
    opts.rearrangeClearSignal.value += 1
    setTimeout(() => {
      opts.rearrangeState.value = {
        sections: [],
        originalOrder: [],
        detectedAt: Date.now(),
      }
    }, 200)
  }

  function wireframeStartOver() {
    opts.designClearSignal.value += 1
    opts.rearrangeState.value = { sections: [], originalOrder: [], detectedAt: Date.now() }
    opts.wireframePurpose.value = ''
    opts.resetStashes()
    clearWireframeState(opts.pathname)
  }

  function paletteDragStart(type: string, e: MouseEvent) {
    e.preventDefault()
    const componentType = type as ComponentType
    const def = DEFAULT_SIZES[componentType]
    let preview: HTMLDivElement | null = null
    let didDrag = false
    const startX = e.clientX
    const startY = e.clientY

    const toolbar = (e.target as HTMLElement).closest('[data-feedback-toolbar]')
    const toolbarTop = toolbar?.getBoundingClientRect().top ?? window.innerHeight

    const onMove = (ev: MouseEvent) => {
      const dx = ev.clientX - startX
      const dy = ev.clientY - startY

      if (!didDrag && (Math.abs(dx) > 4 || Math.abs(dy) > 4)) {
        didDrag = true
        preview = document.createElement('div')
        preview.className = `${AG_DRAG_PREVIEW}${opts.blankCanvas.value ? ` ${AG_DRAG_PREVIEW_WIREFRAME}` : ''}`
        document.body.appendChild(preview)
      }

      if (!preview) return

      const dist = Math.max(0, toolbarTop - ev.clientY)
      const progress = Math.min(1, dist / 180)
      const eased = 1 - Math.pow(1 - progress, 2)

      const minW = 28
      const minH = 20
      const maxW = Math.min(140, def.width * 0.18)
      const maxH = Math.min(90, def.height * 0.18)
      const w = minW + (maxW - minW) * eased
      const h = minH + (maxH - minH) * eased

      preview.style.width = `${w}px`
      preview.style.height = `${h}px`
      preview.style.left = `${ev.clientX - w / 2}px`
      preview.style.top = `${ev.clientY - h / 2}px`
      preview.style.opacity = `${0.5 + 0.5 * eased}`
      preview.textContent = eased > 0.25 ? type : ''
    }

    const onUp = (ev: MouseEvent) => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
      if (preview) document.body.removeChild(preview)

      if (didDrag) {
        const w = def.width
        const h = def.height
        const scrollY = window.scrollY
        const x = Math.max(0, ev.clientX - w / 2)
        const y = Math.max(0, ev.clientY + scrollY - h / 2)
        const placement: DesignPlacement = {
          id: `dp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          type: componentType,
          x,
          y,
          width: w,
          height: h,
          scrollY,
          timestamp: Date.now(),
        }
        opts.designPlacements.value = [...opts.designPlacements.value, placement]
        opts.activeDesignComponent.value = null
        opts.clearDesignSelection()
        opts.designDeselectSignal.value += 1
      }
    }

    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }

  return {
    detectSections,
    clearDesignPlacements,
    wireframeStartOver,
    paletteDragStart,
  }
}
