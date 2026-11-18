// =============================================================================
// Design system — which token vocabulary the inspect panel offers
// =============================================================================
//
// The vocabulary is decided per document, because the element being edited may
// live in an iframe that ships different CSS from the page around it:
//
//   1. A design system the host app registers (`registerDesignSystem`), or the
//      page publishes (below), for the page's own document. A descriptor names
//      no CSS variables, so the variables the page's CSS uses still come from
//      discovery; every other group is the descriptor's alone.
//   2. The built-in HDS vocabulary, where the document's CSS defines the HDS
//      text styles (the prototypes app).
//   3. Otherwise the utility classes the document's CSS defines (see
//      design-systems/discover.ts), so an anfra page offers `text-title`,
//      `text-weak`, `shadow-e2`, `rounded-xl` without any configuration.
//      The CSS variables the document's CSS uses as colours, fills, shadows,
//      radii and type (design-systems/variables.ts) fill the roles no class
//      covers, so a page of plain CSS over `:root` variables offers
//      `var(--text)`, `var(--border)`, `var(--mono)`. Where no class is a text
//      style, the rules that set a font size with a line height (`h1`,
//      `.kicker`) are the text styles (design-systems/type-styles.ts).
//
// A document whose CSS the toolbar cannot read (a sandboxed iframe it mirrors)
// describes itself: its frame agent reports the CSS variables its stylesheets use
// in the same roles (`--ink`, `--border`, `--shadow-e1`, `--mono`), and those
// are the tokens. Until the agent answers, or when the frame uses none, there is
// no dropdown rather than a list of classes the frame may not have.
//
// Publishing a design system needs no code from Agentation:
//
//   <script type="application/json" data-agentation-design-system>{ "name": "anfra", … }</script>
//   <link rel="agentation-design-system" href="/agentation.design-system.json">
//

import { shallowRef } from 'vue'
import { getRemoteDesignTokens, isRemoteDocument, onRemoteDesignTokens, type RemoteTokens } from '../../utils/remote-frame'
import { HDS } from './design-systems/hds'
import { classify, definesClasses, scanDocument, styleSignature } from './design-systems/discover'
import { scanVariables } from './design-systems/variables'
import { scanTypeStyles } from './design-systems/type-styles'
import { parseDesignSystem, VARIABLE_ROLES, type DesignSystem, type VariableTokens } from './design-systems/types'

export type { DesignSystem } from './design-systems/types'

const registered = shallowRef<DesignSystem | null>(null)
const listeners = new Set<() => void>()

// HDS is active where the page defines this many of its text styles.
const HDS_MIN_TEXT_STYLES = 3
// Stylesheets are re-checked at most this often; a selection reads the vocabulary many times.
const RESCAN_MS = 1000

interface Discovered {
  checkedAt: number
  signature: string
  system: DesignSystem | null
}

const discovered = new WeakMap<Document, Discovered>()

// Bumped when a frame reports new tokens, so a render that read the vocabulary runs again.
const remoteRevision = shallowRef(0)
const remoteSystems = new WeakMap<RemoteTokens, DesignSystem | null>()
onRemoteDesignTokens(() => {
  remoteRevision.value++
  notify()
})

const merged = new WeakMap<DesignSystem, { found: DesignSystem | null, system: DesignSystem }>()

/**
 * The registered system plus the CSS variables the page's CSS uses, which a
 * descriptor cannot name: a page that publishes only its text styles still
 * offers `var(--text)` for Color. Every group the descriptor names, or leaves
 * out, stays as it is.
 */
function withDiscovered(system: DesignSystem, found: DesignSystem | null): DesignSystem {
  if (!found?.variables || system.variables) return system
  const cached = merged.get(system)
  if (cached?.found === found) return cached.system
  const out: DesignSystem = { ...system, variables: found.variables }
  merged.set(system, { found, system: out })
  return out
}

function fromRemote(tokens: RemoteTokens): DesignSystem | null {
  if (remoteSystems.has(tokens)) return remoteSystems.get(tokens) ?? null
  const variables: VariableTokens = {}
  for (const role of VARIABLE_ROLES) {
    if (tokens[role]?.length) variables[role] = tokens[role]
  }
  const system: DesignSystem | null = Object.keys(variables).length ? { name: 'frame', variables } : null
  remoteSystems.set(tokens, system)
  return system
}

/**
 * The vocabulary for elements of `doc`, or null when there is none. Reading it
 * inside a computed or render tracks later registrations.
 */
export function getDesignSystem(doc: Document = document): DesignSystem | null {
  const system = registered.value
  if (system && doc === document) return withDiscovered(system, discover(doc))
  if (isRemoteDocument(doc)) {
    void remoteRevision.value
    const tokens = getRemoteDesignTokens(doc)
    return tokens ? fromRemote(tokens) : null
  }
  return discover(doc)
}

/** The design system the host app or page registered, if any. */
export function getRegisteredDesignSystem(): DesignSystem | null {
  return registered.value
}

export function registerDesignSystem(system: DesignSystem): void {
  registered.value = system
  notify()
}

/** Back to the vocabulary the page's CSS defines. */
export function resetDesignSystem(): void {
  registered.value = null
  notify()
}

/** Runs when the vocabulary may have changed, so caches built from it can be dropped. */
export function onDesignSystemChange(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function notify() {
  for (const listener of listeners) listener()
}

function discover(doc: Document): DesignSystem | null {
  const now = Date.now()
  const cached = discovered.get(doc)
  if (cached && now - cached.checkedAt < RESCAN_MS) return cached.system
  const signature = styleSignature(doc)
  if (cached && cached.signature === signature) {
    cached.checkedAt = now
    return cached.system
  }
  const scan = scanDocument(doc)
  let system: DesignSystem | null
  if (definesClasses(scan, HDS.textStyles, HDS_MIN_TEXT_STYLES)) {
    system = HDS
  } else {
    const found = classify(scan)
    // Variables fill the roles no class covers (design-tokens.ts prefers a class group).
    const variables = scanVariables(doc)
    if (Object.keys(variables).length) found.variables = variables
    // Without text-style classes, the CSS rules that set a whole type role are the styles.
    if (!found.textStyles?.length) {
      const typeStyles = scanTypeStyles(doc)
      if (typeStyles.length) found.typeStyles = typeStyles
    }
    system = Object.keys(found).length > 1 ? found : null
  }
  discovered.set(doc, { checkedAt: now, signature, system })
  if (cached && cached.system !== system) notify()
  return system
}

const INLINE = 'script[type="application/json"][data-agentation-design-system]'
const LINK = 'link[rel="agentation-design-system"][href]'

/**
 * Registers the design system the page publishes, if it publishes one. Returns
 * true when one was registered. An inline script wins over a linked file.
 */
export async function loadPublishedDesignSystem(doc: Document = document): Promise<boolean> {
  try {
    const inline = doc.querySelector(INLINE)
    if (inline?.textContent) {
      const system = parseDesignSystem(JSON.parse(inline.textContent))
      if (system) {
        registerDesignSystem(system)
        return true
      }
    }
    const link = doc.querySelector<HTMLLinkElement>(LINK)
    if (link) {
      const url = new URL(link.href, doc.baseURI)
      // The file describes this page's own design system; a link to another site is ignored.
      if (url.origin !== doc.location.origin) return false
      const response = await fetch(url, { credentials: 'omit' })
      if (!response.ok) return false
      const system = parseDesignSystem(await response.json())
      if (system) {
        registerDesignSystem(system)
        return true
      }
    }
  } catch {
    // Malformed JSON or an unreachable file: keep the current vocabulary.
  }
  return false
}
