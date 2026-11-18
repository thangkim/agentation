<script setup lang="ts">
// =============================================================================
// SelectControl — Dropdown select with portal (1:1 port from Dialkit SelectControl.tsx)
// =============================================================================

import { ref, computed, watch, onMounted, onUnmounted, nextTick } from 'vue'
import { Motion, AnimatePresence } from 'motion-v'

/**
 * hint: secondary text shown in the dropdown only (e.g. a token's resolved value).
 * disabled: a muted line that can't be picked (a note or the reason a list is empty).
 */
type SelectOption = string | { value: string; label: string; hint?: string; disabled?: boolean }

const props = defineProps<{
  label: string
  modelValue: string
  options: SelectOption[]
  /** Adds a filter input above the options — for long lists like design tokens */
  searchable?: boolean
  /** Blue dot: the value was edited in this session */
  edited?: boolean
  /** Shown muted in the trigger when no option matches the value */
  placeholder?: string
}>()

const emit = defineEmits<{
  'update:modelValue': [value: string]
}>()

const DROPDOWN_MAX_HEIGHT = 320

const isOpen = ref(false)
const triggerRef = ref<HTMLButtonElement | null>(null)
const dropdownRef = ref<HTMLDivElement | null>(null)
const searchInputRef = ref<HTMLInputElement | null>(null)
const searchQuery = ref('')
const pos = ref<{ top: number; left: number; width: number; above: boolean } | null>(null)

type NormalizedOption = { value: string; label: string; hint?: string; disabled?: boolean }

const normalized = computed<NormalizedOption[]>(() => {
  return props.options.map((opt) =>
    typeof opt === 'string' ? { value: opt, label: opt } : opt
  )
})

const selectedOption = computed(() => {
  return normalized.value.find((o) => o.value === props.modelValue && !o.disabled)
})

const showPlaceholder = computed(() => !selectedOption.value && !!props.placeholder)

// Notes stay put while filtering; only pickable options are matched
const filteredOptions = computed(() => {
  if (!props.searchable || !searchQuery.value.trim()) return normalized.value
  const query = searchQuery.value.trim().toLowerCase()
  return normalized.value.filter((o) =>
    o.disabled || o.label.toLowerCase().includes(query) || o.hint?.toLowerCase().includes(query),
  )
})

const noResults = computed(() => props.searchable && !filteredOptions.value.some((o) => !o.disabled))

function updatePos() {
  const el = triggerRef.value
  if (!el) return
  const rect = el.getBoundingClientRect()
  // Estimate dropdown height: 8px padding + 36px per option, capped by max-height in CSS
  const dropdownHeight = Math.min(8 + normalized.value.length * 36, DROPDOWN_MAX_HEIGHT)
  const spaceBelow = window.innerHeight - rect.bottom - 4
  const above = spaceBelow < dropdownHeight && rect.top > spaceBelow
  pos.value = {
    top: above ? rect.top - 4 : rect.bottom + 4,
    left: rect.left,
    width: rect.width,
    above,
  }
}

// Position dropdown when opening
watch(isOpen, (open) => {
  if (open) {
    searchQuery.value = ''
    nextTick(() => {
      updatePos()
      nextTick(() => {
        const root = (dropdownRef.value as unknown as { $el?: HTMLElement } | null)?.$el ?? (dropdownRef.value as HTMLElement | null)
        if (props.searchable) {
          searchInputRef.value?.focus()
        } else {
          root?.querySelector?.('[data-selected="true"]')?.scrollIntoView({ block: 'nearest' })
        }
      })
    })
  }
})

// Close on click outside
function handleClickOutside(e: MouseEvent) {
  const target = e.target as Node
  if (
    triggerRef.value && !triggerRef.value.contains(target) &&
    dropdownRef.value && !dropdownRef.value.contains(target)
  ) {
    isOpen.value = false
  }
}

onMounted(() => {
  document.addEventListener('mousedown', handleClickOutside)
})

onUnmounted(() => {
  document.removeEventListener('mousedown', handleClickOutside)
})

function handleSelect(value: string) {
  emit('update:modelValue', value)
  isOpen.value = false
}

// Expose window.innerHeight for template use (TS doesn't recognize window in SFC templates)
const windowInnerHeight = computed(() => typeof window !== 'undefined' ? window.innerHeight : 0)
</script>

