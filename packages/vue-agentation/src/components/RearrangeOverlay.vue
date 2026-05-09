<script setup lang="ts">
/**
 * RearrangeOverlay — Click-to-capture page sections, free drag, resize, snap.
 * Renders detected page sections as draggable/reorderable blocks with connector
 * lines from original to current position. Supports multi-select, annotation
 * notes via double-click, and keyboard shortcuts (delete, arrow nudge, escape).
 *
 * Ported line-by-line from React design-mode/rearrange.tsx (1060 lines).
 */
import { ref, computed, watch, onMounted, onUnmounted, type CSSProperties } from 'vue'
import type { DetectedSection, RearrangeState } from '../utils/design-mode-types'
import { captureElement } from '../utils/design-mode-section-detection'
import AnnotationPopup from './AnnotationPopup.vue'
import { originalSetTimeout } from '../utils/freeze-animations'

/* ─── Constants ─────────────────────────────────────────────────────────────── */

const SECTION_COLOR = { bg: 'rgba(59, 130, 246, 0.08)', border: 'rgba(59, 130, 246, 0.5)', pill: '#3b82f6' }
type HandleDir = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w'
const HANDLES: HandleDir[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']
const MIN_SIZE = 24
const MIN_CAPTURE_SIZE = 16
const SNAP_THRESHOLD = 5

type Guide = { axis: 'x' | 'y'; pos: number }
type SnapRect = { x: number; y: number; width: number; height: number }

/* ─── Props / Emits ─────────────────────────────────────────────────────────── */

const props = withDefaults(defineProps<{
  rearrangeState: RearrangeState
  isDarkMode: boolean
  exiting?: boolean
  blankCanvas?: boolean
  extraSnapRects?: SnapRect[]
  deselectSignal?: number
  clearSignal?: number
}>(), {
  exiting: false,
  blankCanvas: false,
})

const emit = defineEmits<{
  change: [state: RearrangeState]
  'selection-change': [ids: Set<string>, isShift: boolean]
  'drag-move': [dx: number, dy: number]
  'drag-end': [dx: number, dy: number, committed: boolean]
}>()

/* ─── Helpers ─────────────────────────────────────────────────────────────── */

const SKIP_TAGS = new Set(['script', 'style', 'noscript', 'link', 'meta', 'br', 'hr'])

function pickTarget(el: HTMLElement): HTMLElement | null {
  let current: HTMLElement | null = el
  while (current && current !== document.body && current !== document.documentElement) {
    if (current.closest('[data-feedback-toolbar]')) return null
    if (SKIP_TAGS.has(current.tagName.toLowerCase())) { current = current.parentElement; continue }
    const rect = current.getBoundingClientRect()
    if (rect.width >= MIN_CAPTURE_SIZE && rect.height >= MIN_CAPTURE_SIZE) return current
    current = current.parentElement
  }
  return null
}

function computeSectionSnap(
  rect: SnapRect, sections: DetectedSection[], excludeIds: Set<string>, extraRects?: SnapRect[],
): { dx: number; dy: number; guides: Guide[] } {
  let bestDx = Infinity, bestDy = Infinity
  const mL = rect.x, mR = rect.x + rect.width, mCx = rect.x + rect.width / 2
  const mT = rect.y, mB = rect.y + rect.height, mCy = rect.y + rect.height / 2

  const allTargets: SnapRect[] = []
  for (const s of sections) { if (!excludeIds.has(s.id)) allTargets.push(s.currentRect) }
  if (extraRects) allTargets.push(...extraRects)

  for (const o of allTargets) {
    const oL = o.x, oR = o.x + o.width, oCx = o.x + o.width / 2
    const oT = o.y, oB = o.y + o.height, oCy = o.y + o.height / 2
    for (const from of [mL, mR, mCx]) {
      for (const to of [oL, oR, oCx]) {
        const d = to - from
        if (Math.abs(d) < SNAP_THRESHOLD && Math.abs(d) < Math.abs(bestDx)) bestDx = d
      }
    }
    for (const from of [mT, mB, mCy]) {
      for (const to of [oT, oB, oCy]) {
        const d = to - from
        if (Math.abs(d) < SNAP_THRESHOLD && Math.abs(d) < Math.abs(bestDy)) bestDy = d
      }
    }
  }

  const dx = Math.abs(bestDx) < SNAP_THRESHOLD ? bestDx : 0
  const dy = Math.abs(bestDy) < SNAP_THRESHOLD ? bestDy : 0
  const resultGuides: Guide[] = []
  const seen = new Set<string>()
  const sL = mL + dx, sR = mR + dx, sCx = mCx + dx
  const sT = mT + dy, sB = mB + dy, sCy = mCy + dy
  for (const o of allTargets) {
    const oL = o.x, oR = o.x + o.width, oCx = o.x + o.width / 2
    const oT = o.y, oB = o.y + o.height, oCy = o.y + o.height / 2
    for (const xPos of [oL, oCx, oR]) {
      for (const sx of [sL, sCx, sR]) {
        if (Math.abs(sx - xPos) < 0.5) { const key = `x:${Math.round(xPos)}`; if (!seen.has(key)) { seen.add(key); resultGuides.push({ axis: 'x', pos: xPos }) } }
      }
    }
    for (const yPos of [oT, oCy, oB]) {
      for (const sy of [sT, sCy, sB]) {
        if (Math.abs(sy - yPos) < 0.5) { const key = `y:${Math.round(yPos)}`; if (!seen.has(key)) { seen.add(key); resultGuides.push({ axis: 'y', pos: yPos }) } }
      }
    }
  }
  return { dx, dy, guides: resultGuides }
}

function hasChanged(s: DetectedSection): boolean {
  const o = s.originalRect, c = s.currentRect
  return Math.abs(o.x - c.x) > 1 || Math.abs(o.y - c.y) > 1 || Math.abs(o.width - c.width) > 1 || Math.abs(o.height - c.height) > 1
}

function isMoved(s: DetectedSection): boolean {
  const o = s.originalRect, c = s.currentRect
  return Math.abs(o.x - c.x) > 1 || Math.abs(o.y - c.y) > 1
}

function isResized(s: DetectedSection): boolean {
  const o = s.originalRect, c = s.currentRect
  return Math.abs(o.width - c.width) > 1 || Math.abs(o.height - c.height) > 1
}

/* ─── State ─────────────────────────────────────────────────────────────────── */

const selectedIds = ref<Set<string>>(new Set())
const exitingAll = ref(false)
const exitingIds = ref<Set<string>>(new Set())
const editingId = ref<string | null>(null)
const editExitingState = ref(false)
const hoverHighlight = ref<{ x: number; y: number; w: number; h: number } | null>(null)
const sizeIndicator = ref<{ x: number; y: number; text: string } | null>(null)
const snapGuides = ref<Guide[]>([])
const scrollY = ref(0)

/* Delay showing outlines when sections are pre-moved (React lines 227-238) */
const outlinesReady = ref(
  !props.rearrangeState.sections.some(s => isMoved(s) || isResized(s))
)

let editHadNote = false
let interactionType: string | null = null
const seenGhostIds = new Set<string>()
const firstActionMap = new Map<string, 'move' | 'resize'>()
const lastNoteTextMap = new Map<string, string>()
const capturedSelectors = new Set<string>()

/* ─── Computed ──────────────────────────────────────────────────────────────── */

const sections = computed(() => props.rearrangeState.sections)

const visibleSections = computed(() => sections.value.filter(s => {
  try {
    if (exitingIds.value.has(s.id)) return true
    if (selectedIds.value.has(s.id)) return true
    const el = document.querySelector(s.selector)
    if (!el) return false
    const rect = el.getBoundingClientRect()
    const expected = s.originalRect
    return Math.abs(rect.width - expected.width) + Math.abs(rect.height - expected.height) < 200
  } catch { return false }
}))

const changedSections = computed(() => visibleSections.value.filter(s => hasChanged(s)))
const unchangedSections = computed(() => visibleSections.value.filter(s => !hasChanged(s)))

const editingSection = computed(() => {
  if (!editingId.value) return null
  return sections.value.find(s => s.id === editingId.value) ?? null
})

const editPopupStyle = computed((): CSSProperties => {
  const es = editingSection.value
  if (!es) return {}
  const rect = es.currentRect
  const screenY = es.isFixed ? rect.y : rect.y - scrollY.value
  const centerX = rect.x + rect.width / 2
  const aboveY = screenY - 8
  const belowY = screenY + rect.height + 8
  const popupLeft = Math.max(160, Math.min(window.innerWidth - 160, centerX))
  if (aboveY > 200) return { left: `${popupLeft}px`, bottom: `${window.innerHeight - aboveY}px` }
  if (belowY < window.innerHeight - 100) return { left: `${popupLeft}px`, top: `${belowY}px` }
  return { left: `${popupLeft}px`, top: `${Math.max(80, window.innerHeight / 2 - 80)}px` }
})

/* ─── Signals ────────────────────────────────────────────────────────────────── */

let lastClearSignal = props.clearSignal
watch(() => props.clearSignal, (val) => {
  if (val !== undefined && val !== lastClearSignal) {
    lastClearSignal = val
    if (sections.value.length > 0) exitingAll.value = true
  }
})

let lastDeselectSignal = props.deselectSignal
watch(() => props.deselectSignal, (val) => {
  if (val !== lastDeselectSignal) { lastDeselectSignal = val; selectedIds.value = new Set() }
})

watch(() => props.blankCanvas, (bc) => { if (bc) selectedIds.value = new Set() })

/* Sync captured selectors */
watch(sections, (secs) => {
  capturedSelectors.clear()
  for (const s of secs) capturedSelectors.add(s.selector)
}, { immediate: true })

/* Track first action for badge ordering */
watch(sections, (secs) => {
  for (const s of secs) {
    if (!firstActionMap.has(s.id)) {
      if (isMoved(s)) firstActionMap.set(s.id, 'move')
      else if (isResized(s)) firstActionMap.set(s.id, 'resize')
    }
  }
  for (const id of firstActionMap.keys()) {
    if (!secs.some(s => s.id === id)) firstActionMap.delete(id)
  }
}, { immediate: true })

/* ─── Scroll tracking ────────────────────────────────────────────────────────── */

function handleScroll() { scrollY.value = window.scrollY }
onMounted(() => {
  handleScroll()
  window.addEventListener('scroll', handleScroll, { passive: true })
  window.addEventListener('resize', handleScroll, { passive: true })
  /* Prevent text selection */
  document.body.style.userSelect = 'none'
  /* Delay showing outlines when sections are pre-moved (React lines 227-238) */
  if (!outlinesReady.value) {
    originalSetTimeout(() => { outlinesReady.value = true }, 380)
  }
})
onUnmounted(() => {
  window.removeEventListener('scroll', handleScroll)
  window.removeEventListener('resize', handleScroll)
  document.body.style.userSelect = ''
})

/* ─── Hover highlight ────────────────────────────────────────────────────────── */

function handleMouseMove(e: MouseEvent) {
  if (interactionType) { hoverHighlight.value = null; return }
  const el = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null
  if (!el || el.closest('[data-feedback-toolbar]') || el.closest('[data-design-placement]') || el.closest('[data-annotation-popup]')) {
    hoverHighlight.value = null; return
  }
  const target = pickTarget(el)
  if (!target) { hoverHighlight.value = null; return }
  for (const sel of capturedSelectors) {
    try {
      const captured = document.querySelector(sel)
      if (captured && (captured === target || target.contains(captured))) { hoverHighlight.value = null; return }
    } catch { /* invalid selector */ }
  }
  const rect = target.getBoundingClientRect()
  hoverHighlight.value = { x: rect.x, y: rect.y, w: rect.width, h: rect.height }
}

onMounted(() => document.addEventListener('mousemove', handleMouseMove, { passive: true }))
onUnmounted(() => document.removeEventListener('mousemove', handleMouseMove))

/* ─── Mousedown: capture new elements or select existing ──────────────────────── */

function handlePageMouseDown(e: MouseEvent) {
  if (interactionType || e.button !== 0) return
  const el = e.target as HTMLElement
  if (!el || el.closest('[data-feedback-toolbar]') || el.closest('[data-design-placement]') || el.closest('[data-annotation-popup]')) return

  const target = pickTarget(el)
  let alreadyCaptured = false
  if (target) {
    for (const sel of capturedSelectors) {
      try {
        const captured = document.querySelector(sel)
        if (captured && (captured === target || target.contains(captured))) { alreadyCaptured = true; break }
      } catch { /* invalid selector */ }
    }
  }

  const isShift = !!(e.shiftKey || e.metaKey || e.ctrlKey)

  if (target && !alreadyCaptured) {
    e.preventDefault(); e.stopPropagation()
    const section = captureElement(target)
    const newSections = [...sections.value, section]
    const newOrder = [...props.rearrangeState.originalOrder, section.id]
    emit('change', { ...props.rearrangeState, sections: newSections, originalOrder: newOrder })
    const newIds = new Set([section.id])
    selectedIds.value = newIds
    emit('selection-change', newIds, isShift)
    hoverHighlight.value = null

    /* Immediate drag */
    const startX = e.clientX, startY = e.clientY
    const startPos = { x: section.currentRect.x, y: section.currentRect.y }
    let moved = false, lastDx = 0, lastDy = 0
    interactionType = 'move'

    const onMove = (ev: MouseEvent) => {
      const dx = ev.clientX - startX, dy = ev.clientY - startY
      if (!moved && (Math.abs(dx) > 2 || Math.abs(dy) > 2)) moved = true
      if (!moved) return
      const rect = { x: startPos.x + dx, y: startPos.y + dy, width: section.currentRect.width, height: section.currentRect.height }
      const snap = computeSectionSnap(rect, newSections, new Set([section.id]), props.extraSnapRects)
      snapGuides.value = snap.guides
      lastDx = dx + snap.dx; lastDy = dy + snap.dy
      const outlineEl = document.querySelector(`[data-rearrange-section="${section.id}"]`) as HTMLElement | null
      if (outlineEl) outlineEl.style.transform = `translate(${lastDx}px, ${lastDy}px)`
      emit('drag-move', lastDx, lastDy)
    }

    const onUp = () => {
      window.removeEventListener('mousemove', onMove); window.removeEventListener('mouseup', onUp)
      interactionType = null; snapGuides.value = []
      const outlineEl = document.querySelector(`[data-rearrange-section="${section.id}"]`) as HTMLElement | null
      if (outlineEl) outlineEl.style.transform = ''
      if (moved) {
        emit('change', {
          ...props.rearrangeState,
          sections: newSections.map(s => s.id === section.id
            ? { ...s, currentRect: { ...s.currentRect, x: Math.max(0, startPos.x + lastDx), y: Math.max(0, startPos.y + lastDy) } }
            : s),
          originalOrder: newOrder,
        })
      }
      emit('drag-end', lastDx, lastDy, moved)
    }
    window.addEventListener('mousemove', onMove); window.addEventListener('mouseup', onUp)
  } else if (alreadyCaptured && target) {
    e.preventDefault()
    for (const s of sections.value) {
      try {
        const captured = document.querySelector(s.selector)
        if (captured && captured === target) {
          selectedIds.value = new Set([s.id])
          emit('selection-change', new Set([s.id]), isShift)
          return
        }
      } catch { /* invalid selector */ }
    }
    if (!isShift) { selectedIds.value = new Set(); emit('selection-change', new Set(), false) }
  } else {
    if (!isShift) { selectedIds.value = new Set(); emit('selection-change', new Set(), false) }
  }
}

onMounted(() => document.addEventListener('mousedown', handlePageMouseDown, true))
onUnmounted(() => document.removeEventListener('mousedown', handlePageMouseDown, true))

/* ─── Keyboard: delete, nudge, escape ──────────────────────────────────────── */

function handleKeyDown(e: KeyboardEvent) {
  const t = e.target as HTMLElement
  if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable) return

  if ((e.key === 'Backspace' || e.key === 'Delete') && selectedIds.value.size > 0) {
    e.preventDefault()
    const idsToDelete = new Set(selectedIds.value)
    exitingIds.value = new Set([...exitingIds.value, ...idsToDelete])
    selectedIds.value = new Set()
    originalSetTimeout(() => {
      emit('change', {
        ...props.rearrangeState,
        sections: props.rearrangeState.sections.filter(s => !idsToDelete.has(s.id)),
        originalOrder: props.rearrangeState.originalOrder.filter(id => !idsToDelete.has(id)),
      })
      const remaining = new Set(exitingIds.value)
      for (const id of idsToDelete) remaining.delete(id)
      exitingIds.value = remaining
    }, 180)
    return
  }

  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key) && selectedIds.value.size > 0) {
    e.preventDefault()
    const step = e.shiftKey ? 20 : 1
    const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0
    const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0
    emit('change', {
      ...props.rearrangeState,
      sections: sections.value.map(s =>
        selectedIds.value.has(s.id)
          ? { ...s, currentRect: { ...s.currentRect, x: Math.max(0, s.currentRect.x + dx), y: Math.max(0, s.currentRect.y + dy) } }
          : s,
      ),
    })
    return
  }

  if (e.key === 'Escape' && selectedIds.value.size > 0) {
    selectedIds.value = new Set()
  }
}

