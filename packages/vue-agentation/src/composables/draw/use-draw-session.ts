// =============================================================================
// Draw mode — session: the one object every Draw component talks to
// =============================================================================
//
// Agentation.vue creates the session with `useDrawSession()` and provides it;
// Draw components get it with `useDrawContext()`. The toolbar receives what it
// needs as props from Agentation.vue.
//
// Lifecycle:
//   enter(tool)  arm Draw: pick the tool and screenshot the viewport in the
//                background. The page stays live and nothing is frozen yet.
//   commit(e)    the first press while armed: start a fresh scene and open the
//                stage over the page at 1:1, so the page looks frozen in place.
//                A screenshot that is ready opens it at once. Otherwise the stage
//                opens on a transparent placeholder and the pixels are filled in
//                when the capture lands (the scene's whenShotReady gates exports
//                and pixel edits), so a heavy page never makes the press wait.
//                The press starts the stroke on the stage; the layers panel and
//                the dock follow once it is released (showPanel). Without a
//                press it docks straight away.
//   exit()       disarm, or undock and drop the scene
//   clearDrawing() back to the original screenshot, staying in Draw mode
//   refresh()    take a fresh screenshot and start over, staying in Draw mode
//
// Pieces:
//   scene      layers, selection, style application, undo/redo (use-draw-scene)
//   view       zoom and pan                                   (use-draw-view)
//   tools      select/transform, pen, shapes, text            (use-draw-tools)
//   clipboard  marquee, cut/copy/paste/duplicate/delete       (use-draw-clipboard)
//

import { computed, inject, onBeforeUnmount, provide, ref, type InjectionKey } from 'vue'
import { originalSetTimeout } from '../../utils/freeze-animations'
import { useDockPage } from '../use-dock-page'
import {
  DEFAULT_DRAW_STYLE,
  DRAW_PANEL_WIDTH,
  type DrawShape,
  type DrawStyle,
  type DrawTool,
  type DrawToolHandler,
} from './types'
import { captureViewport, type ViewportShot } from './use-draw-capture'
import { useDrawScene } from './use-draw-scene'
import { useDrawView } from './use-draw-view'
import { useDrawTools } from './use-draw-tools'
import { useDrawClipboard } from './use-draw-clipboard'

const LAST_SHAPE_KEY = 'agentation-draw-last-shape'
const SHAPES: DrawShape[] = ['rect', 'ellipse', 'line', 'arrow']

function loadLastShape(): DrawShape {
  try {
    const v = localStorage.getItem(LAST_SHAPE_KEY) as DrawShape | null
    return v && SHAPES.includes(v) ? v : 'rect'
  } catch {
    return 'rect'
  }
}

/**
 * What tools and clipboard receive. Kept separate from the full session so the
 * pieces don't depend on each other.
 */
export type DrawCore = ReturnType<typeof createCore>

function createCore() {
  const style = ref<DrawStyle>({ ...DEFAULT_DRAW_STYLE })
  const scene = useDrawScene({ style })
  const view = useDrawView()
  const tool = ref<DrawTool>('pen')
  const lastShape = ref<DrawShape>(loadLastShape())
  /** Text layer being edited in place, if any. */
  const editingTextId = ref<string | null>(null)
  /** Pixel selection on an image layer, if any. It outlives tool changes. */
  const marquee = scene.marquee
  let lifter: (() => Promise<string | null>) | null = null
  const handlers: Partial<Record<DrawTool, DrawToolHandler>> = {}

  /** Tools and clipboard register their pointer handlers here. */
  function registerTool(id: DrawTool, handler: DrawToolHandler): void {
    handlers[id] = handler
  }

  function handlerFor(id: DrawTool): DrawToolHandler | undefined {
    return handlers[id]
  }

  /** The clipboard registers how to lift the marquee's pixels into a new layer. */
  function registerLifter(fn: () => Promise<string | null>): void {
    lifter = fn
  }

  /** Lift the marquee's pixels into a new layer (leaving a hole). Resolves with its id, or null. */
  function lift(): Promise<string | null> {
    return lifter ? lifter() : Promise.resolve(null)
  }

  /** Pick a tool. Picking a shape makes it the one the Shapes button shows. */
  function setTool(next: DrawTool): void {
    tool.value = next
    if (SHAPES.includes(next as DrawShape)) {
      lastShape.value = next as DrawShape
      try { localStorage.setItem(LAST_SHAPE_KEY, next) } catch { /* storage disabled */ }
    }
  }

  return { style, scene, view, tool, lastShape, editingTextId, marquee, registerTool, handlerFor, registerLifter, lift, setTool }
}

