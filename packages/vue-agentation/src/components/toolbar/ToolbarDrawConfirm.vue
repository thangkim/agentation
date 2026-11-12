<script setup lang="ts">
// =============================================================================
// ToolbarDrawConfirm — in-toolbar confirm for leaving Draw mode with marks, or
// discarding the drawing. Rendered in the AgentationPanel shell; the parent
// decides what each choice does.
// =============================================================================

import { computed } from 'vue'

const props = defineProps<{
  kind: 'leave' | 'discard'
  layers: number
  sendTarget: 'send' | 'copy'
}>()

const emit = defineEmits<{
  choose: [choice: 'keep' | 'discard' | 'send']
}>()

const title = computed(() => (props.kind === 'leave' ? 'Leave Draw mode?' : 'Discard this drawing?'))
const body = computed(() => `The drawing has ${props.layers} ${props.layers === 1 ? 'layer' : 'layers'}.`)
</script>

<template>
  <div class="draw-confirm" role="alertdialog" :aria-label="title" data-agentation-root data-ag-pointer-gestures>
    <p class="draw-confirm-title">{{ title }}</p>
    <p class="draw-confirm-body">{{ body }}</p>
    <div class="draw-confirm-actions">
      <button type="button" class="draw-confirm-btn" @click.stop="emit('choose', 'keep')">Keep drawing</button>
      <button type="button" class="draw-confirm-btn danger" @click.stop="emit('choose', 'discard')">Discard</button>
      <button
        v-if="kind === 'leave'"
        type="button"
        class="draw-confirm-btn primary"
        @click.stop="emit('choose', 'send')"
      >
        {{ sendTarget === 'copy' ? 'Copy' : 'Add to chat' }}
      </button>
    </div>
  </div>
</template>

<style scoped>
.draw-confirm {
  padding: 0 var(--ag-space-4, 16px);
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
}

.draw-confirm-title {
  margin: 0;
  font-size: 13px;
  line-height: 20px;
  font-weight: 500;
  color: #fff;

  [data-agentation-theme="light"] & {
    color: rgb(0 0 0 / 0.85);
  }
}

.draw-confirm-body {
  margin: 2px 0 0;
  font-size: 12px;
  line-height: 18px;
  color: rgb(255 255 255 / 0.5);

  [data-agentation-theme="light"] & {
    color: rgb(0 0 0 / 0.5);
  }
}

.draw-confirm-actions {
  display: flex;
  justify-content: flex-end;
  gap: 6px;
  margin-top: 12px;
}

.draw-confirm-btn {
  height: 28px;
  padding: 0 10px;
  border: none;
  border-radius: 8px;
  background: rgb(255 255 255 / 0.08);
  color: rgb(255 255 255 / 0.85);
  font: inherit;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  transition: background-color 0.15s ease, color 0.15s ease;

  &:hover {
    background: rgb(255 255 255 / 0.14);
    color: #fff;
  }

  &.danger {
    color: var(--agentation-color-red, #ff383c);
  }

  &.primary {
    background: var(--agentation-color-blue);
    color: #fff;

    &:hover {
      filter: brightness(1.1);
    }
  }

  [data-agentation-theme="light"] & {
    background: rgb(0 0 0 / 0.05);
    color: rgb(0 0 0 / 0.8);

    &:hover {
      background: rgb(0 0 0 / 0.09);
      color: rgb(0 0 0 / 0.9);
    }

    &.danger {
      color: var(--agentation-color-red, #ff383c);
    }

    &.primary {
      background: var(--agentation-color-blue);
      color: #fff;
    }
  }
}
</style>
