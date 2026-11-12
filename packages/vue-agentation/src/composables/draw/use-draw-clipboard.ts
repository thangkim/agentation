// =============================================================================
// Draw mode — marquee and internal clipboard (contract; phase 5 implements)
// =============================================================================
//
// Registers the 'marquee' tool on the core. Operations act on the marquee
// area when there is one, otherwise on the selected layers:
//
//   cut()        area: pixels to clipboard, area filled   layers: to clipboard, removed
//   copy()       area: pixels copied                      layers: copied
//   paste()      new image layer / layers in the original position, selected
//   duplicate()  new image layer / layers offset 10px, selected
//   deleteSelection()  area: filled with background colour   layers: removed
//
// The fill colour is the most common colour in a 2px ring just outside the
// area. Each operation is one undo step. The clipboard is internal; the
// system clipboard is not touched.
//

import type { DrawCore } from './use-draw-session'

export type DrawClipboard = ReturnType<typeof useDrawClipboard>

export function useDrawClipboard(core: DrawCore) {
  void core
  async function cut(): Promise<void> {}
  async function copy(): Promise<void> {}
  async function paste(): Promise<void> {}
  async function duplicate(): Promise<void> {}
  async function deleteSelection(): Promise<void> {}
  return { cut, copy, paste, duplicate, deleteSelection }
}
