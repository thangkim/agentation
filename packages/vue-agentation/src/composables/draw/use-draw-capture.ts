// =============================================================================
// Draw mode — freeze: capture the visible viewport (contract; phase 2 implements)
// =============================================================================
//
// Captures exactly what is on screen (the viewport at the current scroll
// position) with modern-screenshot, leaving out every [data-agentation-root]
// element (toolbar, markers, stage). Must be called BEFORE docking, so the
// page has not reflowed.
//

export type ViewportShot = {
  /** PNG data URL, natural size width × dpr by height × dpr. */
  src: string
  /** CSS px: innerWidth / innerHeight at capture time. */
  width: number
  height: number
  dpr: number
}

export async function captureViewport(): Promise<ViewportShot> {
  const width = window.innerWidth
  const height = window.innerHeight
  const dpr = window.devicePixelRatio || 1
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(width * dpr)
  canvas.height = Math.round(height * dpr)
  const ctx = canvas.getContext('2d')
  if (ctx) {
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
  }
  return { src: canvas.toDataURL('image/png'), width, height, dpr }
}