onMounted(() => document.addEventListener('keydown', handleKeyDown))
onUnmounted(() => document.removeEventListener('keydown', handleKeyDown))

/* ─── Outline click: select + drag ──────────────────────────────────────────── */

function handleOutlineMouseDown(e: MouseEvent, id: string) {
  if (e.button !== 0) return
  const target = e.target as HTMLElement
  if (target.closest('.ro-handle') || target.closest('.ro-delete-button')) return
  e.preventDefault(); e.stopPropagation()

  let newSelected: Set<string>
  if (e.shiftKey || e.metaKey || e.ctrlKey) {
    newSelected = new Set(selectedIds.value)
    if (newSelected.has(id)) newSelected.delete(id); else newSelected.add(id)
  } else if (!selectedIds.value.has(id)) {
    newSelected = new Set([id])
  } else {
    newSelected = new Set(selectedIds.value)
  }
  const changed = newSelected.size !== selectedIds.value.size || [...newSelected].some(x => !selectedIds.value.has(x))
  selectedIds.value = newSelected
  if (changed) emit('selection-change', newSelected, !!(e.shiftKey || e.metaKey || e.ctrlKey))

  /* Start drag */
  const startX = e.clientX, startY = e.clientY
  const startPositions = new Map<string, { x: number; y: number }>()
  for (const s of sections.value) {
    if (newSelected.has(s.id)) startPositions.set(s.id, { x: s.currentRect.x, y: s.currentRect.y })
  }
  const selSizes = new Map<string, { w: number; h: number }>()
  for (const s of sections.value) {
    if (newSelected.has(s.id)) selSizes.set(s.id, { w: s.currentRect.width, h: s.currentRect.height })
  }

  interactionType = 'move'
  let moved = false, lastDx = 0, lastDy = 0

  const onMove = (ev: MouseEvent) => {
    const rawDx = ev.clientX - startX, rawDy = ev.clientY - startY
    if (rawDx === 0 && rawDy === 0) return
    moved = true

    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
    for (const [sid, start] of startPositions) {
      const sz = selSizes.get(sid)
      if (!sz) continue
      minX = Math.min(minX, start.x + rawDx); minY = Math.min(minY, start.y + rawDy)
      maxX = Math.max(maxX, start.x + rawDx + sz.w); maxY = Math.max(maxY, start.y + rawDy + sz.h)
    }
    const snap = computeSectionSnap({ x: minX, y: minY, width: maxX - minX, height: maxY - minY }, sections.value, newSelected, props.extraSnapRects)
    snapGuides.value = snap.guides
    lastDx = rawDx + snap.dx; lastDy = rawDy + snap.dy

    for (const sid of newSelected) {
      const outlineEl = document.querySelector(`[data-rearrange-section="${sid}"]`) as HTMLElement | null
      if (outlineEl) outlineEl.style.transform = `translate(${lastDx}px, ${lastDy}px)`
    }
    emit('drag-move', lastDx, lastDy)
  }

  const onUp = (ev: MouseEvent) => {
    window.removeEventListener('mousemove', onMove); window.removeEventListener('mouseup', onUp)
    interactionType = null; snapGuides.value = []
    for (const sid of newSelected) {
      const outlineEl = document.querySelector(`[data-rearrange-section="${sid}"]`) as HTMLElement | null
      if (outlineEl) outlineEl.style.transform = ''
    }
    if (moved) {
      /* Snap-back for micro-nudge drags (<5px total travel) — matches React lines 584-612 */
      const totalDx = ev.clientX - startX
      const totalDy = ev.clientY - startY
      if (Math.abs(totalDx) < 5 && Math.abs(totalDy) < 5) {
        emit('change', {
          ...props.rearrangeState,
          sections: sections.value.map(s => {
            const start = startPositions.get(s.id)
            if (!start) return s
            return { ...s, currentRect: { ...s.currentRect, x: start.x, y: start.y } }
          }),
        })
        emit('drag-end', 0, 0, false)
      } else {
        emit('change', {
          ...props.rearrangeState,
          sections: sections.value.map(s => {
            const start = startPositions.get(s.id)
            if (!start) return s
            return { ...s, currentRect: { ...s.currentRect, x: Math.max(0, start.x + lastDx), y: Math.max(0, start.y + lastDy) } }
          }),
        })
        emit('drag-end', lastDx, lastDy, true)
      }
    } else {
      emit('drag-end', 0, 0, false)
    }
  }
  window.addEventListener('mousemove', onMove); window.addEventListener('mouseup', onUp)
}

