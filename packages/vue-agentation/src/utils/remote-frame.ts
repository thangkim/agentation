// =============================================================================
// Remote frames — select elements inside sandboxed (opaque-origin) iframes
// =============================================================================
//
// The page cannot read a `sandbox="allow-scripts"` iframe's DOM, but the
// Agentation browser extension can run a "frame agent" in it (see
// packages/agentation-extension/public/frame-agent.js). The agent describes the
// frame over postMessage; this module turns that description into a *mirror*: an
// inert, detached document whose elements carry the frame's tags, attributes and
// text, and answer `getBoundingClientRect()` with the frame's real geometry.
//
// Because the mirror elements are ordinary DOM elements, everything downstream
// (selectors, identification, marquee, annotations) works on them unchanged. The
// pieces a detached document cannot do for itself live here: hit-testing, computed
// style, and the link from a mirror document back to its <iframe>.
//
// Anything that arrives from the frame is untrusted. A script inside the frame
// can send the same messages as the agent, so data is validated and only ever
// rendered or read, never evaluated, and the mirror document has no browsing
// context (no scripts run, nothing loads).
//
// Without the extension no agent answers; `getRemoteFrameDocument` then returns
// null and the iframe stays a single selectable element, as before.
//

import { VARIABLE_ROLES, type VariableRole } from '../control-panel/inspectors/design-systems/types'

const NS = '__agentation'
const CHANNEL = 'frame-agent/1'

const MAX_DEPTH = 256
const MAX_NODES = 20000
// An activate that gets no snapshot back (the agent was not listening yet, the frame was mid-load) is resent
// after this long. It was 5s, which left the frame unselectable for 5s after every lost message.
const ACTIVATE_RETRY_MS = 1000
const POLL_MS = 400
const INTEREST_MS = 3000
const DETAILS_TIMEOUT_MS = 1500
const CAPTURE_TIMEOUT_MS = 3000
// Design tokens are asked for again after this long, because a theme switch inside the frame changes their values.
const TOKENS_REFRESH_MS = 3000
const TOKENS_TIMEOUT_MS = 1500
const TOKEN_MAX = 120
const VARS_MAX = 400

const TAG_RE = /^[a-z][a-z0-9-]*$/

interface Entry {
  el: HTMLElement
  parent: number
  display: string
  position: string
  visibility: string
  pointerEvents: string
  overflowX: string
  overflowY: string
  positioned: boolean
  clips: boolean
  /** True for a positioned element with a non-zero z-index, which opens a stacking context. */
  opensContext: boolean
  /** Stacking contexts from the root down, each a non-zero z-index. */
  zPath: number[]
  /** Paint layer inside the innermost stacking context: 0 in-flow, 0.5 positioned. */
  layer: number
  /** The flags the agent sent, keyed by CSS property name. */
  flagValues: Record<string, string>
}

interface ElementStyle {
  flags: Record<string, string>
  details: Record<string, string> | null
  proxy: CSSStyleDeclaration | null
}

interface Viewport {
  w: number
  h: number
  sx: number
  sy: number
}

interface RemoteFrame {
  frame: HTMLIFrameElement
  win: Window
  doc: Document
  hasSnapshot: boolean
  ver: number
  entries: Entry[]
  rects: Float32Array
  viewport: Viewport
  byId: Map<number, HTMLElement>
  idOf: WeakMap<Element, number>
  idxOf: WeakMap<Element, number>
  styles: WeakMap<Element, ElementStyle>
  lastActivate: number
  lastPull: number
  lastUsed: number
  pulling: boolean
  pullTimer: ReturnType<typeof setTimeout> | 0
  dirty: boolean
  pending: Map<number, { el: Element; done: () => void }>
  tokens: RemoteTokens | null
  /** When the tokens were last asked for; they are not asked for again before the refresh interval. */
  tokensAskedAt: number
}

