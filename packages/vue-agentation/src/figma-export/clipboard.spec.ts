// =============================================================================
// Clipboard formatter — pure-function tests.
//
// `writeFigmaExportToClipboard` touches `navigator.clipboard` and requires a
// browser environment; that integration is exercised manually. These tests
// cover the pure formatter so the on-wire shape is locked.
// =============================================================================

import { describe, it, expect } from 'vitest'
import { formatFigmaExportClipboard } from './clipboard'
import type { FigmaExportPacket } from './types'

const minimalPacket: FigmaExportPacket = {
  kind: 'agentation-figma-export-packet',
  id: 'fep-test-0001',
  generatedAt: 1716336000000,
  page: { pathname: '/test', viewport: { width: 1280, height: 720 } },
  root: {
    id: 'n1',
    tag: 'div',
    rect: { x: 0, y: 0, w: 100, h: 50 },
    computed: {
      display: 'block',
      position: 'static',
      padding: { top: 0, right: 0, bottom: 0, left: 0 },
      margin: { top: 0, right: 0, bottom: 0, left: 0 },
      border: {
        width: { top: 0, right: 0, bottom: 0, left: 0 },
        color: 'transparent',
        style: 'none',
      },
      borderRadius: { tl: 0, tr: 0, br: 0, bl: 0 },
      backgroundColor: 'transparent',
      color: 'rgb(0,0,0)',
      fontFamily: 'sans-serif',
      fontSize: 14,
      fontWeight: 400,
      lineHeight: 'normal',
      letterSpacing: 0,
      textAlign: 'start',
      textTransform: 'none',
      textDecoration: 'none',
      opacity: 1,
      boxShadow: 'none',
      overflow: 'visible',
    },
    children: [],
  },
}

describe('formatFigmaExportClipboard', () => {
  it('produces plain JSON that round-trips to the input packet', () => {
    const text = formatFigmaExportClipboard(minimalPacket)
    expect(JSON.parse(text)).toStrictEqual(minimalPacket)
  })

  it('pretty-prints with 2-space indentation for hand-debugging', () => {
    const text = formatFigmaExportClipboard(minimalPacket)
    expect(text).toContain('\n  "kind"')
  })
})
