// =============================================================================
// Page script — runs in the page's main world on the local Holistics app
// =============================================================================
//
// Mounts the same AgentationWithInspectPanel component the prototype app uses,
// so the toolbar and inspect panel behave identically in both places. bridge.js
// injects this file as a <script>, so it runs in the page's main world: the
// toolbar reads Vue's __vueParentComponent off page elements, which an
// isolated content script can't see.
//
// On/off comes from bridge.js (isolated world, chrome.storage) via a data
// attribute on <html> plus a CustomEvent, since main-world code has no
// extension APIs.
//

import { createApp, type App } from 'vue'
import { AgentationWithInspectPanel } from 'vue-agentation'
import { renderMarkdownPage } from './markdown'

declare global {
  // Set by the build (vite.config.ts inlineCss): every stylesheet the bundle extracted
  // eslint-disable-next-line no-var
  var __AGENTATION_EXTENSION_CSS__: string | undefined
  /**
   * Unmounts this copy and stops it listening for on/off, so a newer build
   * injected into the same page (the bb Agentation Draw plugin) can replace it.
   */
  // eslint-disable-next-line no-var
  var __AGENTATION_EXTENSION_DISPOSE__: (() => void) | undefined
}

const ROOT_ID = 'agentation-extension-root'
const STYLE_ID = 'agentation-extension-styles'
const STATE_EVENT = 'agentation-extension:state'

let app: App | null = null

// -----------------------------------------------------------------------------
// Page-owned Agentation
// -----------------------------------------------------------------------------
//
// The prototype app mounts its own (often older) Agentation in dev. Both
// toolbars sit in the same corner and the page's renders later, so it covers
// ours: clicks open the page's toolbar, which has no Draw mode, and D/T/R/O/L
// do nothing. While the extension is on, everything the page's Agentation
// teleports to <body> is hidden and inert, so the extension's is the one in use.

const HIDDEN_ATTR = 'data-agentation-extension-hidden'
const HIDE_STYLE_ID = 'agentation-extension-hide-page-copy'

interface VueInstance {
  type?: { name?: string; __name?: string }
  parent?: VueInstance | null
  appContext?: { app?: unknown }
}

let observer: MutationObserver | null = null

/** True when `el` was rendered by an Agentation that belongs to the page, not to us. */
function isPageAgentation(el: Element): boolean {
  let inst = (el as Element & { __vueParentComponent?: VueInstance }).__vueParentComponent ?? null
  if (!inst || inst.appContext?.app === app) return false
  for (; inst; inst = inst.parent ?? null) {
    const name = inst.type?.name ?? inst.type?.__name
    if (name === 'Agentation' || name === 'AgentationWithInspectPanel') return true
  }
  return false
}

function hidePageAgentation() {
  for (const el of Array.from(document.body.children)) {
    if (el.id === ROOT_ID || el.hasAttribute(HIDDEN_ATTR) || !isPageAgentation(el)) continue
    el.setAttribute(HIDDEN_ATTR, '')
    el.setAttribute('inert', '')
  }
}

function restorePageAgentation() {
  for (const el of Array.from(document.querySelectorAll(`[${HIDDEN_ATTR}]`))) {
    el.removeAttribute(HIDDEN_ATTR)
    el.removeAttribute('inert')
  }
}

/** The page's toolbar toggles on Cmd/Ctrl+Shift+F; hidden, it would block clicks while active. */
function swallowPageToggle(e: KeyboardEvent) {
  if (!(e.metaKey || e.ctrlKey) || !e.shiftKey || e.code !== 'KeyF') return
  if (!document.querySelector(`[${HIDDEN_ATTR}]`)) return
  e.stopImmediatePropagation()
}

function startTakeover() {
  const hide = document.createElement('style')
  hide.id = HIDE_STYLE_ID
  hide.textContent = `[${HIDDEN_ATTR}] { display: none !important; }`
  document.head.appendChild(hide)
  hidePageAgentation()
  // Vue sets __vueParentComponent after inserting the node, so check once the
  // current task has finished rather than inside the mutation itself.
  observer = new MutationObserver(() => queueMicrotask(hidePageAgentation))
  observer.observe(document.body, { childList: true })
  window.addEventListener('keydown', swallowPageToggle, true)
}

function stopTakeover() {
  observer?.disconnect()
  observer = null
  window.removeEventListener('keydown', swallowPageToggle, true)
  restorePageAgentation()
  document.getElementById(HIDE_STYLE_ID)?.remove()
}

function mount() {
  if (app) return
  const style = document.createElement('style')
  style.id = STYLE_ID
  style.textContent = globalThis.__AGENTATION_EXTENSION_CSS__ ?? ''
  document.head.appendChild(style)

  const root = document.createElement('div')
  root.id = ROOT_ID
  root.className = 'agentation-extension'
  document.body.appendChild(root)

  app = createApp(AgentationWithInspectPanel)
  app.mount(root)
  startTakeover()
}

function unmount() {
  stopTakeover()
  app?.unmount()
  app = null
  document.getElementById(ROOT_ID)?.remove()
  document.getElementById(STYLE_ID)?.remove()
}

function apply(state: string | undefined) {
  if (state === 'off') unmount()
  else if (document.body) mount()
}

function onState(e: Event) {
  apply((e as CustomEvent<string>).detail)
}

// A copy injected earlier into this page steps aside for this one.
globalThis.__AGENTATION_EXTENSION_DISPOSE__?.()
globalThis.__AGENTATION_EXTENSION_DISPOSE__ = () => {
  window.removeEventListener(STATE_EVENT, onState)
  unmount()
}
window.addEventListener(STATE_EVENT, onState)

// bridge.js injects this at document_start, before <body> exists.
// The on/off attribute is normally set by then; default to on until it says otherwise.
// A Markdown file is rendered first, whether the toolbar is on or off: the page is unreadable without it.
function start() {
  renderMarkdownPage()
  apply(document.documentElement.dataset.agentationExtension)
}
if (document.body) start()
else document.addEventListener('DOMContentLoaded', start, { once: true })