/** A CSS custom property the frame's CSS uses, with what it resolves to (per CSS property) in the frame right now. */
export interface RemoteToken {
  /** `--ink` */
  name: string
  values: Record<string, string>
}

/**
 * Every role the frame agent reports (`VARIABLE_ROLES`), each possibly empty, and
 * `vars`: every custom property the frame's CSS declares that its root resolves,
 * with that value (`{ '--ink': 'oklch(0.2 0.02 301)' }`). An agent from before
 * `vars` reports none, which reads as a frame that defines none.
 */
export type RemoteTokens = Record<VariableRole, RemoteToken[]> & { vars?: Record<string, string> }

const FLAG_KEYS = [
  'display',
  'position',
  'visibility',
  'pointer-events',
  'cursor',
  'z-index',
  'overflow-x',
  'overflow-y',
  'opacity',
] as const

const remotesByWindow = new Map<Window, RemoteFrame>()
const remotesByFrame = new WeakMap<Element, RemoteFrame>()
const remotesByDoc = new WeakMap<Document, RemoteFrame>()
let listening = false
let requestSeq = 0
const captures = new Map<number, (shot: RemoteFrameShot | null) => void>()
const tokenListeners = new Set<() => void>()

const NO_RECT = new Float32Array(0)

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * The mirror document of a frame the page cannot read, or null when no frame
 * agent has answered (yet). Calling this is also what starts and refreshes the
 * connection, so it is safe to call on every hover.
 */
export function getRemoteFrameDocument(frame: HTMLIFrameElement): Document | null {
  if (typeof window === 'undefined') return null
  const win = safeContentWindow(frame)
  if (!win) return null
  const remote = remotesByFrame.get(frame) ?? createRemote(frame, win)
  touch(remote)
  return remote.hasSnapshot ? remote.doc : null
}

/** The <iframe> a mirror document stands for, or null for any other document. */
export function getRemoteFrameOfDocument(doc: Document): HTMLIFrameElement | null {
  return remotesByDoc.get(doc)?.frame ?? null
}

export function isRemoteDocument(doc: Document): boolean {
  return remotesByDoc.has(doc)
}

/** Computed style of a mirror element, or null when `el` is not one. */
export function getRemoteStyle(el: Element): CSSStyleDeclaration | null {
  const remote = remotesByDoc.get(el.ownerDocument)
  if (!remote) return null
  return styleFor(remote, el).proxy
}

/**
 * Elements of a mirror document at a point in the frame's viewport, topmost
 * first and ending with <body> and <html>, like `document.elementsFromPoint`.
 */
export function remoteElementsFromPoint(doc: Document, x: number, y: number): HTMLElement[] {
  const remote = remotesByDoc.get(doc)
  if (!remote) return []
  return hitTest(remote, x, y)
}

/**
 * Loads the computed styles of a mirror element so `getRemoteStyle` can answer
 * them. Resolves without a value when the frame does not reply in time.
 */
export function ensureRemoteElementDetails(el: Element): Promise<void> {
  const remote = remotesByDoc.get(el.ownerDocument)
  const id = remote?.idOf.get(el)
  if (!remote || id === undefined) return Promise.resolve()
  return new Promise<void>((resolve) => {
    const rid = ++requestSeq
    const done = () => {
      clearTimeout(timer)
      remote.pending.delete(rid)
      resolve()
    }
    const timer = setTimeout(done, DETAILS_TIMEOUT_MS)
    remote.pending.set(rid, { el, done })
    send(remote, { type: 'details', rid, id })
  })
}

/**
 * Writes an inline style onto the real element a mirror element stands for, so
 * an edit made in the panel shows up inside the frame. An empty `value` removes
 * the property. Does nothing for an element that is not a mirror.
 */
export function setRemoteStyle(el: Element, prop: string, value: string, important = true): void {
  const remote = remotesByDoc.get(el.ownerDocument)
  const id = remote?.idOf.get(el)
  if (!remote || id === undefined) return
  send(remote, { type: 'style', id, ops: [[prop, value, important ? 'important' : '']] })
}

