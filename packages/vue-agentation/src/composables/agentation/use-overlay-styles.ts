import { ref, watch, type Ref, type CSSProperties } from 'vue'
import type { Annotation } from '../../types'
import { getTopRect, isInPage } from '../../utils/frame-pierce'

interface OriginRect { x: number; y: number; width: number; height: number }

export interface UseOverlayStylesOptions {
  scrollY: Ref<number>
  selectionOriginRect: Ref<OriginRect | null>
}

const ORIGIN_TRANSITION_MS = 140

/** Feedback popup: fixed width, and a height estimate (breadcrumb + 320px
 *  textarea + actions) used to decide whether it opens above or below. */
const POPUP_WIDTH = 320
const POPUP_HEIGHT_ESTIMATE = 500
const POPUP_EDGE_MARGIN = 16

export function useOverlayStyles({ scrollY, selectionOriginRect }: UseOverlayStylesOptions) {
  const originAnimationPhase = ref<'origin' | 'target'>('target')
  let originAnimationFrame: number | null = null

  watch(selectionOriginRect, (val) => {
    if (val) {
      originAnimationPhase.value = 'origin'
      if (originAnimationFrame) cancelAnimationFrame(originAnimationFrame)
      originAnimationFrame = requestAnimationFrame(() => {
        originAnimationPhase.value = 'target'
        originAnimationFrame = null
      })
    }
  })

  function popupStyle(markerXPct: number, markerYAbs: number, isFixed: boolean): CSSProperties {
    const markerY = isFixed ? markerYAbs : markerYAbs - scrollY.value
    const vh = window.innerHeight
    const halfWidth = POPUP_WIDTH / 2 + POPUP_EDGE_MARGIN
    const centeredLeft = Math.max(halfWidth, Math.min(window.innerWidth - halfWidth, (markerXPct / 100) * window.innerWidth))
    // Open below the marker when it fits, else above; on short screens pin it
    // as low as it fits and let it scroll (max-height in PopupShell).
    const needed = POPUP_HEIGHT_ESTIMATE + POPUP_EDGE_MARGIN + 20
    const posY: CSSProperties =
      vh - markerY >= needed
        ? { top: `${markerY + 20}px` }
        : markerY >= needed
          ? { bottom: `${vh - markerY + 20}px` }
          : { top: `${Math.max(POPUP_EDGE_MARGIN, vh - POPUP_EDGE_MARGIN - POPUP_HEIGHT_ESTIMATE)}px` }
    return { left: `${centeredLeft}px`, width: `${POPUP_WIDTH}px`, ...posY }
  }

  function markerTooltipStyle(annotation: Annotation): CSSProperties {
    const markerX = (annotation.x / 100) * window.innerWidth
    const result: CSSProperties = {}
    const spaceBelow = window.innerHeight - annotation.y - 22 - 10
    if (spaceBelow < 80) { result.top = 'auto'; result.bottom = 'calc(100% + 10px)' }
    const tooltipMaxWidth = 200
    const centerX = markerX - tooltipMaxWidth / 2
    if (centerX < 10) { result.left = `calc(50% + ${10 - centerX}px)` }
    else if (centerX + tooltipMaxWidth > window.innerWidth - 10) { result.left = `calc(50% - ${centerX + tooltipMaxWidth - (window.innerWidth - 10)}px)` }
    return result
  }

  function popupAccentColor(isMulti?: boolean): string {
    return isMulti ? 'var(--agentation-color-green)' : 'var(--agentation-color-accent)'
  }

  function bbViewportStyle(bb: { x: number; y: number; width: number; height: number }, isFixed: boolean): CSSProperties {
    return { left: `${bb.x}px`, top: `${isFixed ? bb.y : bb.y - scrollY.value}px`, width: `${bb.width}px`, height: `${bb.height}px` }
  }

  function multiBbViewportStyle(bb: { x: number; y: number; width: number; height: number }): CSSProperties {
    return { left: `${bb.x}px`, top: `${bb.y - scrollY.value}px`, width: `${bb.width}px`, height: `${bb.height}px` }
  }

  function isInDocument(el: HTMLElement | null | undefined): el is HTMLElement {
    return !!el && isInPage(el)
  }

  function liveRect(el: HTMLElement | null | undefined): DOMRect | null {
    return isInDocument(el) ? getTopRect(el) : null
  }

  function elementRectStyle(el: HTMLElement): CSSProperties {
    const r = getTopRect(el)
    return { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` }
  }

  function pendingMultiSelectStyle(el: HTMLElement): CSSProperties {
    const origin = selectionOriginRect.value
    if (origin && originAnimationPhase.value === 'origin') {
      return {
        left: `${origin.x}px`,
        top: `${origin.y}px`,
        width: `${origin.width}px`,
        height: `${origin.height}px`,
        transition: `left ${ORIGIN_TRANSITION_MS}ms ease, top ${ORIGIN_TRANSITION_MS}ms ease, width ${ORIGIN_TRANSITION_MS}ms ease, height ${ORIGIN_TRANSITION_MS}ms ease`,
      }
    }
    const base = elementRectStyle(el)
    if (origin) {
      return {
        ...base,
        transition: `left ${ORIGIN_TRANSITION_MS}ms ease, top ${ORIGIN_TRANSITION_MS}ms ease, width ${ORIGIN_TRANSITION_MS}ms ease, height ${ORIGIN_TRANSITION_MS}ms ease`,
      }
    }
    return base
  }

  function multiSelectItemStyle(el: HTMLElement, totalCount: number): CSSProperties {
    const r = getTopRect(el)
    const base: CSSProperties = { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` }
    if (totalCount <= 1) {
      return { ...base, borderColor: 'color-mix(in srgb, var(--agentation-color-accent) 60%, transparent)', backgroundColor: 'color-mix(in srgb, var(--agentation-color-accent) 5%, transparent)' }
    }
    return base
  }

  function dragHighlightStyle(rect: { x: number; y: number; width: number; height: number }): CSSProperties {
    return { transform: `translate(${rect.x}px, ${rect.y}px)`, width: `${rect.width}px`, height: `${rect.height}px` }
  }

  function singleOutlineAccentStyle(): CSSProperties {
    return { borderColor: 'color-mix(in srgb, var(--agentation-color-accent) 60%, transparent)', backgroundColor: 'color-mix(in srgb, var(--agentation-color-accent) 5%, transparent)' }
  }

  return {
    popupStyle,
    markerTooltipStyle,
    popupAccentColor,
    bbViewportStyle,
    multiBbViewportStyle,
    isInDocument,
    liveRect,
    elementRectStyle,
    pendingMultiSelectStyle,
    multiSelectItemStyle,
    dragHighlightStyle,
    singleOutlineAccentStyle,
  }
}