/* ─── Resize ──────────────────────────────────────────────────────────────────── */

function handleResizeMouseDown(e: MouseEvent, id: string, dir: HandleDir) {
  e.preventDefault(); e.stopPropagation()
  const section = sections.value.find(s => s.id === id)
  if (!section) return

  selectedIds.value = new Set([id])
  interactionType = 'resize'
  const startX = e.clientX, startY = e.clientY
  const startRect = { ...section.currentRect }
  let lastRect = { ...startRect }
  const resizeOutlineEl = document.querySelector(`[data-rearrange-section="${id}"]`) as HTMLElement | null

  const onMove = (ev: MouseEvent) => {
    const dx = ev.clientX - startX, dy = ev.clientY - startY
    let nx = startRect.x, ny = startRect.y, nw = startRect.width, nh = startRect.height
    if (dir.includes('e')) nw = Math.max(MIN_SIZE, startRect.width + dx)
    if (dir.includes('w')) { nw = Math.max(MIN_SIZE, startRect.width - dx); nx = startRect.x + startRect.width - nw }
    if (dir.includes('s')) nh = Math.max(MIN_SIZE, startRect.height + dy)
    if (dir.includes('n')) { nh = Math.max(MIN_SIZE, startRect.height - dy); ny = startRect.y + startRect.height - nh }

    if (ev.shiftKey) {
      const ar = startRect.width / startRect.height
      const isCorner = dir.length === 2
      if (isCorner) {
        if (Math.abs(nw - startRect.width) > Math.abs(nh - startRect.height)) { nh = nw / ar } else { nw = nh * ar }
        if (dir.includes('w')) nx = startRect.x + startRect.width - nw
        if (dir.includes('n')) ny = startRect.y + startRect.height - nh
      } else {
        if (dir === 'e' || dir === 'w') { nh = nw / ar } else { nw = nh * ar }
        if (dir === 'w') nx = startRect.x + startRect.width - nw
        if (dir === 'n') ny = startRect.y + startRect.height - nh
      }
    }

    lastRect = { x: nx, y: ny, width: nw, height: nh }
    if (resizeOutlineEl) {
      resizeOutlineEl.style.left = `${nx}px`
      resizeOutlineEl.style.top = `${ny - scrollY.value}px`
      resizeOutlineEl.style.width = `${nw}px`
      resizeOutlineEl.style.height = `${nh}px`
    }
    sizeIndicator.value = { x: ev.clientX + 12, y: ev.clientY + 12, text: `${Math.round(nw)} × ${Math.round(nh)}` }
  }

  const onUp = () => {
    window.removeEventListener('mousemove', onMove); window.removeEventListener('mouseup', onUp)
    sizeIndicator.value = null; interactionType = null
    emit('change', {
      ...props.rearrangeState,
      sections: sections.value.map(s => s.id === id ? { ...s, currentRect: lastRect } : s),
    })
  }
  window.addEventListener('mousemove', onMove); window.addEventListener('mouseup', onUp)
}

