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
//     style { id, ops }       inline style edits for the element with stable id `id`
//     tokens { rid }          the CSS variables the frame's CSS uses as colours, shadows, radii and type, and every one it defines (works without `activate`)
//     capture { rid }         render the visible part of the frame (works without `activate`)
//
//   agent -> toolbar
//     ready                   this frame has an agent (sent on load)
//     dirty                   the frame changed since the last pull (throttled)
//     snapshot { ver, tree, rects, viewport, truncated }
//     geometry { ver, rects, viewport }   same structure, new rects
//     clean { ver }           nothing changed
//     details { rid, id, styles }
//     tokens { rid, tokens }  { textColors, borderColors, fills, shadows, radii, font…: [{ n: '--ink', v: { prop: value } }],
//                               vars: { '--ink': value } }, or null. `vars` is every custom property the frame's
//                               readable CSS declares that its root resolves, so the toolbar knows which
//                               `var(--x)` will render here.
//     capture { rid, html, width, height, background }   XHTML with inlined styles, or html: null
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
    // Longhands and layout flags the Edit panel reads and writes
    'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
    'margin-top', 'margin-right', 'margin-bottom', 'margin-left',
    'border-top-width', 'border-right-width', 'border-bottom-width', 'border-left-width', 'border-style',
    'border-top-left-radius', 'border-top-right-radius', 'border-bottom-right-radius', 'border-bottom-left-radius',
    'min-width', 'min-height', 'max-width', 'max-height', 'box-sizing',
    'flex-grow', 'flex-shrink', 'align-self', 'font-variant-numeric', 'text-shadow', 'background-image',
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

  // Inline style edits from the toolbar's Edit panel. Only plain property names
  // and string values are accepted; the toolbar is the one asking, and the frame
  // is the one being edited, so this never evaluates anything.
  const PROP_RE = /^-{0,2}[a-z][a-z0-9-]*$/

  function applyStyle(message) {
    const el = elById.get(message.id)
    if (!el || !el.isConnected || !el.style || !Array.isArray(message.ops)) return
    for (const op of message.ops) {
      if (!Array.isArray(op)) continue
      const [prop, value, priority] = op
      if (typeof prop !== 'string' || !PROP_RE.test(prop)) continue
      if (typeof value === 'string' && value) {
        el.style.setProperty(prop, value, priority === 'important' ? 'important' : '')
      } else {
        el.style.removeProperty(prop)
      }
    }
    markDirty(false)
  }

  // ---------------------------------------------------------------------------
  // Design tokens
  // ---------------------------------------------------------------------------
  //
  // The toolbar cannot read this frame's CSS, so the frame says which CSS custom
  // properties its own stylesheets use as text colours, border colours, fills,
  // shadows, radii and type (family, size, weight, line height, letter
  // spacing), and what each resolves to right now (the theme may have changed
  // them). The role comes from how the CSS uses a variable (`color: var(--ink)`
  // makes `--ink` a text colour), not from its name, so any naming scheme works.
  // Values come from a hidden probe element, read with the same serializer the
  // `details` reply uses, so the toolbar can compare them with an element's styles.

  const RADIUS_PROPS = ['border-radius', 'border-top-left-radius', 'border-top-right-radius', 'border-bottom-right-radius', 'border-bottom-left-radius']
  // What a value must look like to play a role, on top of CSS.supports (a family
  // name in the `font` shorthand is not a size).
  const LENGTH = /^(?:[-+]?[\d.]|(?:calc|clamp|min|max|var)\()/
  const SPACED = /^(?:normal|[-+]?[\d.]|(?:calc|clamp|min|max|var)\()/
  const TOKEN_ROLES = {
    textColors: { props: ['color'], supports: 'color' },
    borderColors: { props: ['border-color'], supports: 'color' },
    fills: { props: ['background-color'], supports: 'background-color' },
    shadows: { props: ['box-shadow'], supports: 'box-shadow' },
    radii: { props: RADIUS_PROPS, supports: 'border-radius' },
    fontFamilies: { props: ['font-family'], supports: 'font-family', shape: /^[^\d.+-]/ },
    fontSizes: { props: ['font-size'], supports: 'font-size', shape: LENGTH },
    fontWeights: { props: ['font-weight'], supports: 'font-weight', shape: /^(?:\d{1,4}|normal|bold|bolder|lighter|(?:calc|var)\(.*)$/ },
    lineHeights: { props: ['line-height'], supports: 'line-height', shape: SPACED },
    letterSpacings: { props: ['letter-spacing'], supports: 'letter-spacing', shape: SPACED },
  }

  // Declarations that put a variable to use, and the roles they give it. A
  // variable in the `font` shorthand may be its size or its family; the value decides.
  const USAGE_ROLE = {
    'color': ['textColors'],
    'border-color': ['borderColors'], 'border-top-color': ['borderColors'], 'border-right-color': ['borderColors'],
    'border-bottom-color': ['borderColors'], 'border-left-color': ['borderColors'],
    'border': ['borderColors'], 'border-top': ['borderColors'], 'border-right': ['borderColors'],
    'border-bottom': ['borderColors'], 'border-left': ['borderColors'],
    'outline-color': ['borderColors'],
    'background-color': ['fills'], 'background': ['fills'],
    'box-shadow': ['shadows'],
    'font-family': ['fontFamilies'], 'font-size': ['fontSizes'], 'font-weight': ['fontWeights'],
    'line-height': ['lineHeights'], 'letter-spacing': ['letterSpacings'],
    'font': ['fontFamilies', 'fontSizes'],
  }
  for (const prop of RADIUS_PROPS) USAGE_ROLE[prop] = ['radii']
  const USAGE_PROPS = Object.keys(USAGE_ROLE)
  const VAR_REF = /var\(\s*(--[a-zA-Z0-9_-]{1,60})\s*[,)]/g
  const TOKEN_MAX = 120
  const TOKEN_MAX_RULES = 20000
  // Names are gathered from every rule (most are scoped or utility internals),
  // and only those the root resolves count towards what is reported.
  const VARS_SCAN_MAX = 5000
  const VARS_MAX = 400
  const VAR_NAME = /^--[a-zA-Z0-9_-]{1,60}$/
  const VAR_VALUE_MAX = 500

  function sheetsOfDocument() {
    const sheets = Array.from(document.styleSheets)
    if (document.adoptedStyleSheets && document.adoptedStyleSheets.length) sheets.push(...document.adoptedStyleSheets)
    return sheets
  }

  function collectUsage(rules, usage, state, depth) {
    if (depth > 8) return
    for (const rule of rules) {
      if (++state.rules > TOKEN_MAX_RULES) return
      const style = rule.style
      if (style && typeof rule.selectorText === 'string') {
        for (const prop of USAGE_PROPS) {
          const value = style.getPropertyValue(prop)
          if (!value || value.indexOf('var(') < 0) continue
          for (const match of value.matchAll(VAR_REF)) {
            let roles = usage.get(match[1])
            if (!roles) usage.set(match[1], (roles = new Set()))
            for (const role of USAGE_ROLE[prop]) roles.add(role)
          }
        }
        // Every custom property declared, used or not: the toolbar's tokens may reference it.
        for (let i = 0; i < style.length && state.declared.size < VARS_SCAN_MAX; i++) {
          const name = style[i]
          if (VAR_NAME.test(name)) state.declared.add(name)
        }
      }
      // @media, @supports and @layer blocks
      if (rule.cssRules && !style) collectUsage(rule.cssRules, usage, state, depth + 1)
    }
  }

  function collectTokens() {
    const out = {}
    for (const role of Object.keys(TOKEN_ROLES)) out[role] = []
    const root = document.documentElement
    if (!root) return out

    const usage = new Map()
    const state = { rules: 0, declared: new Set() }
    for (const sheet of sheetsOfDocument()) {
      let rules
      try {
        rules = sheet.cssRules
      } catch {
        continue // another origin without CORS: the page can use it, the agent cannot read it
      }
      collectUsage(rules, usage, state, 0)
    }
    const rootStyle = getComputedStyle(root)
    // What each declared custom property resolves to on the root; one defined only on a component is left out.
    out.vars = {}
    let reported = 0
    for (const name of state.declared) {
      if (reported >= VARS_MAX) break
      const value = rootStyle.getPropertyValue(name).trim()
      if (!value) continue
      out.vars[name] = value.slice(0, VAR_VALUE_MAX)
      reported++
    }
    if (!usage.size) return out

    const probe = document.createElement('div')
    probe.setAttribute('aria-hidden', 'true')
    probe.style.cssText = 'position:fixed;left:-10000px;top:0;visibility:hidden;pointer-events:none;border-style:solid;'
    ;(document.body || root).appendChild(probe)
    const probeStyle = getComputedStyle(probe)
    try {
      for (const [name, roles] of usage) {
        // Only variables the document defines on its root: one defined on a component has no single value.
        const raw = rootStyle.getPropertyValue(name).trim()
        if (!raw) continue
        for (const role of roles) {
          const list = out[role]
          const spec = TOKEN_ROLES[role]
          if (list.length >= TOKEN_MAX || (spec.shape && !spec.shape.test(raw)) || !CSS.supports(spec.supports, raw)) continue
          const values = {}
          for (const prop of spec.props) {
            probe.style.setProperty(prop, 'var(' + name + ')')
            values[prop] = probeStyle.getPropertyValue(prop)
            probe.style.removeProperty(prop)
          }
          list.push({ n: name, v: values })
        }
      }
    } finally {
      probe.remove()
      // The probe is not a change the page made: do not report the frame as dirty for it.
      if (observer) observer.takeRecords()
    }
    return out
  }

  function sendTokens(message) {
    let tokens = null
    try {
      tokens = collectTokens()
    } catch {
      tokens = null
    }
    post({ type: 'tokens', rid: message.rid, tokens })
  }

  // ---------------------------------------------------------------------------
  // Capture for Draw mode
  // ---------------------------------------------------------------------------
  //
  // The toolbar cannot screenshot a frame it cannot read, so the frame describes
  // itself: a copy of <body> with the computed style of every element written
  // inline, serialized as XHTML. The toolbar draws it through an SVG
  // <foreignObject> image, which runs no script and loads nothing, so nothing in
  // this string can act on the embedding page.

  const CAPTURE_MAX_NODES = 5000
  const CAPTURE_MAX_CHARS = 6000000
  const CAPTURE_SKIP = new Set([
    'script', 'style', 'link', 'meta', 'title', 'base', 'noscript', 'template', 'head',
    'iframe', 'object', 'embed', 'video', 'audio', 'source', 'track', 'param', 'dialog',
  ])
  const XML_BAD_CHARS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\uFFFE\uFFFF]/g

  const CAPTURE_PROPS = [
    'display', 'position', 'top', 'right', 'bottom', 'left', 'float', 'clear', 'z-index',
    'width', 'height', 'min-width', 'min-height', 'max-width', 'max-height', 'box-sizing',
    'margin-top', 'margin-right', 'margin-bottom', 'margin-left',
    'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
    'border-top-width', 'border-right-width', 'border-bottom-width', 'border-left-width',
    'border-top-style', 'border-right-style', 'border-bottom-style', 'border-left-style',
    'border-top-color', 'border-right-color', 'border-bottom-color', 'border-left-color',
    'border-top-left-radius', 'border-top-right-radius', 'border-bottom-right-radius', 'border-bottom-left-radius',
    'outline-width', 'outline-style', 'outline-color', 'outline-offset',
    'background-color', 'background-image', 'background-size', 'background-position', 'background-repeat', 'background-clip',
    'color', 'font-family', 'font-size', 'font-weight', 'font-style', 'font-variant-numeric', 'line-height',
    'letter-spacing', 'word-spacing', 'text-align', 'text-decoration-line', 'text-decoration-color', 'text-decoration-style',
    'text-transform', 'text-indent', 'text-shadow', 'text-overflow', 'white-space', 'word-break', 'overflow-wrap',
    'overflow-x', 'overflow-y', 'opacity', 'visibility', 'box-shadow', 'transform', 'transform-origin',
    'filter', 'mix-blend-mode', 'clip-path',
    'flex-direction', 'flex-wrap', 'flex-grow', 'flex-shrink', 'flex-basis', 'order',
    'align-items', 'align-self', 'align-content', 'justify-content', 'justify-items', 'justify-self',
    'row-gap', 'column-gap', 'grid-template-columns', 'grid-template-rows', 'grid-auto-flow',
    'grid-column-start', 'grid-column-end', 'grid-row-start', 'grid-row-end',
    'object-fit', 'object-position', 'vertical-align', 'list-style-type', 'table-layout', 'border-collapse',
    'fill', 'stroke', 'stroke-width',
  ]

  function isVisibleBox(s) {
    return s.display !== 'none'
  }

  function copyStyle(src, dst, s) {
    let text = ''
    for (const prop of CAPTURE_PROPS) {
      const value = s.getPropertyValue(prop)
      if (value) text += prop + ':' + value + ';'
    }
    dst.setAttribute('style', text)
  }

  function imageData(img) {
    try {
      if (!img.complete || !img.naturalWidth) return ''
      const canvas = document.createElement('canvas')
      canvas.width = img.naturalWidth
      canvas.height = img.naturalHeight
      canvas.getContext('2d').drawImage(img, 0, 0)
      return canvas.toDataURL('image/png')
    } catch {
      return ''
    }
  }

  function cloneForCapture(src, state) {
    if (state.count >= CAPTURE_MAX_NODES) return null
    const tag = src.localName
    if (CAPTURE_SKIP.has(tag)) return null
    const s = getComputedStyle(src)
    if (!isVisibleBox(s)) return null
    state.count++

    if (tag === 'svg') {
      const svg = src.cloneNode(true)
      copyStyle(src, svg, s)
      return svg
    }

    const name = tag === 'body' ? 'div' : tag
    const out = document.createElement(name)
    for (const attr of src.attributes) {
      const n = attr.name
      if (n === 'style' || n === 'class' || n === 'id' || n.startsWith('on') || n === 'srcdoc' || n === 'srcset') continue
      if (n === 'src' || n === 'href' || n === 'poster' || n === 'action' || n === 'formaction') continue
      try {
        out.setAttribute(n, attr.value)
      } catch {}
    }
    copyStyle(src, out, s)

    if (tag === 'img') {
      const data = imageData(src)
      if (data) out.setAttribute('src', data)
      return out
    }
    if (tag === 'canvas') {
      let data = ''
      try {
        data = src.toDataURL('image/png')
      } catch {}
      const img = document.createElement('img')
      img.setAttribute('style', out.getAttribute('style') || '')
      if (data) img.setAttribute('src', data)
      return img
    }
    if (tag === 'input') {
      if (src.type !== 'checkbox' && src.type !== 'radio') out.setAttribute('value', src.value)
      else if (src.checked) out.setAttribute('checked', 'checked')
      return out
    }
    if (tag === 'textarea') {
      out.appendChild(document.createTextNode(src.value))
      return out
    }
    if (tag === 'select') {
      for (const option of src.options) {
        const o = document.createElement('option')
        o.textContent = option.textContent
        if (option.selected) o.setAttribute('selected', 'selected')
        out.appendChild(o)
      }
      return out
    }

    for (let node = src.firstChild; node; node = node.nextSibling) {
      if (node.nodeType === 1) {
        const child = cloneForCapture(node, state)
        if (child) out.appendChild(child)
      } else if (node.nodeType === 3) {
        out.appendChild(document.createTextNode(node.nodeValue))
      }
    }
    return out
  }

  function paintedBackground() {
    for (const el of [document.documentElement, document.body]) {
      if (!el) continue
      const color = getComputedStyle(el).backgroundColor
      if (color && color !== 'transparent' && !/rgba\([^)]*,\s*0\)$/.test(color)) return color
    }
    return '#ffffff'
  }

  function captureFrame(message) {
    let html = null
    const width = window.innerWidth
    const height = window.innerHeight
    try {
      const body = document.body
      if (body && width > 0 && height > 0) {
        const clone = cloneForCapture(body, { count: 0 })
        if (clone) {
          const bs = getComputedStyle(body)
          const top = (parseFloat(bs.marginTop) || 0) - window.scrollY
          const left = (parseFloat(bs.marginLeft) || 0) - window.scrollX
          clone.style.setProperty('margin-top', top + 'px', 'important')
          clone.style.setProperty('margin-left', left + 'px', 'important')
          clone.style.setProperty('overflow', 'visible', 'important')
          const root = document.createElement('div')
          root.setAttribute(
            'style',
            'position:relative;overflow:hidden;width:' + width + 'px;height:' + height + 'px;background:' + paintedBackground(),
          )
          root.appendChild(clone)
          const text = new XMLSerializer().serializeToString(root).replace(XML_BAD_CHARS, '')
          if (text.length <= CAPTURE_MAX_CHARS) html = text
        }
      }
    } catch {
      html = null
    }
    post({ type: 'capture', rid: message.rid, html, width, height })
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
        case 'style':
          if (active) applyStyle(data)
          break
        case 'tokens':
          sendTokens(data)
          break
        case 'capture':
          captureFrame(data)
          break
      }
    },
    true,
  )

  post({ type: 'ready' })
})()
