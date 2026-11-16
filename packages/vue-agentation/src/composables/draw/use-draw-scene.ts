// =============================================================================
// Draw mode — scene: layers, selection, naming, style (shared contract)
// =============================================================================
//
// The single owner of the layer list. Every mutation that the user can undo
// goes through here or calls `history.record()` first.
//
// Methods that record history take `{ record: false }` so a gesture that has
// already recorded at its start can apply many updates without flooding undo.
//

import { computed, ref, type Ref } from 'vue'
import {
  LAYER_BASE_NAMES,
  type DrawLayer,
  type DrawLayerType,
  type DrawMarquee,
  type DrawStyle,
  type ImageLayer,
} from './types'
import { useDrawHistory } from './use-draw-history'

export type DrawScene = ReturnType<typeof useDrawScene>

type RecordOpt = { record?: boolean }

/** Fields a caller supplies to create a layer; the rest get defaults. */
type Defaulted = 'id' | 'name' | 'rotation' | 'visible' | 'locked' | 'style'
export type NewLayer = DrawLayer extends infer L
  ? L extends DrawLayer
    ? Omit<L, Defaulted> & Partial<Pick<L, 'name' | 'rotation' | 'visible' | 'locked' | 'style'>>
    : never
  : never

let idCounter = 0
function newId(): string {
  idCounter += 1
  return `layer-${Date.now().toString(36)}-${idCounter}`
}

function baseNameKey(layer: Pick<DrawLayer, 'type'> & { role?: ImageLayer['role'] }): DrawLayerType | 'cut' {
  if (layer.type === 'image' && layer.role === 'cut') return 'cut'
  return layer.type
}

/** First few words of a text layer, for its row in the layers panel. */
export function textLayerLabel(text: string): string {
  const words = text.trim().split(/\s+/).filter(Boolean).slice(0, 4).join(' ')
  if (!words) return LAYER_BASE_NAMES.text
  return words.length > 32 ? `${words.slice(0, 31)}…` : words
}

/** Name to show for a layer: text layers show their first words until renamed. */
export function layerDisplayName(layer: DrawLayer): string {
  if (layer.type === 'text' && !layer.renamed) return textLayerLabel(layer.text)
  return layer.name
}