/**
 * The CSS variables a mirrored frame's own CSS uses as colours, fills, shadows, radii and type,
 * and every custom property it defines (`vars`), or null until the frame agent has answered. Calling this asks the frame (again,
 * at most every few seconds), so it is safe to call from a render.
 */
export function getRemoteDesignTokens(doc: Document): RemoteTokens | null {
  const remote = remotesByDoc.get(doc)
  if (!remote) return null
  const now = performance.now()
  if (now - remote.tokensAskedAt > (remote.tokens ? TOKENS_REFRESH_MS : TOKENS_TIMEOUT_MS)) {
    remote.tokensAskedAt = now
    send(remote, { type: 'tokens', rid: ++requestSeq })
  }
  return remote.tokens
}

/** Runs when a frame reports design tokens that differ from the last it reported. */
export function onRemoteDesignTokens(listener: () => void): () => void {
  tokenListeners.add(listener)
  return () => tokenListeners.delete(listener)
}

export type RemoteFrameShot = {
  /** XHTML (inline styles) of the frame's visible part, sized `width` × `height` CSS px. */
  html: string
  width: number
  height: number
}

/**
 * Asks the frame agent in a frame the page cannot read to describe what the frame
 * shows right now. Null when there is no agent, it does not answer in time, or the
 * frame is empty. Works whether or not the frame is being mirrored.
 */
export function captureRemoteFrame(frame: HTMLIFrameElement): Promise<RemoteFrameShot | null> {
  if (typeof window === 'undefined') return Promise.resolve(null)
  const win = safeContentWindow(frame)
  if (!win) return Promise.resolve(null)
  const remote = remotesByFrame.get(frame) ?? createRemote(frame, win)
  return new Promise((resolve) => {
    const rid = ++requestSeq
    const finish = (shot: RemoteFrameShot | null) => {
      clearTimeout(timer)
      captures.delete(rid)
      resolve(shot)
    }
    const timer = setTimeout(() => finish(null), CAPTURE_TIMEOUT_MS)
    captures.set(rid, finish)
    send(remote, { type: 'capture', rid })
  })
}

// ---------------------------------------------------------------------------
// Connection
// ---------------------------------------------------------------------------

function safeContentWindow(frame: HTMLIFrameElement): Window | null {
  try {
    return frame.contentWindow
  } catch {
    return null
  }
}

function createRemote(frame: HTMLIFrameElement, win: Window): RemoteFrame {
  prune()
  if (!listening) {
    listening = true
    window.addEventListener('message', onMessage)
  }
  const remote: RemoteFrame = {
    frame,
    win,
    doc: document.implementation.createHTMLDocument(''),
    hasSnapshot: false,
    ver: -1,
    entries: [],
    rects: NO_RECT,
    viewport: { w: 0, h: 0, sx: 0, sy: 0 },
    byId: new Map(),
    idOf: new WeakMap(),
    idxOf: new WeakMap(),
    styles: new WeakMap(),
    // Never activated: the first touch must send, whatever `performance.now()` reads this early in the page's life.
    lastActivate: Number.NEGATIVE_INFINITY,
    lastPull: 0,
    lastUsed: 0,
    pulling: false,
    pullTimer: 0,
    dirty: false,
    pending: new Map(),
    tokens: null,
    tokensAskedAt: Number.NEGATIVE_INFINITY,
  }
  remotesByWindow.set(win, remote)
  remotesByFrame.set(frame, remote)
  remotesByDoc.set(remote.doc, remote)
  defineRect(remote, remote.doc.documentElement)
  defineRect(remote, remote.doc.body)
  return remote
}

function prune() {
  for (const [win, remote] of remotesByWindow) {
    if (!remote.frame.isConnected) {
      remotesByWindow.delete(win)
      for (const { done } of remote.pending.values()) done()
    }
  }
}

