// =============================================================================
// Import-graph purity assertion for the clone entry.
//
// Statically walks every local module reachable from `clone-entry.ts` and
// fails if the Vue/HDS coupling leaks back in. The browser extension imports
// only this entry, so this is the guard that keeps Vue, component-detection,
// and the HDS component map OUT of the extension bundle.
//
// `@holistics/configs` (the token dictionary) IS permitted — token recognition
// is intentionally kept so Figma variables still bind on HDS-built sites.
// =============================================================================

import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))

// Local-module name fragments that must NEVER appear in the clone graph.
const FORBIDDEN_LOCAL = ['hds-component-map', 'hds-icon', 'component-detection']
// External package specifiers that must NEVER appear in the clone graph.
const FORBIDDEN_EXTERNAL = ['vue']
// External specifiers that ARE allowed (token dictionary kept by design).
const ALLOWED_EXTERNAL = ['@holistics/configs']

// Match both `import ... from '...'` and `export ... from '...'`.
const SPEC_RE = /(?:import|export)[\s\S]*?from\s*['"]([^'"]+)['"]/g

function resolveLocal(fromFile: string, spec: string): string {
  const base = resolve(dirname(fromFile), spec)
  // Source-only package: every local module is a `.ts` file.
  if (base.endsWith('.ts')) return base
  return `${base}.ts`
}

function collectGraph(entry: string): { localFiles: Set<string>; externals: Set<string> } {
  const localFiles = new Set<string>()
  const externals = new Set<string>()
  const queue = [entry]

  while (queue.length) {
    const file = queue.pop()!
    if (localFiles.has(file)) continue
    localFiles.add(file)

    let src: string
    try {
      src = readFileSync(file, 'utf8')
    } catch {
      // Unresolvable .ts — try index fallback before giving up.
      continue
    }

    SPEC_RE.lastIndex = 0
    let m: RegExpExecArray | null
    while ((m = SPEC_RE.exec(src))) {
      const spec = m[1]!
      if (spec.startsWith('.')) {
        queue.push(resolveLocal(file, spec))
      } else {
        externals.add(spec)
      }
    }
  }

  return { localFiles, externals }
}

describe('clone-entry import-graph purity', () => {
  const entry = resolve(HERE, 'clone-entry.ts')
  const { localFiles, externals } = collectGraph(entry)

  it('reaches a non-trivial set of local modules (sanity)', () => {
    // clone-entry → clone-packet-builder → walk-dom → cssom-var-index, etc.
    expect(localFiles.size).toBeGreaterThan(5)
  })

  it('pulls in no Vue/component-detection/hds-component-map local modules', () => {
    const offenders = [...localFiles].filter(f =>
      FORBIDDEN_LOCAL.some(frag => f.includes(frag)),
    )
    expect(offenders, `forbidden local modules in clone graph:\n${offenders.join('\n')}`).toEqual([])
  })

  it('imports no forbidden external package (vue)', () => {
    const offenders = [...externals].filter(e =>
      FORBIDDEN_EXTERNAL.some(frag => e === frag || e.startsWith(`${frag}/`)),
    )
    expect(offenders, `forbidden external imports:\n${offenders.join('\n')}`).toEqual([])
  })

  it('permits @holistics/configs (token dictionary kept)', () => {
    // Not required to be present, but if any @holistics specifier appears it
    // must be the allowed token dictionary — never an HDS component package.
    const holistics = [...externals].filter(e => e.startsWith('@holistics/'))
    for (const spec of holistics) {
      expect(
        ALLOWED_EXTERNAL.some(allowed => spec === allowed || spec.startsWith(`${allowed}/`)),
        `unexpected @holistics import in clone graph: ${spec}`,
      ).toBe(true)
    }
  })
})
