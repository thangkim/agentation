<script setup lang="ts">
// =============================================================================
// SliderControl — Rubber-band slider (1:1 port from Dialkit Slider.tsx)
// Features: rubber-band physics, spring snap, click-vs-drag, hover-to-edit
// =============================================================================

import { ref, computed, watch, onMounted, onUnmounted } from 'vue'
import { Motion, useMotionValue, useTransform, animate } from 'motion-v'

const props = withDefaults(defineProps<{
  label: string
  modelValue: number
  min?: number
  max?: number
  step?: number
  unit?: string
}>(), {
  min: 0,
  max: 1,
  step: 0.01,
})

const emit = defineEmits<{
  'update:modelValue': [value: number]
}>()

// Constants (from Dialkit)
const CLICK_THRESHOLD = 3
const DEAD_ZONE = 32
const MAX_CURSOR_RANGE = 200
const MAX_STRETCH = 8

// Refs
const wrapperRef = ref<HTMLDivElement | null>(null)
const trackRef = ref<HTMLDivElement | null>(null)
const inputRef = ref<HTMLInputElement | null>(null)
const labelRef = ref<HTMLSpanElement | null>(null)
const valueSpanRef = ref<HTMLSpanElement | null>(null)

// State
const isInteracting = ref(false)
const isDragging = ref(false)
const isHovered = ref(false)
const isValueHovered = ref(false)
const isValueEditable = ref(false)
const showInput = ref(false)
const inputValue = ref('')

// Pointer tracking refs
let pointerDownPos: { x: number; y: number } | null = null
let isClickRef = true
let animRef: ReturnType<typeof animate> | null = null
let wrapperRectRef: DOMRect | null = null
let scaleRef = 1
let hoverTimeoutRef: ReturnType<typeof setTimeout> | null = null

// Computed
const percentage = computed(() => ((props.modelValue - props.min) / (props.max - props.min)) * 100)
const isActive = computed(() => isInteracting.value || isHovered.value)

// Motion values
const fillPercent = useMotionValue(percentage.value)
const rubberStretchPx = useMotionValue(0)

const fillWidth = useTransform(fillPercent, (pct) => `${pct}%`)
const handleLeft = useTransform(fillPercent, (pct) => `max(5px, calc(${pct}% - 9px))`)
const rubberBandWidth = useTransform(rubberStretchPx, (stretch) => `calc(100% + ${Math.abs(stretch)}px)`)
const rubberBandX = useTransform(rubberStretchPx, (stretch) => stretch < 0 ? stretch : 0)

// Sync from props when not interacting
watch(percentage, (pct) => {
  if (!isInteracting.value && !animRef) {
    fillPercent.jump(pct)
  }
})

// Utility functions
function decimalsForStep(step: number): number {
  const s = step.toString()
  const dot = s.indexOf('.')
  return dot === -1 ? 0 : s.length - dot - 1
}

function roundValue(val: number, step: number): number {
  const raw = Math.round(val / step) * step
  return parseFloat(raw.toFixed(decimalsForStep(step)))
}

function snapToDecile(rawValue: number, min: number, max: number): number {
  const normalized = (rawValue - min) / (max - min)
  const nearest = Math.round(normalized * 10) / 10
  if (Math.abs(normalized - nearest) <= 0.03125) {
    return min + nearest * (max - min)
  }
  return rawValue
}

function positionToValue(clientX: number): number {
  const rect = wrapperRectRef
  if (!rect) return props.modelValue
  const screenX = clientX - rect.left
  const sceneX = screenX / scaleRef
  const nativeWidth = wrapperRef.value ? wrapperRef.value.offsetWidth : rect.width
  const percent = Math.max(0, Math.min(1, sceneX / nativeWidth))
  const rawValue = props.min + percent * (props.max - props.min)
  return Math.max(props.min, Math.min(props.max, rawValue))
}

function percentFromValue(v: number): number {
  return ((v - props.min) / (props.max - props.min)) * 100
}

