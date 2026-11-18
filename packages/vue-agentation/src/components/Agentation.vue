<script setup lang="ts">
/**
 * Agentation — Main orchestrator component
 *
 * Composition shell. Wires composables, owns top-level state, and delegates
 * rendering to focused child components:
 *   - AgentationToolbar       (existing)
 *   - AgentationMarkers       (markers layer)
 *   - AgentationOverlay       (hover/pending/editing overlay + drag-select)
 *   - AgentationDesignLayer   (blank canvas, wireframe, design + rearrange)
 *   - DrawStage + DrawLayersPanel (Draw mode), MeasurementOverlay
 *
 * Originally ported line-by-line from React source: page-toolbar-css/index.tsx.
 */
import '../styles/tokens.css'
import '../styles/targeting-mode.css'

import {
  onMounted, onUnmounted, provide, ref, computed, watch,
} from 'vue'
import type { Annotation } from '../types'
import { querySelectorDeep, warmFrames } from '../utils/frame-pierce'
import { loadPublishedDesignSystem } from '../control-panel/inspectors/design-system'
import { getTokenSpec, tokenWrites } from '../control-panel/inspectors/design-tokens'
import type { AgentationInspector } from '../extension-api'
import { AGENTATION_KEY } from '../extension-api'
import type { VueComponentMode } from '../utils/generate-output'
import { OUTPUT_TO_VUE_MODE } from '../utils/generate-output'
import { unfreeze as unfreezeAll, originalSetTimeout } from '../utils/freeze-animations'
import { identifyElement, getNearbyText, getElementClasses } from '../utils/element-identification'
import { installDiagnostic } from '../utils/vue-detection'

// Composables
import { useToolbarState, COLOR_OPTIONS } from '../composables/use-toolbar-state'
import { useAnnotations, type PendingAnnotation } from '../composables/use-annotations'
import { useAnimationPause } from '../composables/use-animation-pause'
import { useMarkerAnimations } from '../composables/use-marker-animations'
import { useToolbarDrag } from '../composables/use-toolbar-drag'
import { useServerSync } from '../composables/use-server-sync'
import { useKeyboardShortcuts } from '../composables/use-keyboard-shortcuts'
import { useShortcutBindings } from '../composables/use-shortcut-bindings'
import { useHoverPassthrough } from '../composables/use-hover-passthrough'
import { useDesignMode } from '../composables/use-design-mode'
import { useDrawSession, provideDrawSession } from '../composables/draw/use-draw-session'
import { exportDrawing, type DrawingExport } from '../composables/draw/use-draw-export'
import { useDrawKeys } from '../composables/draw/use-draw-keys'
import type { DrawTool, DrawStyle } from '../composables/draw/types'
import { useScrollTracking } from '../composables/use-scroll-tracking'
import { useCursorOverride } from '../composables/use-cursor-override'
import { useOrchestratorActions } from '../composables/use-orchestrator-actions'
import { useAnnotationHistory } from '../composables/use-annotation-history'
import { useEventIsolation } from '../composables/use-event-isolation'
import { useMeasurementMode } from '../measurement'
import { useModifierTracking } from '../composables/use-modifier-tracking'
import { useShadowAnnotationSync } from '../composables/use-shadow-annotation-sync'
import { useRearrangeDomTransforms } from '../composables/use-rearrange-dom-transforms'
import { useOverlayInteraction } from '../composables/use-overlay-interaction'
import type { HoverInfo } from '../composables/use-overlay-interaction'
import { useContextMenu, type ContextMenuAction, type ContextMenuTarget } from '../composables/use-context-menu'
import { useFigmaExport } from '../composables/use-figma-export'
import { useAgentationContext } from '../composables/use-annotation-context'
import { formatSourceLocation } from '../utils/source-location'

// Inspect mode (Figma DevMode-style element inspection)
import { useInspectMode } from '../composables/use-inspect-mode'

// Handoff mode (DevMode-style note authoring)
import { useHandoffDraft } from '../composables/use-handoff-draft'
import { useHandoffMode } from '../composables/use-handoff-mode'
import { useHandoffElementTracking } from '../composables/use-handoff-element-tracking'
import { useHandoffStaleness } from '../composables/use-handoff-staleness'
import { useHandoffKeyboard } from '../composables/use-handoff-keyboard'
import { useHandoffSource } from '../composables/use-handoff-source'
import { captureElementWithBands, captureRegionPng } from '../utils/screenshot'
import { writePacketToClipboard, packetContainsTextContent } from '../handoff/clipboard'
import { handoffDocsHrefForPathname } from '../handoff/prod-paths'

// Agentation-internal composables
import { useOverlayStyles } from '../composables/agentation/use-overlay-styles'
import { usePortalEventIsolation } from '../composables/agentation/use-portal-event-isolation'
import { useToolbarPopovers } from '../composables/agentation/use-toolbar-popovers'
import { useDesignPaletteActions } from '../composables/agentation/use-design-palette-actions'
import { useDesignRearrangeCoordinator } from '../composables/agentation/use-design-rearrange-coordinator'

// Child components
import AgentationToolbar from './AgentationToolbar.vue'
import AgentationProdToolbar from './AgentationProdToolbar.vue'
import DesignPalette from './DesignPalette.vue'
import DrawStage from './draw/DrawStage.vue'
import DrawLayersPanel from './draw/DrawLayersPanel.vue'
import MeasurementOverlay from '../measurement/components/MeasurementOverlay.vue'
import AgentationMarkers from './agentation/AgentationMarkers.vue'
import AgentationOverlay from './agentation/AgentationOverlay.vue'
import AgentationDesignLayer from './agentation/AgentationDesignLayer.vue'
import AgentationContextMenu from './agentation/AgentationContextMenu.vue'
import HandoffInspectOverlay from './handoff/HandoffInspectOverlay.vue'
import HandoffOverlay from './handoff/HandoffOverlay.vue'
import HandoffPanel from './handoff/HandoffPanel.vue'

import { VERSION } from '../index'
import type { CSSProperties } from 'vue'

// ─── Props ────────────────────────────────────────────────────────────────────

export type DemoAnnotation = {
  selector: string
  comment: string
  selectedText?: string
}

export interface AgentationProps {
  copyToClipboard?: boolean
  endpoint?: string
  sessionId?: string
  webhookUrl?: string
  class?: string
  inspectors?: AgentationInspector[]
  /** Demo annotations — auto-created on specified CSS selectors */
  demoAnnotations?: DemoAnnotation[]
  /** Delay before demo mode starts (ms) */
  demoDelay?: number
  /** Enable demo mode */
  enableDemoMode?: boolean
  /** CSS changes from control panel for the inspected element */
  cssChanges?: Array<{ property: string; value: string }>
  /**
   * Trim the toolbar to feedback-only features. Hides design palette,
   * measurement, inspect, drawing, dev context menu, and any source
   * actions that don't belong on a deployed preview. Keeps annotation,
   * markers, history, and settings.
   */
  feedbackMode?: boolean
  /**
   * Show a native confirm() before any destructive annotation action
   * (single delete, marker-click delete, clear-all). Use on production
   * feedback where the server hard-deletes — no undo is possible.
   */
  confirmDelete?: boolean
  /**
   * Which toolbar variant to render.
   *   'dev'  — full AgentationToolbar (default; all features)
   *   'prod' — slim AgentationProdToolbar (inspect + handoff only).
   * The two share ToolbarItemInspect / ToolbarItemHandoff so the buttons
   * themselves stay visually consistent.
   */
  toolbarVariant?: 'dev' | 'prod'
  /**
   * Mount the handoff overlay in read-only mode (no composer, marker click
   * does nothing, hover read card is the only surface). Forced sub-mode 'read'.
   * Typically paired with `toolbarVariant: 'prod'`.
   */
  handoffReadOnly?: boolean
}

const props = withDefaults(defineProps<AgentationProps>(), {
  copyToClipboard: true,
  demoDelay: 1000,
  enableDemoMode: false,
  toolbarVariant: 'dev',
  handoffReadOnly: false,
})

const emit = defineEmits<{
  'annotation-add': [annotation: Annotation]
  'annotation-delete': [annotation: Annotation]
  'annotation-update': [annotation: Annotation]
  'annotations-clear': [annotations: Annotation[]]
  'copy': [markdown: string]
  'submit': [output: string, annotations: Annotation[]]
  'session-created': [sessionId: string]
}>()

// ─── Module-level flag (prevents re-animating on SPA navigation) ─────────────

let hasPlayedEntranceAnimation = false

// ─── Core composables ────────────────────────────────────────────────────────

const toolbar = useToolbarState()
const {
  isActive, mode, isToolbarHidden, isToolbarHiding,
  settings, isDarkMode, accentColor,
  setMode, toggleActive, updateSettings,
} = toolbar

const pathname = typeof window !== 'undefined' ? window.location.pathname : '/'

/** Inspect-panel HDS token changes store the class name (e.g. `pt-4`) as the value. */
function isTokenClassChange(change: { property: string; value: string }): boolean {
  return typeof CSS !== 'undefined' && !CSS.supports(change.property, change.value) && /^-?[a-z][\w.-]*$/.test(change.value)
}

/** The declarations a value token (a text style such as `title`) writes inline; null for anything else. */
function valueTokenWrites(change: { property: string; value: string }, el: HTMLElement): Record<string, string> | null {
  const spec = getTokenSpec(change.property, el.ownerDocument)
  return spec ? tokenWrites(change.value, spec) : null
}

/** Revert inline CSS changes applied by inspect panel for given annotations */
function revertCssChanges(list: Annotation[]) {
  for (const a of list) {
    if (!a.cssChanges?.length || !a.cssSelector) continue
    try {
      const el = querySelectorDeep(a.cssSelector)
      if (!el) continue
      for (const change of a.cssChanges) {
        el.style.removeProperty(change.property)
        const writes = valueTokenWrites(change, el)
        if (writes) for (const prop of Object.keys(writes)) el.style.removeProperty(prop)
        else if (isTokenClassChange(change)) el.classList.remove(change.value)
      }
    } catch { /* invalid selector */ }
  }
}

const annotationStore = useAnnotations({
  pathname,
  endpoint: props.endpoint,
  sessionId: props.sessionId,
  onAnnotationAdd: (a) => emit('annotation-add', a),
  onAnnotationDelete: (a) => emit('annotation-delete', a),
  onAnnotationUpdate: (a) => emit('annotation-update', a),
  onAnnotationsClear: (list) => { revertCssChanges(list); emit('annotations-clear', list) },
})
const { annotations, pendingAnnotation } = annotationStore

const { isFrozen, toggleFreeze, setFrozen } = useAnimationPause()
const markers = useMarkerAnimations()
const { scrollY, isScrolling } = useScrollTracking()

// Read the toolbar's actual rendered width on every drag/resize so the
// drag bounds track feedbackMode's narrower pill (and any future pinning
// changes) instead of being clamped to the dev-mode 337px width.
const drag = useToolbarDrag({
  isActive,
  getWrapperWidth: () => {
    if (typeof document === 'undefined') return 0
    const el = document.querySelector('[data-agentation-toolbar]') as HTMLElement | null
    return el?.getBoundingClientRect().width ?? 0
  },
})
const design = useDesignMode({ pathname, isActive })
const draw = useDrawSession({ layersPanelDefault: () => settings.value.drawLayersPanel })
provideDrawSession(draw)
/** Draw is armed (page still live, first press opens the stage) or on. */
const drawOn = computed(() => draw.active.value || draw.armed.value)
/** "Feedback on": hover highlights and click-to-annotate. Off leaves the prototype usable with the toolbar open. */
const feedbackEnabled = ref(true)
const annotationHistory = useAnnotationHistory()