/* ─── Delete ──────────────────────────────────────────────────────────────────── */

function handleDelete(id: string) {
  exitingIds.value = new Set([...exitingIds.value, id])
  const next = new Set(selectedIds.value); next.delete(id); selectedIds.value = next
  originalSetTimeout(() => {
    emit('change', {
      ...props.rearrangeState,
      sections: props.rearrangeState.sections.filter(s => s.id !== id),
      originalOrder: props.rearrangeState.originalOrder.filter(oid => oid !== id),
    })
    const remaining = new Set(exitingIds.value); remaining.delete(id); exitingIds.value = remaining
  }, 180)
}

/* ─── Double-click: edit note ───────────────────────────────────────────────── */

function handleDoubleClick(id: string) {
  const s = sections.value.find(sec => sec.id === id)
  if (!s) return
  editHadNote = !!s.note
  editingId.value = id; editExitingState.value = false
}

function dismissEdit() {
  if (!editingId.value) return
  editExitingState.value = true
  originalSetTimeout(() => { editingId.value = null; editExitingState.value = false }, 150)
}

function submitEdit(text: string) {
  if (!editingId.value) return
  emit('change', {
    ...props.rearrangeState,
    sections: sections.value.map(s => s.id === editingId.value ? { ...s, note: text.trim() || undefined } : s),
  })
  dismissEdit()
}

