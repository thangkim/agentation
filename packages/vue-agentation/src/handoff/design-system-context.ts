// =============================================================================
// Handoff — HDS semantic-token recognition
//
// Explicit allowlist of Holistics Design System (HDS) semantic class roots.
// We never regex on color names: `bg-blue-500` is NOT a token, `bg-default` is.
// Add new tokens here as the design system evolves.
// =============================================================================

import type { HandoffMatchedToken } from './types'

const DEFAULT_GROUP_ROOTS = [
  // Text (default group — no named semantic)
  'text-default', 'text-weak', 'text-strong',
  'text-inverted-default', 'text-inverted-weak', 'text-inverted-strong',

  // Background
  'bg-default', 'bg-hover', 'bg-active',
  'bg-inverted-default', 'bg-inverted-hover', 'bg-inverted-active',

  // Border
  'border-default', 'border-strong',

  // Icon
  'icon-default', 'icon-weak', 'icon-hover',
] as const

const DEFAULT_ROOT_SET = new Set<string>(DEFAULT_GROUP_ROOTS)

// Named semantic pattern: {prefix}-{intent}-{weight}
// e.g. text-highlight-default, bg-danger-weak, border-success-strong
const NAMED_SEMANTIC_RE = /^(text|bg|border|icon)-(highlight|danger|success|warning)-(default|weak|strong)$/

function cssPropertyFor(prefix: string): string {
  switch (prefix) {
    case 'bg': return 'background-color'
    case 'border': return 'border-color'
    case 'icon': return 'color'
    case 'text':
    default: return 'color'
  }
}

export function recognizeSemanticTokens(classList: string[]): HandoffMatchedToken[] {
  const matched: HandoffMatchedToken[] = []
  for (const cls of classList) {
    if (DEFAULT_ROOT_SET.has(cls)) {
      const prefix = cls.split('-', 1)[0]
      matched.push({ class: cls, tokenName: cls, cssProperty: cssPropertyFor(prefix) })
      continue
    }
    const m = cls.match(NAMED_SEMANTIC_RE)
    if (m) {
      matched.push({ class: cls, tokenName: cls, cssProperty: cssPropertyFor(m[1]) })
    }
  }
  return matched
}
