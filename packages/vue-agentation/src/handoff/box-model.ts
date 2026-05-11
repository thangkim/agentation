// =============================================================================
// Handoff — Box model snapshot
//
// Wraps getComputedStyle + getBoundingClientRect into a HandoffBoxModel.
// Only invoked on demand (popup open / packet build), never on hover frames.
// =============================================================================

import type { HandoffBoxModel, HandoffBoxSides, HandoffComputedStyles } from './types'
import { matchTailwindClasses } from './tailwind-match'
import { recognizeSemanticTokens } from './design-system-context'
import { detectComponent } from './component-detection'

function pxValue(raw: string): number {
  const n = parseFloat(raw)
  return Number.isFinite(n) ? n : 0
}

function sides(
  styles: CSSStyleDeclaration,
  top: keyof CSSStyleDeclaration,
  right: keyof CSSStyleDeclaration,
  bottom: keyof CSSStyleDeclaration,
  left: keyof CSSStyleDeclaration,
): HandoffBoxSides {
  return {
    top: pxValue(styles[top] as string),
    right: pxValue(styles[right] as string),
    bottom: pxValue(styles[bottom] as string),
    left: pxValue(styles[left] as string),
  }
}

function optionalString(value: string | undefined): string | undefined {
  return value && value !== '' && value !== 'normal' ? value : undefined
}

function snapshotComputed(el: HTMLElement): HandoffComputedStyles {
  const rect = el.getBoundingClientRect()
  const styles = window.getComputedStyle(el)

  return {
    width: Math.round(rect.width),
    height: Math.round(rect.height),
    padding: sides(styles, 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft'),
    margin:  sides(styles, 'marginTop',  'marginRight',  'marginBottom',  'marginLeft'),
    border:  sides(styles, 'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth'),
    borderRadius: styles.borderRadius || '0px',
    display: optionalString(styles.display),
    gap: optionalString(styles.gap),
    flexDirection: optionalString(styles.flexDirection),
    justifyContent: optionalString(styles.justifyContent),
    alignItems: optionalString(styles.alignItems),
    fontFamily: optionalString(styles.fontFamily),
    fontSize: optionalString(styles.fontSize),
    fontWeight: optionalString(styles.fontWeight),
    lineHeight: optionalString(styles.lineHeight),
    color: optionalString(styles.color),
    backgroundColor: optionalString(styles.backgroundColor),
  }
}

/**
 * Snapshot the full HandoffBoxModel for an element:
 *   1. Computed CSS (subset the Spec card needs)
 *   2. Matched Tailwind utility classes
 *   3. Recognized HDS semantic tokens
 *   4. Nearest Vue component + props
 *   5. Full class list
 *
 * Returns an empty-shape model if invoked server-side (no `window`).
 */
export function getHandoffBoxModel(el: HTMLElement): HandoffBoxModel {
  if (typeof window === 'undefined') {
    return {
      computed: emptyComputed(),
      tailwind: [],
      tokens: [],
      allClasses: [],
    }
  }

  const classList = Array.from(el.classList)
  const computed = snapshotComputed(el)

  return {
    computed,
    tailwind: matchTailwindClasses(classList, computed),
    tokens: recognizeSemanticTokens(classList),
    component: detectComponent(el),
    allClasses: classList,
  }
}

function emptyComputed(): HandoffComputedStyles {
  const zeroSides: HandoffBoxSides = { top: 0, right: 0, bottom: 0, left: 0 }
  return {
    width: 0,
    height: 0,
    padding: zeroSides,
    margin: zeroSides,
    border: zeroSides,
    borderRadius: '0px',
  }
}