const isMeasurementMode = computed(() => mode.value === 'measurement')
const isInspectModeActive = computed(() => mode.value === 'inspect')
const isHandoffMode = computed(() => mode.value === 'handoff')
const isHandoffReadOnly = computed(() => props.handoffReadOnly)

// Refs to overlays we shake when the user tries to switch modes or open a
// popover while a pending action is in flight. Wired in template.
const handoffOverlayRef = ref<InstanceType<typeof HandoffOverlay> | null>(null)

/**
 * Returns true and shakes the relevant popup when the user tries to perform
 * an action that would interrupt a pending annotation / edit / handoff
 * compose. Centralises the "confirm or cancel first" rule so every mode
 * toggle and popover toggle goes through the same gate.
 */
function pendingBlocksAction(): boolean {
  if (pendingAnnotation.value || actions.editingAnnotation.value) {
    overlayRef.value?.shake?.()
    return true
  }
  if (handoff.composerOpen.value) {
    handoffOverlayRef.value?.shake?.()
    return true
  }
  return false
}

/**
 * Wrap a toolbar action so it is refused — with a shake — while any pending
 * popup is open. `attempt` returns true when the action ran, false when it
 * was blocked, so callers that need follow-up behavior can branch.
 */
function attempt(action: () => void): boolean {
  if (pendingBlocksAction()) return false
  action()
  return true
}

useEventIsolation({
  isActive,
  isDesignMode: design.isDesignMode,
  isDrawMode: draw.active,
  isMeasurementMode,
})
const measurementMode = useMeasurementMode({
  isMeasurementMode,
  pathname,
})

// ─── Inspect mode (Figma DevMode) ───────────────────────────────────────────

const { state: inspectState, hoveredEl: inspectHoveredEl, reset: resetInspectState, lockEl: lockInspectEl } = useInspectMode(isInspectModeActive)

function toggleInspectMode() {
  if (pendingBlocksAction()) return
  if (mode.value === 'inspect') {
    resetInspectState()
    setMode('annotate')
  } else {
    // Exit other exclusive modes when entering inspect. Handoff exits via
    // the mode change itself (HandoffOverlay v-if), but we still close the
    // panel popover + composer so the handoff button doesn't stay highlighted
    // and the composer state doesn't reopen on a later mode flip.
    if (design.isDesignMode.value) design.closeDesignMode()
    draw.exit()
    if (isMeasurementMode.value) { measurementMode.setToolMode('select'); setMode('annotate') }
    if (isHandoffMode.value) { handoff.closeComposer(); popovers.showHandoff.value = false }
    if (actions.showSettings.value) actions.showSettings.value = false
    if (popovers.showInspect.value) popovers.showInspect.value = false
    setMode('inspect')
  }
}

// Cursor handling: useCursorOverride (already wired below) injects the page
// crosshair while the toolbar is active and correctly excludes
// [data-agentation-root] — so the spec card popup keeps its native `pointer`
// cursor on buttons. No inspect-specific cursor override needed here.

// ─── Handoff mode ───────────────────────────────────────────────────────────

const handoffDraft = useHandoffDraft(pathname)
const handoffSource = useHandoffSource({
  initialPathname: pathname,
  draft: handoffDraft,
  readOnly: isHandoffReadOnly,
  active: isHandoffMode,
})
const hasReadableHandoff = computed(() => handoffSource.notes.value.length > 0)
const handoff = useHandoffMode({ isHandoffMode, draft: handoffDraft, notes: handoffSource.notes })
const handoffTracking = useHandoffElementTracking({
  notes: handoffSource.notes,
  enabled: isHandoffMode,
})
// Staleness watcher — runs only while handoff is active. Exposes a reactive
// Set of note ids whose target selector no longer resolves; consumed by the
// overlay/panel to grey out + label affected notes.
const handoffStaleness = useHandoffStaleness({
  notes: handoffSource.notes,
  active: isHandoffMode,
})
// Keyboard nav across markers — arrows cycle, Enter opens, Delete removes.
// Active only while the overlay is mounted AND composer is closed. Esc cascade
// stays with the existing handler; we deliberately don't fight it here.
useHandoffKeyboard({
  active: isHandoffMode,
  handoff,
  readOnly: isHandoffReadOnly,
})

function openHandoffDocs(): void {
  if (typeof window === 'undefined') return
  window.open(handoffDocsHrefForPathname(window.location.pathname), '_blank', 'noopener,noreferrer')
}

function toggleHandoffMode() {
  if (pendingBlocksAction()) return
  if (props.handoffReadOnly && !hasReadableHandoff.value) return
  if (mode.value === 'handoff') {
    handoff.closeComposer()
    // Close the panel when exiting handoff mode — otherwise the dropdown
    // sticks around after the toolbar button reverts to the off state.
    if (popovers.showHandoff.value) popovers.showHandoff.value = false
    setMode('annotate')
    return
  }
  // Exit other exclusive modes before entering handoff
  if (design.isDesignMode.value) design.closeDesignMode()
  draw.exit()
  if (isMeasurementMode.value) { measurementMode.setToolMode('select') }
  if (isInspectModeActive.value) { resetInspectState() }
  if (actions.showSettings.value) actions.showSettings.value = false
  if (popovers.showInspect.value) popovers.showInspect.value = false
  setMode('handoff')
}

/**
 * Scroll the element targeted by `note.id` into view, outline+pulse its
 * marker. Wired to HandoffPanel's per-row Jump action.
 *
 * Closes the panel first — otherwise the dropdown covers the element after
 * scrollIntoView and the user sees no visible jump. The flash is delayed
 * past the smooth-scroll so the rect tracker has the post-scroll position
 * when the outline renders.
 */
function handleHandoffJump(id: string): void {
  const note = handoffSource.notes.value.find((n) => n.id === id)
  if (!note) return
  popovers.showHandoff.value = false
  const sel = note.element.cssSelector
  let el: HTMLElement | null = null
  if (sel) {
    try { el = querySelectorDeep(sel) } catch { el = null }
  }
  if (el) {
    el.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }
  // 320ms gives smooth-scroll time to settle on most pages; flash lasts
  // ~900ms after that. If the element wasn't found we still flash the
  // marker — its tracked rect is the next best locator.
  setTimeout(() => handoff.flashNote(id, 1400), 320)
}

/**
 * Format a single note as markdown and copy to clipboard. Note-first: the
 * designer's section content (intent) leads, with the box-model + Tailwind/
 * HDS spec appended as supporting context. Useful when pasted into Slack,
 * Notion, or a ticket. The full multi-note packet formatter lives in phase 8.
 */
async function handleHandoffCopySpec(id: string): Promise<void> {
  const note = handoffSource.notes.value.find((n) => n.id === id)
  if (!note) return

  const elementName = note.element.elementName || note.element.tagName
  const lines: string[] = [`### Handoff note — ${elementName}`, '']

  // Sections — the actual designer intent. Each section gets a sub-heading,
  // its body, and any key/value properties as a bullet list.
  for (const section of note.sections) {
    const title = section.type.charAt(0).toUpperCase() + section.type.slice(1)
    lines.push(`**${title}**`)
    if (section.body.trim()) lines.push(section.body.trim())
    for (const p of section.properties) {
      if (!p.key.trim() && !p.value.trim()) continue
      lines.push(`- ${p.key || '(unnamed)'}: ${p.value}`)
    }
    lines.push('')
  }

  // Spec — supporting context, fenced so it stays visually separate from
  // the note. Engineers can copy it into their own debugger if needed.
  const c = note.element.boxModel.computed
  const tw = note.element.boxModel.tailwind.map((m) => m.class).join(' ')
  const tokens = note.element.boxModel.tokens.map((t) => t.tokenName).join(', ')
  lines.push('---', '', '```', `element: ${note.element.cssSelector || elementName}`)
  lines.push(`box: ${c.width}×${c.height}px  padding ${c.padding.top}/${c.padding.right}/${c.padding.bottom}/${c.padding.left}  radius ${c.borderRadius}`)
  if (tw) lines.push(`tailwind: ${tw}`)
  if (tokens) lines.push(`hds-tokens: ${tokens}`)
  lines.push('```')

  try {
    await navigator.clipboard.writeText(lines.join('\n'))
  } catch {
    // Clipboard may be unavailable (insecure context); swallow silently.
  }
}

function handleHandoffClearAll(): void {
  if (!confirmDestructive(`Clear ${handoffDraft.notes.value.length} handoff note${handoffDraft.notes.value.length > 1 ? 's' : ''}? This cannot be undone.`)) return
  handoffDraft.clearDraft()
  popovers.showHandoff.value = false
}

function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

/**
 * Export an element as a PNG with its spacing overlay (padding / margin / gap
 * bands) baked in. Uses showSaveFilePicker when available so the user can
 * choose the file name and destination; falls back to auto-download in
 * browsers that don't support the File System Access API.
 * Cross-origin images are proxied via /api/img-proxy.
 */
async function exportElementCapture(
  el: HTMLElement,
  baseName: string,
  options: { bands?: boolean } = {},
): Promise<void> {
  const bands = options.bands !== false
  try {
    const result = await captureElementWithBands(el, {
      format: 'blob',
      includeMargin: bands,
      includeBands: bands,
    })
    if (result.format !== 'blob') return
    const slug = (baseName || 'element').toLowerCase().replace(/\s+/g, '-')
    const suffix = bands ? '-spacing' : ''
    const suggestedName = `${slug}${suffix}.png`

    // showSaveFilePicker opens a native Save-As dialog (Chrome/Edge 86+).
    // Cast to any — this API is not yet in TypeScript 5.6's DOM lib.
    const showPicker = (window as unknown as Record<string, unknown>)['showSaveFilePicker'] as
      | ((opts: { suggestedName?: string; types?: { description?: string; accept: Record<string, string[]> }[] }) => Promise<{ createWritable(): Promise<{ write(d: Blob): Promise<void>; close(): Promise<void> }> }>)
      | undefined
    if (typeof showPicker === 'function') {
      const handle = await showPicker({
        suggestedName,
        types: [{ description: 'PNG image', accept: { 'image/png': ['.png'] } }],
      })
      const writable = await handle.createWritable()
      await writable.write(result.blob)
      await writable.close()
      return
    }

    // Fallback: anchor-based download (Safari, Firefox, older Chromium).
    downloadBlob(result.blob, suggestedName)
  } catch (err) {
    // AbortError = user cancelled the Save-As dialog — not a real error.
    if (err instanceof DOMException && err.name === 'AbortError') return
    console.warn('[Agentation] Export with spacing failed:', err)
  }
}

/** Export from a saved handoff note (panel row action). */
async function handleHandoffExportBands(id: string): Promise<void> {
  const note = handoffSource.notes.value.find((n) => n.id === id)
  if (!note) return
  let el: HTMLElement | null = null
  try { el = querySelectorDeep(note.element.cssSelector) } catch { /* invalid selector */ }
  if (!el) return
  await exportElementCapture(el, note.element.elementName || note.element.tagName || 'element')
}

/** Export from inspect mode — locked element, no note required. */
async function handleInspectExportBands(el: HTMLElement): Promise<void> {
  if (!el) return
  const ctx = inspectState.value.phase === 'selected' ? inspectState.value.context : null
  const baseName = ctx?.elementName || ctx?.tagName || el.tagName.toLowerCase() || 'element'
  await exportElementCapture(el, baseName)
}

