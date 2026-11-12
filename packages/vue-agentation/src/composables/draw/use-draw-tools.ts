// =============================================================================
// Draw mode — tools: select and transform, pen, shapes, text
// (contract; phase 3 implements)
// =============================================================================
//
// Registers pointer handlers on the core for 'select', 'pen', 'rect',
// 'ellipse', 'line', 'arrow' and 'text'. ('marquee' is registered by the
// clipboard, 'zoom' is handled by the stage.)
//
// After a shape or text box is placed, the tool returns to Select with the
// new layer selected.
//

import { ref } from 'vue'
import type { DrawCore } from './use-draw-session'

export type DrawTools = ReturnType<typeof useDrawTools>

export function useDrawTools(core: DrawCore) {
  void core
  /** A pointer gesture (draw, move, resize, rotate) is in progress. */
  const gesturing = ref(false)

  /** Move the selected layers by (dx, dy) scene px — arrow keys. One undo step per key press. */
  function nudge(_dx: number, _dy: number): void {}

  /** Enter: finish text editing or the current transform. Returns true if it did something. */
  function commit(): boolean {
    return false
  }

  /**
   * Esc, first step: cancel an in-progress gesture (restoring the layers), or
   * leave text editing. Returns true if it did something; the caller then
   * stops the Esc chain.
   */
  function cancel(): boolean {
    return false
  }

  /** Start editing a text layer in place (double-click, or right after placing). */
  function editText(_id: string): void {}

  return { gesturing, nudge, commit, cancel, editText }
}
