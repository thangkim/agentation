import { describe, expect, it } from 'vitest'

import { FIGMA_EXPORT_LIMITS } from './limits'
import { validateFigmaExportPacket } from './packet-validation'
import type { ValidationResult } from './packet-validation'
import type {
  ComputedStyles,
  FigmaExportNode,
  FigmaExportPacket,
} from './types'

function reasonOf(result: ValidationResult): string {
  if (result.ok) throw new Error('expected validation to fail')
  return result.reason
}

const ZERO_SIDES = { top: 0, right: 0, bottom: 0, left: 0 }

function styles(): ComputedStyles {
  return {
    display: 'block',
    position: 'static',
    padding: { ...ZERO_SIDES },
    margin: { ...ZERO_SIDES },
    border: { width: { ...ZERO_SIDES }, color: 'transparent', style: 'none' },
    borderRadius: { tl: 0, tr: 0, br: 0, bl: 0 },
    backgroundColor: 'transparent',
    color: 'rgb(0, 0, 0)',
    fontFamily: 'system-ui',
    fontSize: 14,
    fontWeight: 400,
    lineHeight: 20,
    letterSpacing: 0,
    textAlign: 'left',
    textTransform: 'none',
    textDecoration: 'none',
    opacity: 1,
    boxShadow: 'none',
    overflow: 'visible',
  }
}

function leaf(id: string, overrides: Partial<FigmaExportNode> = {}): FigmaExportNode {
  return {
    id,
    tag: 'div',
    rect: { x: 0, y: 0, w: 10, h: 10 },
    computed: styles(),
    children: [],
    ...overrides,
  }
}

function packet(root: FigmaExportNode, overrides: Partial<FigmaExportPacket> = {}): FigmaExportPacket {
  return {
    kind: 'agentation-figma-export-packet',
    id: 'pkt-1',
    generatedAt: 1_700_000_000_000,
    page: { pathname: '/x', viewport: { width: 1280, height: 800 } },
    root,
    ...overrides,
  }
}

function chain(depth: number): FigmaExportNode {
  let node = leaf(`n-${depth}`)
  for (let i = depth - 1; i >= 1; i--) {
    node = leaf(`n-${i}`, { children: [node] })
  }
  return node
}