/** Inspect mode — clean screenshot (no bands). */
async function handleInspectExportScreenshot(el: HTMLElement): Promise<void> {
  if (!el) return
  const ctx = inspectState.value.phase === 'selected' ? inspectState.value.context : null
  const baseName = ctx?.elementName || ctx?.tagName || el.tagName.toLowerCase() || 'element'
  await exportElementCapture(el, baseName, { bands: false })
}

/** Handoff panel row — clean screenshot (no bands) for the note's element. */
async function handleHandoffExportScreenshotForNote(id: string): Promise<void> {
  const note = handoffSource.notes.value.find((n) => n.id === id)
  if (!note) return
  let el: HTMLElement | null = null
  try { el = querySelectorDeep(note.element.cssSelector) } catch { /* invalid selector */ }
  if (!el) return
  await exportElementCapture(el, note.element.elementName || note.element.tagName || 'element', { bands: false })
}

// ─── Toast feedback ─────────────────────────────────────────────────────────

const toastMessage = ref<string | null>(null)
let toastTimer: ReturnType<typeof setTimeout> | null = null

function showToast(message: string, durationMs = 2000) {
  if (toastTimer) clearTimeout(toastTimer)
  toastMessage.value = message
  toastTimer = setTimeout(() => { toastMessage.value = null }, durationMs)
}

// ─── Selection screenshot (Alt+S) ───────────────────────────────────────────

const SELECTION_SCREENSHOT_SCALE = 2

/** Copy the current selection to the clipboard as a 2x PNG and save it to Downloads. */
async function captureSelection(): Promise<void> {
  const pending = pendingAnnotation.value
  const box = pending?.boundingBox
  if (!pending || !box) {
    showToast('Select an area first')
    return
  }

  const region = {
    left: box.x,
    top: pending.isFixed ? box.y : box.y - window.scrollY,
    width: box.width,
    height: box.height,
  }

  try {
    const elements = pending.multiSelectElements?.length
      ? pending.multiSelectElements
      : pending.targetElement ? [pending.targetElement] : []
    const png = captureRegionPng(region, SELECTION_SCREENSHOT_SCALE, elements)
    // Hand the clipboard the pending blob right away so the write keeps the
    // keypress's user activation (Safari requires it).
    const copied = navigator.clipboard?.write
      ? navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]).then(() => true, () => false)
      : Promise.resolve(false)

    const blob = await png
    const stamp = new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-')
    downloadBlob(blob, `agentation-selection-${stamp}.png`)
    showToast((await copied) ? 'Copied and saved screenshot' : 'Saved screenshot')
  } catch (err) {
    console.warn('[Agentation] Selection screenshot failed:', err)
    showToast('Screenshot failed')
  }
}

// ─── Phase 8: Copy packet + Export screenshot ───────────────────────────────

async function handleHandoffCopyPacket(): Promise<void> {
  const notes = handoffDraft.notes.value
  if (notes.length === 0) return

  // [C2] PII guard: confirm if any note includes textContent
  if (packetContainsTextContent(notes)) {
    const proceed = window.confirm(
      'This packet includes captured text from the page. Continue?',
    )
    if (!proceed) return
  }

  const ok = await writePacketToClipboard({
    pathname: window.location.pathname,
    notes,
    preferences: { ...handoffDraft.preferences },
  })
  showToast(ok ? 'Copied packet' : 'Clipboard write failed')
}


// Blank canvas state
const canvasReady = ref(false)
const canvasOpacity = ref(1)
const designInteracting = ref(false)
const canvasShouldBeVisible = computed(() =>
  design.isDesignMode.value && isActive.value && !design.designOverlayExiting.value && design.blankCanvas.value,
)
watch(canvasShouldBeVisible, (visible) => {
  if (visible) {
    canvasReady.value = false
    requestAnimationFrame(() => { canvasReady.value = true })
  } else {
    canvasReady.value = false
  }
})

// Mounted flag for server sync
const mounted = ref(false)
onMounted(() => {
  mounted.value = true
  installDiagnostic()
})

const serverSync = useServerSync({
  endpoint: props.endpoint,
  initialSessionId: props.sessionId,
  pathname,
  mounted,
  onAnnotationsReplace: (list) => { annotationStore.replaceAnnotations(list) },
  onAnnotationRemove: (id) => { annotationStore.deleteAnnotation(id) },
  onSessionCreated: (id) => {
    annotationStore.setSessionId(id)
    emit('session-created', id)
  },
})

useCursorOverride(computed(() => isActive.value && feedbackEnabled.value && !drawOn.value))

useRearrangeDomTransforms({
  rearrangeState: design.rearrangeState,
  isDesignMode: design.isDesignMode,
  designOverlayExiting: design.designOverlayExiting,
  isActive,
})

useShadowAnnotationSync({
  designPlacements: design.designPlacements,
  rearrangeState: design.rearrangeState,
  endpoint: props.endpoint,
  currentSessionId: serverSync.currentSessionId,
  pathname,
})

// ─── Orchestrator actions ────────────────────────────────────────────────────

const actions = useOrchestratorActions({
  annotations,
  pendingAnnotation,
  settings,
  isActive,
  isToolbarHiding,
  isToolbarHidden,
  setMode,
  isDesignMode: design.isDesignMode,
  blankCanvas: design.blankCanvas,
  designPlacements: design.designPlacements,
  rearrangeState: design.rearrangeState,
  wireframePurpose: design.wireframePurpose,
  currentSessionId: serverSync.currentSessionId,
  endpoint: props.endpoint,
  webhookUrl: props.webhookUrl,
  copyToClipboard: props.copyToClipboard,
  pathname,
  onAnnotationAdd: (a) => {
    triggerCopyAttention()
    emit('annotation-add', a)
    annotationHistory.syncEntry(annotations.value, pathname)
  },
  onAnnotationDelete: (a) => {
    revertCssChanges([a])
    emit('annotation-delete', a)
    annotationHistory.syncEntry(annotations.value, pathname)
  },
  onAnnotationUpdate: (a) => {
    emit('annotation-update', a)
    annotationHistory.syncEntry(annotations.value, pathname)
  },
  onAnnotationsClear: (list) => {
    revertCssChanges(list)
    emit('annotations-clear', list)
    annotationHistory.sealEntry()
  },
  onCopy: (md) => emit('copy', md),
  onSubmit: (output, list) => emit('submit', output, list),
  onCopyRecorded: () => {},
  closeDesignMode: design.closeDesignMode,
  resetStashes: design.resetStashes,
  designClearSignal: design.designClearSignal,
  rearrangeClearSignal: design.rearrangeClearSignal,
})

// ─── Derived state ───────────────────────────────────────────────────────────

const effectiveVueMode = computed<VueComponentMode>(() => {
  return settings.value.vueEnabled
    ? OUTPUT_TO_VUE_MODE[settings.value.outputDetail]
    : 'off'
})

const showMarkers = ref(true)
const showEntranceAnimation = ref(false)

// ─── Copy attention state ───────────────────────────────────────────────────
const needsCopyAttention = ref(false)
function triggerCopyAttention() { needsCopyAttention.value = true }
function clearCopyAttention() { needsCopyAttention.value = false }

watch(() => annotations.value.length, (count) => {
  if (count === 0) clearCopyAttention()
})
watch(() => actions.copied.value, (wasCopied) => {
  if (wasCopied) clearCopyAttention()
})

// ─── Measurement sub-mode ────────────────────────────────────────────────────
const measurementGuideSubMode = computed({
  get: () => measurementMode.guidesEnabled.value,
  set: (val: boolean) => measurementMode.setToolMode(val ? 'guides' : 'select'),
})

function exitMeasurementIfActive() {
  if (isMeasurementMode.value) {
    measurementMode.setToolMode('select')
    setMode('annotate')
  }
}

function toggleMeasurementMode() {
  if (pendingBlocksAction()) return
  if (mode.value === 'measurement') {
    measurementMode.setToolMode('select')
    setMode('annotate')
  } else {
    if (design.isDesignMode.value) design.closeDesignMode()
    draw.exit()
    if (isHandoffMode.value) { handoff.closeComposer(); popovers.showHandoff.value = false }
    if (isInspectModeActive.value) { resetInspectState() }
    if (actions.showSettings.value) actions.showSettings.value = false
    if (popovers.showInspect.value) popovers.showInspect.value = false
    setMode('measurement')
  }
}

// Toolbar near-bottom detection — panels flip below when toolbar is dragged low
const isToolbarNearBottom = computed(() => {
  if (!drag.toolbarPosition.value) return false
  return drag.toolbarPosition.value.y < 230
})

// Unified marker visibility
const shouldShowMarkers = computed(() =>
  isActive.value && showMarkers.value && !design.isDesignMode.value && !drawOn.value,
)
watch(shouldShowMarkers, (show) => {
  if (show) markers.showMarkers(annotations.value.map(a => a.id))
  else markers.hideMarkers()
})

// Settings exit animation
watch(() => actions.showSettings.value, (visible) => {
  if (visible) {
    actions.showSettingsVisible.value = true
  } else {
    actions.settingsPage.value = 'main'
    originalSetTimeout(() => { actions.showSettingsVisible.value = false }, 0)
  }
})

// ─── Inspect panel ──────────────────────────────────────────────────────────

const inspectedElement = ref<HTMLElement | null>(null)

// MeasurementOverlay ref — wired to composable's overlayRef
const measurementOverlayRef = ref<InstanceType<typeof MeasurementOverlay> | null>(null)
watch(measurementOverlayRef, (el) => {
  measurementMode.overlayRef.value = el?.$el ?? null
})

// ─── Toolbar popovers ───────────────────────────────────────────────────────

const popovers = useToolbarPopovers({
  showSettings: actions.showSettings,
  closeDesignMode: () => { if (design.isDesignMode.value) design.closeDesignMode() },
  // Draw mode is left explicitly (leave confirm), never as a side effect of opening a popover.
  closeDrawMode: () => {},
  exitMeasurementIfActive,
})

function handleHistoryRestore(id: string) {
  const snapshot = annotationHistory.getHistoryAnnotations(id)
  if (!snapshot || snapshot.length === 0) return
  annotationHistory.sealEntry()
  annotationStore.replaceAnnotations(snapshot as Annotation[])
  annotationHistory.currentEntryId.value = id
}

// Entrance animation
onMounted(() => {
  if (!hasPlayedEntranceAnimation) {
    showEntranceAnimation.value = true
    hasPlayedEntranceAnimation = true
    originalSetTimeout(() => { showEntranceAnimation.value = false }, 750)
  }
})

// A page can publish its own design system (inline JSON or a linked file); the panel then offers its tokens.
onMounted(() => {
  void loadPublishedDesignSystem()
})

