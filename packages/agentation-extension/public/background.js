// Toolbar button.
// - On localhost:3000 / 127.0.0.1:3000/7878, and on a Markdown file opened from disk: turns Agentation on or off globally.
// - On any other http(s) site: enables or disables Agentation for that site only.

const ENABLED_KEY = 'enabled'
const SITES_KEY = 'sites'
const LOCAL_HOSTS = new Set(['localhost:3000', '127.0.0.1:3000', '127.0.0.1:7878'])
const MARKDOWN_FILE = /\.(md|markdown|mdx)$/i

/** Pages the manifest's content scripts already cover, switched by the global toggle. */
function isBuiltIn(u) {
  return LOCAL_HOSTS.has(u.host) || (u.protocol === 'file:' && MARKDOWN_FILE.test(u.pathname))
}

async function isEnabled() {
  const items = await chrome.storage.local.get({ [ENABLED_KEY]: true })
  return items[ENABLED_KEY] !== false
}

async function getSites() {
  const items = await chrome.storage.local.get({ [SITES_KEY]: [] })
  return items[SITES_KEY]
}

function siteScriptId(pattern) {
  return 'agentation-site-' + pattern.replace(/[^a-z0-9]/gi, '_')
}

function showGlobalState(enabled) {
  chrome.action.setBadgeText({ text: enabled ? '' : 'off' })
  chrome.action.setBadgeBackgroundColor({ color: '#727685' })
  chrome.action.setTitle({ title: `Agentation: ${enabled ? 'on' : 'off'}` })
}

async function showTabState(tabId, url) {
  let text = ''
  let title = 'Agentation'
  try {
    const u = new URL(url)
    if (isBuiltIn(u)) {
      const enabled = await isEnabled()
      text = enabled ? '' : 'off'
      title = `Agentation: ${enabled ? 'on' : 'off'}`
    } else if (u.protocol === 'http:' || u.protocol === 'https:') {
      const on = (await getSites()).includes(`${u.protocol}//${u.hostname}/*`)
      text = on ? 'on' : ''
      title = on ? 'Agentation: on for this site (click to turn off)' : 'Agentation: click to enable on this site'
    }
  } catch {}
  chrome.action.setBadgeText({ tabId, text })
  chrome.action.setBadgeBackgroundColor({ tabId, color: text === 'on' ? '#1f7a4d' : '#727685' })
  chrome.action.setTitle({ tabId, title })
}

function siteScriptIds(pattern) {
  const id = siteScriptId(pattern)
  return [id, id + '-page', id + '-frame']
}

async function registerSite(pattern) {
  const [id, pageId, frameId] = siteScriptIds(pattern)
  const existing = await chrome.scripting.getRegisteredContentScripts({ ids: [id, pageId, frameId] })
  if (existing.length) await chrome.scripting.unregisterContentScripts({ ids: existing.map((s) => s.id) })
  await chrome.scripting.registerContentScripts([
    { id, matches: [pattern], js: ['site-bridge.js'], runAt: 'document_start', world: 'ISOLATED', persistAcrossSessions: true },
    { id: pageId, matches: [pattern], js: ['page.js'], runAt: 'document_idle', world: 'MAIN', persistAcrossSessions: true },
    // Lets the toolbar select elements inside sandboxed iframes. matchOriginAsFallback is what makes Chrome
    // inject into opaque-origin (sandbox without allow-same-origin) srcdoc frames.
    {
      id: frameId,
      matches: [pattern],
      js: ['frame-agent.js'],
      allFrames: true,
      matchOriginAsFallback: true,
      runAt: 'document_start',
      world: 'ISOLATED',
      persistAcrossSessions: true,
    },
  ])
}

async function unregisterSite(pattern) {
  const existing = await chrome.scripting.getRegisteredContentScripts({ ids: siteScriptIds(pattern) })
  if (existing.length) await chrome.scripting.unregisterContentScripts({ ids: existing.map((s) => s.id) })
}

// Sites enabled before the frame agent existed have no frame registration; add it on update and startup.
async function syncFrameAgents() {
  try {
    const sites = await getSites()
    for (const pattern of sites) {
      const frameId = siteScriptIds(pattern)[2]
      const existing = await chrome.scripting.getRegisteredContentScripts({ ids: [frameId] })
      if (!existing.length) await registerSite(pattern)
    }
  } catch {}
}

async function toggleSite(tab, u) {
  const pattern = `${u.protocol}//${u.hostname}/*`

  // Must be the first await: the user-gesture token is lost after other async work.
  // Resolves instantly with no prompt when the origin is already granted.
  const granted = await chrome.permissions.request({ origins: [pattern] })
  if (!granted) return

  const sites = await getSites()

  if (sites.includes(pattern)) {
    await unregisterSite(pattern)
    await chrome.permissions.remove({ origins: [pattern] })
    await chrome.storage.local.set({ [SITES_KEY]: sites.filter((s) => s !== pattern) })
    await chrome.tabs.reload(tab.id)
    return
  }

  await registerSite(pattern)
  await chrome.storage.local.set({ [SITES_KEY]: [...sites, pattern] })
  await chrome.storage.local.set({ [ENABLED_KEY]: true })
  await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['site-bridge.js'] })
  await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['page.js'], world: 'MAIN' })
  await injectFrameAgents(tab.id)
  await showTabState(tab.id, tab.url)
}

// A registered content script only reaches frames created after registration, so the sandboxed iframes already on
// the page the user just enabled would stay a single opaque element until a reload. frame-agent.js is a no-op in the
// top frame and guards against running twice, so injecting it into every existing frame is safe.
async function injectFrameAgents(tabId) {
  try {
    await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, files: ['frame-agent.js'] })
  } catch {}
}

chrome.action.onClicked.addListener(async (tab) => {
  let u
  try {
    u = new URL(tab.url ?? '')
  } catch {
    return
  }

  if (isBuiltIn(u)) {
    const next = !(await isEnabled())
    await chrome.storage.local.set({ [ENABLED_KEY]: next })
    showGlobalState(next)
    return
  }

  if (u.protocol === 'http:' || u.protocol === 'https:') await toggleSite(tab, u)
})

chrome.tabs.onUpdated.addListener((tabId, info, tab) => {
  if (info.status === 'loading' || info.url) showTabState(tabId, info.url ?? tab.url ?? '')
})
chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  const tab = await chrome.tabs.get(tabId)
  showTabState(tabId, tab.url ?? '')
})

chrome.runtime.onInstalled.addListener(async () => {
  showGlobalState(await isEnabled())
  await syncFrameAgents()
})
chrome.runtime.onStartup.addListener(async () => {
  showGlobalState(await isEnabled())
  await syncFrameAgents()
})