watch(() => props.exiting, (ex) => { if (ex && editingId.value) dismissEdit() })

/* ─── Template helpers ──────────────────────────────────────────────────────── */

function sectionScreenY(s: DetectedSection): number {
  return s.isFixed ? s.currentRect.y : s.currentRect.y - scrollY.value
}

function getNoteText(s: DetectedSection): string {
  if (s.note) { lastNoteTextMap.set(s.id, s.note); return s.note }
  return lastNoteTextMap.get(s.id) || ''
}

/* Map handle direction → CSS class name */
function handleDirClass(dir: HandleDir): string {
  const map: Record<HandleDir, string> = {
    nw: 'ro-handle-nw', n: 'ro-handle-n', ne: 'ro-handle-ne', e: 'ro-handle-e',
    se: 'ro-handle-se', s: 'ro-handle-s', sw: 'ro-handle-sw', w: 'ro-handle-w',
  }
  return map[dir]
}

/* ─── Connector data ──────────────────────────────────────────────────────────── */

const connectorSections = computed(() => {
  if (props.blankCanvas) return []
  const result: { id: string; orig: SnapRect; target: SnapRect; isFixed?: boolean }[] = []
  for (const s of changedSections.value) {
    result.push({ id: s.id, orig: s.originalRect, target: s.currentRect, isFixed: s.isFixed })
  }
  return result
})

/* Connector geometry — quadratic bezier with perpendicular offset (React lines 958-977) */
function connectorGeometry(conn: { id: string; orig: SnapRect; target: SnapRect; isFixed?: boolean }) {
  const ox = conn.orig.x + conn.orig.width / 2
  const oy = (conn.isFixed ? conn.orig.y : conn.orig.y - scrollY.value) + conn.orig.height / 2
  const cx = conn.target.x + conn.target.width / 2
  const cy = (conn.isFixed ? conn.target.y : conn.target.y - scrollY.value) + conn.target.height / 2
  const ddx = cx - ox, ddy = cy - oy
  const dist = Math.sqrt(ddx * ddx + ddy * ddy)
  if (dist < 2) return null
  const proximityScale = Math.min(1, dist / 40)
  const perpOffset = Math.min(dist * 0.3, 60)
  const nx = dist > 0 ? -ddy / dist : 0
  const ny = dist > 0 ? ddx / dist : 0
  const cpx = (ox + cx) / 2 + nx * perpOffset
  const cpy = (oy + cy) / 2 + ny * perpOffset
  const isSelected = selectedIds.value.has(conn.id)
  return { ox, oy, cx, cy, cpx, cpy, proximityScale, baseOpacity: isSelected ? 1 : 0.4, dotBaseOpacity: isSelected ? 1 : 0.5 }
}
</script>

