// =============================================================================
// Frame agent — isolated-world content script for child frames
// =============================================================================
//
// A sandboxed iframe (`sandbox="allow-scripts"`, no allow-same-origin) has an
// opaque origin, so the page that embeds it cannot read its DOM. Chrome still
// injects extension content scripts into such frames when the registration
// has `all_frames` and `match_origin_as_fallback` (see manifest.json and
// background.js), and an isolated-world script is not bound by the frame's CSP
// or sandbox. This agent runs there and lets the top-level Agentation toolbar
// select elements inside the frame, without weakening the sandbox.
//
// The toolbar keeps a *mirror* of this frame's DOM (an inert document it
// builds from the snapshots below), so hover, click, marquee and selectors all
// run on real elements there. This file only describes the frame and answers
// pulls; it never changes the page and never injects a <script>.
//
// Protocol: every message is `{ __agentation: 'frame-agent/1', type, ... }`.
//
//   toolbar -> agent
//     activate                start tracking the frame (idempotent)
//     deactivate              stop tracking
//     pull { ver }            send what changed since snapshot `ver`
//     details { rid, id }     computed styles of the element with stable id `id`
//
//   agent -> toolbar
//     ready                   this frame has an agent (sent on load)
//     dirty                   the frame changed since the last pull (throttled)
//     snapshot { ver, tree, rects, viewport, truncated }
//     geometry { ver, rects, viewport }   same structure, new rects
//     clean { ver }           nothing changed
//     details { rid, id, styles }
//
// `rects` is a Float32Array [left, top, width, height] per element, in the
// frame's own viewport, in depth-first order of `tree`.
//
// Only the toolbar's window is trusted: messages from any other source are
// ignored, and replies go to `window.parent` only.
//