function send(remote: RemoteFrame, message: Record<string, unknown>) {
  try {
    remote.win.postMessage({ [NS]: CHANNEL, ...message }, '*')
  } catch {
    // The frame is gone.
  }
}

function activate(remote: RemoteFrame, now: number) {
  remote.lastActivate = now
  send(remote, { type: 'activate' })
}

function pull(remote: RemoteFrame, now: number) {
  if (remote.pulling) return
  remote.pulling = true
  remote.lastPull = now
  clearTimeout(remote.pullTimer || undefined)
  remote.pullTimer = setTimeout(() => {
    remote.pulling = false
  }, 2000)
  send(remote, { type: 'pull', ver: remote.ver })
}

function touch(remote: RemoteFrame) {
  const now = performance.now()
  remote.lastUsed = now
  if (!remote.hasSnapshot) {
    if (now - remote.lastActivate > ACTIVATE_RETRY_MS) activate(remote, now)
    return
  }
  if (remote.dirty || now - remote.lastPull > POLL_MS) pull(remote, now)
}

function settle(remote: RemoteFrame) {
  remote.pulling = false
  clearTimeout(remote.pullTimer || undefined)
  remote.pullTimer = 0
}

function onMessage(event: MessageEvent) {
  const data = event.data as Record<string, unknown> | null
  if (!data || typeof data !== 'object' || data[NS] !== CHANNEL) return
  const remote = event.source ? remotesByWindow.get(event.source as Window) : undefined
  if (!remote || !remote.frame.isConnected) return
  const now = performance.now()

  switch (data.type) {
    case 'ready':
      // A fresh agent: the frame (re)loaded, so what we mirror is gone.
      resetMirror(remote)
      if (remote.tokens) {
        remote.tokens = null
        for (const listener of tokenListeners) listener()
      }
      remote.tokensAskedAt = Number.NEGATIVE_INFINITY
      activate(remote, now)
      break
    case 'dirty':
      remote.dirty = true
      if (now - remote.lastUsed < INTEREST_MS) pull(remote, now)
      break
    case 'snapshot':
      settle(remote)
      if (applySnapshot(remote, data)) remote.dirty = false
      break
    case 'geometry':
      settle(remote)
      if (data.ver === remote.ver && applyGeometry(remote, data)) {
        remote.dirty = false
      } else if (data.ver !== remote.ver) {
        pull(remote, now)
      }
      break
    case 'clean':
      settle(remote)
      remote.dirty = false
      break
    case 'details':
      applyDetails(remote, data)
      break
    case 'capture':
      applyCapture(data)
      break
    case 'tokens':
      applyTokens(remote, data)
      break
  }
}

// ---------------------------------------------------------------------------
// Mirror
// ---------------------------------------------------------------------------

function applyCapture(data: Record<string, unknown>) {
  const finish = captures.get(num(data.rid, -1))
  if (!finish) return
  const width = num(data.width)
  const height = num(data.height)
  finish(typeof data.html === 'string' && data.html && width > 0 && height > 0 ? { html: data.html, width, height } : null)
}

const TOKEN_NAME_RE = /^--[a-zA-Z0-9_-]{1,60}$/
const TOKEN_PROP_RE = /^[a-z][a-z-]{0,40}$/

function readTokenList(value: unknown): RemoteToken[] {
  if (!Array.isArray(value)) return []
  const out: RemoteToken[] = []
  for (const item of value.slice(0, TOKEN_MAX)) {
    const entry = item as { n?: unknown; v?: unknown } | null
    if (!entry || typeof entry.n !== 'string' || !TOKEN_NAME_RE.test(entry.n)) continue
    if (!entry.v || typeof entry.v !== 'object') continue
    const values: Record<string, string> = {}
    for (const [prop, raw] of Object.entries(entry.v as Record<string, unknown>)) {
      if (TOKEN_PROP_RE.test(prop) && typeof raw === 'string') values[prop] = raw.slice(0, 500)
    }
    out.push({ name: entry.n, values })
  }
  return out
}