<template>
  <!-- Rearrange overlay -->
  <div
    :class="[
      'ro-rearrange-overlay',
      !isDarkMode ? 'ro-light' : '',
      exiting ? 'ro-overlay-exiting' : '',
    ]"
    data-feedback-toolbar
  >
    <!-- Hover highlight -->
    <div
      v-if="hoverHighlight"
      class="ro-hover-highlight"
      :style="{ left: `${hoverHighlight.x}px`, top: `${hoverHighlight.y}px`, width: `${hoverHighlight.w}px`, height: `${hoverHighlight.h}px` }"
    />

    <!-- Unchanged sections -->
    <div
      v-for="section in unchangedSections"
      :key="section.id"
      :data-rearrange-section="section.id"
      :class="['ro-section-outline', selectedIds.has(section.id) ? 'ro-selected' : '', (exitingAll || exiting || exitingIds.has(section.id)) ? 'ro-exiting' : '']"
      :style="{
        left: `${section.currentRect.x}px`, top: `${sectionScreenY(section)}px`,
        width: `${section.currentRect.width}px`, height: `${section.currentRect.height}px`,
        borderColor: SECTION_COLOR.border, backgroundColor: SECTION_COLOR.bg,
      }"
      @mousedown="(e: MouseEvent) => handleOutlineMouseDown(e, section.id)"
      @dblclick="() => handleDoubleClick(section.id)"
    >
      <span class="ro-section-label" :style="{ backgroundColor: SECTION_COLOR.pill }">{{ section.label }}</span>
      <span :class="['ro-section-annotation', section.note ? 'ro-annotation-visible' : '']">{{ getNoteText(section) }}</span>
      <span class="ro-section-dimensions">{{ Math.round(section.currentRect.width) }} × {{ Math.round(section.currentRect.height) }}</span>
      <div class="ro-delete-button" @mousedown.stop @click="() => handleDelete(section.id)">✕</div>
      <div v-for="dir in HANDLES" :key="dir" :class="['ro-handle', handleDirClass(dir)]" @mousedown="(e: MouseEvent) => handleResizeMouseDown(e, section.id, dir)" />
    </div>

    <!-- Changed sections (ghost outlines) — delayed show when pre-moved on mount -->
    <div
      v-for="section in (outlinesReady ? changedSections : [])"
      :key="section.id"
      :data-rearrange-section="section.id"
      :class="['ro-ghost-outline', selectedIds.has(section.id) ? 'ro-selected' : '', (exitingAll || exiting || exitingIds.has(section.id)) ? 'ro-exiting' : '']"
      :style="{
        left: `${section.currentRect.x}px`, top: `${sectionScreenY(section)}px`,
        width: `${section.currentRect.width}px`, height: `${section.currentRect.height}px`,
      }"
      @mousedown="(e: MouseEvent) => handleOutlineMouseDown(e, section.id)"
      @dblclick="() => handleDoubleClick(section.id)"
    >
      <span class="ro-section-label" :style="{ backgroundColor: SECTION_COLOR.pill }">{{ section.label }}</span>
      <span :class="['ro-section-annotation', section.note ? 'ro-annotation-visible' : '']">{{ getNoteText(section) }}</span>
      <span class="ro-section-dimensions">{{ Math.round(section.currentRect.width) }} × {{ Math.round(section.currentRect.height) }}</span>
      <div class="ro-delete-button" @mousedown.stop @click="() => handleDelete(section.id)">✕</div>
      <div v-for="dir in HANDLES" :key="dir" :class="['ro-handle', handleDirClass(dir)]" @mousedown="(e: MouseEvent) => handleResizeMouseDown(e, section.id, dir)" />
      <span class="ro-ghost-badge">
        {{ (() => {
          const m = isMoved(section), r = isResized(section)
          if (m && r) {
            const first = firstActionMap.get(section.id)
            const [a, b] = first === 'resize' ? ['Resize', 'Move'] : ['Move', 'Resize']
            return `Suggested ${a} & ${b}`
          }
          return `Suggested ${r ? 'Resize' : 'Move'}`
        })() }}
      </span>
    </div>
  </div>

  <!-- Connector lines SVG (React rearrange.tsx lines 931-1002) -->
  <svg v-if="connectorSections.length > 0" :class="['ro-connector-svg', (exitingAll || exiting) ? 'ro-connector-exiting' : '']">
    <template v-for="conn in connectorSections" :key="`conn-${conn.id}`">
      <g v-if="connectorGeometry(conn)" :class="exitingIds.has(conn.id) ? 'ro-connector-exiting' : ''">
        <path
          class="ro-connector-line"
          :d="`M ${connectorGeometry(conn)!.ox} ${connectorGeometry(conn)!.oy} Q ${connectorGeometry(conn)!.cpx} ${connectorGeometry(conn)!.cpy} ${connectorGeometry(conn)!.cx} ${connectorGeometry(conn)!.cy}`"
          fill="none"
          stroke="rgba(59, 130, 246, 0.45)"
          stroke-width="1.5"
          :opacity="connectorGeometry(conn)!.baseOpacity * connectorGeometry(conn)!.proximityScale"
        />
        <circle class="ro-connector-dot" :cx="connectorGeometry(conn)!.ox" :cy="connectorGeometry(conn)!.oy" :r="4 * connectorGeometry(conn)!.proximityScale" fill="rgba(59, 130, 246, 0.8)" stroke="#fff" stroke-width="1.5" :opacity="connectorGeometry(conn)!.dotBaseOpacity * connectorGeometry(conn)!.proximityScale" filter="url(#connDotShadow)" />
        <circle class="ro-connector-dot" :cx="connectorGeometry(conn)!.cx" :cy="connectorGeometry(conn)!.cy" :r="4 * connectorGeometry(conn)!.proximityScale" fill="rgba(59, 130, 246, 0.8)" stroke="#fff" stroke-width="1.5" :opacity="connectorGeometry(conn)!.dotBaseOpacity * connectorGeometry(conn)!.proximityScale" filter="url(#connDotShadow)" />
      </g>
    </template>
    <defs>
      <filter id="connDotShadow" x="-50%" y="-50%" width="200%" height="200%">
        <feDropShadow dx="0" dy="0.5" stdDeviation="1" flood-opacity="0.15" />
      </filter>
    </defs>
  </svg>

  <!-- Note editing popup -->
  <AnnotationPopup
    v-if="editingSection"
    :element="editingSection.label"
    placeholder="Add a note about this section"
    :initial-value="editingSection.note ?? ''"
    :submit-label="editHadNote ? 'Save' : 'Set'"
    :is-exiting="editExitingState"
    :light-mode="!isDarkMode"
    :style="editPopupStyle"
    @submit="submitEdit"
    @cancel="dismissEdit"
  />

  <!-- Size indicator -->
  <div v-if="sizeIndicator" class="ro-size-indicator" :style="{ left: `${sizeIndicator.x}px`, top: `${sizeIndicator.y}px` }" data-feedback-toolbar>
    {{ sizeIndicator.text }}
  </div>

  <!-- Snap guides -->
  <div
    v-for="(g, i) in snapGuides"
    :key="`${g.axis}-${g.pos}-${i}`"
    class="ro-guide-line"
    :style="g.axis === 'x'
      ? { position: 'fixed', left: `${g.pos}px`, top: 0, width: '1px', height: '100vh' }
      : { position: 'fixed', left: 0, top: `${g.pos - scrollY}px`, width: '100vw', height: '1px' }"
  />
</template>

<style scoped>
/* =============================================================================
   Overlay
   ============================================================================= */

.ro-overlay-exiting {
  opacity: 0 !important;
  transition: opacity 0.25s ease !important;
  pointer-events: none !important;
}

.ro-rearrange-overlay {
  position: fixed;
  inset: 0;
  z-index: 99995;
  pointer-events: none;
  cursor: default;
  user-select: none;
  animation: ro-overlay-fade-in 0.15s ease;
}

/* =============================================================================
   Hover Highlight (uncaptured element preview)
   ============================================================================= */