describe('validateFigmaExportPacket', () => {
  it('accepts a well-formed packet', () => {
    const result = validateFigmaExportPacket(packet(leaf('root')))
    expect(result).toEqual({ ok: true })
  })

  it('rejects missing kind discriminator', () => {
    const bad = { ...packet(leaf('root')) } as Record<string, unknown>
    delete bad.kind
    const result = validateFigmaExportPacket(bad)
    expect(result.ok).toBe(false)
    expect(reasonOf(result)).toMatch(/kind/)
  })

  it('rejects wrong kind value', () => {
    const result = validateFigmaExportPacket(packet(leaf('root'), { kind: 'other' as 'agentation-figma-export-packet' }))
    expect(result.ok).toBe(false)
  })

  it('rejects a tree deeper than DEPTH_MAX', () => {
    const tooDeep = chain(FIGMA_EXPORT_LIMITS.depthMax + 1)
    const result = validateFigmaExportPacket(packet(tooDeep))
    expect(result.ok).toBe(false)
    expect(reasonOf(result)).toMatch(/depth/)
  })

  it('accepts a tree exactly at DEPTH_MAX', () => {
    const result = validateFigmaExportPacket(packet(chain(FIGMA_EXPORT_LIMITS.depthMax)))
    expect(result).toEqual({ ok: true })
  })

  it('rejects more than NODES_MAX nodes', () => {
    const tooMany = leaf('root', {
      children: Array.from({ length: FIGMA_EXPORT_LIMITS.nodesMax }, (_, i) => leaf(`c-${i}`)),
    })
    const result = validateFigmaExportPacket(packet(tooMany))
    expect(result.ok).toBe(false)
    expect(reasonOf(result)).toMatch(/nodes/)
  })

  it('rejects an image larger than IMAGE_BYTES_MAX', () => {
    const oversize = 'A'.repeat(Math.ceil((FIGMA_EXPORT_LIMITS.imageBytesMax + 1) * 4 / 3))
    const withImage = leaf('root', { image: { mimeType: 'image/png', data: oversize } })
    const result = validateFigmaExportPacket(packet(withImage))
    expect(result.ok).toBe(false)
    expect(reasonOf(result)).toMatch(/bytes/)
  })

  it('rejects svgSource larger than SVG_MAX', () => {
    const withSvg = leaf('root', {
      tag: 'svg',
      svgSource: '<svg/>'.padEnd(FIGMA_EXPORT_LIMITS.svgMax + 1, 'x'),
    })
    const result = validateFigmaExportPacket(packet(withSvg))
    expect(result.ok).toBe(false)
    expect(reasonOf(result)).toMatch(/svgSource/)
  })

  it('rejects text longer than TEXT_MAX', () => {
    const withText = leaf('root', { tag: 'p', text: 'x'.repeat(FIGMA_EXPORT_LIMITS.textMax + 1) })
    const result = validateFigmaExportPacket(packet(withText))
    expect(result.ok).toBe(false)
    expect(reasonOf(result)).toMatch(/text/)
  })

  it('accepts a mapped node with non-empty children (Phase 1.2 unsealed)', () => {
    // Mapped nodes carry both the mapping hint AND the walked subtree so the
    // plugin can fall back to a clone when the user picks html-clone over
    // the instance. Validator must not reject this shape.
    const mappedWithChildren = leaf('root', {
      mapping: { figmaKey: 'key-1', mode: 'full', coverage: 'full' },
      children: [leaf('child')],
    })
    const result = validateFigmaExportPacket(packet(mappedWithChildren))
    expect(result.ok).toBe(true)
  })

  it('rejects structurally malformed root (missing rect)', () => {
    const broken = { ...leaf('root') } as Record<string, unknown>
    delete broken.rect
    const result = validateFigmaExportPacket(packet(broken as FigmaExportNode))
    expect(result.ok).toBe(false)
    expect(reasonOf(result)).toMatch(/rect/)
  })

  it('rejects packets that exceed PACKET_BYTES_MAX', () => {
    // Each image stays at-or-under the per-image cap; enough of them sum past
    // the whole-packet byte cap so this exercises the final aggregate check.
    // Compute the count dynamically so the test stays correct regardless of
    // future limit tuning.
    const perImageBytes = FIGMA_EXPORT_LIMITS.imageBytesMax
    const count = Math.ceil(FIGMA_EXPORT_LIMITS.packetBytesMax / perImageBytes) + 1
    const base64ChunkLength = Math.floor((perImageBytes * 4) / 3)
    const data = 'A'.repeat(base64ChunkLength)
    const children = Array.from({ length: count }, (_, i) =>
      leaf(`c-${i}`, { tag: 'img', image: { mimeType: 'image/png', data } }),
    )
    const result = validateFigmaExportPacket(packet(leaf('root', { children })))
    expect(result.ok).toBe(false)
    expect(reasonOf(result)).toMatch(/packet|bytes/)
  })

  it('accepts a node with richText.segments', () => {
    const root = leaf('root', {
      tag: 'p',
      richText: {
        kind: 'segments',
        segments: [
          { text: 'Hello ', computed: styles() },
          { text: 'world', computed: styles() },
        ],
      },
    })
    const result = validateFigmaExportPacket(packet(root))
    expect(result.ok).toBe(true)
  })

  it('accepts a node with richText.lines', () => {
    const root = leaf('root', {
      tag: 'p',
      richText: {
        kind: 'lines',
        lines: [
          {
            rect: { x: 0, y: 0, w: 100, h: 20 },
            items: [
              {
                kind: 'text',
                segments: [{ text: 'Hi', computed: styles() }],
                rect: { x: 0, y: 0, w: 12, h: 20 },
              },
            ],
          },
        ],
      },
    })
    const result = validateFigmaExportPacket(packet(root))
    expect(result.ok).toBe(true)
  })
})
