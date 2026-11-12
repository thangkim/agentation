// =============================================================================
// Draw mode — keyboard
// =============================================================================
//
// While Draw mode is on, the stage owns the keyboard: one window capture
// listener handles every key and stops it reaching the page and the rest of
// the toolbar. Letters match on e.code because Option rewrites e.key on macOS.
//
// Text fields (the in-place text editor, the layer rename input, settings
// inputs) keep their keys. Esc in the text editor leaves text editing.
//
// Keys that leave Draw mode or act on the toolbar (F, E, S, Shift+Option+A)
// call back into Agentation.vue, which owns the leave confirm.
//

import { onBeforeUnmount, onMounted } from 'vue'
import type { DrawShape, DrawTool } from './types'
import type { DrawSession } from './use-draw-session'

export type DrawKeyCallbacks = {
  /** F or E: leave Draw mode to Feedback or Edit (confirm first when there are marks). */
  leaveTo: (target: 'feedback' | 'edit') => void
  /** S: send the drawing. */
  send: () => void
  /** Shift+Option+A: collapse the toolbar (confirm first when there are marks). */
  toggleToolbar: () => void
  /** Esc with nothing to cancel, no selection and no marks: back to Feedback. */
  escapeEmpty: () => void
  /** True while a toolbar popover or confirm is open; Esc then belongs to it. */
  isToolbarPopoverOpen: () => boolean
  /** Close the open toolbar popover or confirm. */
  closeToolbarPopover: () => void
}

const TOOL_KEYS: Record<string, DrawTool> = {
  KeyV: 'select',
  KeyM: 'marquee',
  KeyD: 'pen',
  KeyP: 'pen',
  KeyR: 'rect',
  KeyO: 'ellipse',
  KeyL: 'line',
  KeyA: 'arrow',
  KeyT: 'text',
}

/** Z held longer than this springs back to the previous tool on release. */
const SPRING_MS = 250

function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  if (!el || !el.tagName) return false
  return el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable
}

export function useDrawKeys(session: DrawSession, cb: DrawKeyCallbacks) {
  const { scene, view, tools, clipboard } = session
  let zoomDownAt = 0
  let toolBeforeZoom: DrawTool | null = null

  function swallow(e: KeyboardEvent): void {
    e.preventDefault()
    e.stopPropagation()
    e.stopImmediatePropagation()
  }

  function onEscape(): void {
    if (cb.isToolbarPopoverOpen()) return cb.closeToolbarPopover()
    if (tools.cancel()) return
    if (session.marquee.value) {
      session.marquee.value = null
      return
    }
    if (scene.selection.value.length > 0) return scene.clearSelection()
    if (!session.hasMarks.value) cb.escapeEmpty()
  }

  function onKeyDown(e: KeyboardEvent): void {
    if (!session.active.value) return
    const mod = e.metaKey || e.ctrlKey

    if (e.key === 'Escape') {
      // Inputs (layer rename, settings) handle their own Esc; the text editor's Esc leaves editing.
      const el = e.target as HTMLElement | null
      if (isTypingTarget(el) && !el?.closest?.('[data-draw-text-editor]')) return
      swallow(e)
      onEscape()
      return
    }

    if (isTypingTarget(e.target)) return

    if (e.code === 'KeyA' && e.shiftKey && e.altKey && !mod) {
      swallow(e)
      cb.toggleToolbar()
      return
    }

    // Everything else stays inside Draw mode.
    swallow(e)
    if (session.capturing.value) return

    if (mod) {
      switch (e.code) {
        case 'KeyZ':
          if (e.shiftKey) scene.redo()
          else scene.undo()
          return
        case 'KeyY':
          scene.redo()
          return
        case 'KeyX':
          void clipboard.cut()
          return
        case 'KeyC':
          void clipboard.copy()
          return
        case 'KeyV':
          void clipboard.paste()
          return
        case 'KeyD':
          void clipboard.duplicate()
          return
        case 'Equal':
          return view.zoomStep(window.innerWidth / 2, window.innerHeight / 2, 1)
        case 'Minus':
          return view.zoomStep(window.innerWidth / 2, window.innerHeight / 2, -1)
      }
      return
    }

    if (e.code === 'Space') {
      view.spaceHeld.value = true
      return
    }
    if (e.key === 'Alt') {
      view.altHeld.value = true
      return
    }

    if (e.key === 'Backspace' || e.key === 'Delete') {
      void clipboard.deleteSelection()
      return
    }
    if (e.key === 'Enter') {
      tools.commit()
      return
    }

    const step = e.shiftKey ? 10 : 1
    switch (e.key) {
      case 'ArrowLeft': return tools.nudge(-step, 0)
      case 'ArrowRight': return tools.nudge(step, 0)
      case 'ArrowUp': return tools.nudge(0, -step)
      case 'ArrowDown': return tools.nudge(0, step)
    }

    if (e.altKey || e.shiftKey) return

    if (e.code === 'KeyZ') {
      if (e.repeat) return
      zoomDownAt = performance.now()
      if (session.tool.value !== 'zoom') toolBeforeZoom = session.tool.value
      session.setTool('zoom')
      return
    }
    if (e.code === 'KeyF') return cb.leaveTo('feedback')
    if (e.code === 'KeyE') return cb.leaveTo('edit')
    if (e.code === 'KeyS') return cb.send()

    const next = TOOL_KEYS[e.code]
    if (next) {
      tools.commit()
      session.setTool(next as DrawTool | DrawShape)
    }
  }

  function onKeyUp(e: KeyboardEvent): void {
    if (!session.active.value) return
    if (e.code === 'Space') view.spaceHeld.value = false
    if (e.key === 'Alt') view.altHeld.value = false
    if (e.code === 'KeyZ' && session.tool.value === 'zoom' && toolBeforeZoom) {
      if (performance.now() - zoomDownAt > SPRING_MS) session.setTool(toolBeforeZoom)
      toolBeforeZoom = null
    }
    if (!isTypingTarget(e.target)) e.stopPropagation()
  }

  /** Releasing modifiers while the window is in the background would leave them stuck. */
  function onBlur(): void {
    view.spaceHeld.value = false
    view.altHeld.value = false
  }

  onMounted(() => {
    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('keyup', onKeyUp, true)
    window.addEventListener('blur', onBlur)
  })
  onBeforeUnmount(() => {
    window.removeEventListener('keydown', onKeyDown, true)
    window.removeEventListener('keyup', onKeyUp, true)
    window.removeEventListener('blur', onBlur)
  })
}
