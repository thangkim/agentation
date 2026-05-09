<script setup lang="ts">
/**
 * DesignMode — Layout overlay for placing, moving, resizing, and selecting
 * design components. Supports snap-to-grid, multi-selection, arrow-key nudging,
 * Option+drag duplication, double-click text editing.
 *
 * Ported line-by-line from React design-mode/index.tsx (823 lines).
 */
import { ref, watch, onMounted, onUnmounted, computed } from 'vue'
import {
  COMPONENT_MAP,
  DEFAULT_SIZES,
  type ComponentType,
  type DesignPlacement,
} from '../utils/design-mode-types'
import DesignSkeletons from './DesignSkeletons.vue'
import AnnotationMarker from './AnnotationMarker.vue'
import AnnotationPopup from './AnnotationPopup.vue'
import { originalSetTimeout } from '../utils/freeze-animations'

// ─── Types ───────────────────────────────────────────────────────────────────

type HandleDir = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w'
type Guide = { axis: 'x' | 'y'; pos: number }
type SnapRect = { x: number; y: number; width: number; height: number }

const MIN_SIZE = 24
const SNAP_THRESHOLD = 5

// ─── Props ───────────────────────────────────────────────────────────────────

const props = withDefaults(defineProps<{
  placements: DesignPlacement[]
  activeComponent: ComponentType | null
  isDarkMode: boolean
  exiting?: boolean
  passthrough?: boolean
  extraSnapRects?: SnapRect[]
  deselectSignal?: number
  clearSignal?: number
  wireframe?: boolean
}>(), {
  exiting: false,
  passthrough: false,
  wireframe: false,
})

const emit = defineEmits<{
  'update:placements': [placements: DesignPlacement[]]
  'update:activeComponent': [type: ComponentType | null]
  'interaction-change': [active: boolean]
  'selection-change': [ids: Set<string>, isShift: boolean]
  'drag-move': [dx: number, dy: number]
  'drag-end': [dx: number, dy: number, committed: boolean]
  'annotate-placement': [id: string, text: string]
  'clear-placement-annotation': [id: string]
}>()

// ─── State ───────────────────────────────────────────────────────────────────

const selectedIds = ref<Set<string>>(new Set())
const drawBox = ref<{ x: number; y: number; w: number; h: number } | null>(null)
const selectBox = ref<{ x: number; y: number; w: number; h: number } | null>(null)
const sizeIndicator = ref<{ x: number; y: number; text: string } | null>(null)
const guides = ref<Guide[]>([])
const editingId = ref<string | null>(null)
const editExitingState = ref(false)
const annotatingPlacement = ref<DesignPlacement | null>(null)
const annotationPopupPos = ref({ x: 0, y: 0 })
const exitingIds = ref<Set<string>>(new Set())
const overlayRef = ref<HTMLDivElement | null>(null)

let editHadText = false
let interactionType: string | null = null
const lastAnnotationTextMap = new Map<string, string>()

// ─── Snap computation (React lines 41-121) ──────────────────────────────────

function computeSnap(
  rect: SnapRect,
  others: DesignPlacement[],
  excludeIds: Set<string>,
  activeEdges?: { left?: boolean; right?: boolean; top?: boolean; bottom?: boolean },
  extraRects?: SnapRect[],
): { dx: number; dy: number; guides: Guide[] } {
  let bestDx = Infinity
  let bestDy = Infinity

  const mL = rect.x, mR = rect.x + rect.width, mCx = rect.x + rect.width / 2
  const mT = rect.y, mB = rect.y + rect.height, mCy = rect.y + rect.height / 2

  const checkAll = !activeEdges
  const xFroms = checkAll ? [mL, mR, mCx] : [
    ...(activeEdges.left ? [mL] : []),
    ...(activeEdges.right ? [mR] : []),
  ]
  const yFroms = checkAll ? [mT, mB, mCy] : [
    ...(activeEdges.top ? [mT] : []),
    ...(activeEdges.bottom ? [mB] : []),
  ]

  const allTargets: SnapRect[] = []
  for (const o of others) {
    if (!excludeIds.has(o.id)) allTargets.push(o)
  }
  if (extraRects) allTargets.push(...extraRects)

  for (const o of allTargets) {
    const oL = o.x, oR = o.x + o.width, oCx = o.x + o.width / 2
    const oT = o.y, oB = o.y + o.height, oCy = o.y + o.height / 2

    for (const from of xFroms) {
      for (const to of [oL, oR, oCx]) {
        const d = to - from
        if (Math.abs(d) < SNAP_THRESHOLD && Math.abs(d) < Math.abs(bestDx)) bestDx = d
      }
    }
    for (const from of yFroms) {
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
        if (Math.abs(sx - xPos) < 0.5) {
          const key = `x:${Math.round(xPos)}`
          if (!seen.has(key)) { seen.add(key); resultGuides.push({ axis: 'x', pos: xPos }) }
        }
      }
    }
    for (const yPos of [oT, oCy, oB]) {
      for (const sy of [sT, sCy, sB]) {
        if (Math.abs(sy - yPos) < 0.5) {
          const key = `y:${Math.round(yPos)}`
          if (!seen.has(key)) { seen.add(key); resultGuides.push({ axis: 'y', pos: yPos }) }
        }
      }
    }
  }

  return { dx, dy, guides: resultGuides }
}