function computeRubberStretch(clientX: number, sign: number): number {
  const rect = wrapperRectRef
  if (!rect) return 0
  const distancePast = sign < 0 ? rect.left - clientX : clientX - rect.right
  const overflow = Math.max(0, distancePast - DEAD_ZONE)
  return sign * MAX_STRETCH * Math.sqrt(Math.min(overflow / MAX_CURSOR_RANGE, 1.0))
}

// Pointer handlers
function handlePointerDown(e: PointerEvent) {
  if (showInput.value) return
  e.preventDefault()
  ;(e.target as HTMLElement).setPointerCapture(e.pointerId)
  pointerDownPos = { x: e.clientX, y: e.clientY }
  isClickRef = true
  isInteracting.value = true

  if (wrapperRef.value) {
    wrapperRectRef = wrapperRef.value.getBoundingClientRect()
    const nativeWidth = wrapperRef.value.offsetWidth
    scaleRef = wrapperRectRef.width / nativeWidth
  }
}

function handlePointerMove(e: PointerEvent) {
  if (!isInteracting.value || !pointerDownPos) return

  const dx = e.clientX - pointerDownPos.x
  const dy = e.clientY - pointerDownPos.y
  const distance = Math.sqrt(dx * dx + dy * dy)

  if (isClickRef && distance > CLICK_THRESHOLD) {
    isClickRef = false
    isDragging.value = true
  }

  if (!isClickRef) {
    const rect = wrapperRectRef
    if (rect) {
      if (e.clientX < rect.left) {
        rubberStretchPx.jump(computeRubberStretch(e.clientX, -1))
      } else if (e.clientX > rect.right) {
        rubberStretchPx.jump(computeRubberStretch(e.clientX, 1))
      } else {
        rubberStretchPx.jump(0)
      }
    }

    const newValue = positionToValue(e.clientX)
    const newPct = percentFromValue(newValue)
    if (animRef) {
      animRef.stop()
      animRef = null
    }
    fillPercent.jump(newPct)
    emit('update:modelValue', roundValue(newValue, props.step))
  }
}

function handlePointerUp(e: PointerEvent) {
  if (!isInteracting.value) return

  if (isClickRef) {
    const rawValue = positionToValue(e.clientX)
    const discreteSteps = (props.max - props.min) / props.step
    const snappedValue = discreteSteps <= 10
      ? Math.max(props.min, Math.min(props.max, props.min + Math.round((rawValue - props.min) / props.step) * props.step))
      : snapToDecile(rawValue, props.min, props.max)

    const newPct = percentFromValue(snappedValue)

    if (animRef) {
      animRef.stop()
    }
    animRef = animate(fillPercent, newPct, {
      type: 'spring',
      stiffness: 300,
      damping: 25,
      mass: 0.8,
      onComplete: () => { animRef = null },
    })
    emit('update:modelValue', roundValue(snappedValue, props.step))
  }

  // Spring rubber band back
  if (rubberStretchPx.get() !== 0) {
    animate(rubberStretchPx, 0, {
      type: 'spring',
      visualDuration: 0.35,
      bounce: 0.15,
    })
  }

  isInteracting.value = false
  isDragging.value = false
  pointerDownPos = null
}

// Value hover delay for editable state
watch(isValueHovered, (hovered) => {
  if (hovered && !showInput.value && !isValueEditable.value) {
    hoverTimeoutRef = setTimeout(() => {
      isValueEditable.value = true
    }, 800)
  } else if (!hovered && !showInput.value) {
    if (hoverTimeoutRef) {
      clearTimeout(hoverTimeoutRef)
      hoverTimeoutRef = null
    }
    isValueEditable.value = false
  }
})

// Focus input when it appears
watch(showInput, (show) => {
  if (show && inputRef.value) {
    inputRef.value.focus()
    inputRef.value.select()
  }
})

function handleInputChange(e: Event) {
  inputValue.value = (e.target as HTMLInputElement).value
}

function handleInputSubmit() {
  const parsed = parseFloat(inputValue.value)
  if (!isNaN(parsed)) {
    const clamped = Math.max(props.min, Math.min(props.max, parsed))
    emit('update:modelValue', roundValue(clamped, props.step))
  }
  showInput.value = false
  isValueHovered.value = false
  isValueEditable.value = false
}

