<script setup lang="ts">
// =============================================================================
// PlacementAnnotationPopup — Text annotation on palette-placed items
// =============================================================================

import { ref, onMounted, nextTick } from 'vue'
import type { DesignPlacement } from '../utils/design-mode-types'

const props = defineProps<{
  placement: DesignPlacement
  position: { x: number; y: number }
}>()

const emit = defineEmits<{
  save: [text: string]
  delete: []
  close: []
}>()

const text = ref(props.placement.annotation?.text ?? '')
const textareaRef = ref<HTMLTextAreaElement | null>(null)

onMounted(() => {
  nextTick(() => textareaRef.value?.focus())
})

function handleSave() {
  const trimmed = text.value.trim()
  if (trimmed) {
    emit('save', trimmed)
  } else {
    emit('close')
  }
}

function handleKeyDown(e: KeyboardEvent) {
  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
    e.preventDefault()
    handleSave()
  }
  if (e.key === 'Escape') {
    e.preventDefault()
    emit('close')
  }
}
</script>

<template>
  <div
    class="placement-annotation-popup"
    :style="{ left: `${position.x}px`, top: `${position.y}px` }"
    data-agentation-root
    @pointerdown.stop
    @click.stop
  >
    <div class="popup-header">
      <span class="popup-title">Annotate placement</span>
      <button class="popup-close" @click="emit('close')">&times;</button>
    </div>
    <textarea
      ref="textareaRef"
      v-model="text"
      class="popup-textarea"
      placeholder="Describe the intent of this element..."
      rows="3"
      @keydown="handleKeyDown"
    />
    <div class="popup-actions">
      <button
        v-if="placement.annotation"
        class="popup-btn popup-btn-danger"
        @click="emit('delete')"
      >
        Remove
      </button>
      <div class="popup-spacer" />
      <button class="popup-btn popup-btn-secondary" @click="emit('close')">Cancel</button>
      <button class="popup-btn popup-btn-primary" @click="handleSave">
        {{ placement.annotation ? 'Update' : 'Add' }}
      </button>
    </div>
  </div>
</template>

<style scoped>
.placement-annotation-popup {
  position: fixed;
  z-index: 100001;
  width: 260px;
  background: rgba(28, 28, 30, 0.96);
  backdrop-filter: blur(20px);
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 12px;
  padding: 12px;
  box-shadow: 0 8px 32px rgba(0, 0, 0, 0.5);
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
  font-size: 13px;
  color: rgba(255, 255, 255, 0.9);
  animation: popupEnter 0.15s ease;
}

@keyframes popupEnter {
  from { opacity: 0; transform: scale(0.95) translateY(4px); }
  to { opacity: 1; transform: scale(1) translateY(0); }
}

.popup-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
}

.popup-title {
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.5px;
  color: rgba(255, 255, 255, 0.5);
}

.popup-close {
  background: none;
  border: none;
  color: rgba(255, 255, 255, 0.4);
  font-size: 18px;
  cursor: pointer;
  padding: 0 4px;
  line-height: 1;
}

.popup-close:hover {
  color: rgba(255, 255, 255, 0.8);
}

.popup-textarea {
  width: 100%;
  background: rgba(255, 255, 255, 0.06);
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 8px;
  padding: 8px 10px;
  color: rgba(255, 255, 255, 0.9);
  font-size: 13px;
  font-family: inherit;
  resize: vertical;
  outline: none;
  transition: border-color 0.15s;
}

.popup-textarea:focus {
  border-color: rgba(255, 255, 255, 0.25);
}

.popup-textarea::placeholder {
  color: rgba(255, 255, 255, 0.3);
}

.popup-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 8px;
}

.popup-spacer {
  flex: 1;
}

.popup-btn {
  padding: 5px 12px;
  border-radius: 6px;
  border: none;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  transition: background 0.15s, color 0.15s;
}

.popup-btn-primary {
  background: rgba(0, 136, 255, 0.9);
  color: white;
}

.popup-btn-primary:hover {
  background: rgba(0, 136, 255, 1);
}

.popup-btn-secondary {
  background: rgba(255, 255, 255, 0.08);
  color: rgba(255, 255, 255, 0.7);
}

.popup-btn-secondary:hover {
  background: rgba(255, 255, 255, 0.15);
}

.popup-btn-danger {
  background: rgba(255, 59, 48, 0.15);
  color: rgba(255, 100, 100, 0.9);
}

.popup-btn-danger:hover {
  background: rgba(255, 59, 48, 0.25);
}
</style>
