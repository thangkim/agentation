<script setup lang="ts" generic="T extends string">
// =============================================================================
// SegmentedControl — Animated pill selector (1:1 port from Dialkit SegmentedControl.tsx)
// =============================================================================

import { ref, watch, onMounted, nextTick } from 'vue'
import { Motion } from 'motion-v'

interface SegmentedOption<V extends string> {
  value: V
  label: string
}

const props = defineProps<{
  options: SegmentedOption<T>[]
  modelValue: T
}>()

const emit = defineEmits<{
  'update:modelValue': [value: T]
}>()

const containerRef = ref<HTMLDivElement | null>(null)
const buttonRefs = ref<Map<T, HTMLButtonElement>>(new Map())
const pillStyle = ref<{ left: number; width: number } | null>(null)
const hasAnimated = ref(false)

function setButtonRef(el: HTMLButtonElement | null, value: T) {
  if (el) {
    buttonRefs.value.set(value, el)
  }
}

function updatePillPosition() {
  const button = buttonRefs.value.get(props.modelValue)
  const container = containerRef.value
  if (button && container) {
    const containerRect = container.getBoundingClientRect()
    const buttonRect = button.getBoundingClientRect()
    pillStyle.value = {
      left: buttonRect.left - containerRect.left,
      width: buttonRect.width,
    }
  }
}

watch(() => props.modelValue, () => {
  nextTick(updatePillPosition)
})

onMounted(() => {
  nextTick(updatePillPosition)
})

function handleClick(value: T) {
  emit('update:modelValue', value)
}
</script>

<template>
  <div ref="containerRef" class="segmented">
    <Motion
      v-if="pillStyle"
      tag="div"
      class="segmented-pill"
      :style="{ left: `${pillStyle.left}px`, width: `${pillStyle.width}px` }"
      :animate="{ left: pillStyle.left, width: pillStyle.width }"
      :transition="hasAnimated ? { type: 'spring', visualDuration: 0.2, bounce: 0.15 } : { duration: 0 }"
      @animation-complete="hasAnimated = true"
    />
    <button
      v-for="option in options"
      :key="option.value"
      :ref="(el) => setButtonRef(el as HTMLButtonElement, option.value)"
      class="segmented-button"
      :data-active="String(modelValue === option.value)"
      @click="handleClick(option.value)"
    >
      {{ option.label }}
    </button>
  </div>
</template>

<style scoped>
.segmented {
  position: relative;
  display: flex;
  padding: 2px;
  background: transparent;
  border-radius: var(--cp-radius);
}

.segmented-pill {
  position: absolute;
  top: 2px;
  bottom: 2px;
  background: var(--cp-surface-active);
  border-radius: 6px;
  z-index: 0;
  pointer-events: none;
}

.segmented-button {
  position: relative;
  z-index: 1;
  flex: 1;
  padding: 8px 12px;
  font-family: inherit;
  font-size: 13px;
  font-weight: 500;
  background: transparent;
  border: none;
  cursor: pointer;
  transition: color 0.15s;

  &[data-active="true"] {
    color: rgba(255, 255, 255, 0.8);
  }

  &[data-active="false"] {
    color: var(--cp-text-label);
  }
}
</style>