function handleValueClick(e: MouseEvent) {
  if (isValueEditable.value) {
    e.stopPropagation()
    e.preventDefault()
    showInput.value = true
    inputValue.value = props.modelValue.toFixed(decimalsForStep(props.step))
  }
}

function handleInputKeyDown(e: KeyboardEvent) {
  if (e.key === 'Enter') {
    handleInputSubmit()
  } else if (e.key === 'Escape') {
    showInput.value = false
    isValueHovered.value = false
  }
}

const displayValue = computed(() => props.modelValue.toFixed(decimalsForStep(props.step)))

// Handle opacity calculations
const HANDLE_BUFFER = 8
const LABEL_CSS_LEFT = 10
const VALUE_CSS_RIGHT = 10

const handleOpacity = computed(() => {
  let leftThreshold = 30
  let rightThreshold = 78
  const trackWidth = wrapperRef.value?.offsetWidth
  if (trackWidth && trackWidth > 0) {
    if (labelRef.value) {
      leftThreshold = ((LABEL_CSS_LEFT + labelRef.value.offsetWidth + HANDLE_BUFFER) / trackWidth) * 100
    }
    if (valueSpanRef.value) {
      rightThreshold = ((trackWidth - VALUE_CSS_RIGHT - valueSpanRef.value.offsetWidth - HANDLE_BUFFER) / trackWidth) * 100
    }
  }
  const valueDodge = percentage.value < leftThreshold || percentage.value > rightThreshold

  if (!isActive.value) return 0
  if (valueDodge) return 0.1
  if (isDragging.value) return 0.9
  return 0.5
})

const valueDodge = computed(() => {
  let leftThreshold = 30
  let rightThreshold = 78
  const trackWidth = wrapperRef.value?.offsetWidth
  if (trackWidth && trackWidth > 0) {
    if (labelRef.value) {
      leftThreshold = ((LABEL_CSS_LEFT + labelRef.value.offsetWidth + HANDLE_BUFFER) / trackWidth) * 100
    }
    if (valueSpanRef.value) {
      rightThreshold = ((trackWidth - VALUE_CSS_RIGHT - valueSpanRef.value.offsetWidth - HANDLE_BUFFER) / trackWidth) * 100
    }
  }
  return percentage.value < leftThreshold || percentage.value > rightThreshold
})

const fillBackground = computed(() =>
  isActive.value ? 'rgba(255, 255, 255, 0.08)' : 'rgba(255, 255, 255, 0.05)'
)

// Hash marks
const hashMarks = computed(() => {
  const discreteSteps = (props.max - props.min) / props.step
  if (discreteSteps <= 10) {
    return Array.from({ length: discreteSteps - 1 }, (_, i) => {
      const pct = ((i + 1) * props.step) / (props.max - props.min) * 100
      return { key: i, left: `${pct}%` }
    })
  }
  return Array.from({ length: 9 }, (_, i) => {
    const pct = (i + 1) * 10
    return { key: i, left: `${pct}%` }
  })
})

onUnmounted(() => {
  if (hoverTimeoutRef) {
    clearTimeout(hoverTimeoutRef)
  }
  // Cleanup animation ref to prevent memory leak
  if (animRef) {
    animRef.stop()
    animRef = null
  }
})
</script>

