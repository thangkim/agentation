// =============================================================================
// Draw mode — paint the iframes the page cannot read
// =============================================================================
//
// modern-screenshot renders what it can read. A sandboxed or cross-origin
// <iframe> has an opaque document, so it comes out as an empty box. When the
// extension's frame agent runs in that frame, it returns an XHTML description of
// what the frame shows (see frame-agent.js); this draws each one over the
// finished viewport canvas, in the box of its <iframe>.
//
// The XHTML goes through an SVG <foreignObject> image, which runs no script and
// loads no resource, so the frame's markup cannot act on the embedding page.
//

import { captureRemoteFrame, type RemoteFrameShot } from './remote-frame'

function readable(frame: HTMLIFrameElement): boolean {
  try {
    return !!frame.contentDocument
  } catch {
    return false
  }
}

/** Opaque-origin frames at least partly on screen, with the box their content fills. */
export function findRemoteFrames(vw: number, vh: number): Array<{ frame: HTMLIFrameElement; box: DOMRect }> {
  const out: Array<{ frame: HTMLIFrameElement; box: DOMRect }> = []
  for (const frame of Array.from(document.querySelectorAll('iframe'))) {
    if (frame.closest('[data-agentation-root]') || readable(frame)) continue
    const r = frame.getBoundingClientRect()
    const box = new DOMRect(r.left + frame.clientLeft, r.top + frame.clientTop, frame.clientWidth, frame.clientHeight)
    if (box.width < 1 || box.height < 1) continue
    if (box.right <= 0 || box.bottom <= 0 || box.left >= vw || box.top >= vh) continue
    if (getComputedStyle(frame).visibility === 'hidden') continue
    if (!onTop(frame, box, vw, vh)) continue
    out.push({ frame, box })
  }
  return out
}

/**
 * True when the frame is what the user sees at the middle of its visible part. A
 * modal or menu over it would be painted over by the frame, so those frames keep
 * the empty box.
 */
function onTop(frame: HTMLIFrameElement, box: DOMRect, vw: number, vh: number): boolean {
  const x = (Math.max(box.left, 0) + Math.min(box.right, vw)) / 2
  const y = (Math.max(box.top, 0) + Math.min(box.bottom, vh)) / 2
  const hit = document.elementFromPoint(x, y)
  return !hit || hit === frame || frame.contains(hit) || !!hit.closest?.('[data-agentation-root]')
}

function toImage(shot: RemoteFrameShot): Promise<HTMLImageElement | null> {
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${shot.width}" height="${shot.height}">` +
    `<foreignObject x="0" y="0" width="100%" height="100%">${shot.html}</foreignObject></svg>`
  return new Promise((resolve) => {
    const img = new Image()
    const timer = setTimeout(() => resolve(null), 4000)
    img.onload = () => {
      clearTimeout(timer)
      resolve(img)
    }
    img.onerror = () => {
      clearTimeout(timer)
      resolve(null)
    }
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
  })
}

/** Draws every readable-by-agent iframe onto `out` (viewport CSS px × dpr). Frames that do not answer stay as they are. */
export async function paintRemoteFrames(out: HTMLCanvasElement, vw: number, vh: number, dpr: number): Promise<number> {
  const frames = findRemoteFrames(vw, vh)
  if (!frames.length) return 0
  const ctx = out.getContext('2d')
  if (!ctx) return 0

  const painted = await Promise.all(
    frames.map(async ({ frame, box }) => {
      try {
        const shot = await captureRemoteFrame(frame)
        const img = shot ? await toImage(shot) : null
        return img ? { img, box } : null
      } catch {
        return null
      }
    }),
  )

  let count = 0
  for (const item of painted) {
    if (!item) continue
    const { img, box } = item
    ctx.save()
    ctx.beginPath()
    ctx.rect(box.left * dpr, box.top * dpr, box.width * dpr, box.height * dpr)
    ctx.clip()
    ctx.drawImage(img, box.left * dpr, box.top * dpr, box.width * dpr, box.height * dpr)
    ctx.restore()
    count++
  }
  return count
}
