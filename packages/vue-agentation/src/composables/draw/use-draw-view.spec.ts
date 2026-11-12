import { describe, expect, it } from 'vitest'
import { MAX_ZOOM, MIN_ZOOM, clampZoom, fitView, wheelZoomFactor, zoomAround } from './use-draw-view'

describe('fitView', () => {
  it('fits the stage width and centres horizontally when the height fits', () => {
    const v = fitView({ width: 1180, height: 900 }, { width: 1440, height: 900 }, 80)
    expect(v.zoom).toBeCloseTo(1180 / 1440)
    expect(v.panX).toBeCloseTo(0)
    expect(v.panY).toBe(0)
    expect(900 * v.zoom).toBeLessThanOrEqual(900 - 80)
  })

  it('shrinks to the height above the gutter when the width fit runs into it', () => {
    const v = fitView({ width: 1180, height: 900 }, { width: 1200, height: 900 }, 80)
    expect(v.zoom).toBeCloseTo(820 / 900)
    expect(v.panX).toBeCloseTo((1180 - 1200 * v.zoom) / 2)
    expect(v.panY).toBe(0)
  })

  it('clamps and survives empty sizes', () => {
    expect(fitView({ width: 100, height: 100 }, { width: 0, height: 0 })).toEqual({ zoom: 1, panX: 0, panY: 0 })
    expect(fitView({ width: 100000, height: 100000 }, { width: 10, height: 10 }).zoom).toBe(MAX_ZOOM)
  })
})

describe('zoomAround', () => {
  it('keeps the scene point under the cursor fixed', () => {
    const before = { zoom: 0.5, panX: 40, panY: 10 }
    const sx = 300
    const sy = 200
    const sceneBefore = { x: (sx - before.panX) / before.zoom, y: (sy - before.panY) / before.zoom }
    const after = zoomAround(before, sx, sy, 2)
    expect(after.zoom).toBe(1)
    expect((sx - after.panX) / after.zoom).toBeCloseTo(sceneBefore.x)
    expect((sy - after.panY) / after.zoom).toBeCloseTo(sceneBefore.y)
  })

  it('does not move the view at the zoom limits', () => {
    const atMax = { zoom: MAX_ZOOM, panX: 5, panY: 6 }
    expect(zoomAround(atMax, 100, 100, 2)).toEqual(atMax)
    const atMin = { zoom: MIN_ZOOM, panX: 5, panY: 6 }
    expect(zoomAround(atMin, 100, 100, 0.5)).toEqual(atMin)
  })
})

describe('clampZoom', () => {
  it('clamps to the limits and rejects NaN', () => {
    expect(clampZoom(100)).toBe(MAX_ZOOM)
    expect(clampZoom(0)).toBe(MIN_ZOOM)
    expect(clampZoom(Number.NaN)).toBe(1)
  })
})

describe('wheelZoomFactor', () => {
  it('zooms in on negative delta and out on positive', () => {
    expect(wheelZoomFactor(-10, 0, true)).toBeGreaterThan(1)
    expect(wheelZoomFactor(10, 0, true)).toBeLessThan(1)
  })

  it('caps a mouse-wheel notch', () => {
    expect(wheelZoomFactor(-1000, 0, false)).toBeCloseTo(wheelZoomFactor(-50, 0, false))
    expect(wheelZoomFactor(3, 1, false)).toBeCloseTo(wheelZoomFactor(48, 0, false))
  })
})