<template>
  <div ref="wrapperRef" class="slider-wrapper" data-ag-pointer-gestures>
    <Motion
      ref="trackRef"
      tag="div"
      :class="['slider', isActive ? 'slider-active' : '']"
      :style="{ width: rubberBandWidth, x: rubberBandX }"
      @pointerdown="handlePointerDown"
      @pointermove="handlePointerMove"
      @pointerup="handlePointerUp"
      @mouseenter="isHovered = true"
      @mouseleave="isHovered = false"
    >
      <div class="slider-hashmarks">
        <div
          v-for="mark in hashMarks"
          :key="mark.key"
          class="slider-hashmark"
          :style="{ left: mark.left }"
        />
      </div>

      <Motion
        tag="div"
        class="slider-fill"
        :style="{
          background: fillBackground,
          width: fillWidth,
          transition: 'background 0.15s',
        }"
      />

      <Motion
        tag="div"
        class="slider-handle"
        :style="{
          left: handleLeft,
          y: '-50%',
          background: 'rgba(255, 255, 255, 0.9)',
        }"
        :animate="{
          opacity: handleOpacity,
          scaleX: isActive ? 1 : 0.25,
          scaleY: isActive && valueDodge ? 0.75 : 1,
        }"
        :transition="{
          scaleX: { type: 'spring', visualDuration: 0.25, bounce: 0.15 },
          scaleY: { type: 'spring', visualDuration: 0.2, bounce: 0.1 },
          opacity: { duration: 0.15 },
        }"
      />

      <span ref="labelRef" class="slider-label">{{ label }}</span>

      <input
        v-if="showInput"
        ref="inputRef"
        type="text"
        class="slider-input"
        :value="inputValue"
        @input="handleInputChange"
        @keydown="handleInputKeyDown"
        @blur="handleInputSubmit"
        @click.stop
        @mousedown.stop
      />
      <span
        v-else
        ref="valueSpanRef"
        :class="['slider-value', isValueEditable ? 'slider-value-editable' : '']"
        :style="{ cursor: isValueEditable ? 'text' : 'default' }"
        @mouseenter="isValueHovered = true"
        @mouseleave="isValueHovered = false"
        @click="handleValueClick"
        @mousedown.stop="isValueEditable && $event.stopPropagation()"
      >
        {{ displayValue }}
      </span>
    </Motion>
  </div>
</template>

<style scoped>
.slider-wrapper {
  position: relative;
  height: var(--cp-row-height);
}

.slider {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  cursor: pointer;
  user-select: none;
  overflow: hidden;
  background: var(--cp-surface);
  border-radius: var(--cp-radius);
  touch-action: none;
}

.slider-hashmarks {
  position: absolute;
  inset: 0;
  pointer-events: none;
}

.slider-hashmark {
  position: absolute;
  top: 50%;
  width: 1px;
  height: 8px;
  border-radius: 999px;
  transform: translateX(-50%) translateY(-50%);
  background: rgba(255, 255, 255, 0);
  transition: background 200ms;
}

.slider-active .slider-hashmark {
  background: rgba(255, 255, 255, 0.15);
}

.slider-active .slider-value {
  color: #fff;
}

.slider-fill {
  position: absolute;
  top: 0;
  bottom: 0;
  left: 0;
  transition: background 0.15s;
  pointer-events: none;
}

.slider-handle {
  position: absolute;
  top: 50%;
  width: 3px;
  height: 20px;
  border-radius: 999px;
  pointer-events: none;
}

.slider-label {
  position: absolute;
  left: 10px;
  top: 50%;
  transform: translateY(calc(-50% - 0.5px));
  font-size: 13px;
  font-weight: 500;
  color: var(--cp-text-label);
  pointer-events: none;
  transition: color 0.15s;
}

.slider-value {
  position: absolute;
  right: 10px;
  top: 50%;
  transform: translateY(calc(-50% + 0.5px));
  font-size: 13px;
  font-weight: 500;
  font-family: ui-monospace, 'SF Mono', 'Courier New', monospace;
  color: var(--cp-text-label);
  pointer-events: auto;
  transition: color 0.15s, border-color 0.15s;
  border-bottom: 1px solid transparent;
  padding-bottom: 1px;
}

.slider-value-editable {
  border-bottom-color: var(--cp-text-label);
}

.slider-input {
  position: absolute;
  right: 10px;
  top: 50%;
  transform: translateY(-50%);
  width: 4ch;
  min-width: 3ch;
  max-width: 6ch;
  font-size: 13px;
  font-weight: 500;
  font-family: ui-monospace, 'SF Mono', 'Courier New', monospace;
  color: var(--cp-text-label);
  background: transparent;
  border: none;
  border-bottom: 1px solid var(--cp-text-label);
  padding: 0 0 1px 0;
  outline: none;
  text-align: right;

  &:focus {
    color: #fff;
  }
}
</style>