;(() => {
  'use strict'

  if (window === window.top) return
  if (window.__agentationFrameAgent) return
  window.__agentationFrameAgent = true

  const NS = '__agentation'
  const CHANNEL = 'frame-agent/1'
  const MAX_NODES = 6000
  const MAX_DEPTH = 200
  const MAX_TEXT = 300
  const MAX_ATTR = 200
  const DIRTY_NOTIFY_MS = 400

  // Elements the toolbar never needs to look inside. They stay in the tree as
  // leaves so sibling indexes (and with them `:nth-child` selectors) match the
  // real document.
  const NO_CHILDREN = new Set([
    'script', 'style', 'link', 'meta', 'title', 'base', 'noscript', 'template', 'head',
    'svg', 'canvas', 'video', 'audio', 'img', 'input', 'textarea', 'select', 'iframe', 'object', 'embed',
  ])

  const SKIPPED_ATTRS = new Set(['style', 'src', 'srcset', 'poster', 'srcdoc'])

  const DETAIL_PROPS = [
    'color', 'background-color', 'border-color', 'font-size', 'font-weight', 'font-family', 'line-height',
    'letter-spacing', 'text-align', 'width', 'height', 'padding', 'margin', 'border', 'border-radius',
    'display', 'position', 'top', 'right', 'bottom', 'left', 'z-index', 'flex-direction', 'justify-content',
    'align-items', 'gap', 'opacity', 'visibility', 'overflow', 'box-shadow', 'transform', 'object-fit',
  ]

  const parentOrigin = (() => {
    const origin = window.location.ancestorOrigins && window.location.ancestorOrigins[0]
    return origin && origin !== 'null' ? origin : '*'
  })()

  const ids = new WeakMap()
  let nextId = 1

  let active = false
  let observer = null
  let ver = 0
  let els = []
  let elById = new Map()
  let structureDirty = true
  let geometryDirty = true
  let notified = false
  let notifyTimer = 0

  function post(message, transfer) {
    try {
      window.parent.postMessage({ [NS]: CHANNEL, ...message }, parentOrigin, transfer)
    } catch {}
  }

  // ---------------------------------------------------------------------------
  // Snapshot
  // ---------------------------------------------------------------------------

  function idOf(el) {
    let id = ids.get(el)
    if (!id) {
      id = nextId++
      ids.set(el, id)
    }
    return id
  }

  function attrsOf(el) {
    let out = null
    for (const attr of el.attributes) {
      const name = attr.name
      if (SKIPPED_ATTRS.has(name) || name.startsWith('on')) continue
      if (!out) out = {}
      out[name] = attr.value.length > MAX_ATTR ? attr.value.slice(0, MAX_ATTR) : attr.value
    }
    return out
  }

  // [display, position, visibility, pointer-events, cursor, z-index, overflow-x, overflow-y, opacity]
  function flagsOf(el) {
    const s = getComputedStyle(el)
    return [s.display, s.position, s.visibility, s.pointerEvents, s.cursor, s.zIndex, s.overflowX, s.overflowY, s.opacity]
  }

  function textOf(node) {
    const text = node.nodeValue.replace(/\s+/g, ' ').trim()
    return text.length > MAX_TEXT ? text.slice(0, MAX_TEXT) : text
  }

  let truncated = false

  function visit(el, depth) {
    if (els.length >= MAX_NODES) {
      truncated = true
      return null
    }
    els.push(el)
    const id = idOf(el)
    elById.set(id, el)
    const tag = el.localName
    const spec = { i: id, t: tag, f: flagsOf(el) }
    const attrs = attrsOf(el)
    if (attrs) spec.a = attrs
    if (depth >= MAX_DEPTH) truncated = true
    else if (!NO_CHILDREN.has(tag)) {
      const children = []
      for (let node = el.firstChild; node; node = node.nextSibling) {
        if (node.nodeType === 1) {
          const child = visit(node, depth + 1)
          if (child) children.push(child)
        } else if (node.nodeType === 3) {
          const text = textOf(node)
          if (text) children.push(text)
        }
      }
      if (children.length) spec.c = children
    }
    return spec
  }

  function readRects() {
    const out = new Float32Array(els.length * 4)
    for (let i = 0; i < els.length; i++) {
      const r = els[i].getBoundingClientRect()
      out[i * 4] = r.left
      out[i * 4 + 1] = r.top
      out[i * 4 + 2] = r.width
      out[i * 4 + 3] = r.height
    }
    return out
  }

  function viewport() {
    return { w: window.innerWidth, h: window.innerHeight, sx: window.scrollX, sy: window.scrollY }
  }

  function sendSnapshot() {
    if (!document.body) {
      post({ type: 'clean', ver })
      return
    }
    els = []
    elById = new Map()
    truncated = false
    const tree = visit(document.body, 0)
    ver++
    structureDirty = false
    geometryDirty = false
    const rects = readRects()
    post({ type: 'snapshot', ver, tree, rects, viewport: viewport(), truncated }, [rects.buffer])
  }

  function sendGeometry() {
    geometryDirty = false
    const rects = readRects()
    post({ type: 'geometry', ver, rects, viewport: viewport() }, [rects.buffer])
  }

  function sendDetails(message) {
    const el = elById.get(message.id)
    let styles = null
    if (el && el.isConnected) {
      const s = getComputedStyle(el)
      styles = {}
      for (const prop of DETAIL_PROPS) styles[prop] = s.getPropertyValue(prop)
    }
    post({ type: 'details', rid: message.rid, id: message.id, styles })
  }

  // ---------------------------------------------------------------------------
  // Change tracking
  // ---------------------------------------------------------------------------

  function markDirty(structure) {
    if (!active) return
    if (structure) structureDirty = true
    geometryDirty = true
    if (notified || notifyTimer) return
    notifyTimer = window.setTimeout(() => {
      notifyTimer = 0
      if (!active || notified) return
      notified = true
      post({ type: 'dirty' })
    }, DIRTY_NOTIFY_MS)
  }

  function onMutations(records) {
    let structure = false
    for (const record of records) {
      if (record.type === 'attributes' && record.attributeName === 'style') continue
      structure = true
      break
    }
    markDirty(structure)
  }

  const onGeometryEvent = () => markDirty(false)

  function activate() {
    if (active) return
    active = true
    structureDirty = true
    geometryDirty = true
    notified = false
    observer = new MutationObserver(onMutations)
    observer.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true })
    window.addEventListener('scroll', onGeometryEvent, { capture: true, passive: true })
    window.addEventListener('resize', onGeometryEvent, { passive: true })
    window.addEventListener('transitionend', onGeometryEvent, true)
    window.addEventListener('animationend', onGeometryEvent, true)
    window.addEventListener('load', onGeometryEvent, true)
  }

  function deactivate() {
    if (!active) return
    active = false
    observer && observer.disconnect()
    observer = null
    window.clearTimeout(notifyTimer)
    notifyTimer = 0
    window.removeEventListener('scroll', onGeometryEvent, true)
    window.removeEventListener('resize', onGeometryEvent)
    window.removeEventListener('transitionend', onGeometryEvent, true)
    window.removeEventListener('animationend', onGeometryEvent, true)
    window.removeEventListener('load', onGeometryEvent, true)
  }

  function pull(message) {
    notified = false
    if (structureDirty || message.ver !== ver) sendSnapshot()
    else if (geometryDirty) sendGeometry()
    else post({ type: 'clean', ver })
  }

  // ---------------------------------------------------------------------------
  // Messages from the toolbar
  // ---------------------------------------------------------------------------

  // Capture phase and registered at document_start, so this runs before any
  // listener the page adds later: the page never sees the toolbar's traffic.
  window.addEventListener(
    'message',
    (event) => {
      const data = event.data
      if (event.source !== window.parent || !data || data[NS] !== CHANNEL) return
      event.stopImmediatePropagation()
      switch (data.type) {
        case 'activate':
          activate()
          pull({ ver: -1 })
          break
        case 'deactivate':
          deactivate()
          break
        case 'pull':
          if (active) pull(data)
          break
        case 'details':
          if (active) sendDetails(data)
          break
      }
    },
    true,
  )

  post({ type: 'ready' })
})()
