<script setup lang="ts">
// =============================================================================
// FloatingAnchoredMenu — teleported floating listbox anchored to a trigger.
//
// Shared chrome for popovers that should float over a parent popup instead of
// expanding it (HandoffSectionTypePicker, HandoffPropertyPicker, future
// pickers, …). The trigger button stays where the caller renders it; this
// component handles:
//   - Teleport to <body> + fixed positioning under the anchor's bounding rect
//   - Live rect tracking via the rAF registry (follows scroll/resize)
//   - Open/close lifecycle, blur-to-close, Escape-to-close
//   - Roving-focus keyboard nav: ArrowUp/Down, Enter to select, Esc to close
//   - Dark surface + entrance transition
//
// Callers slot their own row markup (with whatever shape they need) and use
// `select(idx)` / `setFocusedIndex(idx)` from slot props to wire mouse events.
// Row count is passed in so keyboard nav knows how many rows exist without
// having to introspect slot content.
//
// Falls back to legacy `position: absolute` (relative to parent) when no
// `anchorEl` is supplied — keeps backward compatibility for cases that don't
// have the overflow problem.
// =============================================================================

import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import type { CSSProperties } from 'vue'
import { register } from '../measurement/composables/use-live-element-tracking'
import type { Rect } from '../measurement/types'

const props = defineProps<{
  open: boolean
  /** Row count — drives keyboard wrap-around and "auto-close when empty". */
  rowCount: number
  /**
   * Trigger element (typically the button that toggled the menu open).
   * When provided, the menu teleports to <body> and anchors fixed-position
   * under it. Without it, falls back to absolute positioning under the
   * nearest positioned ancestor (legacy behaviour).
   */
  anchorEl?: HTMLElement | null
  /** Listbox aria-label for screen readers. */
  ariaLabel?: string
  /** Initial focused row when the menu opens. Defaults to 0. */
  initialFocusIndex?: number
  /**
   * Pixel offset between the bottom of the anchor and the top of the menu.
   * Defaults to 4.
   */
  offset?: number
  /**
   * When true, the menu auto-closes if `rowCount` drops to 0 (rapid-pick
   * scenarios). Defaults to true.
   */
  autoCloseWhenEmpty?: boolean
}>()

const emit = defineEmits<{
  'update:open': [open: boolean]
  select: [index: number]
}>()

// ---------------------------------------------------------------------------
// Focus + menu root
// ---------------------------------------------------------------------------

const listRef = ref<HTMLUListElement | null>(null)
const menuRef = ref<HTMLDivElement | null>(null)
const focusedIndex = ref(0)

function setFocusedIndex(i: number) {
  focusedIndex.value = i
}

// ---------------------------------------------------------------------------
// Anchor tracking — keeps fixed-position coords in sync with scroll/resize.
// ---------------------------------------------------------------------------

const MENU_ID = `floating-menu-${Math.random().toString(36).slice(2, 8)}`
const anchorRect = ref<Rect | null>(null)
let unregister: (() => void) | null = null

function startTracking() {
  if (unregister || !props.anchorEl) return
  unregister = register(
    MENU_ID,
    () => (props.open ? props.anchorEl ?? null : null),
    (r) => { anchorRect.value = r },
  )
}

function stopTracking() {
  if (!unregister) return
  unregister()
  unregister = null
  anchorRect.value = null
}

onBeforeUnmount(() => {
  stopTracking()
  stopOutsideListener()
})

// ---------------------------------------------------------------------------
// Click-outside — @blur on the listbox only fires when focus moves. Clicking
// on whitespace (a non-focusable element) doesn't move focus, so the menu
// would otherwise stay open forever. Attach a document-level mousedown
// listener while open and close when the click lands outside the menu AND
// outside the anchor (clicks on the anchor are the trigger's own toggle).
// ---------------------------------------------------------------------------

let outsideListener: ((e: MouseEvent) => void) | null = null

function startOutsideListener() {
  if (outsideListener || typeof document === 'undefined') return
  outsideListener = (e: MouseEvent) => {
    const target = e.target as Node | null
    if (!target) return
    if (menuRef.value && menuRef.value.contains(target)) return
    if (props.anchorEl && props.anchorEl.contains(target)) return
    emit('update:open', false)
  }
  // Capture phase so we react before app-level click handlers consume the
  // event (e.g. the popover's own @click.stop).
  document.addEventListener('mousedown', outsideListener, { capture: true })
}

