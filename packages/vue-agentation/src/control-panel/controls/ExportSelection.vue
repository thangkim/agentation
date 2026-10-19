<script setup lang="ts">
// =============================================================================
// ExportSelection — preview of the selected element on a checkerboard, with
// format and scale pickers and a download button
// =============================================================================

import { computed, onBeforeUnmount, ref, watch } from 'vue'
import SelectControl from './SelectControl.vue'
import { downloadElementImage, renderElementPreview, type ExportFormat } from '../../utils/export-element'

const props = defineProps<{
  element: HTMLElement
  /** Bumped after each edit so the preview re-renders */
  revision: number
}>()

const FORMATS = [
  { value: 'png', label: 'PNG' },
  { value: 'jpeg', label: 'JPG' },
  { value: 'webp', label: 'WebP' },
]
const SCALES = ['1', '2', '3'].map(value => ({ value, label: `${value}×` }))

const format = ref<ExportFormat>('png')
const scale = ref('2')
const preview = ref<string | null>(null)
const previewFailed = ref(false)
const exporting = ref(false)

let timer: ReturnType<typeof setTimeout> | null = null
let renderId = 0

async function refreshPreview() {
  const id = ++renderId
  const url = await renderElementPreview(props.element)
  if (id !== renderId) return
  preview.value = url
  previewFailed.value = url === null
}

watch(() => [props.element, props.revision], () => {
  if (timer) clearTimeout(timer)
  timer = setTimeout(refreshPreview, 350)
}, { immediate: true })

onBeforeUnmount(() => {
  if (timer) clearTimeout(timer)
  renderId++
})

const buttonLabel = computed(() => `Export ${FORMATS.find(f => f.value === format.value)?.label}`)

async function handleExport() {
  exporting.value = true
  const name = props.element.tagName.toLowerCase()
  const ok = await downloadElementImage(props.element, { format: format.value, scale: Number(scale.value), name })
  exporting.value = false
  if (!ok) previewFailed.value = true
}
</script>

<template>
  <div class="export-selection">
    <div class="export-preview">
      <img v-if="preview" class="export-image" :src="preview" alt="Preview of the selected element">
      <p v-else class="export-empty">{{ previewFailed ? 'Preview unavailable' : 'Rendering…' }}</p>
    </div>
    <div class="export-options">
      <SelectControl v-model="format" label="Format" :options="FORMATS" />
      <SelectControl v-model="scale" label="Scale" :options="SCALES" />
    </div>
    <button type="button" class="export-button" :disabled="exporting" @click="handleExport">
      {{ exporting ? 'Exporting…' : buttonLabel }}
    </button>
  </div>
</template>

<style scoped>
.export-selection {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.export-preview {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 96px;
  max-height: 160px;
  padding: 12px;
  overflow: hidden;
  background-color: #f4f4f5;
  background-image:
    linear-gradient(45deg, #e4e4e7 25%, transparent 25%, transparent 75%, #e4e4e7 75%),
    linear-gradient(45deg, #e4e4e7 25%, transparent 25%, transparent 75%, #e4e4e7 75%);
  background-position: 0 0, 8px 8px;
  background-size: 16px 16px;
  border: 1px solid var(--cp-border);
  border-radius: 12px;
}

.export-image {
  display: block;
  max-width: 100%;
  max-height: 136px;
  object-fit: contain;
}

.export-empty {
  margin: 0;
  font-size: 13px;
  color: var(--cp-text-tertiary);
}

.export-options {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
}

.export-button {
  align-self: flex-end;
  height: 30px;
  padding: 0 16px;
  font-family: inherit;
  font-size: 13px;
  font-weight: 600;
  color: #2b1a12;
  background: #d9957a;
  border: none;
  border-radius: 8px;
  cursor: pointer;
  transition: filter 0.15s, opacity 0.15s;

  &:hover:not(:disabled) {
    filter: brightness(1.08);
  }

  &:disabled {
    opacity: 0.6;
    cursor: progress;
  }
}
</style>
