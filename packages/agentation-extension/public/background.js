// =============================================================================
// Background service worker
// =============================================================================
//
// Toolbar button: turns Agentation on or off (one switch for localhost:3000).
//

const ENABLED_KEY = 'enabled'

async function isEnabled() {
  const items = await chrome.storage.local.get({ [ENABLED_KEY]: true })
  return items[ENABLED_KEY] !== false
}

function showState(enabled) {
  chrome.action.setBadgeText({ text: enabled ? '' : 'off' })
  chrome.action.setBadgeBackgroundColor({ color: '#727685' })
  chrome.action.setTitle({ title: `Agentation: ${enabled ? 'on' : 'off'}` })
}

chrome.action.onClicked.addListener(async () => {
  const next = !(await isEnabled())
  await chrome.storage.local.set({ [ENABLED_KEY]: next })
  showState(next)
})

chrome.runtime.onInstalled.addListener(async () => showState(await isEnabled()))
chrome.runtime.onStartup.addListener(async () => showState(await isEnabled()))
