// =============================================================================
// Layers panel — drag-to-reorder maths (pure, unit tested)
// =============================================================================
//
// The panel lists marks newest on top: row 0 is the last layer in the scene,
// and the screenshot (array index 0) is not a draggable row. A "gap" is the
// slot before row g; gap === rowCount is the slot just above the screenshot.
//

/**
 * Gap under the pointer: the first row whose vertical middle is below `y`,
 * or `mids.length` when the pointer is past every row.
 */
export function dropGap(y: number, mids: number[]): number {
  for (let i = 0; i < mids.length; i++) {
    if (y < mids[i]) return i
  }
  return mids.length
}

/** Panel row of a mark at array `index`, for a scene of `layerCount` layers (screenshot included). */
export function rowOfIndex(index: number, layerCount: number): number {
  return layerCount - 1 - index
}

/**
 * Array index to pass to scene.moveLayer when the row at `fromRow` is dropped
 * into `gap`, or null when the drop leaves it where it is.
 */
export function dropTargetIndex(fromRow: number, gap: number, layerCount: number): number | null {
  const rowCount = layerCount - 1
  if (fromRow < 0 || fromRow >= rowCount) return null
  const g = Math.max(0, Math.min(gap, rowCount))
  // Gaps on either side of the dragged row don't move it.
  if (g === fromRow || g === fromRow + 1) return null
  const finalRow = g > fromRow ? g - 1 : g
  return layerCount - 1 - finalRow
}