// Demo mode
onMounted(() => {
  if (!props.enableDemoMode || !props.demoAnnotations?.length) return
  if (annotations.value.length > 0) return

  const timeoutIds: ReturnType<typeof originalSetTimeout>[] = []

  timeoutIds.push(originalSetTimeout(() => { isActive.value = true }, props.demoDelay - 200))

  props.demoAnnotations.forEach((demo, index) => {
    const delay = props.demoDelay + index * 300
    timeoutIds.push(originalSetTimeout(() => {
      const element = document.querySelector(demo.selector) as HTMLElement
      if (!element) return
      const rect = element.getBoundingClientRect()
      const { name, path } = identifyElement(element)
      const newAnnotation: Annotation = {
        id: `demo-${Date.now()}-${index}`,
        x: ((rect.left + rect.width / 2) / window.innerWidth) * 100,
        y: rect.top + rect.height / 2 + window.scrollY,
        comment: demo.comment,
        element: name,
        elementPath: path,
        timestamp: Date.now(),
        selectedText: demo.selectedText,
        boundingBox: { x: rect.left, y: rect.top + window.scrollY, width: rect.width, height: rect.height },
        nearbyText: getNearbyText(element),
        cssClasses: getElementClasses(element),
      }
      annotations.value = [...annotations.value, newAnnotation]
    }, delay))
  })

  onUnmounted(() => { timeoutIds.forEach(clearTimeout) })
})

// Reset state when deactivating
watch(isActive, (active) => {
  // Every open starts with Feedback on.
  if (active) feedbackEnabled.value = true
  if (!active) {
    drawConfirm.value = null
    feedbackStash = null
    pendingAnnotation.value = null
    actions.editingAnnotation.value = null
    actions.editingTargetElement.value = null
    actions.editingTargetElements.value = []
    // Close every AgentationPanel dropdown — the panel shell only renders
    // while one of these is true, so clearing them all guarantees no panel
    // stays mounted after deactivation.
    actions.showSettings.value = false
    popovers.showInspect.value = false
    popovers.showHistory.value = false
    popovers.showHandoff.value = false
    popovers.showMore.value = false
    popovers.showMeasureShortcuts.value = false
    pendingMultiSelectCount.value = 0
    if (isFrozen.value) setFrozen(false)
    // Exit inspect (DevMode) — otherwise the crosshair cursor + overlay
    // listeners persist after the toolbar is gone. Unconditional: deactivate()
    // resets mode to 'idle' before this watcher runs, so a mode check here
    // would always be false.
    resetInspectState()
    // Exit handoff — dismiss the composer unconditionally. hasPopup() in the
    // overlay click handler is not gated on isActive, so a composer left open
    // here makes every page click preventDefault + shake, freezing the page.
    handoff.closeComposer()
    // The toolbar is inactive, so the mode must be 'idle'. setMode('annotate')
    // here would flip isActive back to true.
    if (mode.value !== 'idle') setMode('idle')
    // Exit design mode — the palette dropdown is gated by isDesignMode, so
    // closing design mode hides it. Also clears draw + measurement which
    // share the toolbar's exclusive-mode lane.
    if (design.isDesignMode.value) design.closeDesignMode()
    draw.exit()
    if (isMeasurementMode.value) measurementMode.setToolMode('select')
  }
})

// Re-apply stored CSS changes from annotations on mount
onMounted(() => {
  originalSetTimeout(() => {
    for (const annotation of annotations.value) {
      if (!annotation.cssChanges?.length || !annotation.cssSelector) continue
      try {
        const el = querySelectorDeep(annotation.cssSelector)
        if (!el) continue
        for (const change of annotation.cssChanges) {
          const writes = valueTokenWrites(change, el)
          if (writes) {
            for (const [prop, value] of Object.entries(writes)) if (value) el.style.setProperty(prop, value, 'important')
          } else if (isTokenClassChange(change)) el.classList.add(change.value)
          else el.style.setProperty(change.property, change.value)
        }
      } catch { /* invalid selector */ }
    }
  }, 100)
})

// Mirror the current theme onto <body data-agentation-theme="..."> so that
// teleported overlays which mount as siblings of the Agentation portal —
// HandoffOverlay, FloatingAnchoredMenu, HandoffInspectOverlay, etc — inherit
// the theme attribute via the descendant combinator their CSS already uses.
// Without this, `[data-agentation-theme="light"] .foo` rules never match for
// teleported `.foo` because the attribute lives only on the Agentation
// portal div (a sibling, not an ancestor of the other teleports).
watch(
  isDarkMode,
  (dark) => {
    if (typeof document === 'undefined') return
    document.body.setAttribute('data-agentation-theme', dark ? 'dark' : 'light')
  },
  { immediate: true },
)

// Element-targeting modes (annotate/handoff/inspect) need to hit-test
// disabled elements. HDS (and many libraries) set `pointer-events: none` on
// disabled buttons, which makes elementFromPoint return the element BEHIND
// them. Toggle a data attribute on <body> while a targeting mode is active so
// the global stylesheet can re-enable pointer-events on disabled elements.
// Safe because agentation captures clicks at the document capture phase
// (use-inspect-mode.ts onClick) before they reach the disabled native button.
const isElementTargetingMode = computed(() => {
  if (mode.value === 'handoff' && props.handoffReadOnly) return false
  if (!feedbackEnabled.value || drawOn.value) return false
  return mode.value === 'annotate' || mode.value === 'handoff' || mode.value === 'inspect'
})

// Hover pass-through + hold-P peek — lets hover-only UI (tooltips) open under the shield.
// Registered before the Esc panel listener below so a frozen hover consumes Esc first.
const hoverPassthrough = useHoverPassthrough({
  // Off in Draw mode: P picks the pen there, and the page is a screenshot.
  isActive: computed(() => isActive.value && !drawOn.value),
  isTargeting: isElementTargetingMode,
  onTap: toggleFreeze,
})
watch(
  isElementTargetingMode,
  (on) => {
    if (typeof document === 'undefined') return
    if (on) {
      document.body.setAttribute('data-agentation-targeting', '')
      // Sandboxed iframes need a round trip before they can be hit-tested; start it now, not on the first click.
      warmFrames()
    } else document.body.removeAttribute('data-agentation-targeting')
  },
  { immediate: true },
)

// Unmount safety — unfreeze the page and clean up the body attribute.
onUnmounted(() => {
  unfreezeAll()
  if (typeof document !== 'undefined') {
    document.body.removeAttribute('data-agentation-theme')
    document.body.removeAttribute('data-agentation-targeting')
  }
})

// ─── Draw mode keyboard ──────────────────────────────────────────────────────
// Window capture, registered before the Esc panel listener so Draw mode owns
// every key while it is on.
useDrawKeys(draw, {
  leaveTo: leaveDrawTo,
  copy: () => { void copyCurrentDrawing() },
  toggleToolbar: collapseFromDraw,
  escapeEmpty: () => leaveDrawTo('feedback'),
  isToolbarPopoverOpen: isAnyToolbarPopoverOpen,
  closeToolbarPopover: closeToolbarPopovers,
})

// ─── Escape closes any open toolbar panel ────────────────────────────────────
// Centralized handler so a single Esc dismisses whichever AgentationPanel is
// currently open (settings, history, more, measure shortcuts, inspect) and the
// design palette. Capture phase + stopPropagation when we close something so
// other Escape handlers (cancel pending annotation, exit design mode) only run
// when no panel was open.
function closeAnyOpenPanel(): boolean {
  let closed = false
  if (actions.showSettings.value) { actions.showSettings.value = false; closed = true }
  if (popovers.showHistory.value) { popovers.showHistory.value = false; closed = true }
  if (popovers.showHandoff.value) { popovers.showHandoff.value = false; closed = true }
  if (popovers.showMore.value) { popovers.showMore.value = false; closed = true }
  if (popovers.showMeasureShortcuts.value) {
    popovers.showMeasureShortcuts.value = false
    closed = true
  }
  if (popovers.showInspect.value) { popovers.showInspect.value = false; closed = true }
  if (handoff.composerOpen.value) { handoff.closeComposer(); closed = true }
  return closed
}

const shortcutBindings = useShortcutBindings()

onMounted(() => {
  const onKeydown = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || shortcutBindings.recording.value) return
    if (closeAnyOpenPanel()) {
      e.preventDefault()
      e.stopPropagation()
    }
  }
  window.addEventListener('keydown', onKeydown, true)
  onUnmounted(() => window.removeEventListener('keydown', onKeydown, true))
})

// ─── Keyboard shortcuts ──────────────────────────────────────────────────────

const pendingMultiSelectCount = ref(0)

useKeyboardShortcuts({
  isActive,
  isDrawActive: draw.active,
  isDrawArmed: draw.armed,
  cancelDrawArm,
  feedbackEnabled,
  isDesignMode: design.isDesignMode,
  showSettings: actions.showSettings,
  pendingAnnotation,
  pendingMultiSelectCount,
  activeDesignComponent: design.activeDesignComponent,
  lastDeletedAnnotation: annotationStore.lastDeletedAnnotation,
  annotationCount: computed(() => annotations.value.length),
  designPlacementCount: computed(() => design.designPlacements.value.length),
  hasRearrangeState: computed(() => !!design.rearrangeState.value),
  deactivate: actions.deactivate,
  // Same as clicking the toolbar: opening enters annotate mode (isActive alone left mode 'idle')
  setIsActive: (val: boolean) => {
    if (val) { if (mode.value === 'idle') setMode('annotate') }
    else actions.deactivate()
  },
  // Same functions the toolbar buttons call — comprehensive exclusivity
  // (closes every other mode/popover) instead of hand-rolled subsets.
  toggleDesignMode: handleToolbarToggleDesignMode,
  enterDraw: (tool: DrawTool) => { void enterDraw(tool) },
  toggleFeedback,
  closeDesignMode: design.closeDesignMode,
  clearActiveDesignComponent: () => { design.activeDesignComponent.value = null },
  setShowSettings: (val: boolean) => { actions.showSettings.value = val },
  clearPendingMultiSelect: () => {
    clearPendingMultiSelect()
    pendingMultiSelectCount.value = 0
  },
  undoLastDelete: annotationStore.undoLastDelete,
  toggleFreeze,
  toggleMarkers: () => { showMarkers.value = !showMarkers.value },
  copyOutput: actions.copyOutput,
  clearAll: () => { if (confirmDestructive('Clear all annotations on this page? This cannot be undone.')) actions.clearAll() },
  cancelAnnotation: actions.cancelAnnotation,
  // E while Draw is armed leaves Draw for Edit, like the toolbar's Edit button.
  toggleInspect: () => (drawOn.value ? leaveDrawTo('edit') : guardedToggleInspect()),
  captureSelection,
  showInspect: popovers.showInspect,
  closeExtraPanels: closeAnyOpenPanel,
  toggleInspectMode,
  toggleHandoffMode,
  isMeasurementMode,
  toggleMeasurementMode,
  measurementGuideSubMode,
  measurementToolMode: measurementMode.toolMode,
  setMeasurementToolMode: measurementMode.setToolMode,
  toggleGuideOrientation: measurementMode.toggleGuideOrientation,
  removeSelectedGuides: measurementMode.removeSelectedGuides,
  clearMeasurements: measurementMode.clearAll,
})

// ─── Modifier tracking for shift+click multi-select ────────────────────────────

useModifierTracking({
  isActive,
  pendingMultiSelectCount,
  onModifiersReleased: async () => {
    await createMultiSelectPendingAnnotation()
    pendingMultiSelectCount.value = 0
  },
  clearPendingMultiSelect: () => {
    clearPendingMultiSelect()
    pendingMultiSelectCount.value = 0
  },
})

// CSS changes for editing popup — prefer live changes from control panel, fall back to stored
const editingCssChanges = computed(() => {
  if (props.cssChanges && props.cssChanges.length > 0) return props.cssChanges
  return actions.editingAnnotation.value?.cssChanges
})

// ─── Overlay interaction (drag-select, hover, multi-select pending) ──────────