.ro-hover-highlight {
  position: fixed;
  pointer-events: none;
  z-index: 99994;
  border: 2px dashed rgba(59, 130, 246, 0.5);
  border-radius: 4px;
  background: rgba(59, 130, 246, 0.06);
  animation: ro-highlight-fade-in 0.12s ease;
}

/* =============================================================================
   Section Outlines
   ============================================================================= */

.ro-section-outline {
  position: fixed;
  border: 2px solid;
  border-radius: 4px;
  cursor: grab;

  &:active {
    cursor: grabbing;
  }
  transition: box-shadow 0.15s, border-color 0.3s, background-color 0.3s, border-style 0s;
  user-select: none;
  pointer-events: auto;
  animation: ro-section-enter 0.2s ease;

  &:hover {
    box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.1), 0 4px 12px rgba(0, 0, 0, 0.15);
  }

  &.ro-selected {
    border-style: solid;
    box-shadow: 0 0 0 2px rgba(59, 130, 246, 0.15), 0 2px 8px rgba(59, 130, 246, 0.15);

    &:hover {
      box-shadow: 0 0 0 2px rgba(59, 130, 246, 0.15), 0 2px 8px rgba(59, 130, 246, 0.15);
    }
  }

  /* Settled: moved/resized but not selected — subtle dashed border, no fill */
  &.ro-settled:not(.ro-selected) {
    border: 1.5px dashed rgba(150, 150, 150, 0.35);
    background-color: transparent !important;
    box-shadow: none;

    &:hover {
      border-color: rgba(150, 150, 150, 0.6);
      box-shadow: none;
    }

    .ro-section-label {
      opacity: 0;
      transition: opacity 0.15s ease;
    }

    &:hover .ro-section-label {
      opacity: 1;
    }

    .ro-moved-badge,
    .ro-section-dimensions {
      opacity: 0;
      transition: opacity 0.15s ease;
    }

    &:hover .ro-section-dimensions {
      opacity: 1;
    }
  }

  &.ro-exiting {
    opacity: 0;
    transform: scale(0.97);
    pointer-events: none;
    animation: none;
    transition: opacity 0.2s ease, transform 0.2s cubic-bezier(0.32, 0.72, 0, 1);
  }
}

.ro-section-label {
  position: absolute;
  top: 4px;
  left: 4px;
  font-size: 10px;
  font-weight: 600;
  color: #fff;
  padding: 2px 8px;
  border-radius: 4px;
  white-space: nowrap;
  pointer-events: none;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.2);
  max-width: calc(100% - 8px);
  overflow: hidden;
  text-overflow: ellipsis;
}

.ro-moved-badge {
  position: absolute;
  bottom: 22px;
  right: 4px;
  font-size: 9px;
  font-weight: 700;
  color: #fff;
  background: #22c55e;
  padding: 2px 6px;
  border-radius: 4px;
  white-space: nowrap;
  pointer-events: none;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.2);
  opacity: 0;
  transform: scale(0.8);
  transition: opacity 0.15s ease, transform 0.15s ease;

  &.ro-badge-visible {
    opacity: 1;
    transform: scale(1);
    transition: opacity 0.2s cubic-bezier(0.34, 1.2, 0.64, 1), transform 0.2s cubic-bezier(0.34, 1.2, 0.64, 1);
  }
}

.ro-resized-badge {
  background: #3c82f7;
  bottom: 40px;
}

.ro-section-dimensions {
  position: absolute;
  bottom: 4px;
  right: 4px;
  font-size: 9px;
  font-weight: 500;
  color: rgba(255, 255, 255, 0.7);
  background: rgba(0, 0, 0, 0.5);
  padding: 1px 5px;
  border-radius: 3px;
  white-space: nowrap;
  pointer-events: none;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;

  .ro-light & {
    color: rgba(0, 0, 0, 0.5);
    background: rgba(255, 255, 255, 0.7);
  }
}

.ro-section-annotation {
  position: absolute;
  bottom: -18px;
  left: 0;
  right: 0;
  font-weight: 450;
  color: rgba(59, 130, 246, 0.6);
  font-size: 10px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  pointer-events: none;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  text-shadow: 0 0 4px rgba(255, 255, 255, 0.9), 0 0 8px rgba(255, 255, 255, 0.6);
  opacity: 0;
  transform: translateY(-2px);
  transition: opacity 0.2s ease, transform 0.2s ease;

  &.ro-annotation-visible {
    opacity: 1;
    transform: translateY(0);
  }
}

/* =============================================================================
   Delete Button
   ============================================================================= */

.ro-delete-button {
  position: absolute;
  top: -8px;
  right: -8px;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.9);
  backdrop-filter: blur(8px);
  border: 1px solid rgba(0, 0, 0, 0.08);
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.1);
  color: rgba(0, 0, 0, 0.35);
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 10px;
  line-height: 1;
  z-index: 15;
  pointer-events: none;
  opacity: 0;
  transform: scale(0.8);
  will-change: opacity, transform;
  transition: opacity 0.2s ease-out, transform 0.2s cubic-bezier(0.34, 1.56, 0.64, 1), background 0.12s ease, color 0.12s ease, border-color 0.12s ease, box-shadow 0.12s ease;

  .ro-section-outline:hover &,
  .ro-section-outline.ro-selected &,
  .ro-ghost-outline:hover &,
  .ro-ghost-outline.ro-selected & {
    opacity: 1;
    transform: scale(1);
    pointer-events: auto;
  }

  &:hover {
    background: #ef4444;
    color: #fff;
    border-color: #ef4444;
    box-shadow: 0 1px 4px rgba(239, 68, 68, 0.3);
    transform: scale(1.1);
  }

  .ro-rearrange-overlay:not(.ro-light) & {
    background: rgba(40, 40, 40, 0.9);
    border-color: rgba(255, 255, 255, 0.1);
    color: rgba(255, 255, 255, 0.5);
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.25);

    &:hover {
      background: #ef4444;
      color: #fff;
      border-color: #ef4444;
    }
  }
}

/* =============================================================================
   Resize Handles (corner + edge dots)
   ============================================================================= */

