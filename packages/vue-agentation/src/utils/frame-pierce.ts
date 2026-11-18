// =============================================================================
// Frame piercing — select elements inside same-origin iframes
// =============================================================================
//
// `document.elementsFromPoint` stops at the <iframe> element, so a click over
// a frame selects the whole frame. These helpers descend into frames that the
// page is allowed to read (same-origin / srcdoc) and map rects back into the
// top window's viewport so every overlay keeps drawing in one coordinate space.
// Cross-origin frames cannot be read; they stay a single selectable element,
// unless the browser extension's frame agent mirrors them (see remote-frame.ts).
//

import {
  ensureRemoteElementDetails,
  getRemoteFrameDocument,
  getRemoteFrameOfDocument,
  getRemoteStyle,
  isRemoteDocument,
  remoteElementsFromPoint,
} from './remote-frame'

export type FrameTransform = { left: number; top: number; scaleX: number; scaleY: number }

/** Separates the frame hops from the in-frame selector, e.g. `iframe#a >>> .btn`. */
export const FRAME_SELECTOR_SEPARATOR = ' >>> '

const IDENTITY: FrameTransform = { left: 0, top: 0, scaleX: 1, scaleY: 1 }

const XHTML_NS = 'http://www.w3.org/1999/xhtml'

/** `instanceof Element` that also holds for elements created in an iframe's realm. */
export function isElementNode(value: unknown): value is Element {
  return !!value && typeof value === 'object' && (value as Node).nodeType === 1
}

/** `instanceof HTMLElement` that also holds for elements created in an iframe's realm. */
export function isHtmlElement(value: unknown): value is HTMLElement {
  return isElementNode(value) && value.namespaceURI === XHTML_NS
}

export function isFrameElement(el: Element | null | undefined): el is HTMLIFrameElement {
  return !!el && (el.tagName === 'IFRAME' || el.tagName === 'FRAME')
}

/**
 * The frame's document when the page may read it. For a frame it cannot read
 * (sandboxed, cross-origin) that is the frame agent's mirror document when the
 * extension provides one, otherwise null.
 */
export function getFrameDocument(frame: Element): Document | null {
  if (!isFrameElement(frame)) return null
  let doc: Document | null = null
  try {
    doc = frame.contentDocument
  } catch {
    doc = null
  }
  return doc ?? getRemoteFrameDocument(frame)
}

/** The <iframe> element a document sits in, for real and mirror documents alike. */
function frameOfDocument(doc: Document): HTMLIFrameElement | null {
  return (doc.defaultView?.frameElement as HTMLIFrameElement | null) ?? getRemoteFrameOfDocument(doc)
}

/** Maps a point in the frame's own viewport into the frame element's parent viewport. */
function frameContentTransform(frame: HTMLIFrameElement): FrameTransform {
  const rect = frame.getBoundingClientRect()
  const view = frame.ownerDocument.defaultView ?? window
  const style = view.getComputedStyle(frame)
  const scaleX = frame.offsetWidth > 0 ? rect.width / frame.offsetWidth : 1
  const scaleY = frame.offsetHeight > 0 ? rect.height / frame.offsetHeight : 1
  const insetX = frame.clientLeft + (parseFloat(style.paddingLeft) || 0)
  const insetY = frame.clientTop + (parseFloat(style.paddingTop) || 0)
  return {
    left: rect.left + insetX * scaleX,
    top: rect.top + insetY * scaleY,
    scaleX,
    scaleY,
  }
}

/** Frame elements between the top window and `el`, outermost first. */
export function getFrameChain(el: Element): HTMLIFrameElement[] {
  const chain: HTMLIFrameElement[] = []
  let doc: Document | null = el.ownerDocument ?? null
  while (doc && doc !== document) {
    const frame = frameOfDocument(doc)
    if (!frame) break
    chain.unshift(frame)
    doc = frame.ownerDocument
  }
  return chain
}

/** Maps a point in `el`'s own viewport into the top window's viewport. */
export function getFrameTransform(el: Element): FrameTransform {
  const chain = getFrameChain(el)
  if (chain.length === 0) return IDENTITY
  let result = IDENTITY
  for (let i = chain.length - 1; i >= 0; i--) {
    const step = frameContentTransform(chain[i])
    result = {
      left: step.left + result.left * step.scaleX,
      top: step.top + result.top * step.scaleY,
      scaleX: result.scaleX * step.scaleX,
      scaleY: result.scaleY * step.scaleY,
    }
  }
  return result
}

/** `getBoundingClientRect`, expressed in the top window's viewport. */
export function getTopRect(el: Element): DOMRect {
  const rect = el.getBoundingClientRect()
  const t = getFrameTransform(el)
  if (t === IDENTITY) return rect
  return new DOMRect(
    t.left + rect.left * t.scaleX,
    t.top + rect.top * t.scaleY,
    rect.width * t.scaleX,
    rect.height * t.scaleY,
  )
}