const overlayRef = ref<InstanceType<typeof AgentationOverlay> | null>(null)
const hoverInfo = ref<HoverInfo | null>(null)
const hoverPosition = ref({ x: 0, y: 0 })

watch(() => actions.editingAnnotation.value, (val, oldVal) => {
  if (!val && oldVal) {
    inspectedElement.value = null
    editingDraft.value = null
  }
})

// Keeps a tooltip/popover's floating content forced "hovered" for as long as
// a pending annotation targets something inside it — see onClickElement
// below, which grabs the hold at the moment of click (when hover-passthrough
// still knows which trigger owns it). Otherwise moving the cursor to the
// composer to type the comment would let it disappear mid-feedback.
let pendingAnnotationHoldRelease: (() => void) | null = null

watch(pendingAnnotation, (val, oldVal) => {
  if (!val && oldVal) {
    inspectedElement.value = null
    pendingAnnotationHoldRelease?.()
    pendingAnnotationHoldRelease = null
  }
})

const {
  isDragging: overlayDragging,
  dragRectRef,
  dragHighlightRects,
  selectionOriginRect,
  pendingMultiSelectElements,
  createMultiSelectPendingAnnotation,
  clearPendingMultiSelect,
  dragRectStyle: overlayDragRectStyle,
  retargetPendingForElement,
} = useOverlayInteraction({
  isInteractive: () =>
    isActive.value &&
    // Prod toolbar exposes only inspect + handoff — no annotation creation.
    // Without this gate, default 'annotate' mode would still hand-off clicks
    // through overlay → pending popup, surfacing the annotation flow that
    // the prod pill intentionally omits from its button row.
    props.toolbarVariant !== 'prod' &&
    !design.isDesignMode.value &&
    feedbackEnabled.value &&
    !drawOn.value &&
    !isMeasurementMode.value &&
    !isInspectModeActive.value &&
    !(props.handoffReadOnly && isHandoffMode.value) &&
    !pendingAnnotation.value &&
    !actions.editingAnnotation.value &&
    !handoff.composerOpen.value,
  // Note on handoff mode: hover preview + left-click are allowed while the
  // composer is CLOSED (click opens the composer for the clicked element).
  // Once the composer is open we lock interaction so the pending element's
  // highlight stays anchored — matches annotation mode's pending lock.
  // Note on inspect mode: isInteractive returns false, so handleMouseMove +
  // handleCaptureClick in useOverlayInteraction skip entirely. The dedicated
  // hover preview and click-to-select behaviour is owned by useInspectMode.
  isBlockingInteractions: () => isActive.value && feedbackEnabled.value && settings.value.blockInteractions,
  hasPopup: () =>
    isActive.value &&
    !isMeasurementMode.value &&
    (!!pendingAnnotation.value || !!actions.editingAnnotation.value || handoff.composerOpen.value),
  onShakePopup: () => {
    if (isMeasurementMode.value) return
    if (handoff.composerOpen.value) handoffOverlayRef.value?.shake?.()
    else overlayRef.value?.shake()
  },
  getScrollY: () => scrollY.value,
  getVueMode: () => {
    if (!settings.value.vueEnabled) return 'off'
    return OUTPUT_TO_VUE_MODE[settings.value.outputDetail] as 'off' | 'filtered' | 'smart' | 'all'
  },
  onHover: (info) => { hoverInfo.value = info },
  onHoverPosition: (x, y) => { hoverPosition.value = { x, y } },
  onClickElement: (pending) => {
    // In handoff mode, left-click is the primary action: it opens the
    // handoff composer for the clicked element. Multi-select (shift+
    // click, finalized on shift release) is intentionally ignored — phase 6 was cancelled.
    // Target = the deepest clicked DOM element (matches annotation mode);
    // designer can re-anchor via breadcrumb chips in the composer.
    if (isHandoffMode.value) {
      if (props.handoffReadOnly) return
      if (!pending.isMultiSelect && pending.targetElement) {
        handoff.openComposer(pending.targetElement)
      }
      return
    }
    if (pending.isMultiSelect) {
      inspectedElement.value = null
    } else if (pending.targetElement) {
      inspectedElement.value = pending.targetElement
    }
    annotationStore.setPendingAnnotation(pending)
    // No-op unless the click landed inside a tooltip/popover's floating
    // content — see holdCurrentOpen's doc comment.
    pendingAnnotationHoldRelease?.()
    pendingAnnotationHoldRelease = hoverPassthrough.holdCurrentOpen()
  },
})

watch(
  () => pendingMultiSelectElements.value.length,
  (count) => {
    pendingMultiSelectCount.value = count
    if (count > 0) inspectedElement.value = null
  },
  { immediate: true },
)

/**
 * Re-anchor the in-flight pending annotation onto an ancestor element when
 * the designer clicks a breadcrumb chip in the popup. Single-select only —
 * the AnnotationOverlay already gates `targetEl` so multi-select pendings
 * never emit this. Edit-mode pendings don't emit either (no chips rendered).
 */
async function handlePendingRetarget(ancestor: { el: HTMLElement; name: string }) {
  const current = pendingAnnotation.value
  if (!current || current.isMultiSelect) return
  const diff = await retargetPendingForElement(ancestor.el, ancestor.name)
  // Bail when the user already canceled or moved on while metadata was
  // building — avoids resurrecting a stale popup.
  if (pendingAnnotation.value !== current) return
  annotationStore.setPendingAnnotation({ ...current, ...diff })
  inspectedElement.value = ancestor.el
}

// ─── Visible/exiting annotations & overlay-derived state ─────────────────────

