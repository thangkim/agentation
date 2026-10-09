// =============================================================================
// Popup Pair
// =============================================================================
//
// Shared state between the feedback popup and the Edit panel. While both are
// open the Edit panel docks beside the popup instead of above the toolbar,
// and the two move as one: they share a single drag offset, and a horizontal
// shift that keeps the pair on screen when neither side of the popup has
// room for the panel. The toolbar is not part of the pair and never moves.
//
// The popup publishes its anchored position (before drag and shift) and its
// size; the Edit panel reads them to place itself and writes `shiftX` back.
//

import { ref, shallowRef } from 'vue'
import { createFloatingDrag } from './use-floating-drag'

export interface PopupAnchor {
  /** Horizontal centre — the popup is centred on `left` via translateX(-50%). */
  centerX: number
  top?: number
  bottom?: number
}

const owner = shallowRef<symbol | null>(null)
const anchor = ref<PopupAnchor | null>(null)
const size = ref({ width: 0, height: 0 })
const shiftX = ref(0)
const drag = createFloatingDrag()

function claim(token: symbol) {
  drag.stop()
  drag.reset()
  owner.value = token
}

function release(token: symbol) {
  if (owner.value !== token) return
  drag.stop()
  drag.reset()
  owner.value = null
  anchor.value = null
}

export function usePopupPair() {
  return { owner, anchor, size, shiftX, drag, claim, release }
}