export function useDrawScene(opts: { style: Ref<DrawStyle> }) {
  const layers = ref<DrawLayer[]>([])
  const selection = ref<string[]>([])
  /** Pixel selection (the M tool's rectangle) on one image layer. Part of every undo step. */
  const marquee = ref<DrawMarquee | null>(null)
  const history = useDrawHistory(layers, marquee)
  const counters = new Map<string, number>()

  const screenshot = computed(() => layers.value[0] as ImageLayer | undefined)
  /** Layers the user added (everything above the screenshot). */
  const marks = computed(() => layers.value.slice(1))
  const markCount = computed(() => marks.value.length)
  const hasMarks = computed(() => markCount.value > 0)
  const selectedLayers = computed(() =>
    selection.value
      .map(id => layers.value.find(layer => layer.id === id))
      .filter((layer): layer is DrawLayer => !!layer),
  )

  function nextName(key: DrawLayerType | 'cut'): string {
    const n = (counters.get(key) ?? 0) + 1
    counters.set(key, n)
    return `${LAYER_BASE_NAMES[key]} ${n}`
  }

  function getLayer(id: string): DrawLayer | undefined {
    return layers.value.find(layer => layer.id === id)
  }

  function indexOf(id: string): number {
    return layers.value.findIndex(layer => layer.id === id)
  }

  /**
   * The screenshot layer exists but its pixels are still being captured (the
   * stage opens before the shot is done, so Draw never waits on a slow page).
   * Anything that reads pixels waits on `whenShotReady()` first.
   */
  const shotPending = ref(false)
  let shotWaiters: Array<() => void> = []

  function releaseShotWaiters(): void {
    const waiting = shotWaiters
    shotWaiters = []
    for (const resolve of waiting) resolve()
  }

  /** Resolves at once when the screenshot has its pixels, else when they arrive (or the scene is cleared). */
  function whenShotReady(): Promise<void> {
    if (!shotPending.value) return Promise.resolve()
    return new Promise<void>(resolve => shotWaiters.push(resolve))
  }

  /**
   * Start a fresh scene on a new screenshot. Clears selection, history and
   * numbering. `pending` starts it on an empty placeholder of the right size;
   * `setScreenshot` fills the pixels in later.
   */
  function reset(shot: { src: string; width: number; height: number; dpr: number }, o: { pending?: boolean } = {}): void {
    shotPending.value = !!o.pending
    if (!o.pending) releaseShotWaiters()
    counters.clear()
    history.reset()
    selection.value = []
    marquee.value = null
    layers.value = [
      {
        id: newId(),
        type: 'image',
        role: 'screenshot',
        name: 'Screenshot',
        src: shot.src,
        dpr: shot.dpr,
        x: 0,
        y: 0,
        width: shot.width,
        height: shot.height,
        rotation: 0,
        visible: true,
        locked: true,
        style: { ...opts.style.value },
      },
    ]
  }

  /** The captured pixels arrive: fill the placeholder, in the live layer and in every undo snapshot. */
  function setScreenshot(shot: { src: string; width: number; height: number; dpr: number }): void {
    const bottom = layers.value[0]
    if (bottom && bottom.type === 'image' && bottom.role === 'screenshot') {
      const patch = (layer: DrawLayer): void => {
        if (layer.type !== 'image' || layer.id !== bottom.id) return
        layer.src = shot.src
        layer.dpr = shot.dpr
        layer.width = shot.width
        layer.height = shot.height
      }
      patch(bottom)
      history.patchBottomLayer(patch)
    }
    shotPending.value = false
    releaseShotWaiters()
  }

  /** Remove everything. */
  function clear(): void {
    shotPending.value = false
    releaseShotWaiters()
    counters.clear()
    history.reset()
    selection.value = []
    marquee.value = null
    layers.value = []
  }

  /**
   * Add a layer on top (or at `index`). Fills id, name, rotation, visibility,
   * lock and style (from the next-mark style) when not given.
   */
  function addLayer<T extends DrawLayer>(partial: NewLayer & { type: T['type'] }, o: RecordOpt & { index?: number } = {}): T {
    if (o.record !== false) history.record()
    const layer = {
      rotation: 0,
      visible: true,
      locked: false,
      style: { ...opts.style.value },
      ...partial,
      id: newId(),
      name: partial.name ?? nextName(baseNameKey(partial as DrawLayer)),
    } as T
    const next = [...layers.value]
    const index = o.index === undefined ? next.length : Math.max(1, Math.min(o.index, next.length))
    next.splice(index, 0, layer)
    layers.value = next
    return layers.value[index] as T
  }

  /** Patch a layer. Does NOT record history; record before a gesture starts. */
  function updateLayer(id: string, patch: Partial<DrawLayer>): void {
    const i = indexOf(id)
    if (i < 0) return
    const next = [...layers.value]
    next[i] = { ...next[i], ...patch } as DrawLayer
    layers.value = next
  }

  /** Remove layers. The screenshot and locked layers are kept. */
  function removeLayers(ids: string[], o: RecordOpt = {}): void {
    const shotId = screenshot.value?.id
    const removable = new Set(ids.filter(id => id !== shotId && !getLayer(id)?.locked))
    if (removable.size === 0) return
    if (o.record !== false) history.record()
    layers.value = layers.value.filter(layer => !removable.has(layer.id))
    selection.value = selection.value.filter(id => !removable.has(id))
  }

  /** Move a layer to `toIndex` in the array (1 = just above the screenshot). */
  function moveLayer(id: string, toIndex: number, o: RecordOpt = {}): void {
    const from = indexOf(id)
    if (from < 1) return
    const to = Math.max(1, Math.min(toIndex, layers.value.length - 1))
    if (to === from) return
    if (o.record !== false) history.record()
    const next = [...layers.value]
    const [layer] = next.splice(from, 1)
    next.splice(to, 0, layer)
    layers.value = next
  }

  function rename(id: string, name: string): void {
    const trimmed = name.trim()
    const layer = getLayer(id)
    if (!layer || !trimmed || layer.id === screenshot.value?.id) return
    history.record()
    updateLayer(id, { name: trimmed, renamed: true })
  }

  function setVisible(id: string, visible: boolean): void {
    if (!getLayer(id) || id === screenshot.value?.id) return
    history.record()
    updateLayer(id, { visible })
    if (!visible) selection.value = selection.value.filter(s => s !== id)
  }

  function setLocked(id: string, locked: boolean): void {
    if (!getLayer(id) || id === screenshot.value?.id) return
    history.record()
    updateLayer(id, { locked })
    if (locked) selection.value = selection.value.filter(s => s !== id)
  }

  /** Can this layer be selected and transformed? */
  function isEditable(layer: DrawLayer | undefined): boolean {
    return !!layer && layer.id !== screenshot.value?.id && layer.visible && !layer.locked
  }

  /** Select layers. `additive` toggles each id in or out of the current selection. */
  function select(ids: string[], additive = false): void {
    const valid = ids.filter(id => isEditable(getLayer(id)))
    if (!additive) {
      selection.value = valid
      return
    }
    const current = new Set(selection.value)
    for (const id of valid) {
      if (current.has(id)) current.delete(id)
      else current.add(id)
    }
    selection.value = [...current]
  }

  function clearSelection(): void {
    selection.value = []
  }

  /**
   * Change style. Applies to the selected layers (one undo step) and always to
   * the next mark. Fill only applies to rectangles and ellipses; font size only
   * to text.
   */
  function applyStyle(patch: Partial<DrawStyle>): void {
    opts.style.value = { ...opts.style.value, ...patch }
    const targets = selectedLayers.value.filter(layer => layer.type !== 'image')
    if (targets.length === 0) return
    history.record()
    for (const layer of targets) {
      const next: DrawStyle = { ...layer.style }
      if (patch.color !== undefined) next.color = patch.color
      if (patch.strokeWidth !== undefined && layer.type !== 'text') next.strokeWidth = patch.strokeWidth
      if (patch.fill !== undefined && (layer.type === 'rect' || layer.type === 'ellipse')) next.fill = patch.fill
      if (patch.fontSize !== undefined && layer.type === 'text') next.fontSize = patch.fontSize
      updateLayer(layer.id, { style: next })
    }
  }

  /** Undo/redo keep the selection pointing at layers that still exist. */
  function undo(): void {
    if (history.undo()) pruneSelection()
  }
  function redo(): void {
    if (history.redo()) pruneSelection()
  }
  function pruneSelection(): void {
    selection.value = selection.value.filter(id => isEditable(getLayer(id)))
  }

  return {
    layers,
    selection,
    marquee,
    history,
    screenshot,
    marks,
    markCount,
    hasMarks,
    selectedLayers,
    getLayer,
    indexOf,
    nextName,
    shotPending,
    whenShotReady,
    setScreenshot,
    reset,
    clear,
    addLayer,
    updateLayer,
    removeLayers,
    moveLayer,
    rename,
    setVisible,
    setLocked,
    isEditable,
    select,
    clearSelection,
    applyStyle,
    undo,
    redo,
    pruneSelection,
  }
}
