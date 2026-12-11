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
// Keys that leave Draw mode or act on the toolbar (Feedback, Edit, Send, toggle
// toolbar) call back into Agentation.vue, which owns the leave confirm.
// Tool and action keys are rebindable (Settings → Shortcuts); the rest are fixed.
//

import { onBeforeUnmount, onMounted } from 'vue'
import type { DrawShape, DrawTool } from './types'
import type { DrawSession } from './use-draw-session'
import { useShortcutBindings, type ShortcutId } from '../use-shortcut-bindings'

export type DrawKeyCallbacks = {
  /** F or E: leave Draw mode to Feedback or Edit (confirm first when there are marks). */
  leaveTo: (target: 'feedback' | 'edit') => void
  /** C: copy the drawing. */
  copy: () => void
  /** Shift+Option+A: collapse the toolbar (confirm first when there are marks). */
  toggleToolbar: () => void
  /** Esc with nothing to cancel, no selection and no marks: back to Feedback. */
  escapeEmpty: () => void
  /** True while a toolbar popover or confirm is open; Esc then belongs to it. */
  isToolbarPopoverOpen: () => boolean
  /** Close the open toolbar popover or confirm. */
  closeToolbarPopover: () => void
}

const TOOL_ACTIONS: Partial<Record<ShortcutId, DrawTool>> = {
  select: 'select',
  marquee: 'marquee',
  pen: 'pen',
  rect: 'rect',
  ellipse: 'ellipse',
  line: 'line',
  arrow: 'arrow',
  text: 'text',
}

/** Wait this long for a paste event after Cmd+V before pasting the internal clipboard. */
const PASTE_FALLBACK_MS = 120

/** Z held longer than this springs back to the previous tool on release. */
const SPRING_MS = 250

function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  if (!el || !el.tagName) return false
  return el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable
}

export function useDrawKeys(session: DrawSession, cb: DrawKeyCallbacks) {
  const { scene, view, tools, clipboard } = session
  const bindings = useShortcutBindings()
  let zoomDownAt = 0
  let toolBeforeZoom: DrawTool | null = null
  let pasteFallback: ReturnType<typeof setTimeout> | null = null

  function clearPasteFallback(): void {
    if (pasteFallback) clearTimeout(pasteFallback)
    pasteFallback = null
  }

  function onPaste(e: ClipboardEvent): void {
    if (!session.active.value || isTypingTarget(e.target)) return
    clearPasteFallback()
    e.preventDefault()
    e.stopPropagation()
    if (session.capturing.value) return
    clipboard.pasteFromEvent(e)
  }

  function swallow(e: KeyboardEvent): void {
    e.preventDefault()
    e.stopPropagation()
    e.stopImmediatePropagation()
  }

  function onEscape(): void {
    if (cb.isToolbarPopoverOpen()) return cb.closeToolbarPopover()
    if (tools.cancel()) return
    if (clipboard.deselect()) return
    if (scene.selection.value.length > 0) return scene.clearSelection()
    if (!session.hasMarks.value) cb.escapeEmpty()
  }

  function onKeyDown(e: KeyboardEvent): void {
    if (!session.active.value || bindings.recording.value) return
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

    const action = bindings.actionFor(e, 'draw')

    if (action === 'toggle-toolbar') {
      swallow(e)
      cb.toggleToolbar()
      return
    }

    // Cmd+V: let the browser fire its paste event, which carries images from the
    // system clipboard. Keep the key away from the page, but don't cancel it.
    if (mod && !e.shiftKey && !e.altKey && e.code === 'KeyV') {
      e.stopPropagation()
      e.stopImmediatePropagation()
      if (session.capturing.value) return e.preventDefault()
      clearPasteFallback()
      // No paste event (nothing focusable, restricted embed): paste the internal clipboard.
      pasteFallback = setTimeout(() => {
        pasteFallback = null
        void clipboard.paste()
      }, PASTE_FALLBACK_MS)
      return
    }

    // Everything else stays inside Draw mode.
    swallow(e)
    if (session.capturing.value) return

    // Cmd+C copies the selected layers; with none selected it is the bound Copy.
    const copiesLayers = action === 'copy' && e.code === 'KeyC' && scene.selection.value.length > 0
    if (mod && (!action || copiesLayers)) {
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
        case 'KeyD':
          // Photoshop's Deselect when there is a pixel selection; otherwise duplicate the layers.
          if (!clipboard.deselect()) void clipboard.duplicate()
          return
        case 'KeyJ':
          // Photoshop's "layer via copy": the selected area as a new layer, in place.
          if (!e.shiftKey) void clipboard.copyToLayer()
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

    if (e.code === 'KeyZ' && !e.altKey && !e.shiftKey) {
      if (e.repeat) return
      zoomDownAt = performance.now()
      if (session.tool.value !== 'zoom') toolBeforeZoom = session.tool.value
      session.setTool('zoom')
      return
    }
    if (action === 'feedback') return cb.leaveTo('feedback')
    if (action === 'edit') return cb.leaveTo('edit')
    if (action === 'copy') return cb.copy()

    // P stays a pen alias while nothing in Draw mode is bound to it.
    const plainP = !action && e.code === 'KeyP' && !e.altKey && !e.shiftKey
    const next = action ? TOOL_ACTIONS[action] : plainP ? 'pen' : undefined
    if (next) {
      // V and M keep the layer selection: M acts on the selected layer, and V moves it.
      if (next === 'select' || next === 'marquee') tools.finishEditing()
      else tools.commit()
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
    window.addEventListener('paste', onPaste, true)
    window.addEventListener('blur', onBlur)
  })
  onBeforeUnmount(() => {
    window.removeEventListener('keydown', onKeyDown, true)
    window.removeEventListener('keyup', onKeyUp, true)
    window.removeEventListener('paste', onPaste, true)
    window.removeEventListener('blur', onBlur)
    clearPasteFallback()
  })
}