const visibleAnnotations = computed(() =>
  annotations.value.filter(
    (a) =>
      !actions.exitingMarkers.value.has(a.id) &&
      a.kind !== 'placement' &&
      a.kind !== 'rearrange',
  ),
)
const exitingAnnotationsList = computed(() =>
  annotations.value.filter((a) => actions.exitingMarkers.value.has(a.id)),
)
const showHoverHighlight = computed(() =>
  !!hoverInfo.value?.rect &&
  !pendingAnnotation.value &&
  !isScrolling.value &&
  !overlayDragging.value,
)
const hoverHighlightStyle = computed((): CSSProperties => {
  if (!hoverInfo.value?.rect) return {}
  const r = hoverInfo.value.rect
  return { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` }
})
const hoverTooltipStyle = computed((): CSSProperties => {
  if (!hoverInfo.value || !hoverPosition.value) return {}
  const offsetY = hoverInfo.value.vueComponents ? 48 : 32
  return {
    left: `${Math.max(8, Math.min(hoverPosition.value.x, window.innerWidth - 100))}px`,
    top: `${Math.max(8, hoverPosition.value.y - offsetY)}px`,
  }
})
const overlayStyle = computed((): CSSProperties => {
  const zIndex = pendingAnnotation.value || actions.editingAnnotation.value ? 99999 : undefined
  return zIndex ? { zIndex } : {}
})
const hoveredAnnotation = computed(() =>
  actions.hoveredMarkerId.value
    ? annotations.value.find((a) => a.id === actions.hoveredMarkerId.value) ?? null
    : null,
)
const dragRectCssStyle = computed((): CSSProperties => {
  const r = overlayDragRectStyle()
  return { transform: `translate(${r.x}px, ${r.y}px)`, width: `${r.width}px`, height: `${r.height}px` }
})

function setDragRect(el: HTMLDivElement | null) {
  dragRectRef.value = el
}

// Style helpers + origin animation (single instance — owns the watcher)
const overlayStylesApi = useOverlayStyles({ scrollY, selectionOriginRect })

// ─── Marker hover/click ─────────────────────────────────────────────────────

function handleMarkerHoverFromOverlay(annotation: Annotation | null) {
  if (annotation && !actions.isRecentlyAdded(annotation.id)) {
    actions.handleMarkerHover(annotation)
  } else {
    actions.handleMarkerHover(null)
  }
}

function confirmDestructive(message: string): boolean {
  if (!props.confirmDelete) return true
  if (typeof window === 'undefined') return true
  return window.confirm(message)
}

function handleMarkerClick(annotation: Annotation) {
  if (settings.value.markerClickBehavior === 'delete') {
    if (!confirmDestructive('Delete this annotation? This cannot be undone.')) return
    actions.deleteAnnotation(annotation.id)
  } else {
    actions.startEditAnnotation(annotation)
    if (annotation.targetElement) {
      inspectedElement.value = annotation.targetElement
    } else if (actions.editingTargetElement.value) {
      inspectedElement.value = actions.editingTargetElement.value
    }
  }
}

// ─── Toolbar mode toggles (popover-aware) ────────────────────────────────────

/**
 * Cross-mode teardown for handoff + inspect — these live in the `mode` enum
 * but aren't owned by `useToolbarPopovers`, so `closeOtherPopovers` doesn't
 * know about them. Every toggle that enters a different exclusive mode needs
 * to call this, otherwise the previous mode's overlay (composer, inspect
 * spec card) stays mounted alongside the new one.
 */
function exitHandoffAndInspect() {
  if (isHandoffMode.value) {
    handoff.closeComposer()
    popovers.showHandoff.value = false
  }
  if (isInspectModeActive.value) resetInspectState()
  if (isHandoffMode.value || isInspectModeActive.value) setMode('annotate')
}

function handleToolbarToggleDesignMode() {
  // Design mode used to auto-cancel a pending annotation. Now consistent with
  // the rest of the mode toggles: shake the pending popup and refuse the
  // switch until the user confirms or cancels.
  if (pendingBlocksAction()) return
  popovers.closeOtherPopovers('design')
  exitHandoffAndInspect()
  design.toggleDesignMode()
}

// ─── Feedback on/off ─────────────────────────────────────────────────────────

/**
 * F / 💬. Off leaves the toolbar open with the prototype usable: no hover,
 * no click-to-annotate, no targeting modes, and the Edit panel closes (Edit
 * needs Feedback). In Draw mode it leaves Draw mode to Feedback instead. While
 * Edit is open it switches to Feedback rather than turning Feedback off.
 */
function toggleFeedback() {
  if (drawOn.value) return leaveDrawTo('feedback')
  // Edit and Feedback are exclusive: F while Edit is open switches to Feedback.
  // Feedback stays on underneath (Edit needs its targeting), so only Edit closes.
  if (popovers.showInspect.value) {
    feedbackOffBeforeEdit = false
    return guardedToggleInspect()
  }
  if (pendingBlocksAction()) return
  if (feedbackEnabled.value) {
    turnFeedbackOff()
    return
  }
  feedbackEnabled.value = true
  if (mode.value === 'idle') setMode('annotate')
}

/** Feedback off hands the page back: no targeting, no click blocking, no freeze. */
function turnFeedbackOff() {
  popovers.closeOtherPopovers()
  exitHandoffAndInspect()
  clearPendingMultiSelect()
  pendingMultiSelectCount.value = 0
  if (isFrozen.value) setFrozen(false)
  feedbackEnabled.value = false
}

// Edit switches Feedback on to select elements. When Feedback was off before
// Edit opened, closing Edit (button, E, Esc) puts it back off; otherwise the
// click-shield stays and the page is still unusable.
let feedbackOffBeforeEdit = false
watch(() => popovers.showInspect.value, (open, wasOpen) => {
  if (open && !wasOpen) return
  if (!open && wasOpen && feedbackOffBeforeEdit && isActive.value && feedbackEnabled.value && !drawOn.value) {
    if (pendingAnnotation.value) actions.cancelAnnotation()
    turnFeedbackOff()
  }
  if (!open) feedbackOffBeforeEdit = false
})

// ─── Draw mode ───────────────────────────────────────────────────────────────

/** Leave confirm / discard confirm shown in the toolbar panel (phase 6 UI). */
type DrawConfirm = { kind: 'leave'; after: () => void } | { kind: 'discard' }
const drawConfirm = ref<DrawConfirm | null>(null)

/**
 * Draw, a shape, Text, D/R/O/L/A/T: enter Draw mode with that tool, or just
 * pick the tool when already in Draw mode. Closes every other mode, popover
 * and the Edit panel first; the capture happens before the page docks.
 */
async function enterDraw(tool: DrawTool) {
  if (draw.active.value) {
    draw.tools.commit()
    draw.setTool(tool)
    return
  }
  // Already armed: the last tool pressed wins when the stage opens.
  if (draw.armed.value) {
    draw.setTool(tool)
    return
  }
  if (handoff.composerOpen.value) {
    handoffOverlayRef.value?.shake?.()
    return
  }
  stashFeedback()
  popovers.closeOtherPopovers('draw')
  exitHandoffAndInspect()
  clearPendingMultiSelect()
  pendingMultiSelectCount.value = 0
  hoverInfo.value = null
  draw.enter(tool)
}

/** Esc while Draw is armed: close an open toolbar popover first, otherwise disarm. */
function cancelDrawArm() {
  if (isAnyToolbarPopoverOpen()) return closeToolbarPopovers()
  draw.exit()
}

/** First press on the live page while armed: freeze it and open the stage. */
function onDrawArmPointerDown(e: PointerEvent) {
  if (e.button !== 0) return
  e.preventDefault()
  void draw.commit(e)
}

// Draw mode turns Feedback off. A Feedback popup that is open when Draw starts
// (new or being edited, typed text included) is put aside and reopens as it
// was once Feedback is back on. Collapsing the toolbar drops it.
interface FeedbackStash {
  pending: PendingAnnotation | null
  editing: { annotation: Annotation; target: HTMLElement | null; targets: HTMLElement[]; draft: string | null } | null
}
let feedbackStash: FeedbackStash | null = null
/** Unsaved text the editing popup reopens with. */
const editingDraft = ref<string | null>(null)

function stashFeedback() {
  const pending = pendingAnnotation.value
  const editing = actions.editingAnnotation.value
  if (!pending && !editing) return
  const typed = overlayRef.value?.drafts?.()
  feedbackStash = {
    pending: pending ? { ...pending, draftComment: typed?.pending ?? pending.draftComment } : null,
    editing: editing
      ? {
          annotation: editing,
          target: actions.editingTargetElement.value,
          targets: [...actions.editingTargetElements.value],
          draft: typed?.editing ?? null,
        }
      : null,
  }
  pendingAnnotation.value = null
  actions.editingAnnotation.value = null
  actions.editingTargetElement.value = null
  actions.editingTargetElements.value = []
}

function restoreFeedback() {
  const stash = feedbackStash
  feedbackStash = null
  if (!stash) return
  if (stash.pending) pendingAnnotation.value = stash.pending
  const editing = stash.editing
  if (editing && annotations.value.some(a => a.id === editing.annotation.id)) {
    editingDraft.value = editing.draft
    actions.editingAnnotation.value = editing.annotation
    actions.editingTargetElement.value = editing.target
    actions.editingTargetElements.value = editing.targets
  }
}

const feedbackOpen = computed(() =>
  isActive.value && feedbackEnabled.value && mode.value === 'annotate' && !drawOn.value && !draw.capturing.value,
)
watch(feedbackOpen, (open) => { if (open) restoreFeedback() })

/** Leave Draw mode, asking first when the drawing has marks. */
function requestLeaveDraw(after: () => void) {
  if (!drawOn.value) return after()
  if (draw.hasMarks.value) {
    toolbarRef.value?.closeMenus?.()
    actions.showSettings.value = false
    drawConfirm.value = { kind: 'leave', after }
    return
  }
  draw.exit()
  after()
}

function leaveDrawTo(target: 'feedback' | 'edit') {
  requestLeaveDraw(() => {
    feedbackEnabled.value = true
    if (mode.value === 'idle') setMode('annotate')
    if (target === 'edit' && !popovers.showInspect.value) guardedToggleInspect()
  })
}

/** Shift+Option+A / ✕ while in Draw mode: confirm if there are marks, then collapse. */
function collapseFromDraw() {
  requestLeaveDraw(() => actions.deactivate())
}

function handleDrawDiscard() {
  if (!draw.hasMarks.value) return
  toolbarRef.value?.closeMenus?.()
  actions.showSettings.value = false
  drawConfirm.value = { kind: 'discard' }
}

/** Colour, fill, thickness, font size from the toolbar. Applies to the selection and the next mark. */
function handleDrawStyle(patch: Partial<DrawStyle>) {
  draw.scene.applyStyle(patch)
}

/**
 * Copy the drawing on its own. Draw mode stays open; the drawing is kept or
 * cleared per settings.
 */
let drawCopying = false
async function copyCurrentDrawing(opts: { leaving?: boolean } = {}): Promise<boolean> {
  if (!draw.active.value || draw.capturing.value || drawCopying) return false
  drawCopying = true
  try {
    const out = await exportDrawing(draw)
    const ok = await copyDrawing(out)
    if (ok && !opts.leaving && settings.value.drawAfterSend !== 'keep') await draw.refresh()
    return ok
  } catch (error) {
    console.warn('[Agentation] Drawing export failed:', error)
    return false
  } finally {
    drawCopying = false
  }
}

/** PNG and the list of marks on the clipboard (text only where images aren't allowed). */
async function copyDrawing(out: DrawingExport): Promise<boolean> {
  if (props.copyToClipboard !== false) {
    try {
      await navigator.clipboard.write([
        new ClipboardItem({
          'image/png': out.blob,
          'text/plain': new Blob([out.markdown], { type: 'text/plain' }),
        }),
      ])
    } catch {
      try { await navigator.clipboard.writeText(out.markdown) } catch { /* clipboard blocked */ }
    }
  }
  emit('copy', out.markdown)
  actions.copied.value = true
  setTimeout(() => { actions.copied.value = false }, 2000)
  return true
}

/** Resolve the leave/discard confirm. */
async function resolveDrawConfirm(choice: 'keep' | 'discard' | 'copy') {
  const c = drawConfirm.value
  if (!c) return
  if (choice === 'keep') { drawConfirm.value = null; return }
  if (c.kind === 'discard') {
    drawConfirm.value = null
    draw.clearDrawing()
    return
  }
  if (choice === 'copy') {
    const ok = await copyCurrentDrawing({ leaving: true })
    if (!ok) return
  }
  drawConfirm.value = null
  draw.exit()
  c.after()
}

/** What the toolbar needs to render the Draw controls. */
const drawToolbarState = computed(() => ({
  active: draw.active.value,
  armed: draw.armed.value,
  // Armed, the screenshot is taken quietly and the press opens the stage without waiting on it.
  capturing: draw.armed.value ? false : draw.capturing.value,
  tool: draw.tool.value,
  lastShape: draw.lastShape.value,
  style: draw.style.value,
  selectedTypes: [...new Set(draw.scene.selectedLayers.value.map(l => l.type))],
  panelShown: draw.panelShown.value,
  canUndo: draw.scene.history.canUndo.value,
  canRedo: draw.scene.history.canRedo.value,
  hasMarks: draw.hasMarks.value,
}))

const toolbarRef = ref<{ hasOpenMenu?: () => boolean; closeMenus?: () => void } | null>(null)

function isAnyToolbarPopoverOpen(): boolean {
  return !!drawConfirm.value || !!toolbarRef.value?.hasOpenMenu?.() || actions.showSettings.value
}

function closeToolbarPopovers() {
  drawConfirm.value = null
  toolbarRef.value?.closeMenus?.()
  closeAnyOpenPanel()
}

/** Toolbar height + 16px stays clear below the fitted screenshot. */
function measureDrawGutter() {
  const el = typeof document !== 'undefined' ? document.querySelector('[data-agentation-toolbar]') as HTMLElement | null : null
  draw.view.bottomGutter.value = (el?.getBoundingClientRect().height ?? 44) + 16
}
watch(() => draw.active.value, (on) => { if (on) measureDrawGutter() })

/**
 * Popover toggles routed through the pending guard. Opening any of these
 * dropdowns while an annotation popup or handoff composer is in flight
 * would visually compete for the same anchor area and lose the user's
 * unsaved work — shake the popup instead.
 */
function guardedToggleSettings() { attempt(popovers.toggleSettings) }
function guardedToggleHistory()  { attempt(popovers.toggleHistory) }
function guardedToggleHandoff()  { attempt(popovers.toggleHandoff) }
// Exiting Edit mode (panel already open) is an exit, not a mode switch: close
// the panel and dismiss the comment popup that came with the selection, the
// same way Shift+Option+A does — no shake. Entering stays guarded, and is exclusive with
// dev-inspect/handoff too (closeOtherPopovers only knows popovers + design/
// draw/measurement, so exitHandoffAndInspect covers the other two).
function guardedToggleInspect() {
  if (popovers.showInspect.value) {
    if (pendingAnnotation.value) actions.cancelAnnotation()
    if (actions.editingAnnotation.value) actions.cancelEditAnnotation()
    popovers.showInspect.value = false
    return
  }
  // Edit selects elements through the same hover/click targeting as Feedback,
  // so opening it switches Feedback on instead of leaving the page unselectable.
  attempt(() => {
    exitHandoffAndInspect()
    feedbackOffBeforeEdit = !feedbackEnabled.value
    feedbackEnabled.value = true
    if (mode.value === 'idle') setMode('annotate')
    popovers.toggleInspect()
  })
}
function guardedToggleMeasureShortcuts() { attempt(popovers.toggleMeasureShortcuts) }

// ─── Cross-overlay drag coordination ─────────────────────────────────────────

const coordinator = useDesignRearrangeCoordinator({
  designPlacements: design.designPlacements,
  rearrangeState: design.rearrangeState,
  designDeselectSignal: design.designDeselectSignal,
  rearrangeDeselectSignal: design.rearrangeDeselectSignal,
})

// ─── Design palette actions ──────────────────────────────────────────────────

const palette = useDesignPaletteActions({
  pathname,
  designPlacements: design.designPlacements,
  rearrangeState: design.rearrangeState,
  blankCanvas: design.blankCanvas,
  wireframePurpose: design.wireframePurpose,
  activeDesignComponent: design.activeDesignComponent,
  designClearSignal: design.designClearSignal,
  rearrangeClearSignal: design.rearrangeClearSignal,
  designDeselectSignal: design.designDeselectSignal,
  resetStashes: design.resetStashes,
  clearDesignSelection: () => { coordinator.designSelectedIds.value = new Set() },
})

// ─── Provide state to children (extension API) ───────────────────────────────

provide(AGENTATION_KEY, {
  mode,
  isActive,
  annotations,
  settings,
  isDarkMode,
  isFrozen,
  effectiveVueMode,
  colorOptions: COLOR_OPTIONS,
  inspectors: props.inspectors,
})

// ─── Dev context menu ────────────────────────────────────────────────────────

// Figma export composable — copies the right-clicked subtree as a validated
// FigmaExportPacket to the clipboard. Pasted into the Holistics Design Figma
// plugin to recreate the DOM as native frames + HDS instances.
const figmaExportCtx = useAgentationContext()
const figmaExport = useFigmaExport({
  getPreferences: () => ({
    includeTextContent: handoffDraft.preferences.includeTextContent,
    // Screenshots are gated separately; not yet surfaced in the UI prefs panel,
    // so leave off by default. Owners can flip via composable wiring later.
    includeScreenshots: false,
  }),
  getSemanticContext: () => figmaExportCtx.snapshot(),
  onToast: (message: string) => showToast(message, 3000),
})

// Feedback mode disables the dev-only context menu (Open in editor, copy
// source, etc.) — those have no meaning on a deployed preview.
const contextMenu = useContextMenu({
  isActive: () => isActive.value && !props.feedbackMode,
  onAction: (action: ContextMenuAction, target: ContextMenuTarget) => {
    switch (action) {
      case 'copy-source': {
        if (target.sourceResult.found && target.sourceResult.source) {
          const path = formatSourceLocation(target.sourceResult.source, 'path')
          navigator.clipboard.writeText(path).catch(() => {})
        }
        break
      }
      case 'copy-context': {
        const context = {
          element: target.elementName,
          path: target.elementPath,
          source: target.sourceResult.found ? target.sourceResult.source : undefined,
          nearbyText: target.nearbyText,
          cssClasses: target.cssClasses,
          timestamp: Date.now(),
        }
        navigator.clipboard.writeText(JSON.stringify(context, null, 2)).catch(() => {})
        break
      }
      case 'open-editor': {
        // Use server-side endpoint to avoid browser confirm modal
        // and handle WSL2 path resolution correctly
        if (target.sourceResult.found && target.sourceResult.source) {
          const filePath = formatSourceLocation(target.sourceResult.source, 'path')
          fetch(`/api/open-in-editor?file=${encodeURIComponent(filePath)}`)
            .then(async (res) => {
              if (!res.ok) {
                const err = await res.json().catch(() => ({ message: 'Unknown error' }))
                console.error('[Agentation] Failed to open editor:', err.message)
              }
            })
            .catch((err) => {
              console.error('[Agentation] Failed to open editor:', err)
            })
        }
        break
      }
    }
  },
  hasEditorOpen: () => {
    // Only enable editor open in dev mode with source info
    const isDev = typeof window !== 'undefined' &&
      (window as any).__VUE_DEVTOOLS_GLOBAL_HOOK__ !== undefined
    return isDev
  },
})

// ─── Portal event isolation ──────────────────────────────────────────────────

const { portalRef } = usePortalEventIsolation()

// ─── Imperative API for host wrappers (e.g. FeedbackOverlay adapter sync) ────
// Hosts that drive annotations from a remote adapter need to push the polled
// list into the local store and subscribe to local edits via the existing
// emits. `replaceAnnotations` does an in-place swap that the marker layer
// reacts to. `updateAnnotation` rewrites a single row by id (used to swap a
// local-id annotation with the server-persisted one after createAnnotation).
defineExpose({
  replaceAnnotations: annotationStore.replaceAnnotations,
  updateAnnotation: annotationStore.updateAnnotation,
  deleteAnnotation: annotationStore.deleteAnnotation,
  addAnnotation: annotationStore.addAnnotation,
  getAnnotations: () => annotations.value,
})
</script>

<template>
  <Teleport to="body">
    <div
      ref="portalRef"
      style="display: contents"
      data-agentation-root
      :data-agentation-theme="isDarkMode ? 'dark' : 'light'"
      :data-agentation-accent="settings?.annotationColorId"
    >
      <!-- Prod toolbar — slim variant exposing only inspect + handoff for
           read-only contexts (deployed previews). Mutually exclusive with
           the dev pill via toolbarVariant. -->
      <AgentationProdToolbar
        v-if="props.toolbarVariant === 'prod' && !isToolbarHidden"
        :is-active="isActive"
        :is-inspect-mode="isInspectModeActive"
        :is-handoff-mode="isHandoffMode"
        :handoff-count="handoffSource.notes.value.length"
        :has-handoff-doc="handoffSource.hasDoc.value"
        :is-dark-mode="isDarkMode"
        :is-dragging="drag.isDragging.value"
        :toolbar-position="drag.toolbarPosition.value"
        @toggle-active="() => { if (!drag.consumeJustFinishedDrag()) toggleActive() }"
        @toggle-inspect-mode="toggleInspectMode"
        @toggle-handoff-mode="toggleHandoffMode"
        @open-handoff-docs="openHandoffDocs"
        @drag-start="(e: MouseEvent) => drag.handleToolbarMouseDown(e)"
        @close="actions.deactivate"
      />

      <!-- Dev toolbar pill — full feature set -->
      <AgentationToolbar
        v-else
        ref="toolbarRef"
        :is-active="isActive"
        :annotations="annotations"
        :feedback-mode="props.feedbackMode"
        :is-frozen="isFrozen"
        :show-markers="showMarkers"
        :is-design-mode="design.isDesignMode.value"
        :feedback-enabled="feedbackEnabled"
        :draw="drawToolbarState"
        :draw-confirm="drawConfirm ? { kind: drawConfirm.kind, layers: draw.markCount.value } : null"
        @draw-confirm="(choice: 'keep' | 'discard' | 'copy') => resolveDrawConfirm(choice)"
        :show-settings="actions.showSettings.value"
        :is-dark-mode="isDarkMode"
        :toolbar-position="drag.toolbarPosition.value"
        :is-dragging="drag.isDragging.value"
        :settings="settings"
        :copied="actions.copied.value"
        :show-entrance-animation="showEntranceAnimation"
        :is-toolbar-hidden="isToolbarHidden"
        :is-toolbar-hiding="isToolbarHiding"
        :connection-status="serverSync.connectionStatus.value"
        :endpoint="props.endpoint"
        @toggle-active="toggleActive"
        @toggle-freeze="toggleFreeze"
        @toggle-markers="showMarkers = !showMarkers"
        @toggle-design-mode="handleToolbarToggleDesignMode"
        @toggle-feedback="toggleFeedback"
        @draw-enter="(tool: DrawTool) => enterDraw(tool)"
        @draw-style="handleDrawStyle"
        @draw-layers="draw.togglePanel()"
        @draw-undo="draw.scene.undo()"
        @draw-redo="draw.scene.redo()"
        @draw-discard="handleDrawDiscard"
        @leave-draw="leaveDrawTo"
        @toggle-settings="guardedToggleSettings"
        :show-inspect="popovers.showInspect.value"
        :inspected-element="inspectedElement"
        @toggle-inspect="guardedToggleInspect"
        @copy="draw.active.value ? copyCurrentDrawing() : actions.copyOutput()"
        @clear="() => { if (confirmDestructive('Clear all annotations on this page? This cannot be undone.')) actions.clearAll() }"
        @close="draw.active.value ? collapseFromDraw() : actions.deactivate()"
        @drag-start="(e: MouseEvent | TouchEvent) => drag.handleToolbarMouseDown(e as MouseEvent)"
        @settings-change="updateSettings"
        @toggle-theme="isDarkMode = !isDarkMode"
        :settings-page="actions.settingsPage.value"
        @hide-toolbar="actions.hideToolbarTemporarily"
        @settings-page-change="(page: 'main' | 'automations') => { actions.settingsPage.value = page }"
        :design-placement-count="design.designPlacements.value.length"
        :rearrange-section-count="design.rearrangeState.value?.sections?.length ?? 0"
        :blank-canvas="design.blankCanvas.value"
        :version="VERSION"
        :needs-copy-attention="needsCopyAttention"
        :is-measurement-mode="isMeasurementMode"
        :measurement-guide-sub-mode="measurementGuideSubMode"
        :is-inspect-mode="isInspectModeActive"
        :is-handoff-mode="isHandoffMode"
        :handoff-count="handoffSource.notes.value.length"
        :show-handoff="popovers.showHandoff.value"
        @toggle-measurement-mode="toggleMeasurementMode"
        @toggle-inspect-mode="toggleInspectMode"
        @toggle-handoff-mode="toggleHandoffMode"
        @toggle-handoff="guardedToggleHandoff"
        :show-history="popovers.showHistory.value"
        :show-measure-shortcuts="popovers.showMeasureShortcuts.value"
        :show-palette="design.isDesignMode.value && isActive"
        @toggle-history="guardedToggleHistory"
        @toggle-measure-shortcuts="guardedToggleMeasureShortcuts"
        :annotation-history="annotationHistory.history.value"
        :annotation-count="annotations.length"
        @history-copy="annotationHistory.copyFromHistory"
        @history-restore="handleHistoryRestore"
        @history-delete="annotationHistory.deleteHistoryItem"
        @history-clear="annotationHistory.clearHistory"
      >
        <!-- Layout Mode Palette — content for the toolbar's shared dropdown
             shell. Routed via the toolbar's named #palette slot so it lives
             inside the same AgentationPanel as settings/history/more/measure. -->
        <template #palette>
          <DesignPalette
            :active-type="design.activeDesignComponent.value"
            :is-dark-mode="isDarkMode"
            :section-count="design.rearrangeState.value?.sections.length ?? 0"
            :placement-count="design.designPlacements.value.length"
            :blank-canvas="design.blankCanvas.value"
            :wireframe-purpose="design.wireframePurpose.value"
            :on-detect-sections="palette.detectSections"
            @select="(type) => {
              design.activeDesignComponent.value =
                design.activeDesignComponent.value === type ? null : type
            }"
            @clear-placements="palette.clearDesignPlacements"
            @update:blank-canvas="(on) => design.toggleBlankCanvas(on)"
            @update:wireframe-purpose="(p) => { design.wireframePurpose.value = p }"
            @drag-start="palette.paletteDragStart"
          />
        </template>

        <!-- Handoff notes panel — content for the toolbar's shared dropdown
             shell. Forwarded via the toolbar's named #handoff slot so it
             lives inside the same AgentationPanel as settings/history/more. -->
        <template #handoff>
          <HandoffPanel
            :notes="handoffSource.notes.value"
            :stale-ids="handoffStaleness.staleIds.value"
            @jump="handleHandoffJump"
            @copy-spec="handleHandoffCopySpec"
            @export-bands="handleHandoffExportBands"
            @export-screenshot="handleHandoffExportScreenshotForNote"
            @delete="handoff.deleteNote"
            @clear-all="handleHandoffClearAll"
            @copy-packet="handleHandoffCopyPacket"
          />
        </template>

        <!-- Inspect panel slot — forwarded from Agentation's own #inspect-panel slot -->
        <template #inspect-panel>
          <slot
            name="inspect-panel"
            :is-open="popovers.showInspect.value"
            :element="inspectedElement"
            :close="() => { popovers.showInspect.value = false }"
            :is-multi-select="pendingMultiSelectElements.length > 0 || !!pendingAnnotation?.isMultiSelect"
            :toolbar-near-bottom="isToolbarNearBottom"
          />
        </template>
      </AgentationToolbar>

      <!-- Markers (normal + fixed layers).
           Prod toolbar omits annotation creation, so annotation markers have
           no surface to interact with there — hide them entirely. -->
      <AgentationMarkers
        v-if="props.toolbarVariant !== 'prod'"
        :markers-visible="markers.markersVisible.value"
        :visible-annotations="visibleAnnotations"
        :exiting-annotations="exitingAnnotationsList"
        :markers-exiting="markers.markersExiting.value"
        :is-clearing="actions.isClearing.value"
        :animated-markers="actions.animatedMarkers.value"
        :hovered-marker-id="actions.hoveredMarkerId.value"
        :deleting-marker-id="actions.deletingMarkerId.value"
        :is-editing-any="!!actions.editingAnnotation.value"
        :renumber-from="actions.renumberFrom.value"
        :marker-click-behavior="settings.markerClickBehavior"
        :marker-tooltip-style="overlayStylesApi.markerTooltipStyle"
        @hover-enter="handleMarkerHoverFromOverlay"
        @hover-leave="handleMarkerHoverFromOverlay(null)"
        @marker-click="handleMarkerClick"
      />

      <!-- Hover/pending/editing overlay + drag-selection rect -->
      <AgentationOverlay
        ref="overlayRef"
        :edit-mode-open="popovers.showInspect.value"
        :is-active="isActive"
        :is-scrolling="isScrolling"
        :is-dark-mode="isDarkMode"
        :overlay-style="overlayStyle"
        :show-hover-highlight="showHoverHighlight"
        :hover-info="hoverInfo"
        :hover-highlight-style="hoverHighlightStyle"
        :hover-tooltip-style="hoverTooltipStyle"
        :pending-multi-select-elements="pendingMultiSelectElements"
        :hovered-annotation="hoveredAnnotation"
        :hovered-target-element="actions.hoveredTargetElement.value"
        :hovered-target-elements="actions.hoveredTargetElements.value"
        :pending-annotation="pendingAnnotation"
        :pending-exiting="actions.pendingExiting.value"
        :css-changes="props.cssChanges"
        :editing-annotation="actions.editingAnnotation.value"
        :editing-target-element="actions.editingTargetElement.value"
        :editing-target-elements="actions.editingTargetElements.value"
        :edit-exiting="actions.editExiting.value"
        :editing-css-changes="editingCssChanges"
        :editing-draft="editingDraft"
        :overlay-dragging="overlayDragging"
        :set-drag-rect="setDragRect"
        :drag-rect-style="dragRectCssStyle"
        :drag-highlight-rects="dragHighlightRects"
        :styles="overlayStylesApi"
        :scroll-y="scrollY"
        @pending-submit="actions.addAnnotation"
        @pending-cancel="actions.cancelAnnotation"
        @pending-retarget="handlePendingRetarget"
        @edit-submit="actions.updateAnnotation"
        @edit-cancel="actions.cancelEditAnnotation"
        @edit-delete="() => {
          const target = actions.editingAnnotation.value
          if (!target) return
          if (!confirmDestructive('Delete this annotation? This cannot be undone.')) return
          actions.deleteAnnotation(target.id)
        }"
      />

      <!-- Blank canvas + wireframe + DesignMode + RearrangeOverlay -->
      <AgentationDesignLayer
        :is-design-mode="design.isDesignMode.value"
        :design-overlay-exiting="design.designOverlayExiting.value"
        :is-dark-mode="isDarkMode"
        :canvas-ready="canvasReady"
        :canvas-opacity="canvasOpacity"
        :design-interacting="designInteracting"
        :blank-canvas="design.blankCanvas.value"
        :design-placements="design.designPlacements.value"
        :active-design-component="design.activeDesignComponent.value"
        :design-deselect-signal="design.designDeselectSignal.value"
        :design-clear-signal="design.designClearSignal.value"
        :rearrange-state="design.rearrangeState.value"
        :rearrange-deselect-signal="design.rearrangeDeselectSignal.value"
        :rearrange-clear-signal="design.rearrangeClearSignal.value"
        @update:canvas-opacity="(v) => { canvasOpacity = v }"
        @wireframe-start-over="palette.wireframeStartOver"
        @update:placements="(p) => { design.designPlacements.value = p }"
        @update:active-component="(t) => { design.activeDesignComponent.value = t }"
        @design-interaction-change="(active) => { designInteracting = active }"
        @design-selection-change="coordinator.handleDesignSelectionChange"
        @design-drag-move="coordinator.handleDesignDragMove"
        @design-drag-end="coordinator.handleDesignDragEnd"
        @annotate-placement="design.annotatePlacement"
        @clear-placement-annotation="design.clearPlacementAnnotation"
        @update:rearrange-state="(s) => { design.rearrangeState.value = s }"
        @rearrange-selection-change="coordinator.handleRearrangeSelectionChange"
        @rearrange-drag-move="coordinator.handleRearrangeDragMove"
        @rearrange-drag-end="coordinator.handleRearrangeDragEnd"
      />

      <!-- Measurement mode — full-viewport overlay with pointer handling -->
      <MeasurementOverlay
        v-if="isMeasurementMode"
        ref="measurementOverlayRef"
        :enabled="isMeasurementMode"
        :tool-mode="measurementMode.toolMode.value"
        :guides-enabled="measurementMode.guidesEnabled.value"
        :alt-pressed="measurementMode.altPressed.value"
        :is-dragging="measurementMode.isDragging.value"
        :displayed-measurements="measurementMode.measurements.value"
        :measurement-edge-visibility="measurementMode.measurementEdgeVisibility.value"
        :active-rect="measurementMode.activeRect.value"
        :active-width="measurementMode.activeWidth.value"
        :active-height="measurementMode.activeHeight.value"
        :hover-rect-to-show="measurementMode.hoverRectToShow.value"
        :hover-edge-visibility="measurementMode.hoverEdgeVisibility.value"
        :guide-preview="measurementMode.guidePreview.value"
        :displayed-selected-measurements="measurementMode.displayedSelectedMeasurements.value"
        :selected-edge-visibility="measurementMode.selectedEdgeVisibility.value"
        :held-distances="measurementMode.heldDistances.value"
        :option-pair-overlay="measurementMode.optionPairOverlay.value"
        :guide-distance-overlay="measurementMode.guideDistanceOverlay.value"
        :option-container-lines="measurementMode.optionContainerLines.value"
        :guides="measurementMode.guides.value"
        :hover-guide="measurementMode.hoverGuide.value"
        :dragging-guide-id="measurementMode.draggingGuideId.value"
        :selected-guide-ids="measurementMode.selectedGuideIds.value"
        @pointerdown="measurementMode.handlePointerDown"
        @pointermove="measurementMode.handlePointerMove"
        @pointerup="measurementMode.handlePointerUp"
        @pointerleave="measurementMode.handlePointerLeave"
        @remove-held-distance="measurementMode.removeHeldDistance"
        @guide-pointerdown="measurementMode.handleGuidePointerDown"
        @guide-pointerup="measurementMode.handleGuidePointerUp"
      />

      <!-- Draw mode: frozen screenshot stage + layers panel -->
      <DrawStage v-if="draw.active.value" />
      <DrawLayersPanel />

      <!-- Dev context menu for source actions — hidden in feedback mode -->
      <AgentationContextMenu
        v-if="!props.feedbackMode"
        :visible="contextMenu.state.value.visible"
        :x="contextMenu.state.value.x"
        :y="contextMenu.state.value.y"
        :target="contextMenu.state.value.target"
        :can-open-editor="contextMenu.canOpenEditor.value"
        @action="contextMenu.triggerAction"
      />

      <!-- Inspect mode overlay (Figma DevMode) — shown when mode === 'inspect' -->
      <HandoffInspectOverlay
        v-if="isInspectModeActive"
        :state="inspectState"
        :hovered-el="inspectHoveredEl"
        :is-dark-mode="isDarkMode"
        @re-target="(ancestor) => lockInspectEl(ancestor.el, ancestor.name)"
        @export-bands="handleInspectExportBands"
        @export-screenshot="handleInspectExportScreenshot"
        @copy-to-figma="(el) => figmaExport.exportFromTarget(el)"
      />

      <!-- Handoff overlay — markers, connectors, composer.
           Dev authoring uses the local draft. Prod read-only loads a public
           sidecar packet mirrored from docs/handoff by the design-handoff
           skill. No D1/auth/sync endpoint: handoff is a one-way repo artifact,
           unlike feedback comments. -->
      <HandoffOverlay
        v-if="isHandoffMode"
        ref="handoffOverlayRef"
        :handoff="handoff"
        :tracking="handoffTracking"
        :read-only="props.handoffReadOnly"
        :is-dark-mode="isDarkMode"
      />

      <!-- Extension point: control panel slot -->
      <slot
        name="control-panel"
        :mode="mode"
        :annotations="annotations"
        :settings="settings"
      />

      <!-- Toast (phase 8) — auto-dismiss feedback for clipboard/screenshot -->
      <Transition name="ag-toast">
        <div v-if="toastMessage" class="ag-toast" data-agentation-root>
          {{ toastMessage }}
        </div>
      </Transition>
    </div>

    <!-- Click-shield — full-viewport transparent layer that catches all pointer
         events on the underlying page while a targeting mode is active. Without
         it, clicks on page elements (tree nodes, buttons, etc.) hit those
         elements' own listeners before agentation can intercept; and clicks on
         disabled <button>/disabled elements don't fire `click` at all so the
         document capture listener never sees them. The shield is OUTSIDE
         [data-agentation-root] so existing chrome-bail logic in the click
         handlers treats it as a normal click target; elementsFromPoint() in
         resolveOverlayTarget skips it via [data-agentation-shield].
         Sits below the agentation chrome (toolbar/markers, z 99997+) so those
         remain interactive. -->
    <div
      v-if="isElementTargetingMode"
      :class="['ag-targeting-shield', { 'is-peeking': hoverPassthrough.isPeeking.value }]"
      data-agentation-shield
    />

    <!-- Draw is armed: same shield, but the first press freezes the page and
         opens the Draw stage instead of picking an element. -->
    <div
      v-if="draw.armed.value"
      class="ag-targeting-shield ag-draw-arm-shield"
      data-agentation-shield
      data-agentation-draw-arm
      @pointerdown="onDrawArmPointerDown"
    />
  </Teleport>
</template>

<style>
/* Click-shield — see template comment for rationale. Sits between page
   content (z auto) and agentation chrome (z 99997+). pointer-events: auto
   so it catches all clicks on the page underneath. Transparent visually;
   the cursor hints that this is a targeting/picking mode. */
.ag-targeting-shield {
  position: fixed;
  inset: 0;
  z-index: 99996;
  background: transparent;
  pointer-events: auto;
  cursor: crosshair;
}

/* Hold P to peek — the page receives real events until P is released. */
.ag-targeting-shield.is-peeking {
  pointer-events: none;
}

.ag-toast {
  position: fixed;
  bottom: 72px;
  left: 50%;
  transform: translateX(-50%);
  padding: 6px 14px;
  border-radius: 8px;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
  font-size: 12px;
  font-weight: 500;
  white-space: nowrap;
  pointer-events: none;
  z-index: 100010;
  background: rgba(0, 0, 0, 0.82);
  color: rgba(255, 255, 255, 0.92);
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.25);
}

[data-agentation-theme="light"] .ag-toast {
  background: rgba(255, 255, 255, 0.95);
  color: rgba(0, 0, 0, 0.85);
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.12), 0 0 0 1px rgba(0, 0, 0, 0.06);
}

.ag-toast-enter-active { transition: opacity 0.15s ease, transform 0.15s ease; }
.ag-toast-leave-active { transition: opacity 0.12s ease, transform 0.12s ease; }
.ag-toast-enter-from { opacity: 0; transform: translateX(-50%) translateY(6px); }
.ag-toast-leave-to { opacity: 0; transform: translateX(-50%) translateY(-4px); }
</style>