function readVars(value: unknown): Record<string, string> {
  const out: Record<string, string> = {}
  if (!value || typeof value !== 'object' || Array.isArray(value)) return out
  for (const [name, raw] of Object.entries(value as Record<string, unknown>).slice(0, VARS_MAX)) {
    if (TOKEN_NAME_RE.test(name) && typeof raw === 'string' && raw) out[name] = raw.slice(0, 500)
  }
  return out
}

function applyTokens(remote: RemoteFrame, data: Record<string, unknown>) {
  const raw = data.tokens as Record<string, unknown> | null
  const next: RemoteTokens | null = raw && typeof raw === 'object'
    ? { ...Object.fromEntries(VARIABLE_ROLES.map(role => [role, readTokenList(raw[role])])), vars: readVars(raw.vars) } as RemoteTokens
    : null
  // An unchanged answer is not a change: a render that asks again would otherwise loop.
  if (JSON.stringify(next) === JSON.stringify(remote.tokens)) return
  remote.tokens = next
  for (const listener of tokenListeners) listener()
}

function resetMirror(remote: RemoteFrame) {
  remote.hasSnapshot = false
  remote.ver = -1
  remote.entries = []
  remote.rects = NO_RECT
  remote.byId.clear()
  remote.doc.body.replaceChildren()
  for (const attr of Array.from(remote.doc.body.attributes)) remote.doc.body.removeAttribute(attr.name)
  for (const { done } of remote.pending.values()) done()
}

function defineRect(remote: RemoteFrame, el: Element) {
  Object.defineProperty(el, 'getBoundingClientRect', {
    configurable: true,
    value: () => rectOf(remote, el),
  })
}

function rectOf(remote: RemoteFrame, el: Element): DOMRect {
  if (el === remote.doc.documentElement) {
    const { w, h, sx, sy } = remote.viewport
    return new DOMRect(-sx, -sy, w, h)
  }
  const idx = remote.idxOf.get(el)
  if (idx === undefined || idx * 4 + 3 >= remote.rects.length) return new DOMRect(0, 0, 0, 0)
  const r = remote.rects
  return new DOMRect(r[idx * 4], r[idx * 4 + 1], r[idx * 4 + 2], r[idx * 4 + 3])
}