function generateId() {
  return `dp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
}

// ─── Deselect signal (React lines 168-174) ──────────────────────────────────

let lastDeselectSignal = props.deselectSignal
watch(() => props.deselectSignal, (val) => {
  if (val !== lastDeselectSignal) {
    lastDeselectSignal = val
    selectedIds.value = new Set()
  }
})

// ─── Clear signal (React lines 177-192) ─────────────────────────────────────

let lastClearSignal = props.clearSignal
watch(() => props.clearSignal, (val) => {
  if (val !== undefined && val !== lastClearSignal) {
    lastClearSignal = val
    const allIds = new Set(props.placements.map(p => p.id))
    if (allIds.size > 0) {
      exitingIds.value = allIds
      selectedIds.value = new Set()
      interactionType = null
      originalSetTimeout(() => {
        emit('update:placements', [])
        exitingIds.value = new Set()
      }, 180)
    }
  }
})

// ─── Keyboard: arrow nudge, delete, escape (React lines 195-246) ────────────

function handleKeyDown(e: KeyboardEvent) {
  const target = e.target as HTMLElement
  const isTyping = target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable
  if (isTyping) return

  // Delete selected
  if ((e.key === 'Backspace' || e.key === 'Delete') && selectedIds.value.size > 0) {
    e.preventDefault()
    const toDelete = new Set(selectedIds.value)
    exitingIds.value = toDelete
    selectedIds.value = new Set()
    originalSetTimeout(() => {
      emit('update:placements', props.placements.filter(p => !toDelete.has(p.id)))
      exitingIds.value = new Set()
    }, 180)
    return
  }

  // Arrow nudge
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key) && selectedIds.value.size > 0) {
    e.preventDefault()
    const step = e.shiftKey ? 20 : 1
    const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0
    const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0
    emit('update:placements', props.placements.map(p =>
      selectedIds.value.has(p.id)
        ? { ...p, x: Math.max(0, p.x + dx), y: Math.max(0, p.y + dy) }
        : p,
    ))
    return
  }

  // Escape: deselect palette → deselect all
  if (e.key === 'Escape') {
    if (props.activeComponent) {
      emit('update:activeComponent', null)
    } else if (selectedIds.value.size > 0) {
      selectedIds.value = new Set()
    }
  }
}

onMounted(() => document.addEventListener('keydown', handleKeyDown))
onUnmounted(() => document.removeEventListener('keydown', handleKeyDown))

// ─── Overlay mousedown: place or select box (React lines 249-391) ───────────

function handleOverlayMouseDown(e: MouseEvent) {
  if (e.button !== 0) return
  if (props.passthrough) return
  const target = e.target as HTMLElement
  if (target.closest('.dm-placement')) return

  e.preventDefault()
  e.stopPropagation()

  const scrollY = window.scrollY
  const startX = e.clientX
  const startY = e.clientY

  if (props.activeComponent) {
    // Place by click or drag
    interactionType = 'place'
    emit('interaction-change', true)
    let isDrag = false
    let endX = startX
    let endY = startY

    const onMove = (ev: MouseEvent) => {
      endX = ev.clientX; endY = ev.clientY
      if (Math.abs(endX - startX) > 5 || Math.abs(endY - startY) > 5) isDrag = true
      if (isDrag) {
        const x = Math.min(startX, endX), y = Math.min(startY, endY)
        const w = Math.abs(endX - startX), h = Math.abs(endY - startY)
        drawBox.value = { x, y, w, h }
        sizeIndicator.value = { x: ev.clientX + 12, y: ev.clientY + 12, text: `${Math.round(w)} × ${Math.round(h)}` }
      }
    }

    const onUp = () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
      drawBox.value = null; sizeIndicator.value = null
      interactionType = null
      emit('interaction-change', false)

      const def = DEFAULT_SIZES[props.activeComponent!]
      let x: number, y: number, w: number, h: number
      if (isDrag) {
        x = Math.min(startX, endX); y = Math.min(startY, endY) + scrollY
        w = Math.max(MIN_SIZE, Math.abs(endX - startX)); h = Math.max(MIN_SIZE, Math.abs(endY - startY))
      } else {
        w = def.width; h = def.height; x = startX - w / 2; y = startY + scrollY - h / 2
      }
      x = Math.max(0, x); y = Math.max(0, y)

      const placement: DesignPlacement = {
        id: generateId(), type: props.activeComponent!, x, y, width: w, height: h, scrollY, timestamp: Date.now(),
      }
      emit('update:placements', [...props.placements, placement])
      selectedIds.value = new Set([placement.id])
      emit('update:activeComponent', null)
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  } else {
    // Deselect and start select box
    if (!e.shiftKey) selectedIds.value = new Set()
    interactionType = 'select'
    let isDrag = false

    const onMove = (ev: MouseEvent) => {
      if (Math.abs(ev.clientX - startX) > 4 || Math.abs(ev.clientY - startY) > 4) isDrag = true
      if (isDrag) {
        selectBox.value = {
          x: Math.min(startX, ev.clientX), y: Math.min(startY, ev.clientY),
          w: Math.abs(ev.clientX - startX), h: Math.abs(ev.clientY - startY),
        }
      }
    }

    const onUp = (ev: MouseEvent) => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
      interactionType = null

      if (isDrag) {
        const boxX = Math.min(startX, ev.clientX)
        const boxY = Math.min(startY, ev.clientY) + scrollY
        const boxW = Math.abs(ev.clientX - startX)
        const boxH = Math.abs(ev.clientY - startY)
        const newSelected = new Set(e.shiftKey ? selectedIds.value : new Set<string>())
        for (const p of props.placements) {
          if (p.x + p.width > boxX && p.x < boxX + boxW && p.y + p.height > boxY && p.y < boxY + boxH) {
            newSelected.add(p.id)
          }
        }
        selectedIds.value = newSelected
      }
      selectBox.value = null
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }
}

// ─── Placement mousedown: select + drag-to-move (React lines 394-503) ───────

function handlePlacementMouseDown(e: MouseEvent, id: string) {
  if (e.button !== 0) return
  const target = e.target as HTMLElement
  if (target.closest('.dm-handle') || target.closest('.dm-delete-button')) return

  e.preventDefault(); e.stopPropagation()

  let newSelected: Set<string>
  if (e.shiftKey) {
    newSelected = new Set(selectedIds.value)
    if (newSelected.has(id)) newSelected.delete(id); else newSelected.add(id)
  } else if (!selectedIds.value.has(id)) {
    newSelected = new Set([id])
  } else {
    newSelected = new Set(selectedIds.value)
  }
  const changed = newSelected.size !== selectedIds.value.size || [...newSelected].some(x => !selectedIds.value.has(x))
  selectedIds.value = newSelected
  if (changed) emit('selection-change', newSelected, e.shiftKey)

  // Start drag-to-move
  const scrollY = window.scrollY
  const startX = e.clientX, startY = e.clientY
  const startPositions = new Map<string, { x: number; y: number }>()
  for (const p of props.placements) {
    if (newSelected.has(p.id)) startPositions.set(p.id, { x: p.x, y: p.y })
  }

  interactionType = 'move'
  emit('interaction-change', true)
  let moved = false, duplicated = false
  let basePlacements = props.placements
  let lastSnappedDx = 0, lastSnappedDy = 0
  const selSizes = new Map<string, { w: number; h: number }>()
  for (const p of props.placements) {
    if (startPositions.has(p.id)) selSizes.set(p.id, { w: p.width, h: p.height })
  }

  const onMove = (ev: MouseEvent) => {
    const dx = ev.clientX - startX, dy = ev.clientY - startY
    if (Math.abs(dx) > 2 || Math.abs(dy) > 2) moved = true
    if (!moved) return

    // Option+drag: duplicate
    if (ev.altKey && !duplicated) {
      duplicated = true
      const clones: DesignPlacement[] = []
      for (const p of props.placements) {
        if (startPositions.has(p.id)) clones.push({ ...p, id: generateId(), timestamp: Date.now() })
      }
      basePlacements = [...props.placements, ...clones]
    }

    // Compute snap
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
    for (const [sid, start] of startPositions) {
      const sz = selSizes.get(sid)
      if (!sz) continue
      minX = Math.min(minX, start.x + dx); minY = Math.min(minY, start.y + dy)
      maxX = Math.max(maxX, start.x + dx + sz.w); maxY = Math.max(maxY, start.y + dy + sz.h)
    }
    const selRect = { x: minX, y: minY, width: maxX - minX, height: maxY - minY }
    const snap = computeSnap(selRect, basePlacements, new Set(startPositions.keys()), undefined, props.extraSnapRects)
    guides.value = snap.guides

    lastSnappedDx = dx + snap.dx; lastSnappedDy = dy + snap.dy
    emit('update:placements', basePlacements.map(p => {
      const start = startPositions.get(p.id)
      if (!start) return p
      return { ...p, x: Math.max(0, start.x + lastSnappedDx), y: Math.max(0, start.y + lastSnappedDy) }
    }))
    emit('drag-move', lastSnappedDx, lastSnappedDy)
  }

  const onUp = () => {
    window.removeEventListener('mousemove', onMove)
    window.removeEventListener('mouseup', onUp)
    interactionType = null
    emit('interaction-change', false)
    guides.value = []
    emit('drag-end', lastSnappedDx, lastSnappedDy, moved)
  }
  window.addEventListener('mousemove', onMove)
  window.addEventListener('mouseup', onUp)
}

// ─── Resize handle (React lines 506-594) ────────────────────────────────────

function handleResizeMouseDown(e: MouseEvent, id: string, dir: HandleDir) {
  e.preventDefault(); e.stopPropagation()
  const comp = props.placements.find(p => p.id === id)
  if (!comp) return

  selectedIds.value = new Set([id])
  interactionType = 'resize'
  emit('interaction-change', true)

  const startX = e.clientX, startY = e.clientY
  const startW = comp.width, startH = comp.height, startLeft = comp.x, startTop = comp.y
  const activeEdges = { left: dir.includes('w'), right: dir.includes('e'), top: dir.includes('n'), bottom: dir.includes('s') }

  const onMove = (ev: MouseEvent) => {
    const dx = ev.clientX - startX, dy = ev.clientY - startY
    let nw = startW, nh = startH, nx = startLeft, ny = startTop

    if (dir.includes('e')) nw = Math.max(MIN_SIZE, startW + dx)
    if (dir.includes('w')) { nw = Math.max(MIN_SIZE, startW - dx); nx = startLeft + startW - nw }
    if (dir.includes('s')) nh = Math.max(MIN_SIZE, startH + dy)
    if (dir.includes('n')) { nh = Math.max(MIN_SIZE, startH - dy); ny = startTop + startH - nh }

    const rect = { x: nx, y: ny, width: nw, height: nh }
    const snap = computeSnap(rect, props.placements, new Set([id]), activeEdges, props.extraSnapRects)
    guides.value = snap.guides

    if (snap.dx !== 0) {
      if (activeEdges.right) nw += snap.dx
      else if (activeEdges.left) { nx += snap.dx; nw -= snap.dx }
    }
    if (snap.dy !== 0) {
      if (activeEdges.bottom) nh += snap.dy
      else if (activeEdges.top) { ny += snap.dy; nh -= snap.dy }
    }

    emit('update:placements', props.placements.map(p =>
      p.id === id ? { ...p, x: nx, y: ny, width: nw, height: nh } : p,
    ))
    sizeIndicator.value = { x: ev.clientX + 12, y: ev.clientY + 12, text: `${Math.round(nw)} × ${Math.round(nh)}` }
  }

  const onUp = () => {
    window.removeEventListener('mousemove', onMove)
    window.removeEventListener('mouseup', onUp)
    sizeIndicator.value = null; interactionType = null
    emit('interaction-change', false)
    guides.value = []
  }
  window.addEventListener('mousemove', onMove)
  window.addEventListener('mouseup', onUp)
}

// ─── Delete a placement (React lines 597-616) ──────────────────────────────

function handleDelete(id: string) {
  interactionType = null
  exitingIds.value = new Set([...exitingIds.value, id])
  const next = new Set(selectedIds.value); next.delete(id); selectedIds.value = next
  originalSetTimeout(() => {
    emit('update:placements', props.placements.filter(p => p.id !== id))
    const remaining = new Set(exitingIds.value); remaining.delete(id); exitingIds.value = remaining
  }, 180)
}

// ─── Double-click text editing (React lines 619-665) ────────────────────────

const TEXT_TYPES = new Set<ComponentType>(['text', 'hero', 'button', 'badge', 'cta', 'toast', 'modal', 'card', 'navigation', 'tabs', 'input', 'search', 'breadcrumb', 'pricing', 'testimonial', 'alert', 'banner', 'tag', 'notification', 'stat', 'productCard'] as ComponentType[])
const TEXT_PLACEHOLDERS: Partial<Record<ComponentType, string>> = {
  hero: 'Headline text', button: 'Button label', badge: 'Badge label', cta: 'Call to action text',
  toast: 'Notification message', modal: 'Dialog title', card: 'Card title', navigation: 'Brand / nav items',
  tabs: 'Tab labels', input: 'Placeholder text', search: 'Search placeholder', pricing: 'Plan name or price',
  testimonial: 'Quote text', alert: 'Alert message', banner: 'Banner text', tag: 'Tag label',
  notification: 'Notification message', stat: 'Metric value', productCard: 'Product name',
}


function openAnnotationPopup(id: string, x: number, y: number) {
  const p = props.placements.find(pl => pl.id === id)
  if (!p) return
  annotatingPlacement.value = p
  annotationPopupPos.value = { x, y }
}

function handleRightClick(e: MouseEvent, id: string) {
  e.preventDefault()
  openAnnotationPopup(id, e.clientX, e.clientY)
}

function handleAnnotationSave(text: string) {
  if (!annotatingPlacement.value) return
  emit('annotate-placement', annotatingPlacement.value.id, text)
  annotatingPlacement.value = null
}

function handleAnnotationDelete() {
  if (!annotatingPlacement.value) return
  emit('clear-placement-annotation', annotatingPlacement.value.id)
  annotatingPlacement.value = null
}

function handleDoubleClick(id: string) {
  const p = props.placements.find(pl => pl.id === id)
  if (!p) return
  editHadText = !!p.text
  editingId.value = id
  editExitingState.value = false
}

function dismissEdit() {
  if (!editingId.value) return
  editExitingState.value = true
  originalSetTimeout(() => { editingId.value = null; editExitingState.value = false }, 150)
}

function submitEdit(text: string) {
  if (!editingId.value) return
  emit('update:placements', props.placements.map(p =>
    p.id === editingId.value ? { ...p, text: text.trim() || undefined } : p,
  ))
  dismissEdit()
}

watch(() => props.exiting, (exiting) => {
  if (exiting && editingId.value) dismissEdit()
})

// ─── Computed ────────────────────────────────────────────────────────────────

const cornerHandles: HandleDir[] = ['nw', 'ne', 'se', 'sw']
const arrowColor = computed(() => props.wireframe ? '#f97316' : '#3c82f7')

const editingPlacement = computed(() => {
  if (!editingId.value) return null
  return props.placements.find(p => p.id === editingId.value) ?? null
})

const editPopupStyle = computed(() => {
  const ep = editingPlacement.value
  if (!ep) return {}
  const scrollY = window.scrollY
  const ey = ep.y - scrollY
  const centerX = ep.x + ep.width / 2
  const aboveY = ey - 8
  const belowY = ey + ep.height + 8
  const fitsAbove = aboveY > 200
  const popupLeft = Math.max(160, Math.min(window.innerWidth - 160, centerX))
  if (fitsAbove) return { left: `${popupLeft}px`, bottom: `${window.innerHeight - aboveY}px` }
  if (belowY < window.innerHeight - 100) return { left: `${popupLeft}px`, top: `${belowY}px` }
  return { left: `${popupLeft}px`, top: `${Math.max(80, window.innerHeight / 2 - 80)}px` }
})

function getScrollY(): number {
  return typeof window !== 'undefined' ? window.scrollY : 0
}

function placementLabel(p: DesignPlacement): string {
  return COMPONENT_MAP[p.type]?.label || p.type
}

function getAnnotationText(p: DesignPlacement): string {
  if (p.text) { lastAnnotationTextMap.set(p.id, p.text); return p.text }
  return lastAnnotationTextMap.get(p.id) || ''
}

/* Helper: map handle direction to its CSS class name */
function handleDirClass(dir: HandleDir): string {
  const map: Record<HandleDir, string> = {
    nw: 'dm-handle-nw', n: 'dm-handle-n', ne: 'dm-handle-ne', e: 'dm-handle-e',
    se: 'dm-handle-se', s: 'dm-handle-s', sw: 'dm-handle-sw', w: 'dm-handle-w',
  }
  return map[dir]
}
</script>

<template>
  <!-- Overlay -->
  <div
    ref="overlayRef"
    :class="[
      'dm-overlay',
      !isDarkMode ? 'dm-light' : '',
      activeComponent ? 'dm-placing' : '',
      passthrough ? 'dm-passthrough' : '',
      exiting ? 'dm-overlay-exiting' : '',
      wireframe ? 'dm-wireframe' : '',
    ]"
    data-feedback-toolbar
    @mousedown="handleOverlayMouseDown"
  >
    <!-- Placed components -->
    <div
      v-for="p in placements"
      :key="p.id"
      :data-design-placement="p.id"
      :class="[
        'dm-placement',
        selectedIds.has(p.id) ? 'dm-selected' : '',
        exitingIds.has(p.id) ? 'dm-exiting' : '',
      ]"
      :style="{
        left: `${p.x}px`,
        top: `${p.y - getScrollY()}px`,
        width: `${p.width}px`,
        height: `${p.height}px`,
        position: 'fixed',
      }"
      @mousedown="(e: MouseEvent) => handlePlacementMouseDown(e, p.id)"
      @dblclick="() => handleDoubleClick(p.id)"
      @contextmenu="(e: MouseEvent) => handleRightClick(e, p.id)"
    >
      <span class="dm-placement-label">{{ placementLabel(p) }}</span>
      <!-- Annotation marker on placement — uses existing AnnotationMarker component -->
      <AnnotationMarker
        v-if="p.annotation?.text"
        variant="marker"
        :annotation="{
          id: `pa-${p.id}`,
          x: 0, y: 0,
          comment: p.annotation.text,
          element: COMPONENT_MAP[p.type]?.label || p.type,
          elementPath: '',
          timestamp: p.annotation.timestamp,
        }"
        :global-index="placements.filter(pl => pl.annotation?.text).findIndex(pl => pl.id === p.id)"
        :layer-index="0"
        :layer-size="1"
        :is-animated="true"
        :style="{ position: 'absolute', top: '-11px', left: '-11px', zIndex: 15 }"
        @marker-click="() => openAnnotationPopup(p.id, p.x + p.width / 2, p.y - getScrollY())"
      />
      <span :class="['dm-placement-annotation', p.text ? 'dm-annotation-visible' : '']">{{ getAnnotationText(p) }}</span>
      <div class="dm-placement-content">
        <DesignSkeletons :type="p.type" :width="p.width" :height="p.height" :text="p.text" />
      </div>

      <!-- Delete button -->
      <div
        class="dm-delete-button"
        @mousedown.stop
        @click="() => handleDelete(p.id)"
      >✕</div>

      <!-- Corner resize handles -->
      <div
        v-for="dir in cornerHandles"
        :key="dir"
        :class="['dm-handle', handleDirClass(dir)]"
        @mousedown="(e: MouseEvent) => handleResizeMouseDown(e, p.id, dir)"
      />
      <!-- Edge resize bars -->
      <div class="dm-edge-handle dm-edge-n" @mousedown="(e: MouseEvent) => handleResizeMouseDown(e, p.id, 'n')">
        <svg width="8" height="6" viewBox="0 0 8 6" fill="none"><path d="M4 0.5L1 4.5h6z" :fill="arrowColor"/></svg>
      </div>
      <div class="dm-edge-handle dm-edge-e" @mousedown="(e: MouseEvent) => handleResizeMouseDown(e, p.id, 'e')">
        <svg width="6" height="8" viewBox="0 0 6 8" fill="none"><path d="M5.5 4L1.5 1v6z" :fill="arrowColor"/></svg>
      </div>
      <div class="dm-edge-handle dm-edge-s" @mousedown="(e: MouseEvent) => handleResizeMouseDown(e, p.id, 's')">
        <svg width="8" height="6" viewBox="0 0 8 6" fill="none"><path d="M4 5.5L1 1.5h6z" :fill="arrowColor"/></svg>
      </div>
      <div class="dm-edge-handle dm-edge-w" @mousedown="(e: MouseEvent) => handleResizeMouseDown(e, p.id, 'w')">
        <svg width="6" height="8" viewBox="0 0 6 8" fill="none"><path d="M0.5 4L4.5 1v6z" :fill="arrowColor"/></svg>
      </div>
    </div>
  </div>

  <!-- Text editing popup -->
  <AnnotationPopup
    v-if="editingPlacement"
    :element="placementLabel(editingPlacement)"
    :placeholder="TEXT_PLACEHOLDERS[editingPlacement.type] || 'Label or content text'"
    :initial-value="editingPlacement.text ?? ''"
    :submit-label="editHadText ? 'Save' : 'Set'"
    :is-exiting="editExitingState"
    :light-mode="!isDarkMode"
    :style="editPopupStyle"
    :show-delete="editHadText"
    @submit="submitEdit"
    @cancel="dismissEdit"
    @delete="() => submitEdit('')"
  />

  <!-- Draw box (drag-to-place preview) -->
  <div
    v-if="drawBox"
    class="dm-draw-box"
    :style="{ left: `${drawBox.x}px`, top: `${drawBox.y}px`, width: `${drawBox.w}px`, height: `${drawBox.h}px` }"
    data-feedback-toolbar
  />

  <!-- Select box -->
  <div
    v-if="selectBox"
    class="dm-select-box"
    :style="{ left: `${selectBox.x}px`, top: `${selectBox.y}px`, width: `${selectBox.w}px`, height: `${selectBox.h}px` }"
    data-feedback-toolbar
  />

  <!-- Size indicator -->
  <div
    v-if="sizeIndicator"
    class="dm-size-indicator"
    :style="{ left: `${sizeIndicator.x}px`, top: `${sizeIndicator.y}px` }"
    data-feedback-toolbar
  >{{ sizeIndicator.text }}</div>

  <!-- Smart guides -->
  <div
    v-for="(g, i) in guides"
    :key="`${g.axis}-${g.pos}-${i}`"
    class="dm-guide-line"
    :style="g.axis === 'x'
      ? { position: 'fixed', left: `${g.pos}px`, top: 0, width: '1px', bottom: 0 }
      : { position: 'fixed', left: 0, top: `${g.pos - getScrollY()}px`, right: 0, height: '1px' }"
    data-feedback-toolbar
  />

  <!-- Placement annotation popup (right-click or marker click) -->
  <AnnotationPopup
    v-if="annotatingPlacement"
    :element="COMPONENT_MAP[annotatingPlacement.type]?.label || annotatingPlacement.type"
    :initial-value="annotatingPlacement.annotation?.text ?? ''"
    :submit-label="annotatingPlacement.annotation ? 'Update' : 'Add'"
    :show-delete="!!annotatingPlacement.annotation"
    placeholder="Describe the intent of this element..."
    :style="{ left: `${annotationPopupPos.x}px`, top: `${annotationPopupPos.y}px` }"
    data-annotation-popup
    @submit="(text: string) => handleAnnotationSave(text)"
    @delete="handleAnnotationDelete"
    @cancel="annotatingPlacement = null"
  />
</template>

<style scoped>
/* Protect stroke-based SVG icons from host page CSS overrides */
svg[fill="none"] {
  fill: none !important;
}

/* =============================================================================
   Overlay
   ============================================================================= */

.dm-overlay-exiting {
  opacity: 0 !important;
  transition: opacity 0.25s ease !important;
  pointer-events: none !important;
}

.dm-overlay {
  position: fixed;
  inset: 0;
  z-index: 99995;
  pointer-events: auto;
  cursor: default;
  animation: dm-overlay-fade-in 0.15s ease;

  --agd-stroke: rgba(59, 130, 246, 0.35);
  --agd-fill: rgba(59, 130, 246, 0.06);
  --agd-bar: rgba(59, 130, 246, 0.18);
  --agd-bar-strong: rgba(59, 130, 246, 0.28);
  --agd-text-3: rgba(255, 255, 255, 0.6);
  --agd-surface: #fff;

  &.dm-light {
    --agd-surface: #fff;
  }

  &:not(.dm-light) {
    --agd-surface: #141414;
  }

  &.dm-wireframe {
    --agd-stroke: rgba(249, 115, 22, 0.35);
    --agd-fill: rgba(249, 115, 22, 0.06);
    --agd-bar: rgba(249, 115, 22, 0.18);
    --agd-bar-strong: rgba(249, 115, 22, 0.28);
  }

  &.dm-placing {
    cursor: crosshair;
  }

  &.dm-passthrough {
    pointer-events: none;
  }
}

/* =============================================================================
   Placed Component
   ============================================================================= */

.dm-placement {
  position: absolute;
  border: 1.5px dashed rgba(59, 130, 246, 0.4);
  border-radius: 6px;
  background: rgba(59, 130, 246, 0.08);
  cursor: grab;
  transition: box-shadow 0.15s, border-color 0.15s, opacity 0.15s ease, transform 0.15s ease;
  user-select: none;
  pointer-events: auto;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.08);
  animation: dm-placement-enter 0.25s cubic-bezier(0.34, 1.2, 0.64, 1);

  &:active {
    cursor: grabbing;
  }

  &:hover {
    border-color: rgba(59, 130, 246, 0.5);
    background: rgba(59, 130, 246, 0.1);
    box-shadow: 0 2px 8px rgba(59, 130, 246, 0.12);
  }

  &.dm-selected {
    border-color: #3c82f7;
    border-style: solid;
    background: rgba(59, 130, 246, 0.1);
    box-shadow: 0 0 0 2px rgba(59, 130, 246, 0.15), 0 2px 8px rgba(59, 130, 246, 0.15);

    &:hover {
      box-shadow: 0 0 0 2px rgba(59, 130, 246, 0.15), 0 2px 8px rgba(59, 130, 246, 0.15);
    }
  }

  .dm-wireframe & {
    border-color: rgba(249, 115, 22, 0.4);
    background: rgba(249, 115, 22, 0.08);

    &:hover {
      border-color: rgba(249, 115, 22, 0.5);
      background: rgba(249, 115, 22, 0.1);
      box-shadow: 0 2px 8px rgba(249, 115, 22, 0.12);
    }

    &.dm-selected {
      border-color: #f97316;
      background: rgba(249, 115, 22, 0.1);
      box-shadow: 0 0 0 2px rgba(249, 115, 22, 0.15), 0 2px 8px rgba(249, 115, 22, 0.15);

      &:hover {
        box-shadow: 0 0 0 2px rgba(249, 115, 22, 0.15), 0 2px 8px rgba(249, 115, 22, 0.15);
      }
    }
  }

  &.dm-dragging {
    opacity: 0.85;
    z-index: 50;
  }

  &.dm-exiting {
    opacity: 0;
    transform: scale(0.97);
    pointer-events: none;
    animation: none;
    transition: opacity 0.2s ease, transform 0.2s cubic-bezier(0.32, 0.72, 0, 1);
  }
}

.dm-placement-content {
  width: 100%;
  height: 100%;
  overflow: hidden;
  pointer-events: none;
}

.dm-placement-label {
  position: absolute;
  top: -18px;
  left: 0;
  font-size: 10px;
  font-weight: 600;
  color: rgba(59, 130, 246, 0.7);
  white-space: nowrap;
  pointer-events: none;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  text-shadow: 0 0 4px rgba(255, 255, 255, 0.8), 0 0 8px rgba(255, 255, 255, 0.5);

  .dm-selected & {
    color: #3c82f7;
  }

  .dm-wireframe & {
    color: rgba(249, 115, 22, 0.7);
  }

  .dm-wireframe .dm-selected & {
    color: #f97316;
  }
}

.dm-placement-annotation {
  position: absolute;
  bottom: -18px;
  left: 0;
  right: 0;
  font-weight: 450;
  color: rgba(0, 0, 0, 0.5);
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

  &.dm-annotation-visible {
    opacity: 1;
    transform: translateY(0);
  }
}

/* =============================================================================
   Resize Handles (corner dots)
   ============================================================================= */

.dm-handle {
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

  .dm-placement:hover &,
  .dm-placement:active &,
  .dm-selected & {
    opacity: 1;
    transform: scale(1);
    pointer-events: auto;
  }

  .dm-wireframe & {
    border-color: #f97316;
  }
}

.dm-handle-nw { top: -4px; left: -4px; cursor: nw-resize; }
.dm-handle-ne { top: -4px; right: -4px; cursor: ne-resize; }
.dm-handle-se { bottom: -4px; right: -4px; cursor: se-resize; }
.dm-handle-sw { bottom: -4px; left: -4px; cursor: sw-resize; }

/* Hide midpoint dot handles (replaced by edge bars) */
.dm-handle-n, .dm-handle-e, .dm-handle-s, .dm-handle-w { opacity: 0 !important; pointer-events: none !important; }

/* =============================================================================
   Edge Resize Bars (wide hit areas + arrow indicators)
   ============================================================================= */

.dm-edge-handle {
  position: absolute;
  z-index: 11;
  display: flex;
  align-items: center;
  justify-content: center;

  /* Pill indicator */
  &::after {
    content: "";
    position: absolute;
    border-radius: 4px;
    background: #3c82f7;

    .dm-wireframe & {
      background: #f97316;
    }
    opacity: 0;
    transition: opacity 0.1s ease, transform 0.1s ease;
    transform: scale(0.8);
  }

  &:hover::after {
    opacity: 0.85;
    transform: scale(1);
  }

  /* Arrow icon */
  svg {
    position: relative;
    z-index: 1;
    opacity: 0;
    transition: opacity 0.1s ease;
    filter: drop-shadow(0 0 2px var(--agd-surface));
  }

  &:hover svg {
    opacity: 1;
  }
}

/* Horizontal edges (top/bottom) — full width, 12px tall */
.dm-edge-n, .dm-edge-s {
  left: 12px;
  right: 12px;
  height: 12px;
  cursor: n-resize;

  &::after {
    width: 24px;
    height: 4px;
  }
}

.dm-edge-n { top: -6px; }
.dm-edge-s { bottom: -6px; cursor: s-resize; }

/* Vertical edges (left/right) — full height, 12px wide */
.dm-edge-e, .dm-edge-w {
  top: 12px;
  bottom: 12px;
  width: 12px;
  cursor: e-resize;

  &::after {
    width: 4px;
    height: 24px;
  }
}

.dm-edge-e { right: -6px; }
.dm-edge-w { left: -6px; cursor: w-resize; }

/* =============================================================================
   Delete Button
   ============================================================================= */

.dm-delete-button {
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

  .dm-placement:hover &,
  .dm-selected & {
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

  .dm-overlay:not(.dm-light) & {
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
   Draw Box (drag-to-place preview)
   ============================================================================= */

.dm-draw-box {
  position: fixed;
  pointer-events: none;
  z-index: 99996;
  border: 2px solid #3c82f7;
  border-radius: 6px;
  background: rgba(59, 130, 246, 0.15);
}

/* =============================================================================
   Selection Box
   ============================================================================= */

.dm-select-box {
  position: fixed;
  pointer-events: none;
  z-index: 99996;
  border: 1px dashed #3c82f7;
  background: rgba(59, 130, 246, 0.08);
  border-radius: 2px;
}

/* =============================================================================
   Size Indicator
   ============================================================================= */

.dm-size-indicator {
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

.dm-guide-line {
  pointer-events: none;
  z-index: 100001;
  background: #f0f;
  opacity: 0.5;
}

/* =============================================================================
   Animations
   ============================================================================= */

@keyframes dm-placement-enter {
  from { opacity: 0; transform: scale(0.85); }
  to { opacity: 1; transform: scale(1); }
}

@keyframes dm-overlay-fade-in {
  from { opacity: 0; }
  to { opacity: 1; }
}
</style>
