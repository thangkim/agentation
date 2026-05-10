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
      @click="expanded = !expanded"
    >
      <img :src="screenshot" alt="annotation snapshot" class="thumb" />
      <span class="thumb-hint">{{ expanded ? 'Hide' : 'Show' }} snapshot</span>
    </button>

    <div v-if="expanded && screenshot" class="thumb-expanded">
      <img :src="screenshot" alt="annotation snapshot" />
    </div>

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

  .light & {
    background: rgb(0 0 0 / 0.04);
    border-color: rgb(0 0 0 / 0.08);
    color: rgb(0 0 0 / 0.65);
  }
}

.author {
  display: flex;
  gap: 4px;
  font-size: 11px;
  font-weight: 500;
  color: rgb(255 255 255 / 0.85);

  .light & { color: rgb(0 0 0 / 0.78); }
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

  & .thumb {
    width: 56px;
    height: 32px;
    object-fit: cover;
    border-radius: 4px;
    border: 1px solid rgb(255 255 255 / 0.1);

    .light & { border-color: rgb(0 0 0 / 0.1); }
  }

  & .thumb-hint {
    font-size: 10px;
    opacity: 0.7;
  }

  &:hover .thumb-hint { opacity: 1; }
}

.thumb-expanded {
  & img {
    max-width: 100%;
    border-radius: 6px;
    border: 1px solid rgb(255 255 255 / 0.1);

    .light & { border-color: rgb(0 0 0 / 0.1); }
  }
}

.breadcrumb {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;

  & li {
    padding: 2px 6px;
    background: rgb(255 255 255 / 0.05);
    border-radius: 999px;
    font-size: 10px;

    .light & { background: rgb(0 0 0 / 0.05); }

    &.bc-icon {
      padding: 2px 4px;
      background: transparent;
    }
  }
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

  .light & { border-color: rgb(0 0 0 / 0.15); }

  &:hover {
    background: rgb(255 255 255 / 0.08);

    .light & { background: rgb(0 0 0 / 0.06); }
  }
}
</style>