export type DrawSession = ReturnType<typeof useDrawSession>

export type DrawSessionOptions = {
  /** Whether the layers panel opens by itself when Draw starts (the Draw settings). */
  layersPanelDefault?: () => boolean
}

export function useDrawSession(options: DrawSessionOptions = {}) {
  const core = createCore()
  const { scene, view, tool, setTool, editingTextId, marquee } = core
  const tools = useDrawTools(core)
  const clipboard = useDrawClipboard(core)
  const dock = useDockPage(DRAW_PANEL_WIDTH)

  /** Draw mode is on: the stage and layers panel are showing. */
  const active = ref(false)
  /**
   * Draw is armed: a tool is picked and the screenshot is being (or has been)
   * taken, but the page is still live. The first press opens the stage.
   */
  const armed = ref(false)
  /** A screenshot is being taken (armed, or refreshing). */
  const capturing = ref(false)
  /**
   * The layers panel is showing and the page is docked. Hidden by default, or
   * when collapsed: the stage then covers the viewport at 1:1.
   */
  const panelShown = ref(false)
  /** The press that opened the stage, handed to DrawStage to start the stroke. */
  let pendingPress: { event: PointerEvent; released: boolean } | null = null
  let stopWatchingPress: (() => void) | null = null
  let original: ViewportShot | null = null

  const hasMarks = computed(() => scene.hasMarks.value)
  const markCount = computed(() => scene.markCount.value)

  function resetTransient(): void {
    editingTextId.value = null
    marquee.value = null
    scene.clearSelection()
  }

  // ---------------------------------------------------------------------------
  // Armed: background screenshot
  // ---------------------------------------------------------------------------

  /** Quiet period after the last scroll or resize before the screenshot is retaken. */
  const RECAPTURE_DELAY_MS = 350
  /** A queued screenshot stops waiting for the one before it after this long. */
  const QUEUE_WAIT_MS = 10000

  // The timers here use originalSetTimeout: while the page is frozen (P) the
  // patched setTimeout holds its callbacks until unfreeze, so the screenshot
  // would never start and the first press would wait for good.
  let pendingShot: Promise<ViewportShot | null> | null = null
  /** The screenshot that finished while the page was still unchanged, if any. */
  let readyShot: ViewportShot | null = null
  /** Numbers each stage opening that waits on a screenshot, so a late capture can tell it was left. */
  let installToken = 0
  /** The layers panel was asked for while the screenshot was pending; it opens once the pixels land. */
  let panelWanted = false
  /** The page scrolled or resized after the screenshot was started. */
  let shotStale = false
  let recaptureTimer: ReturnType<typeof setTimeout> | null = null
  /** The last screenshot started, running or queued. */
  let captureTail: Promise<unknown> = Promise.resolve()
  /** Numbers each screenshot; a stale number means it was superseded or Draw was left. */
  let captureSeq = 0

  /** `quiet` captures behind an open stage, which must stay usable meanwhile. */
  function startCapture(quiet = false): void {
    shotStale = false
    readyShot = null
    capturing.value = !quiet
    const previous = captureTail
    const seq = ++captureSeq
    const run: Promise<ViewportShot | null> = (async () => {
      // One clone at a time: two overlapping captures would fight over the
      // <video> stand-ins capture-video-frames puts on the page.
      await Promise.race([previous, new Promise<void>((resolve) => originalSetTimeout(resolve, QUEUE_WAIT_MS))])
      if (seq !== captureSeq) return null
      // Let the toolbar paint before the clone blocks the thread.
      await new Promise<void>((resolve) => originalSetTimeout(resolve, 50))
      if (seq !== captureSeq) return null
      try {
        return await captureViewport()
      } catch (err) {
        console.warn('[Agentation] Draw mode capture failed:', err)
        return null
      }
    })()
    pendingShot = run
    captureTail = run
    void run.then((shot) => {
      if (pendingShot !== run) return
      capturing.value = false
      if (shot && !shotStale) readyShot = shot
    })
  }

  function clearRecaptureTimer(): void {
    if (recaptureTimer) clearTimeout(recaptureTimer)
    recaptureTimer = null
  }

  /** The screenshot no longer matches the screen: retake it once things settle. */
  function onViewportChange(e: Event): void {
    if (!armed.value) return
    const target = e.target
    if (target instanceof Element && target.closest('[data-agentation-root]')) return
    shotStale = true
    clearRecaptureTimer()
    recaptureTimer = originalSetTimeout(() => {
      recaptureTimer = null
      if (armed.value) startCapture()
    }, RECAPTURE_DELAY_MS)
  }

  function listenForViewportChange(on: boolean): void {
    if (typeof window === 'undefined') return
    const method = on ? 'addEventListener' : 'removeEventListener'
    window[method]('scroll', onViewportChange, { capture: true, passive: true })
    window[method]('resize', onViewportChange, { passive: true })
  }

  /** `keepCapture`: the stage is opening on the running screenshot, so leave it alone. */
  function disarm(keepCapture = false): void {
    if (!armed.value) return
    armed.value = false
    if (!keepCapture) captureSeq++
    pendingShot = null
    readyShot = null
    shotStale = false
    capturing.value = false
    clearRecaptureTimer()
    listenForViewportChange(false)
  }

  onBeforeUnmount(disarm)

  /**
   * Arm Draw with `next` picked. The page stays live while the screenshot is
   * taken in the background; the first press (commit) opens the stage. When
   * already armed or in Draw mode, only picks the tool.
   */
  function enter(next: DrawTool = 'pen'): void {
    setTool(next)
    if (active.value || armed.value) return
    armed.value = true
    listenForViewportChange(true)
    startCapture()
  }

  /** Open the stage on `shot`, taken before docking so the page has not reflowed into it. */
  function openStage(shot: ViewportShot, press: PointerEvent | undefined): void {
    original = shot
    scene.reset(shot)
    resetTransient()
    disarm()
    active.value = true
    if (!press) settleLayersPanel()
  }

  /**
   * Open the stage. A screenshot that is ready and still matches the screen
   * opens it at once. Otherwise the stage opens on a placeholder and the
   * running (or, if the page moved, a fresh) screenshot is installed when it
   * lands: nothing can change under the stage, so one capture is enough.
   */
  async function commit(press?: PointerEvent): Promise<void> {
    if (!armed.value) return
    if (press) watchPress(press)
    if (readyShot && !shotStale) return openStage(readyShot, press)

    if (!pendingShot || shotStale) {
      clearRecaptureTimer()
      startCapture(true)
    }
    const run = pendingShot!
    const token = ++installToken
    scene.reset(
      { src: '', width: window.innerWidth, height: window.innerHeight, dpr: window.devicePixelRatio || 1 },
      { pending: true },
    )
    resetTransient()
    original = null
    disarm(true)
    active.value = true
    if (!press) settleLayersPanel()
    await installShot(token, run)
  }

  /** Fill the placeholder with the captured pixels, then open the panel if it was asked for meanwhile. */
  async function installShot(token: number, run: Promise<ViewportShot | null>): Promise<void> {
    let shot = await run
    if (token !== installToken || !active.value) return
    if (!shot) {
      try {
        shot = await captureViewport()
      } catch (err) {
        console.warn('[Agentation] Draw mode capture failed:', err)
      }
      if (token !== installToken || !active.value) return
    }
    if (!shot) {
      leaveStage()
      return
    }
    original = shot
    scene.setScreenshot(shot)
    if (panelWanted) {
      panelWanted = false
      showPanel()
    }
  }

  /** Remember the opening press and whether it is still down when the stage takes over. */
  function watchPress(event: PointerEvent): void {
    dropPress()
    const record = { event, released: false }
    pendingPress = record
    const up = () => {
      record.released = true
      stopWatchingPress?.()
    }
    window.addEventListener('pointerup', up, true)
    window.addEventListener('pointercancel', up, true)
    stopWatchingPress = () => {
      window.removeEventListener('pointerup', up, true)
      window.removeEventListener('pointercancel', up, true)
      stopWatchingPress = null
    }
  }

  function dropPress(): void {
    stopWatchingPress?.()
    pendingPress = null
  }

  /** DrawStage takes the press that opened it, once. */
  function takePendingPress(): { event: PointerEvent; released: boolean } | null {
    const press = pendingPress
    pendingPress = null
    if (press && !press.released) return press
    stopWatchingPress?.()
    return press
  }

  /** Show the layers panel and dock the page. */
  function showPanel(opts: { instant?: boolean } = {}): void {
    if (!active.value || panelShown.value) return
    // Docking reflows the page, which the screenshot must not see.
    if (scene.shotPending.value) {
      panelWanted = true
      return
    }
    panelShown.value = true
    dock.dock(opts)
  }

  /** Collapse the layers panel and give the page back its full width. */
  function hidePanel(): void {
    panelWanted = false
    if (!panelShown.value) return
    panelShown.value = false
    dock.undock()
  }

  function togglePanel(): void {
    if (panelShown.value || panelWanted) hidePanel()
    else showPanel()
  }

  /** The first stroke is done: open the layers panel when the setting asks for it. */
  function settleLayersPanel(): void {
    if (options.layersPanelDefault?.()) showPanel()
  }

  /** Leave Draw mode and drop the drawing. Callers confirm first when there are marks. */
  function exit(): void {
    if (armed.value) return disarm()
    leaveStage()
  }

  function leaveStage(): void {
    if (!active.value) return
    installToken++
    panelWanted = false
    dropPress()
    active.value = false
    panelShown.value = false
    dock.undock()
    resetTransient()
    scene.clear()
    original = null
  }

  /** Remove every mark and restore the original screenshot. Stays in Draw mode. */
  function clearDrawing(): void {
    if (scene.shotPending.value) {
      const shot = scene.screenshot.value
      if (!shot) return
      scene.reset({ src: '', width: shot.width, height: shot.height, dpr: shot.dpr }, { pending: true })
      resetTransient()
      return
    }
    if (!original) return
    scene.reset(original)
    resetTransient()
  }

  /** Take a fresh screenshot and start over. Stays in Draw mode. */
  async function refresh(): Promise<void> {
    if (!active.value || capturing.value || scene.shotPending.value) return
    capturing.value = true
    try {
      dock.undock()
      original = await captureViewport()
      scene.reset(original)
      resetTransient()
    } finally {
      if (panelShown.value) dock.dock({ instant: true })
      capturing.value = false
    }
  }

  return {
    ...core,
    tools,
    clipboard,
    dock,
    active,
    armed,
    capturing,
    panelShown,
    showPanel,
    takePendingPress,
    hidePanel,
    togglePanel,
    settleLayersPanel,
    hasMarks,
    markCount,
    tool,
    enter,
    commit,
    exit,
    clearDrawing,
    refresh,
  }
}

const DRAW_SESSION_KEY: InjectionKey<DrawSession> = Symbol('agentation-draw-session')

export function provideDrawSession(session: DrawSession): void {
  provide(DRAW_SESSION_KEY, session)
}

export function useDrawContext(): DrawSession {
  const session = inject(DRAW_SESSION_KEY)
  if (!session) throw new Error('useDrawContext() needs provideDrawSession() in an ancestor')
  return session
}
