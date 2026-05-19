/**
 * Context Menu Composable
 *
 * Manages right-click context menu state for dev source actions.
 * Only activates when Agentation is active and in development mode.
 */
import { ref, computed, onMounted, onUnmounted } from 'vue'
import type { SourceLocationResult } from '../utils/source-location'
import { getSourceLocation, findNearestComponentSource } from '../utils/source-location'
import { identifyElement, getNearbyText, getElementClasses } from '../utils/element-identification'

export type ContextMenuAction = 'copy-source' | 'copy-context' | 'open-editor'

export interface ContextMenuTarget {
  element: HTMLElement
  sourceResult: SourceLocationResult
  elementName: string
  elementPath: string
  nearbyText?: string
  cssClasses?: string
}

export interface ContextMenuState {
  visible: boolean
  x: number
  y: number
  target: ContextMenuTarget | null
}

export interface UseContextMenuOptions {
  /** Returns true when Agentation is active */
  isActive: () => boolean
  /** Called when a context menu action is triggered */
  onAction: (action: ContextMenuAction, target: ContextMenuTarget) => void
  /** Optional: returns true if local editor open is available */
  hasEditorOpen?: () => boolean
}

export function useContextMenu(options: UseContextMenuOptions) {
  const { isActive, onAction, hasEditorOpen } = options

  const state = ref<ContextMenuState>({
    visible: false,
    x: 0,
    y: 0,
    target: null,
  })

  let suppressNextClick = false

  function close() {
    state.value.visible = false
    state.value.target = null
  }

  async function handleContextMenu(e: MouseEvent) {
    // Only show when Agentation is active
    if (!isActive()) return

    // Don't show on toolbar, markers, popups, or control panel elements
    const target = e.target as HTMLElement
    if (
      target.closest('[data-feedback-toolbar]') ||
      target.closest('[data-agentation-root]') ||
      target.closest('[data-annotation-marker]') ||
      target.closest('[data-annotation-popup]') ||
      target.closest('[data-control-panel]') ||
      target.closest('[data-control-panel-dropdown]')
    ) {
      return
    }

    // Find the actual element under cursor. Skip the click-shield (sits above
    // the page in targeting modes, z 99996) and other agentation chrome —
    // `elementFromPoint` would otherwise return the shield itself and source
    // resolution would run against an empty <div>. Mirrors the skip list in
    // `resolveOverlayTarget` (use-overlay-interaction.ts).
    const stack = document.elementsFromPoint(e.clientX, e.clientY) as HTMLElement[]
    const elementUnder = stack.find(el =>
      !el.closest('[data-agentation-shield]') &&
      !el.closest('[data-agentation-root]') &&
      !el.closest('[data-feedback-toolbar]') &&
      !el.closest('[data-annotation-marker]') &&
      !el.closest('[data-annotation-popup]') &&
      !el.closest('[data-control-panel]') &&
      !el.closest('[data-control-panel-dropdown]'),
    ) ?? null
    if (!elementUnder) return

    e.preventDefault()
    e.stopPropagation()

    // Try to get source location (async — uses vite-plugin-vue-tracer source maps)
    let sourceResult = await getSourceLocation(elementUnder)
    if (!sourceResult.found) {
      sourceResult = await findNearestComponentSource(elementUnder)
    }

    const { name: elementName, path: elementPath } = identifyElement(elementUnder)

    state.value = {
      visible: true,
      x: e.clientX,
      y: e.clientY,
      target: {
        element: elementUnder,
        sourceResult,
        elementName,
        elementPath,
        nearbyText: getNearbyText(elementUnder),
        cssClasses: getElementClasses(elementUnder),
      },
    }

    suppressNextClick = true
  }

  function handleClick() {
    if (suppressNextClick) {
      suppressNextClick = false
      return
    }
    close()
  }

  function handleKeyDown(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      close()
    }
  }

  function triggerAction(action: ContextMenuAction) {
    if (state.value.target) {
      onAction(action, state.value.target)
    }
    close()
  }

  const canOpenEditor = computed(() => {
    if (!hasEditorOpen) return false
    return hasEditorOpen()
  })

  onMounted(() => {
    document.addEventListener('contextmenu', handleContextMenu, true)
    document.addEventListener('click', handleClick, true)
    document.addEventListener('keydown', handleKeyDown, true)
  })

  onUnmounted(() => {
    document.removeEventListener('contextmenu', handleContextMenu, true)
    document.removeEventListener('click', handleClick, true)
    document.removeEventListener('keydown', handleKeyDown, true)
  })

  return {
    state,
    close,
    triggerAction,
    canOpenEditor,
  }
}
