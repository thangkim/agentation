// =============================================================================
// Bridge — isolated-world content script
// =============================================================================
//
// 1. Loads the toolbar: injects page.js as a <script> so it runs in the page's
//    main world (it reads Vue's __vueParentComponent off page elements, which
//    an isolated content script can't see). Chrome serves an unpacked
//    extension's files from disk, so a plain tab reload always picks up the
//    latest build: the extension itself never has to reload.
// 2. On/off: reads the toggle from chrome.storage and hands it to page.js
//    through a data attribute on <html> and a CustomEvent.
// 3. Dev auto-reload: `pnpm dev` writes build-stamp.json after every
//    successful rebuild. When the stamp changes, reload the tab. Production
//    builds have no stamp, so polling never starts.
//
// Editing this file, background.js or manifest.json still needs one click on
// Reload in chrome://extensions (Brave: brave://extensions).
//

const ENABLED_KEY = 'enabled'
const STATE_EVENT = 'agentation-extension:state'
const STAMP_URL = chrome.runtime.getURL('build-stamp.json')

function publish(enabled) {
  const state = enabled === false ? 'off' : 'on'
  document.documentElement.dataset.agentationExtension = state
  window.dispatchEvent(new CustomEvent(STATE_EVENT, { detail: state }))
}

chrome.storage.local.get({ [ENABLED_KEY]: true }).then((items) => publish(items[ENABLED_KEY]))
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && ENABLED_KEY in changes) publish(changes[ENABLED_KEY].newValue)
})

async function readStamp() {
  try {
    const response = await fetch(STAMP_URL, { cache: 'no-store' })
    return response.ok ? (await response.json()).id : null
  } catch {
    return null
  }
}

function injectPageScript(stamp) {
  const script = document.createElement('script')
  // The stamp busts any cached copy so a dev reload always runs the new build
  script.src = chrome.runtime.getURL('page.js') + (stamp ? `?v=${stamp}` : '')
  script.dataset.agentationExtension = 'page'
  ;(document.head || document.documentElement).appendChild(script)
}

readStamp().then((initialStamp) => {
  injectPageScript(initialStamp)
  if (!initialStamp) return

  const timer = setInterval(async () => {
    const stamp = await readStamp()
    if (stamp && stamp !== initialStamp) {
      clearInterval(timer)
      location.reload()
    }
  }, 1000)
})
