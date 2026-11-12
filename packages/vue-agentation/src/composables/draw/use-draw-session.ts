// =============================================================================
// Draw mode — session: the one object every Draw component talks to
// =============================================================================
//
// Agentation.vue creates the session with `useDrawSession()` and provides it;
// Draw components get it with `useDrawContext()`. The toolbar receives what it
// needs as props from Agentation.vue.
//
// Lifecycle:
//   enter(tool)  capture the viewport, start a fresh scene, dock the page
//   exit()       undock and drop the scene
//   clearDrawing() back to the original screenshot, staying in Draw mode
//   refresh()    take a fresh screenshot and start over, staying in Draw mode
//
// Pieces:
//   scene      layers, selection, style application, undo/redo (use-draw-scene)
//   view       zoom and pan                                   (use-draw-view)
//   tools      select/transform, pen, shapes, text            (use-draw-tools)
//   clipboard  marquee, cut/copy/paste/duplicate/delete       (use-draw-clipboard)
//

import { computed, inject, provide, ref, type InjectionKey } from 'vue'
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

export function useDrawSession() {
  const core = createCore()
  const { scene, view, tool, setTool, editingTextId, marquee } = core
  const tools = useDrawTools(core)
  const clipboard = useDrawClipboard(core)
  const dock = useDockPage(DRAW_PANEL_WIDTH)

  /** Draw mode is on: the stage and layers panel are showing. */
  const active = ref(false)
  /** A screenshot is being taken (entering or refreshing). */
  const capturing = ref(false)
  let original: ViewportShot | null = null

  const hasMarks = computed(() => scene.hasMarks.value)
  const markCount = computed(() => scene.markCount.value)

  function resetTransient(): void {
    editingTextId.value = null
    marquee.value = null
    scene.clearSelection()
  }

  /**
   * Enter Draw mode with `next` picked. When already in Draw mode, only picks
   * the tool. Captures the viewport before docking so the page doesn't reflow
   * into the screenshot.
   */
  async function enter(next: DrawTool = 'pen'): Promise<void> {
    setTool(next)
    if (active.value || capturing.value) return
    capturing.value = true
    try {
      // Let the toolbar paint its "capturing" state before the clone blocks the thread.
      await new Promise<void>((resolve) => setTimeout(resolve, 50))
      original = await captureViewport()
      scene.reset(original)
      resetTransient()
      active.value = true
      dock.dock()
    } finally {
      capturing.value = false
    }
  }

  /** Leave Draw mode and drop the drawing. Callers confirm first when there are marks. */
  function exit(): void {
    if (!active.value) return
    active.value = false
    dock.undock()
    resetTransient()
    scene.clear()
    original = null
  }

  /** Remove every mark and restore the original screenshot. Stays in Draw mode. */
  function clearDrawing(): void {
    if (!original) return
    scene.reset(original)
    resetTransient()
  }

  /** Take a fresh screenshot and start over. Stays in Draw mode. */
  async function refresh(): Promise<void> {
    if (!active.value || capturing.value) return
    capturing.value = true
    try {
      dock.undock()
      original = await captureViewport()
      scene.reset(original)
      resetTransient()
    } finally {
      dock.dock({ instant: true })
      capturing.value = false
    }
  }

  return {
    ...core,
    tools,
    clipboard,
    dock,
    active,
    capturing,
    hasMarks,
    markCount,
    tool,
    enter,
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