function num(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function str(value: unknown): string {
  return typeof value === 'string' ? value.slice(0, 300) : ''
}

function readViewport(value: unknown): Viewport {
  const v = (value ?? {}) as Record<string, unknown>
  return { w: num(v.w), h: num(v.h), sx: num(v.sx), sy: num(v.sy) }
}

interface Spec {
  i: number
  t: string
  f: unknown
  a?: Record<string, unknown>
  c?: Array<Spec | string>
}

function applySnapshot(remote: RemoteFrame, data: Record<string, unknown>): boolean {
  const tree = data.tree as Spec | undefined
  const rects = data.rects
  if (!tree || typeof tree !== 'object' || !(rects instanceof Float32Array)) return false

  const entries: Entry[] = []
  const seen = new Set<number>()
  let ok = true

  const build = (spec: Spec, parent: number, depth: number, root: HTMLElement | null): HTMLElement | null => {
    if (!ok) return null
    if (depth > MAX_DEPTH || entries.length >= MAX_NODES || !spec || typeof spec.t !== 'string' || !TAG_RE.test(spec.t)) {
      ok = false
      return null
    }
    const id = num(spec.i, -1)
    let el = root ?? remote.byId.get(id) ?? null
    if (!el || el.localName !== spec.t) {
      try {
        el = remote.doc.createElement(spec.t)
      } catch {
        ok = false
        return null
      }
      defineRect(remote, el)
    }
    remote.byId.set(id, el)
    remote.idOf.set(el, id)
    seen.add(id)

    const idx = entries.length
    remote.idxOf.set(el, idx)
    entries.push(makeEntry(el, parent, entries, spec.f))
    syncAttributes(el, spec.a)

    const desired: Array<HTMLElement | string> = []
    if (Array.isArray(spec.c)) {
      for (const child of spec.c) {
        if (typeof child === 'string') desired.push(child.slice(0, 400))
        else {
          const built = build(child, idx, depth + 1, null)
          if (built) desired.push(built)
        }
      }
    }
    setChildren(el, desired)
    return el
  }

  build(tree, -1, 0, remote.doc.body)
  if (!ok || rects.length < entries.length * 4) {
    resetMirror(remote)
    return false
  }

  for (const id of Array.from(remote.byId.keys())) {
    if (!seen.has(id)) remote.byId.delete(id)
  }
  remote.entries = entries
  remote.rects = rects
  remote.viewport = readViewport(data.viewport)
  remote.ver = num(data.ver, remote.ver)
  remote.hasSnapshot = true
  for (const entry of entries) {
    const style = styleFor(remote, entry.el)
    style.flags = entry.flagValues
  }
  return true
}

function applyGeometry(remote: RemoteFrame, data: Record<string, unknown>): boolean {
  const rects = data.rects
  if (!(rects instanceof Float32Array) || rects.length < remote.entries.length * 4) return false
  remote.rects = rects
  remote.viewport = readViewport(data.viewport)
  return true
}

function syncAttributes(el: HTMLElement, attrs: Record<string, unknown> | undefined) {
  const next = new Map<string, string>()
  if (attrs && typeof attrs === 'object') {
    for (const [name, value] of Object.entries(attrs)) next.set(name, str(value))
  }
  for (const attr of Array.from(el.attributes)) {
    if (!next.has(attr.name)) el.removeAttribute(attr.name)
  }
  for (const [name, value] of next) {
    if (el.getAttribute(name) === value) continue
    try {
      el.setAttribute(name, value)
    } catch {
      // Not a valid attribute name for this DOM; the frame can have one, the mirror cannot.
    }
  }
}

function setChildren(el: HTMLElement, desired: Array<HTMLElement | string>) {
  const doc = el.ownerDocument
  const current = el.childNodes
  const next: Node[] = []
  for (let i = 0; i < desired.length; i++) {
    const item = desired[i]
    if (typeof item === 'string') {
      const existing = current[i]
      next.push(existing && existing.nodeType === 3 && existing.nodeValue === item ? existing : doc.createTextNode(item))
    } else {
      next.push(item)
    }
  }
  let same = current.length === next.length
  for (let i = 0; same && i < next.length; i++) same = current[i] === next[i]
  if (!same) el.replaceChildren(...next)
}

function makeEntry(el: HTMLElement, parent: number, entries: Entry[], flags: unknown): Entry {
  const f = Array.isArray(flags) ? flags : []
  const display = str(f[0])
  const position = str(f[1])
  const zRaw = Number.parseInt(str(f[5]), 10)
  const overflowX = str(f[6])
  const overflowY = str(f[7])
  const parentEntry = parent >= 0 ? entries[parent] : null
  const positioned = position !== '' && position !== 'static'
  const opensContext = positioned && Number.isFinite(zRaw) && zRaw !== 0
  const parentZ = parentEntry ? parentEntry.zPath : []
  // A child of an element that opened a stacking context starts at that context's base layer.
  const inheritedLayer = parentEntry ? (parentEntry.opensContext ? 0 : parentEntry.layer) : 0
  const flagValues: Record<string, string> = {}
  FLAG_KEYS.forEach((key, k) => {
    flagValues[key] = str(f[k])
  })
  return {
    el,
    parent,
    display,
    position,
    visibility: str(f[2]),
    pointerEvents: str(f[3]),
    overflowX,
    overflowY,
    positioned,
    clips: isClipping(overflowX) || isClipping(overflowY),
    opensContext,
    zPath: opensContext ? [...parentZ, zRaw] : parentZ,
    layer: positioned ? 0.5 : inheritedLayer,
    flagValues,
  }
}

function isClipping(overflow: string): boolean {
  return overflow !== '' && overflow !== 'visible'
}

// ---------------------------------------------------------------------------
// Style
// ---------------------------------------------------------------------------

function styleFor(remote: RemoteFrame, el: Element): ElementStyle {
  let style = remote.styles.get(el)
  if (!style) {
    style = { flags: {}, details: null, proxy: null }
    remote.styles.set(el, style)
  }
  if (!style.proxy) style.proxy = createStyleProxy(style)
  return style
}

function toKebab(key: string): string {
  return key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)
}

