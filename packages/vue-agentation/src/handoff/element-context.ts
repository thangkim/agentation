// =============================================================================
// Handoff — Element context composer
//
// Single async entry point that composes the existing utilities
// (identifyElement, getCssSelector, detectSourceFile) with the new handoff
// box model into a HandoffElementContext.
//
// Async because source-location lookups await vite-plugin-vue-tracer.
// =============================================================================

import type { HandoffElementContext } from './types'
import { HANDOFF_LIMITS } from './types'
import { getHandoffBoxModel } from './box-model'
import { identifyElement, getCssSelector } from '../utils/element-identification'
import { detectSourceFile } from '../utils/source-location'

export type GetElementContextOptions = {
  /**
   * Designer must opt in before `textContent` is captured (red team [C2]).
   * Defaults to false to keep customer PII out of the packet.
   */
  includeTextContent?: boolean
}

const DEFAULT_OPTIONS: Required<GetElementContextOptions> = {
  includeTextContent: false,
}

/**
 * Redact absolute paths to project-relative segments. We never leak the
 * developer's home directory (red team [Sec#6]).
 *
 * Keeps the first `packages/...` or `src/...` segment, drops everything before.
 * If neither segment is present, returns undefined.
 */
function redactSourceFile(raw: string | undefined): string | undefined {
  if (!raw) return undefined
  const trimmed = raw.length > HANDOFF_LIMITS.sourceFileMax
    ? raw.slice(0, HANDOFF_LIMITS.sourceFileMax)
    : raw
  const packagesIdx = trimmed.indexOf('packages/')
  if (packagesIdx >= 0) return trimmed.slice(packagesIdx)
  const srcIdx = trimmed.indexOf('src/')
  if (srcIdx >= 0) return trimmed.slice(srcIdx)
  return undefined
}

function captureTextContent(el: HTMLElement): string | undefined {
  const raw = el.textContent?.trim()
  if (!raw) return undefined
  return raw.length > HANDOFF_LIMITS.textContentMax
    ? raw.slice(0, HANDOFF_LIMITS.textContentMax)
    : raw
}

/**
 * Convert a component name (kebab-case or PascalCase) to a readable label.
 * e.g. "content-with-local-nav" → "Content with local nav"
 *      "DevelopmentShell" → "Development shell"
 */
function formatComponentName(raw: string): string {
  // Convert PascalCase to words first
  const words = raw
    .replace(/([A-Z])/g, ' $1')
    .replace(/-/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
  if (!words.length) return raw
  return words[0].charAt(0).toUpperCase() + words[0].slice(1).toLowerCase()
    + (words.length > 1 ? ' ' + words.slice(1).join(' ').toLowerCase() : '')
}

/**
 * Build the full HandoffElementContext for an element. Composes all five
 * layers (identify + selector + source + role + box model) into one packet-
 * ready value.
 */
export async function getElementContext(
  el: HTMLElement,
  options: GetElementContextOptions = DEFAULT_OPTIONS,
): Promise<HandoffElementContext> {
  const opts = { ...DEFAULT_OPTIONS, ...options }
  const ident = identifyElement(el)
  const sourceFile = redactSourceFile(await detectSourceFile(el))
  const boxModel = getHandoffBoxModel(el)

  // Prefer Vue component name over DOM-derived name (phase 10b)
  const elementName = boxModel?.component?.name
    ? formatComponentName(boxModel.component.name)
    : ident.name

  return {
    elementName,
    tagName: el.tagName.toLowerCase(),
    elementPath: ident.path,
    cssSelector: getCssSelector(el),
    sourceFile,
    role: el.getAttribute('role') ?? undefined,
    textContent: opts.includeTextContent ? captureTextContent(el) : undefined,
    boxModel,
  }
}
