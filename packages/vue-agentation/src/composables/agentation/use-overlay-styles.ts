import { ref, watch, type Ref, type CSSProperties } from 'vue'
import type { Annotation } from '../../types'

interface OriginRect { x: number; y: number; width: number; height: number }

export interface UseOverlayStylesOptions {
  scrollY: Ref<number>
  selectionOriginRect: Ref<OriginRect | null>
}

const ORIGIN_TRANSITION_MS = 140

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
    const centeredLeft = Math.max(160, Math.min(window.innerWidth - 160, (markerXPct / 100) * window.innerWidth))
    const posY: CSSProperties =
      markerY > window.innerHeight - 290
        ? { bottom: `${window.innerHeight - markerY + 20}px` }
        : { top: `${markerY + 20}px` }
    return { left: `${centeredLeft}px`, ...posY }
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
    return !!el && document.contains(el)
  }

  function liveRect(el: HTMLElement | null | undefined): DOMRect | null {
    return isInDocument(el) ? el.getBoundingClientRect() : null
  }

  function elementRectStyle(el: HTMLElement): CSSProperties {
    const r = el.getBoundingClientRect()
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
    const r = el.getBoundingClientRect()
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