/** Maps a top-window viewport point into `el`'s own viewport. */
export function toFramePoint(el: Element, x: number, y: number): { x: number; y: number } {
  const t = getFrameTransform(el)
  if (t === IDENTITY) return { x, y }
  return { x: (x - t.left) / t.scaleX, y: (y - t.top) / t.scaleY }
}

/** True when `el` is attached to the page, including through a chain of frames. */
export function isInPage(el: Element | null | undefined): el is HTMLElement {
  if (!el || !el.isConnected) return false
  if (el.ownerDocument === document) return true
  return getFrameChain(el).every((frame) => frame.isConnected)
}

/** True for the root of any document that lives in this page, not just the top one. */
export function isDocumentBody(el: Element): boolean {
  return el === el.ownerDocument.body
}

/** Computed style from the element's own window — cross-document safe. */
export function getStyleOf(el: Element): CSSStyleDeclaration {
  return getRemoteStyle(el) ?? (el.ownerDocument.defaultView ?? window).getComputedStyle(el)
}

/**
 * Makes `getStyleOf` complete for an element that lives in a frame the page
 * cannot read, by asking the frame for its computed styles. Resolves at once
 * for any other element. Call before reading more than layout flags.
 */
export function ensureStylesLoaded(el: Element): Promise<void> {
  return isRemoteDocument(el.ownerDocument) ? ensureRemoteElementDetails(el) : Promise.resolve()
}

/** True for an element in a frame the page cannot read, mirrored by the frame agent. */
export function isRemoteElement(el: Element): boolean {
  return isRemoteDocument(el.ownerDocument)
}

/**
 * `document.elementsFromPoint`, but every accessible iframe in the stack is
 * replaced by the elements under the same point inside it (topmost first), so
 * callers that `.find()` a page element land on the real target.
 */
export function elementsFromPointDeep(x: number, y: number): HTMLElement[] {
  return expandStack(document.elementsFromPoint(x, y) as HTMLElement[], x, y, 0)
}

const MAX_FRAME_DEPTH = 8

function expandStack(stack: HTMLElement[], x: number, y: number, depth: number): HTMLElement[] {
  if (depth >= MAX_FRAME_DEPTH) return stack
  const out: HTMLElement[] = []
  for (const el of stack) {
    const doc = getFrameDocument(el)
    if (doc) {
      const t = frameContentTransform(el as HTMLIFrameElement)
      const lx = (x - t.left) / t.scaleX
      const ly = (y - t.top) / t.scaleY
      const inner = isRemoteDocument(doc)
        ? remoteElementsFromPoint(doc, lx, ly)
        : (doc.elementsFromPoint(lx, ly) as HTMLElement[])
      out.push(...expandStack(inner, lx, ly, depth + 1))
    }
    out.push(el)
  }
  return out
}

/**
 * Connects every frame on the page to its frame agent ahead of time. A frame
 * the page cannot read only answers hit tests once its snapshot has arrived,
 * which takes a round trip, so a click that is the first touch of a frame would
 * select the whole <iframe>. Call when a targeting mode starts.
 */
export function warmFrames(root: Document = document, depth = 0): void {
  if (depth >= MAX_FRAME_DEPTH) return
  for (const frame of Array.from(root.querySelectorAll('iframe, frame'))) {
    const doc = getFrameDocument(frame)
    if (doc && !isRemoteDocument(doc)) warmFrames(doc, depth + 1)
  }
}

/** Every element in the page's frames that marquee selection should consider. */
export function collectFrameBodyElements(root: Document = document, depth = 0): HTMLElement[] {
  const out: HTMLElement[] = []
  for (const node of Array.from(root.querySelectorAll('body *'))) {
    if (node.nodeType !== 1) continue
    out.push(node as HTMLElement)
    const doc = depth < MAX_FRAME_DEPTH ? getFrameDocument(node) : null
    if (doc) out.push(...collectFrameBodyElements(doc, depth + 1))
  }
  return out
}

// ---------------------------------------------------------------------------
// Selectors that survive frame boundaries
// ---------------------------------------------------------------------------

/**
 * Prefix `selector` with the frame hops that lead to `el`, or return it as is
 * for top-document elements. `frameSelector` builds the selector of each frame.
 */
export function withFrameSelector(
  el: Element,
  selector: string,
  frameSelector: (frame: HTMLElement) => string,
): string {
  const chain = getFrameChain(el)
  if (chain.length === 0) return selector
  return [...chain.map(frameSelector), selector].join(FRAME_SELECTOR_SEPARATOR)
}

/** `document.querySelector` that follows `frame >>> inner` selectors through frames. */
export function querySelectorDeep(selector: string): HTMLElement | null {
  const hops = selector.split(FRAME_SELECTOR_SEPARATOR)
  let doc: Document | null = document
  for (let i = 0; i < hops.length; i++) {
    const el: Element | null = doc.querySelector(hops[i])
    if (!el) return null
    if (i === hops.length - 1) return el as HTMLElement
    doc = getFrameDocument(el)
    if (!doc) return null
  }
  return null
}
