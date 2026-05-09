// =============================================================================
// Motion tokens — JS mirror of the CSS custom properties in `tokens.css`.
// motion-v transitions take numeric durations (seconds) and bezier arrays, so
// CSS variables can't be passed through directly. Keeping the values in one
// place here so JS-driven motion stays in sync with CSS-driven transitions.
//
// Source of truth: `tokens.css` (--ag-duration-*, --ag-ease-*, --ag-easing-*).
// If you change one, change the other.
// =============================================================================

export const AG_DURATION_FAST = 0.15 // 150ms — most common, hover/icon swaps
export const AG_DURATION_BASE = 0.2 // 200ms — panel enter/exit
export const AG_DURATION_SLOW = 0.3 // 300ms — content swap, height tween

type Bezier = [number, number, number, number]

export const AG_EASE_OUT_QUAD: Bezier = [0.25, 0.46, 0.45, 0.94]
export const AG_EASE_OUT_CUBIC: Bezier = [0.215, 0.61, 0.355, 1]
export const AG_EASE_OUT_QUART: Bezier = [0.165, 0.84, 0.44, 1]
export const AG_EASE_OUT_EXPO: Bezier = [0.19, 1, 0.22, 1]
export const AG_EASE_IN_OUT_CUBIC: Bezier = [0.645, 0.045, 0.355, 1]
export const AG_EASING_SPRING: Bezier = [0.34, 1.56, 0.64, 1]

// Default project ease — matches `--ag-easing-out: var(--ag-ease-out-quart)`.
export const AG_EASING_OUT: Bezier = AG_EASE_OUT_QUART