.ro-handle {
  position: absolute;
  width: 8px;
  height: 8px;
  background: #fff;
  border: 1.5px solid #3c82f7;
  border-radius: 2px;
  z-index: 12;
  box-shadow: 0 0 0 0.5px rgba(0, 0, 0, 0.1), 0 1px 2px rgba(0, 0, 0, 0.12);
  opacity: 0;
  transform: scale(0.3);
  pointer-events: none;
  will-change: opacity, transform;
  transition: opacity 0.2s ease-out, transform 0.25s cubic-bezier(0.34, 1.56, 0.64, 1);

  .ro-section-outline:hover &,
  .ro-ghost-outline:hover &,
  .ro-section-outline:active &,
  .ro-ghost-outline:active &,
  .ro-selected & {
    opacity: 1;
    transform: scale(1);
    pointer-events: auto;
  }

  /* Inherit border-color from parent sectionOutline (set via inline style) */
  .ro-section-outline & {
    border-color: inherit;
  }
}

.ro-handle-nw { top: -4px; left: -4px; cursor: nw-resize; }
.ro-handle-n  { top: -4px; left: calc(50% - 4px); cursor: n-resize; }
.ro-handle-ne { top: -4px; right: -4px; cursor: ne-resize; }
.ro-handle-e  { top: calc(50% - 4px); right: -4px; cursor: e-resize; }
.ro-handle-se { bottom: -4px; right: -4px; cursor: se-resize; }
.ro-handle-s  { bottom: -4px; left: calc(50% - 4px); cursor: s-resize; }
.ro-handle-sw { bottom: -4px; left: -4px; cursor: sw-resize; }
.ro-handle-w  { top: calc(50% - 4px); left: -4px; cursor: w-resize; }

/* =============================================================================
   Ghost Outlines (suggested placement)
   ============================================================================= */

.ro-ghost-outline {
  position: fixed;
  border: 1.5px dashed rgba(59, 130, 246, 0.4);
  border-radius: 4px;
  background: rgba(59, 130, 246, 0.04);
  cursor: grab;
  opacity: 0.5;
  user-select: none;
  pointer-events: auto;
  animation: ro-ghost-enter 0.25s ease;
  transition: box-shadow 0.15s, border-color 0.3s, opacity 0.25s;

  &:active {
    cursor: grabbing;
  }

  &:hover {
    opacity: 0.7;
    box-shadow: 0 0 0 1px rgba(59, 130, 246, 0.1), 0 4px 12px rgba(0, 0, 0, 0.08);
  }

  &.ro-selected {
    opacity: 1;
    border-style: solid;
    border-width: 2px;
    border-color: #3c82f7;
    background: rgba(59, 130, 246, 0.08);
    box-shadow: 0 0 0 2px rgba(59, 130, 246, 0.15), 0 2px 8px rgba(59, 130, 246, 0.15);
  }

  &.ro-exiting {
    opacity: 0;
    transform: scale(0.97);
    pointer-events: none;
    animation: none;
    transition: opacity 0.2s ease, transform 0.2s cubic-bezier(0.32, 0.72, 0, 1);
  }
}

.ro-ghost-badge {
  position: absolute;
  bottom: calc(100% + 4px);
  left: -1px;
  font-size: 9px;
  font-weight: 600;
  color: rgba(59, 130, 246, 0.9);
  background: rgba(59, 130, 246, 0.08);
  border: 1px solid rgba(59, 130, 246, 0.2);
  padding: 1px 5px;
  border-radius: 3px;
  white-space: nowrap;
  pointer-events: none;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  letter-spacing: 0.02em;
  line-height: 1.2;
  animation: ro-badge-slide-in 0.2s ease both;
}

/* =============================================================================
   Annotation Connector Lines (SVG)
   ============================================================================= */

.ro-connector-svg {
  position: fixed;
  inset: 0;
  width: 100vw;
  height: 100vh;
  pointer-events: none;
  z-index: 99996;
}

.ro-connector-line {
  transition: opacity 0.2s ease;
  animation: ro-connector-draw 0.3s ease both;
}

.ro-connector-dot {
  transform-box: fill-box;
  transform-origin: center;
  animation: ro-connector-dot-in 0.25s cubic-bezier(0.34, 1.56, 0.64, 1) 0.15s both;
}

.ro-connector-exiting {
  animation: ro-connector-out 0.2s ease forwards;

  .ro-connector-dot {
    animation: ro-connector-dot-out 0.2s ease forwards;
  }
}

/* =============================================================================
   Size Indicator
   ============================================================================= */

.ro-size-indicator {
  position: fixed;
  pointer-events: none;
  z-index: 100001;
  font-size: 10px;
  color: #fff;
  background: #3c82f7;
  padding: 2px 6px;
  border-radius: 4px;
  white-space: nowrap;
  font-weight: 500;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.2);
}

/* =============================================================================
   Smart Alignment Guides
   ============================================================================= */

.ro-guide-line {
  pointer-events: none;
  z-index: 100001;
  background: #f0f;
  opacity: 0.5;
}

/* =============================================================================
   Animations
   ============================================================================= */

@keyframes ro-overlay-fade-in {
  from { opacity: 0; }
  to   { opacity: 1; }
}

@keyframes ro-highlight-fade-in {
  from { opacity: 0; }
  to   { opacity: 1; }
}

@keyframes ro-section-enter {
  from { opacity: 0; transform: scale(0.96); }
  to   { opacity: 1; transform: scale(1); }
}

@keyframes ro-ghost-enter {
  from { opacity: 0; transform: scale(0.96); }
  to   { opacity: 0.6; transform: scale(1); }
}

@keyframes ro-badge-slide-in {
  from { opacity: 0; transform: translateY(4px); }
  to   { opacity: 1; transform: translateY(0); }
}

@keyframes ro-connector-draw {
  from { opacity: 0; }
  to   { opacity: 1; }
}

@keyframes ro-connector-dot-in {
  from { transform: scale(0); opacity: 0; }
  to   { transform: scale(1); opacity: 1; }
}

@keyframes ro-connector-out {
  from { opacity: 1; }
  to   { opacity: 0; }
}

@keyframes ro-connector-dot-out {
  from { transform: scale(1); opacity: 1; }
  to   { transform: scale(0); opacity: 0; }
}
</style>
