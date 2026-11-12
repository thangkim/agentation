// =============================================================================
// Screenshots — <video> elements without the hang
// =============================================================================
//
// modern-screenshot handles a <video> in two slow ways:
//   - before cloning, it waits for every video to load, up to `timeout`
//   - it clones a video by loading a copy and waiting for `loadeddata` and
//     `seeked`, with no timeout at all
// On a page whose videos use preload="none" (or are lazy or blocked), the first
// costs the full timeout and the second hangs the capture forever, so Draw mode
// or the annotation screenshot never finishes.
//
// For the length of one capture, each <video> inside the captured node reports
// tagName DIV (copied like a plain element, never loaded) and an empty `src` and
// `currentSrc` (nothing to wait for). These are own properties that shadow the
// prototype getters and are deleted afterwards; the src attribute is untouched,
// so playback is not affected. In the clone the video is replaced with an <img>
// of what is on screen: the current frame when it has one, else its poster,
// else an empty box of the same size.
//

type CaptureOptions = Record<string, unknown> & { onCloneNode?: (clone: Node) => unknown }

const FRAME_ATTR = 'data-agentation-video-frame'

/** What the video shows right now, as an image URL. */
function frameOf(video: HTMLVideoElement): string | null {
  if (video.readyState >= 2 && video.videoWidth && video.videoHeight) {
    try {
      const canvas = document.createElement('canvas')
      canvas.width = video.videoWidth
      canvas.height = video.videoHeight
      canvas.getContext('2d')?.drawImage(video, 0, 0)
      return canvas.toDataURL('image/jpeg', 0.9)
    } catch {
      // Cross-origin video without CORS: the canvas is tainted. Fall back to the poster.
    }
  }
  return video.poster || null
}

function videosIn(node: Node): HTMLVideoElement[] {
  if (node instanceof HTMLVideoElement) return [node]
  if (node instanceof Element || node instanceof Document) return Array.from(node.querySelectorAll('video'))
  return []
}

/**
 * Run a modern-screenshot render (`domToCanvas` and friends) on `node` with
 * every <video> inside it captured as a still image.
 */
export async function captureWithVideoFrames<T>(
  node: Node,
  options: CaptureOptions,
  render: (node: Node, options: CaptureOptions) => Promise<T>,
): Promise<T> {
  const videos = videosIn(node)
  if (!videos.length) return render(node, options)

  const frames = videos.map(frameOf)
  videos.forEach((video, i) => {
    video.setAttribute(FRAME_ATTR, String(i))
    Object.defineProperty(video, 'tagName', { value: 'DIV', configurable: true })
    Object.defineProperty(video, 'src', { value: '', configurable: true })
    Object.defineProperty(video, 'currentSrc', { value: '', configurable: true })
  })

  const swapFrames = (clone: Node) => {
    if (clone.nodeType !== Node.ELEMENT_NODE) return
    const root = clone as Element
    const stand = root.matches(`[${FRAME_ATTR}]`) ? [root] : Array.from(root.querySelectorAll(`[${FRAME_ATTR}]`))
    for (const el of stand) {
      const src = frames[Number(el.getAttribute(FRAME_ATTR))]
      const img = el.ownerDocument.createElement(src ? 'img' : 'div')
      for (const name of ['class', 'style']) {
        const value = el.getAttribute(name)
        if (value != null) img.setAttribute(name, value)
      }
      if (src) {
        img.setAttribute('alt', '')
        img.setAttribute('src', src)
      }
      el.replaceWith(img)
    }
  }

  try {
    return await render(node, {
      ...options,
      onCloneNode: async (clone: Node) => {
        swapFrames(clone)
        await options.onCloneNode?.(clone)
      },
    })
  } finally {
    for (const video of videos) {
      delete (video as { tagName?: string }).tagName
      delete (video as { src?: string }).src
      delete (video as { currentSrc?: string }).currentSrc
      video.removeAttribute(FRAME_ATTR)
    }
  }
}
