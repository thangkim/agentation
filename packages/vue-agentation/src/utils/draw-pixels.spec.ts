import { describe, it, expect } from 'vitest'
import {
  boxFromPoints,
  clampBox,
  expandRect,
  pixelRectToSceneBox,
  ringColor,
  sceneBoxToPixelRect,
  snapBoxToPixels,
  type Rgba,
} from './draw-pixels'

/** A width × height RGBA image filled with `fill`. */
function image(width: number, height: number, fill: Rgba): Uint8ClampedArray {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < width * height; i++) data.set(fill, i * 4)
  return data
}

function paint(data: Uint8ClampedArray, width: number, x: number, y: number, color: Rgba) {
  data.set(color, (y * width + x) * 4)
}

const WHITE: Rgba = [255, 255, 255, 255]
const RED: Rgba = [255, 0, 0, 255]
const BLUE: Rgba = [0, 0, 255, 128]

describe('ringColor', () => {
  it('ignores pixels inside the area', () => {
    const data = image(10, 10, WHITE)
    for (let y = 3; y < 7; y++) for (let x = 3; x < 7; x++) paint(data, 10, x, y, RED)
    expect(ringColor(data, 10, 10, { x: 3, y: 3, width: 4, height: 4 })).toEqual(WHITE)
  })

  it('counts only a 2px band outside the area', () => {
    const data = image(12, 12, RED)
    // Band around (4,4,4,4) is x/y 2..9; make it blue except one pixel.
    for (let y = 2; y < 10; y++) for (let x = 2; x < 10; x++) paint(data, 12, x, y, BLUE)
    paint(data, 12, 2, 2, RED)
    expect(ringColor(data, 12, 12, { x: 4, y: 4, width: 4, height: 4 })).toEqual(BLUE)
  })

  it('keeps alpha in the colour key', () => {
    const data = image(6, 6, [0, 0, 255, 255])
    for (let x = 0; x < 6; x++) {
      paint(data, 6, x, 0, BLUE)
      paint(data, 6, x, 1, BLUE)
    }
    // Ring of (2,2,2,2) clamped to the image: 32 px, 12 of them BLUE, 20 opaque blue.
    expect(ringColor(data, 6, 6, { x: 2, y: 2, width: 2, height: 2 })).toEqual([0, 0, 255, 255])
  })

  it('clamps the band at the image edge', () => {
    const data = image(4, 4, RED)
    paint(data, 4, 2, 0, WHITE)
    paint(data, 4, 2, 1, WHITE)
    paint(data, 4, 3, 0, WHITE)
    // Area is the left half; the only ring pixels are columns 2 and 3.
    const color = ringColor(data, 4, 4, { x: 0, y: 0, width: 2, height: 4 })
    expect(color).toEqual(RED)
  })

  it('returns null when the area covers the whole image', () => {
    expect(ringColor(image(3, 3, RED), 3, 3, { x: 0, y: 0, width: 3, height: 3 })).toBeNull()
  })

  it('breaks ties by first seen', () => {
    const data = image(3, 1, WHITE)
    paint(data, 3, 0, 0, RED)
    paint(data, 3, 2, 0, BLUE)
    expect(ringColor(data, 3, 1, { x: 1, y: 0, width: 1, height: 1 }, 1)).toEqual(RED)
  })
})

describe('geometry', () => {
  const layer = { x: 100, y: 50, width: 200, height: 100 }

  it('boxFromPoints normalises a drag in any direction', () => {
    expect(boxFromPoints({ x: 10, y: 20 }, { x: 4, y: 2 })).toEqual({ x: 4, y: 2, width: 6, height: 18 })
  })

  it('clampBox keeps a box inside its layer', () => {
    expect(clampBox({ x: 80, y: 40, width: 60, height: 300 }, layer)).toEqual({ x: 100, y: 50, width: 40, height: 100 })
    expect(clampBox({ x: 0, y: 0, width: 10, height: 10 }, layer).width).toBe(0)
  })

  it('maps scene px to natural px through the image scale', () => {
    const rect = sceneBoxToPixelRect({ x: 110, y: 60, width: 20, height: 10 }, layer, 400, 200)
    expect(rect).toEqual({ x: 20, y: 20, width: 40, height: 20 })
    expect(pixelRectToSceneBox(rect, layer, 400, 200)).toEqual({ x: 110, y: 60, width: 20, height: 10 })
  })

  it('clamps the pixel rect to the image', () => {
    expect(sceneBoxToPixelRect({ x: 290, y: 140, width: 50, height: 50 }, layer, 400, 200))
      .toEqual({ x: 380, y: 180, width: 20, height: 20 })
  })

  it('snaps a box to whole image pixels', () => {
    expect(snapBoxToPixels({ x: 100.3, y: 50.8, width: 10.1, height: 4.4 }, layer, 2))
      .toEqual({ x: 100.5, y: 51, width: 10, height: 4 })
  })

  it('expandRect clamps to the image', () => {
    expect(expandRect({ x: 1, y: 1, width: 2, height: 2 }, 2, 4, 4)).toEqual({ x: 0, y: 0, width: 4, height: 4 })
  })
})
