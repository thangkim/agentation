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
import styles from '../styles/design-mode.module.scss'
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
  if (target.closest(`.${styles.placement}`)) return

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
  if (target.closest(`.${styles.handle}`) || target.closest(`.${styles.deleteButton}`)) return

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
</script>

<template>
  <!-- Overlay -->
  <div
    ref="overlayRef"
    :class="[
      styles.overlay,
      !isDarkMode ? styles.light : '',
      activeComponent ? styles.placing : '',
      passthrough ? styles.passthrough : '',
      exiting ? styles.overlayExiting : '',
      wireframe ? styles.wireframe : '',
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
        styles.placement,
        selectedIds.has(p.id) ? styles.selected : '',
        exitingIds.has(p.id) ? styles.exiting : '',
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
      <span :class="styles.placementLabel">{{ placementLabel(p) }}</span>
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
      <span :class="[styles.placementAnnotation, p.text ? styles.annotationVisible : '']">{{ getAnnotationText(p) }}</span>
      <div :class="styles.placementContent">
        <DesignSkeletons :type="p.type" :width="p.width" :height="p.height" :text="p.text" />
      </div>

      <!-- Delete button -->
      <div
        :class="styles.deleteButton"
        @mousedown.stop
        @click="() => handleDelete(p.id)"
      >✕</div>

      <!-- Corner resize handles -->
      <div
        v-for="dir in cornerHandles"
        :key="dir"
        :class="[styles.handle, (styles as any)[`handle${dir.charAt(0).toUpperCase()}${dir.slice(1)}`]]"
        @mousedown="(e: MouseEvent) => handleResizeMouseDown(e, p.id, dir)"
      />
      <!-- Edge resize bars -->
      <div :class="[styles.edgeHandle, styles.edgeN]" @mousedown="(e: MouseEvent) => handleResizeMouseDown(e, p.id, 'n')">
        <svg width="8" height="6" viewBox="0 0 8 6" fill="none"><path d="M4 0.5L1 4.5h6z" :fill="arrowColor"/></svg>
      </div>
      <div :class="[styles.edgeHandle, styles.edgeE]" @mousedown="(e: MouseEvent) => handleResizeMouseDown(e, p.id, 'e')">
        <svg width="6" height="8" viewBox="0 0 6 8" fill="none"><path d="M5.5 4L1.5 1v6z" :fill="arrowColor"/></svg>
      </div>
      <div :class="[styles.edgeHandle, styles.edgeS]" @mousedown="(e: MouseEvent) => handleResizeMouseDown(e, p.id, 's')">
        <svg width="8" height="6" viewBox="0 0 8 6" fill="none"><path d="M4 5.5L1 1.5h6z" :fill="arrowColor"/></svg>
      </div>
      <div :class="[styles.edgeHandle, styles.edgeW]" @mousedown="(e: MouseEvent) => handleResizeMouseDown(e, p.id, 'w')">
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
    :class="styles.drawBox"
    :style="{ left: `${drawBox.x}px`, top: `${drawBox.y}px`, width: `${drawBox.w}px`, height: `${drawBox.h}px` }"
    data-feedback-toolbar
  />

  <!-- Select box -->
  <div
    v-if="selectBox"
    :class="styles.selectBox"
    :style="{ left: `${selectBox.x}px`, top: `${selectBox.y}px`, width: `${selectBox.w}px`, height: `${selectBox.h}px` }"
    data-feedback-toolbar
  />

  <!-- Size indicator -->
  <div
    v-if="sizeIndicator"
    :class="styles.sizeIndicator"
    :style="{ left: `${sizeIndicator.x}px`, top: `${sizeIndicator.y}px` }"
    data-feedback-toolbar
  >{{ sizeIndicator.text }}</div>

  <!-- Smart guides -->
  <div
    v-for="(g, i) in guides"
    :key="`${g.axis}-${g.pos}-${i}`"
    :class="styles.guideLine"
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
