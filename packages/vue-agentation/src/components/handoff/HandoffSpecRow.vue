<script setup lang="ts">
// =============================================================================
// HandoffSpecRow — single row in the dark spec card.
//
// Layout: label · value · optional class chip · optional token chip · copy button.
// Copy button reveals on hover and flashes a check on success (state-swap pattern
// reused from AnnotationHistoryDropdown).
// =============================================================================

import { ref } from 'vue'

defineProps<{
  label: string
  value: string
  tailwindClass?: string
  tokenName?: string
  /** Show value in monospace (numeric / hex / class-like values). */
  monospace?: boolean
}>()

const emit = defineEmits<{
  copy: [payload: { label: string; value: string }]
}>()

const copied = ref(false)
const copyFailed = ref(false)
let resetTimer: ReturnType<typeof setTimeout> | null = null

async function handleCopy(label: string, value: string) {
  const payload = `${label}: ${value}`
  if (resetTimer) clearTimeout(resetTimer)
  const ok = await writeClipboard(payload)
  if (ok) {
    copied.value = true
    copyFailed.value = false
    emit('copy', { label, value })
  } else {
    copyFailed.value = true
    copied.value = false
  }
  resetTimer = setTimeout(() => {
    copied.value = false
    copyFailed.value = false
    resetTimer = null
  }, 1200)
}

async function writeClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {
      // Permission denied, insecure context, missing user gesture, etc.
    }
  }
  return false
}
</script>

<template>
  <div class="spec-row">
    <span class="spec-label">{{ label }}</span>
    <span class="spec-value" :class="{ 'spec-value-mono': monospace }" :title="value">{{ value }}</span>

    <code v-if="tailwindClass" class="spec-chip spec-chip-class" :title="tailwindClass">{{ tailwindClass }}</code>
    <code v-if="tokenName" class="spec-chip spec-chip-token" :title="tokenName">{{ tokenName }}</code>

    <button
      class="spec-copy"
      :class="{ 'spec-copy-failed': copyFailed }"
      type="button"
      :aria-label="copyFailed ? 'Copy failed' : (copied ? 'Copied' : 'Copy')"
      :title="copyFailed ? 'Copy failed — clipboard unavailable' : undefined"
      @click.stop="handleCopy(label, value)"
    >
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none">
        <!-- Idle: clipboard icon. Hidden when either copied OR failed. -->
        <g :class="['ag-icon-state', (copied || copyFailed) ? 'ag-hidden-scaled' : 'ag-visible-scaled']">
          <path d="M4.75 11.25C4.75 10.4216 5.42157 9.75 6.25 9.75H12.75C13.5784 9.75 14.25 10.4216 14.25 11.25V17.75C14.25 18.5784 13.5784 19.25 12.75 19.25H6.25C5.42157 19.25 4.75 18.5784 4.75 17.75V11.25Z" stroke="currentColor" stroke-width="1.5" />
          <path d="M17.25 14.25H17.75C18.5784 14.25 19.25 13.5784 19.25 12.75V6.25C19.25 5.42157 18.5784 4.75 17.75 4.75H11.25C10.4216 4.75 9.75 5.42157 9.75 6.25V6.75" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
        </g>
        <!-- Success: green check. -->
        <g :class="['ag-icon-state', copied ? 'ag-visible-scaled' : 'ag-hidden-scaled']">
          <path d="M12 20C7.58172 20 4 16.4182 4 12C4 7.58172 7.58172 4 12 4C16.4182 4 20 7.58172 20 12C20 16.4182 16.4182 20 12 20Z" stroke="rgb(140 220 160)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
          <path d="M15 10L11 14.25L9.25 12.25" stroke="rgb(140 220 160)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
        </g>
        <!-- Failure: amber alert. -->
        <g :class="['ag-icon-state', copyFailed ? 'ag-visible-scaled' : 'ag-hidden-scaled']">
          <path d="M12 4L21 19H3L12 4Z" stroke="rgb(240 180 90)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
          <path d="M12 10V13.5" stroke="rgb(240 180 90)" stroke-width="1.5" stroke-linecap="round" />
          <circle cx="12" cy="16" r="0.75" fill="rgb(240 180 90)" />
        </g>
      </svg>
    </button>
  </div>
</template>

<style scoped>
.spec-row {
  display: grid;
  grid-template-columns: 96px 1fr auto auto 22px;
  align-items: center;
  gap: 8px;
  min-height: 28px;
  padding-inline: 2px;
  border-radius: 4px;
  transition: background var(--ag-duration-fast) ease;
}

.spec-row:hover {
  background: rgb(255 255 255 / 0.04);
}

[data-agentation-theme="light"] .spec-row:hover {
  background: rgb(0 0 0 / 0.035);
}

.spec-label {
  font-size: 11px;
  line-height: 16px;
  font-weight: 400;
  letter-spacing: -0.0094em;
  text-align: right;
  color: rgb(255 255 255 / 0.5);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

[data-agentation-theme="light"] .spec-label {
  color: rgb(0 0 0 / 0.5);
}

.spec-value {
  font-size: 12px;
  line-height: 18px;
  letter-spacing: -0.0094em;
  color: rgb(255 255 255 / 0.9);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  min-width: 0;
}

[data-agentation-theme="light"] .spec-value {
  color: rgb(0 0 0 / 0.85);
}

.spec-value-mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 11.5px;
}

.spec-chip {
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  height: 18px;
  padding: 0 6px;
  border-radius: 4px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 11px;
  line-height: 1;
  letter-spacing: -0.005em;
  max-width: 160px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.spec-chip-class {
  background: rgb(255 255 255 / 0.08);
  color: rgb(255 255 255 / 0.78);
}

[data-agentation-theme="light"] .spec-chip-class {
  background: rgb(0 0 0 / 0.06);
  color: rgb(0 0 0 / 0.72);
}

.spec-chip-token {
  background: rgb(120 180 255 / 0.14);
  color: rgb(140 195 255 / 0.95);
}

[data-agentation-theme="light"] .spec-chip-token {
  background: rgb(40 90 200 / 0.10);
  color: rgb(40 90 200 / 0.92);
}

.spec-copy {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  padding: 0;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: rgb(255 255 255 / 0.45);
  cursor: pointer;
  opacity: 0;
  transition:
    opacity var(--ag-duration-fast) ease,
    background var(--ag-duration-fast) ease,
    color var(--ag-duration-fast) ease;
}

.spec-row:hover .spec-copy,
.spec-copy:focus-visible,
.spec-copy-failed {
  opacity: 1;
}

.spec-copy:hover {
  background: rgb(255 255 255 / 0.10);
  color: rgb(255 255 255 / 0.9);
}

[data-agentation-theme="light"] .spec-copy {
  color: rgb(0 0 0 / 0.4);
}

[data-agentation-theme="light"] .spec-copy:hover {
  background: rgb(0 0 0 / 0.06);
  color: rgb(0 0 0 / 0.75);
}
</style>
