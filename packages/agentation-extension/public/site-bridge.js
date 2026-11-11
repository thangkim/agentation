const ENABLED_KEY = 'enabled'
const STATE_EVENT = 'agentation-extension:state'

function publish(enabled) {
  const state = enabled === false ? 'off' : 'on'
  document.documentElement.dataset.agentationExtension = state
  window.dispatchEvent(new CustomEvent(STATE_EVENT, { detail: state }))
}

chrome.storage.local.get({ [ENABLED_KEY]: true }).then((items) => publish(items[ENABLED_KEY]))
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && ENABLED_KEY in changes) publish(changes[ENABLED_KEY].newValue)
})
