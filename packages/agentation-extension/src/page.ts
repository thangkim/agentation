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

declare global {
  // Set by the build (vite.config.ts inlineCss): every stylesheet the bundle extracted
  // eslint-disable-next-line no-var
  var __AGENTATION_EXTENSION_CSS__: string | undefined
}

const ROOT_ID = 'agentation-extension-root'
const STYLE_ID = 'agentation-extension-styles'
const STATE_EVENT = 'agentation-extension:state'

let app: App | null = null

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
}

function unmount() {
  app?.unmount()
  app = null
  document.getElementById(ROOT_ID)?.remove()
  document.getElementById(STYLE_ID)?.remove()
}

function apply(state: string | undefined) {
  if (state === 'off') unmount()
  else if (document.body) mount()
}

window.addEventListener(STATE_EVENT, (e) => apply((e as CustomEvent<string>).detail))

// bridge.js injects this at document_start, before <body> exists.
// The on/off attribute is normally set by then; default to on until it says otherwise.
function start() {
  apply(document.documentElement.dataset.agentationExtension)
}
if (document.body) start()
else document.addEventListener('DOMContentLoaded', start, { once: true })