<template>
  <div class="select-row">
    <button
      ref="triggerRef"
      class="select-trigger"
      :data-open="String(isOpen)"
      :data-edited="edited || undefined"
      @click="isOpen = !isOpen"
    >
      <span class="select-label">{{ label }}</span>
      <div class="select-right">
        <span class="select-value" :data-placeholder="showPlaceholder || undefined">{{ selectedOption?.label ?? (showPlaceholder ? placeholder : modelValue) }}</span>
        <Motion
          tag="svg"
          class="select-chevron"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2.5"
          stroke-linecap="round"
          stroke-linejoin="round"
          :animate="{ rotate: isOpen ? 180 : 0 }"
          :transition="{ type: 'spring', visualDuration: 0.2, bounce: 0.15 }"
        >
          <path d="M6 9.5L12 15.5L18 9.5" />
        </Motion>
      </div>
    </button>

    <Teleport to="body">
      <AnimatePresence>
        <Motion
          v-if="isOpen && pos"
          ref="dropdownRef"
          tag="div"
          class="select-dropdown"
          :initial="{ opacity: 0, y: pos.above ? 8 : -8, scale: 0.95 }"
          :animate="{ opacity: 1, y: 0, scale: 1 }"
          :exit="{ opacity: 0, y: pos.above ? 8 : -8, scale: 0.95 }"
          :transition="{ type: 'spring', visualDuration: 0.15, bounce: 0 }"
          data-control-panel-dropdown
          :style="{
            position: 'fixed',
            left: `${pos.left}px`,
            width: `${pos.width}px`,
            ...(pos.above
              ? { bottom: `${windowInnerHeight - pos.top}px`, transformOrigin: 'bottom' }
              : { top: `${pos.top}px`, transformOrigin: 'top' }),
          }"
          @mousedown.stop
          @pointerdown.stop
        >
          <input
            v-if="searchable"
            ref="searchInputRef"
            v-model="searchQuery"
            type="text"
            class="select-search"
            placeholder="Search tokens..."
            @keydown.escape="isOpen = false"
          >
          <template v-for="option in filteredOptions" :key="option.value">
            <!-- Not a button: never focused, clicked or emitted -->
            <div v-if="option.disabled" class="select-note" aria-disabled="true">
              {{ option.label }}
            </div>
            <button
              v-else
              class="select-option"
              :data-selected="String(option.value === modelValue)"
              @click="handleSelect(option.value)"
            >
              <span class="select-option-label">{{ option.label }}</span>
              <span v-if="option.hint" class="select-option-hint">{{ option.hint }}</span>
            </button>
          </template>
          <p v-if="noResults" class="select-no-results">
            No matching tokens
          </p>
        </Motion>
      </AnimatePresence>
    </Teleport>
  </div>
</template>

<style scoped>
/* select-row is an empty wrapper rule in original SCSS */
.select-row {}

.select-trigger {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  width: 100%;
  height: var(--cp-row-height);
  padding: 0 6px 0 10px;
  font-family: inherit;
  font-size: 13px;
  font-weight: 500;
  color: var(--cp-text-secondary);
  background: var(--cp-surface);
  border: 1px solid var(--cp-border);
  border-radius: var(--cp-radius);
  cursor: pointer;
  transition: background 0.15s, border-color 0.15s;

  &:hover {
    background: var(--cp-surface-hover);
  }

  &[data-open="true"] {
    background: var(--cp-surface-active);
    border-color: var(--cp-border-hover);
  }

  &[data-edited]::before {
    content: '';
    position: absolute;
    left: 3px;
    top: 50%;
    width: 4px;
    height: 4px;
    margin-top: -2px;
    border-radius: 50%;
    background: var(--cp-accent);
  }
}

.select-label {
  font-size: 13px;
  font-weight: 500;
  color: var(--cp-text-secondary);
  flex-shrink: 0;
}

.select-right {
  display: flex;
  align-items: center;
  gap: 2px;
  min-width: 0;
}

.select-value {
  font-family: ui-monospace, 'SF Mono', 'Courier New', monospace;
  font-size: 13px;
  font-weight: 500;
  color: var(--cp-text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;

  &[data-placeholder] {
    color: var(--cp-text-label);
  }
}

.select-chevron {
  width: 20px;
  height: 20px;
  padding: 2px;
  box-sizing: border-box;
  flex-shrink: 0;
  opacity: 0.6;
}

/* Dropdown is teleported to body — use explicit colors (no CSS vars from parent) */
.select-dropdown {
  background: #1a1a1a;
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 6px;
  padding: 4px;
  max-height: 320px;
  overflow-y: auto;
  overscroll-behavior: contain;
  z-index: 200000;
  box-shadow: 0 4px 20px rgba(0, 0, 0, 0.4), 0 0 0 1px rgba(255, 255, 255, 0.05);
}

.select-option {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  width: 100%;
  padding: 8px 10px;
  font-family: system-ui, -apple-system, 'SF Pro Display', sans-serif;
  font-size: 13px;
  font-weight: 500;
  color: rgba(255, 255, 255, 0.5);
  background: transparent;
  border: none;
  border-radius: 6px;
  cursor: pointer;
  text-align: left;
  transition: background 0.15s, color 0.15s;

  &:hover {
    background: rgba(255, 255, 255, 0.1);
    color: rgba(255, 255, 255, 0.85);
  }

  &[data-selected="true"] {
    color: #fff;
    background: rgba(255, 255, 255, 0.15);
  }
}

.select-note {
  padding: 6px 10px;
  font-family: system-ui, -apple-system, 'SF Pro Display', sans-serif;
  font-size: 12px;
  line-height: 1.4;
  color: rgba(255, 255, 255, 0.35);
  cursor: default;
  user-select: none;
}

.select-option-label {
  /* The token's name stays readable; a long value hint gives way first. */
  flex-shrink: 0;
  max-width: 75%;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.select-option-hint {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  color: rgba(255, 255, 255, 0.35);
}

.select-search {
  width: 100%;
  padding: 6px 10px;
  margin-bottom: 4px;
  font-family: inherit;
  font-size: 13px;
  color: #fff;
  background: rgba(255, 255, 255, 0.06);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 6px;
  outline: none;

  &::placeholder {
    color: rgba(255, 255, 255, 0.35);
  }

  &:focus {
    border-color: rgba(255, 255, 255, 0.25);
  }
}

.select-no-results {
  padding: 8px 10px;
  font-size: 13px;
  color: rgba(255, 255, 255, 0.4);
  text-align: center;
}
</style>