function createStyleProxy(style: ElementStyle): CSSStyleDeclaration {
  const read = (prop: string) => style.details?.[prop] ?? style.flags[prop] ?? ''
  return new Proxy({} as CSSStyleDeclaration, {
    get(_target, key) {
      if (key === 'getPropertyValue') return read
      if (typeof key !== 'string') return undefined
      if (key === 'length') return 0
      return read(toKebab(key))
    },
  })
}

function applyDetails(remote: RemoteFrame, data: Record<string, unknown>) {
  const rid = num(data.rid, -1)
  const pending = remote.pending.get(rid)
  if (!pending) return
  const styles = data.styles
  if (styles && typeof styles === 'object') {
    const details: Record<string, string> = {}
    for (const [key, value] of Object.entries(styles as Record<string, unknown>)) {
      if (typeof value === 'string') details[key] = value.slice(0, 500)
    }
    styleFor(remote, pending.el).details = details
  }
  pending.done()
}

// ---------------------------------------------------------------------------
// Hit testing
// ---------------------------------------------------------------------------

function hitTest(remote: RemoteFrame, x: number, y: number): HTMLElement[] {
  const { entries, rects } = remote
  const hits: number[] = []
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i]
    const l = rects[i * 4]
    const t = rects[i * 4 + 1]
    const w = rects[i * 4 + 2]
    const h = rects[i * 4 + 3]
    if (w <= 0 || h <= 0 || x < l || x >= l + w || y < t || y >= t + h) continue
    if (e.visibility === 'hidden' || e.visibility === 'collapse' || e.pointerEvents === 'none') continue
    if (e.display === 'none' || e.display === 'contents') continue
    if (isClippedAt(remote, i, x, y)) continue
    hits.push(i)
  }
  hits.sort((a, b) => compareStacking(entries[b], entries[a]) || b - a)
  const out = hits.map((i) => entries[i].el)
  const { body, documentElement } = remote.doc
  if (!out.includes(body)) out.push(body)
  out.push(documentElement)
  return out
}

function compareStacking(a: Entry, b: Entry): number {
  const n = Math.max(a.zPath.length, b.zPath.length)
  for (let i = 0; i < n; i++) {
    const d = (a.zPath[i] ?? 0) - (b.zPath[i] ?? 0)
    if (d !== 0) return d
  }
  return a.layer - b.layer
}

/** True when an ancestor's overflow clip hides the point from entry `i`. */
function isClippedAt(remote: RemoteFrame, i: number, x: number, y: number): boolean {
  const { entries, rects } = remote
  let n = i
  let escaping = false
  for (;;) {
    const position = entries[n].position
    if (position === 'fixed') return false
    if (position === 'absolute') escaping = true
    const p = entries[n].parent
    if (p < 0) return false
    if (escaping) {
      if (entries[p].positioned) escaping = false
      else {
        n = p
        continue
      }
    }
    if (entries[p].clips) {
      const l = rects[p * 4]
      const t = rects[p * 4 + 1]
      if (x < l || x >= l + rects[p * 4 + 2] || y < t || y >= t + rects[p * 4 + 3]) return true
    }
    n = p
  }
}
