<script setup lang="ts">
// =============================================================================
// AnnotationContextChip
// =============================================================================
//
// Renders the breadcrumb + clickable thumbnail for the rich annotation
// context captured at create time. Shown inside AnnotationPopup when an
// annotation has Lane 1 / Lane 2 context.

import { computed, ref } from 'vue'

import type { AppContext } from '../../types'

const props = defineProps<{
  authorName?: string
  authorRoleLabel?: string
  appContext?: AppContext
  semanticContext?: Record<string, string>
  screenshot?: string
  /** Called when the user wants to navigate back to the captured URL/scroll. */
  onRestore?: () => void
}>()

const expanded = ref(false)

const breadcrumbBits = computed<string[]>(() => {
  const bits: string[] = []
  if (props.appContext?.url) bits.push(props.appContext.url)
  if (props.appContext?.overlays?.length) {
    bits.push(`${props.appContext.overlays.length} overlay${props.appContext.overlays.length === 1 ? '' : 's'}`)
  }
  if (props.semanticContext) {
    for (const [k, v] of Object.entries(props.semanticContext)) {
      if (v) bits.push(`${k}: ${v}`)
    }
  }
  return bits
})

const hasContext = computed(
  () => !!props.screenshot || breadcrumbBits.value.length > 0,
)
</script>

<template>
  <div v-if="hasContext || authorName" class="ctx-chip">
    <div v-if="authorName" class="author">
      <span class="author-name" v-text="authorName" />
      <span v-if="authorRoleLabel" class="author-role">
        ({{ authorRoleLabel }})
      </span>
    </div>

    <button
      v-if="screenshot"
      type="button"
      class="thumb-button"
      :aria-expanded="expanded"
      @click.stop="expanded = true"
    >
      <img :src="screenshot" alt="annotation snapshot" class="thumb" />
      <span class="thumb-hint">Open snapshot</span>
    </button>

    <Teleport v-if="screenshot" to="body">
      <div
        v-if="expanded"
        class="thumb-lightbox"
        role="dialog"
        aria-label="Annotation snapshot"
        @click.self="expanded = false"
      >
        <button
          type="button"
          class="lightbox-close"
          aria-label="Close"
          @click="expanded = false"
        >
          ×
        </button>
        <img :src="screenshot" alt="annotation snapshot" />
      </div>
    </Teleport>

    <ol v-if="breadcrumbBits.length" class="breadcrumb">
      <li v-if="screenshot" class="bc-icon" aria-hidden="true">📷</li>
      <li v-for="bit in breadcrumbBits" :key="bit" v-text="bit" />
    </ol>

    <button
      v-if="onRestore && appContext?.url"
      type="button"
      class="restore"
      @click="onRestore"
    >
      Restore context
    </button>
  </div>
</template>

<style scoped>
.ctx-chip {
  margin-top: 6px;
  padding: 8px;
  background: rgb(255 255 255 / 0.04);
  border: 1px solid rgb(255 255 255 / 0.08);
  border-radius: 8px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 11px;
  color: rgb(255 255 255 / 0.7);
}

.author {
  display: flex;
  gap: 4px;
  font-size: 11px;
  font-weight: 500;
  color: rgb(255 255 255 / 0.85);
}

.author-role {
  font-weight: 400;
  opacity: 0.7;
}

.thumb-button {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 0;
  background: transparent;
  border: none;
  cursor: pointer;
  color: inherit;
}

.thumb-button .thumb {
  width: 56px;
  height: 32px;
  object-fit: cover;
  border-radius: 4px;
  border: 1px solid rgb(255 255 255 / 0.1);
}

.thumb-button .thumb-hint {
  font-size: 10px;
  opacity: 0.7;
}

.thumb-button:hover .thumb-hint {
  opacity: 1;
}

/* Full-viewport lightbox so wide / tall components can actually be read. */
.thumb-lightbox {
  position: fixed;
  inset: 0;
  z-index: 100020;
  background: rgb(0 0 0 / 0.85);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 32px;
  cursor: zoom-out;
}

.thumb-lightbox img {
  max-width: 100%;
  max-height: 100%;
  object-fit: contain;
  border-radius: 8px;
  box-shadow: 0 24px 64px rgb(0 0 0 / 0.5);
  cursor: default;
}

.lightbox-close {
  position: absolute;
  top: 16px;
  right: 16px;
  width: 36px;
  height: 36px;
  border-radius: 50%;
  border: none;
  background: rgb(255 255 255 / 0.12);
  color: #fff;
  font-size: 22px;
  cursor: pointer;
}

.lightbox-close:hover {
  background: rgb(255 255 255 / 0.2);
}

.breadcrumb {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.breadcrumb li {
  padding: 2px 6px;
  background: rgb(255 255 255 / 0.05);
  border-radius: 999px;
  font-size: 10px;
}

.breadcrumb li.bc-icon {
  padding: 2px 4px;
  background: transparent;
}

.restore {
  align-self: flex-start;
  background: transparent;
  border: 1px solid rgb(255 255 255 / 0.15);
  color: inherit;
  font-size: 10px;
  padding: 3px 8px;
  border-radius: 999px;
  cursor: pointer;
}

.restore:hover {
  background: rgb(255 255 255 / 0.08);
}
</style>