function stopOutsideListener() {
  if (!outsideListener) return
  document.removeEventListener('mousedown', outsideListener, { capture: true })
  outsideListener = null
}

const useTeleport = computed(() => !!props.anchorEl)

const teleportStyle = computed<CSSProperties | null>(() => {
  if (!useTeleport.value) return null
  const r = anchorRect.value
  // Hide until we have a rect — avoids a one-frame flash at the wrong origin
  // before the first rAF tick lands.
  if (!r) return { position: 'fixed', visibility: 'hidden' }
  return {
    position: 'fixed',
    top: `${r.top + r.height + (props.offset ?? 4)}px`,
    left: `${r.left}px`,
    zIndex: '100010',
  }
})

// ---------------------------------------------------------------------------
// Open / focus lifecycle
// ---------------------------------------------------------------------------

watch(
  () => props.open,
  (isOpen) => {
    if (isOpen) {
      focusedIndex.value = props.initialFocusIndex ?? 0
      startTracking()
      // Defer outside-listener attachment by a tick so the very same
      // mousedown that opened the menu (on the trigger button) doesn't
      // immediately close it via capture-phase callback.
      nextTick(() => {
        startOutsideListener()
        listRef.value?.focus()
      })
    } else {
      stopTracking()
      stopOutsideListener()
    }
  },
)

watch(
  () => props.rowCount,
  (n) => {
    if (!props.open) return
    if (n === 0 && (props.autoCloseWhenEmpty ?? true)) {
      emit('update:open', false)
      return
    }
    if (n > 0 && focusedIndex.value > n - 1) {
      focusedIndex.value = n - 1
    }
  },
)

// ---------------------------------------------------------------------------
// Keyboard
// ---------------------------------------------------------------------------

function onKeydown(e: KeyboardEvent) {
  if (!props.open || props.rowCount === 0) return
  if (e.key === 'ArrowDown') {
    e.preventDefault()
    focusedIndex.value = (focusedIndex.value + 1) % props.rowCount
  } else if (e.key === 'ArrowUp') {
    e.preventDefault()
    focusedIndex.value = (focusedIndex.value - 1 + props.rowCount) % props.rowCount
  } else if (e.key === 'Enter') {
    e.preventDefault()
    emit('select', focusedIndex.value)
  } else if (e.key === 'Escape') {
    e.preventDefault()
    emit('update:open', false)
  }
}

function select(index: number) {
  emit('select', index)
}
</script>

<template>
  <Teleport to="body" :disabled="!useTeleport">
    <Transition name="floating-menu-fade">
      <div
        v-if="open"
        ref="menuRef"
        class="floating-menu"
        :class="{ 'is-teleported': useTeleport }"
        :style="teleportStyle ?? undefined"
        data-agentation-root
        @click.stop
      >
        <ul
          ref="listRef"
          class="floating-menu-list"
          role="listbox"
          :aria-label="ariaLabel"
          tabindex="0"
          @keydown="onKeydown"
        >
          <slot
            :focused-index="focusedIndex"
            :set-focused-index="setFocusedIndex"
            :select="select"
          />
        </ul>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.floating-menu {
  /* Non-teleport fallback — :style overrides these when anchorEl is set. */
  position: absolute;
  top: calc(100% + 4px);
  left: 0;
  z-index: 10;
  min-width: 160px;
  background: #242424;
  border-radius: var(--ag-radius-lg, 8px);
  box-shadow:
    0 4px 16px rgb(0 0 0 / 0.4),
    0 0 0 1px rgb(255 255 255 / 0.08);
  overflow: hidden;
}

.floating-menu-list {
  list-style: none;
  margin: 0;
  padding: 4px;
  outline: none;
  max-height: 240px;
  overflow-y: auto;
}

.floating-menu-fade-enter-active,
.floating-menu-fade-leave-active {
  transition:
    opacity var(--ag-duration-fast, 150ms) ease,
    transform var(--ag-duration-fast, 150ms) ease;
}

.floating-menu-fade-enter-from,
.floating-menu-fade-leave-to {
  opacity: 0;
  transform: translateY(-4px) scale(0.97);
}

/* --- Light theme override --- */
[data-agentation-theme='light'] .floating-menu {
  background: #fff;
  box-shadow:
    0 4px 16px rgb(0 0 0 / 0.12),
    0 0 0 1px rgb(0 0 0 / 0.08);
}
</style>
