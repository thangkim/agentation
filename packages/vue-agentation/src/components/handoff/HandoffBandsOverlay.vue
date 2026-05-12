<script setup lang="ts">
// =============================================================================
// HandoffBandsOverlay — mode/tree orchestrator (phase 7b)
//
// Two render modes share one set of band primitives:
//
//   1. Interactive (`locked` / `hover-preview`)
//      Single target. Re-derives BandSet every RAF tick via the live-element
//      tracking registry so margins/padding/gap stay aligned during scroll
//      and layout shift.
//
//   2. Capture (`capture`)
//      Walks a pre-built BandTree. Renders deepest-first, so the root paints
//      on top of its descendants — keeping the loudest tint anchored on
//      whatever the designer selected. Used only briefly during screenshot
//      bake-in; never co-renders with interactive bands on screen.
//
// The whole thing teleports to <body> and carries `data-handoff-bands` (NOT
// `data-agentation-root`) so the screenshot filter can opt-in include bands
// while still excluding toolbar/panel chrome.
// =============================================================================

import { computed, ref, onUnmounted, watchEffect } from 'vue'
import { register } from '../../measurement/composables/use-live-element-tracking'
import {
  computeBandSet,
  type BandSet,
  type BandTreeNode,
} from '../../handoff/bands-geometry'
import HandoffBandSetLayer from './HandoffBandSetLayer.vue'

type Mode = 'locked' | 'hover-preview' | 'capture'

const props = withDefaults(
  defineProps<{
    /** Interactive modes: single element to render bands for. */
    target?: HTMLElement | null
    mode: Mode
    /** Capture mode only: pre-built recursive band tree from buildBandTree(). */
    tree?: BandTreeNode | null
    /** Render `${w} × ${h}` tag. Default true. */
    showDimensions?: boolean
    /** Render flex/grid gap indicators. Default true. */
    showGap?: boolean
    /**
     * Render margin bands.
     * Default: true for `locked` / `hover-preview`, false for `capture`
     * (designers exporting a component spec want internal layout, not how
     * the element pushes its neighbours).
     */
    includeMargin?: boolean
    /** Hide everything when the feedback published overlay is active. */
    feedbackPublished?: boolean
  }>(),
  {
    target: null,
    tree: null,
    showDimensions: true,
    showGap: true,
    includeMargin: undefined,
    feedbackPublished: false,
  },
)

// ---------------------------------------------------------------------------
// Interactive mode — RAF-tracked single BandSet
// ---------------------------------------------------------------------------

const interactiveBandSet = ref<BandSet | null>(null)

// Unique-per-instance registry id so multiple overlays don't collide on the
// same key. We accept the small allocation cost; only ever 1-2 alive.
const registryId = `handoff-bands-${Math.random().toString(36).slice(2, 10)}`

let unregister: (() => void) | null = null

watchEffect((onCleanup) => {
  // Capture mode doesn't subscribe to RAF — geometry is pre-built in `tree`.
  if (props.mode === 'capture') {
    interactiveBandSet.value = null
    return
  }

  unregister?.()
  unregister = register(
    registryId,
    () => props.target ?? null,
    (rect) => {
      const el = props.target
      if (!el || !rect) {
        interactiveBandSet.value = null
        return
      }
      // Re-derive band geometry from the element. Cheap: one style read +
      // a few rect computations per frame.
      interactiveBandSet.value = computeBandSet(el)
    },
  )

  onCleanup(() => {
    unregister?.()
    unregister = null
  })
})

onUnmounted(() => {
  unregister?.()
  unregister = null
})

// ---------------------------------------------------------------------------
// Capture mode — flatten the tree deepest-first
// ---------------------------------------------------------------------------

type FlatNode = { bandSet: BandSet; depth: number; key: string }

function flattenDeepestFirst(node: BandTreeNode, path: string, acc: FlatNode[]) {
  for (let i = 0; i < node.children.length; i++) {
    flattenDeepestFirst(node.children[i], `${path}/${i}`, acc)
  }
  acc.push({ bandSet: node.bandSet, depth: node.depth, key: `${path}` })
}

const capturedNodes = computed<FlatNode[]>(() => {
  if (props.mode !== 'capture' || !props.tree) return []
  const out: FlatNode[] = []
  flattenDeepestFirst(props.tree, '0', out)
  return out
})

// ---------------------------------------------------------------------------
// Visibility + per-mode prop defaults
// ---------------------------------------------------------------------------

const isVisible = computed(() => {
  if (props.feedbackPublished) return false
  if (props.mode === 'capture') return Boolean(props.tree)
  return Boolean(props.target && interactiveBandSet.value)
})

const interactiveIncludeMargin = computed(() =>
  props.includeMargin ?? props.mode !== 'capture',
)

const captureIncludeMargin = computed(() =>
  props.includeMargin ?? false,
)
</script>

<template>
  <Teleport to="body">
    <div
      v-if="isVisible"
      class="handoff-bands"
      data-handoff-bands
      aria-hidden="true"
    >
      <!-- Interactive: single BandSet, RAF-tracked -->
      <HandoffBandSetLayer
        v-if="mode !== 'capture' && interactiveBandSet"
        :band-set="interactiveBandSet"
        :depth="0"
        :show-margin="interactiveIncludeMargin"
        :show-dimensions="showDimensions"
        :show-gap="showGap"
      />

      <!-- Capture: render every measurable node, deepest first so root paints on top -->
      <HandoffBandSetLayer
        v-for="node in capturedNodes"
        :key="node.key"
        :band-set="node.bandSet"
        :depth="node.depth"
        :show-margin="captureIncludeMargin && node.depth === 0"
        :show-dimensions="showDimensions && node.depth <= 1"
        :show-gap="showGap"
      />
    </div>
  </Teleport>
</template>

<style scoped>
.handoff-bands {
  /* Zero-size anchor — tagging only via data-handoff-bands attribute.
     Must NOT have contain:layout — that would create a new fixed positioning
     context, clipping the 0×0 box and hiding all child band strips.
     z-index: 100000 places the stacking context above the locked rect
     outline (same level) while DOM source order ensures bands paint last. */
  position: fixed;
  top: 0;
  left: 0;
  width: 0;
  height: 0;
  pointer-events: none;
  z-index: 100000;
}

@media (prefers-reduced-motion: reduce) {
  .handoff-bands :deep(.band-strip),
  .handoff-bands :deep(.band-label),
  .handoff-bands :deep(.band-dim-tag) {
    transition: none !important;
    animation: none !important;
  }
}
</style>
