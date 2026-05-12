<script setup lang="ts">
// =============================================================================
// HandoffBandSetLayer — one element's band stack (phase 7b)
//
// Renders four sub-layers for a single BandSet, using absolutely-positioned
// divs (not SVG) — matches the pattern in measurement/SelectedMeasurementBox
// and proven captureable by modern-screenshot via the feedback overlay path.
//
// Depth controls visual loudness:
//   - depth 0 (root)   : alpha 0.35 fills, dim tag below
//   - depth 1          : alpha 0.22 fills, dim tag inside top-left
//   - depth 2          : alpha 0.14 fills, dim tag suppressed (parent decides)
//   - depth 3+         : dashed outline only, no fill, no dim tag
//
// Margin / padding tints come from the existing --agentation-color-* palette
// (orange for margin, green for padding). Gap zones use yellow.
// =============================================================================

import { computed, type CSSProperties } from 'vue'
import type { BandSet, BandSides } from '../../handoff/bands-geometry'
import type { Rect } from '../../measurement/types'

const props = withDefaults(
  defineProps<{
    bandSet: BandSet
    depth?: number
    /** Render margin bands (outside rect). Defaults to true for depth 0, false otherwise. */
    showMargin?: boolean
    /** Render the `${w} × ${h}` tag. Defaults true for depth 0/1, false for ≥ 2. */
    showDimensions?: boolean
    /** Render flex/grid gap indicators. Defaults to true. */
    showGap?: boolean
  }>(),
  {
    depth: 0,
    showMargin: undefined,
    showDimensions: undefined,
    showGap: true,
  },
)

// -----------------------------------------------------------------------------
// Per-depth presets
// -----------------------------------------------------------------------------

const PADDING_BAND_ALPHAS = [0.35, 0.22, 0.14, 0, 0] as const
const MARGIN_BAND_ALPHAS  = [0.35, 0.22, 0.14, 0, 0] as const
const GAP_ALPHAS          = [0.35, 0.22, 0.14, 0, 0] as const

const depthIndex = computed(() => Math.min(props.depth, PADDING_BAND_ALPHAS.length - 1))

const isDashedOnly = computed(() => props.depth >= 3)

const effectiveShowMargin = computed(() => props.showMargin ?? props.depth === 0)
const effectiveShowDimensions = computed(() => props.showDimensions ?? props.depth <= 1)

// -----------------------------------------------------------------------------
// Rect → CSS style helpers
// -----------------------------------------------------------------------------

const rectStyle = (r: Rect): CSSProperties => ({
  left: `${r.left}px`,
  top: `${r.top}px`,
  width: `${Math.max(0, r.width)}px`,
  height: `${Math.max(0, r.height)}px`,
})

// -----------------------------------------------------------------------------
// Margin band rectangles — four strips around the element (outside the rect).
// -----------------------------------------------------------------------------

type SideRect = { side: 'top' | 'right' | 'bottom' | 'left'; rect: Rect; value: number }

const marginSides = computed<SideRect[]>(() => {
  if (!effectiveShowMargin.value) return []
  const { rect, marginRect, margin } = props.bandSet
  return buildSideRects(rect, marginRect, margin, 'outside')
})

const paddingSides = computed<SideRect[]>(() => {
  const { rect, paddingRect, padding, border } = props.bandSet
  // Padding strip sits between the inner border edge and the padding-content
  // edge. We offset by border widths so the padding band doesn't visually
  // overlap the element's own border line.
  const borderInsetRect: Rect = {
    left: rect.left + border.left,
    top: rect.top + border.top,
    width: Math.max(0, rect.width - border.left - border.right),
    height: Math.max(0, rect.height - border.top - border.bottom),
  }
  return buildSideRects(borderInsetRect, paddingRect, padding, 'inside')
})

function buildSideRects(
  rect: Rect,
  outerOrInnerRect: Rect,
  sides: BandSides,
  mode: 'outside' | 'inside',
): SideRect[] {
  const result: SideRect[] = []

  if (mode === 'outside') {
    // marginRect extends outside `rect`. Each strip fills the corresponding gap.
    if (sides.top > 0) {
      result.push({
        side: 'top',
        value: sides.top,
        rect: {
          left: outerOrInnerRect.left,
          top: outerOrInnerRect.top,
          width: outerOrInnerRect.width,
          height: sides.top,
        },
      })
    }
    if (sides.bottom > 0) {
      result.push({
        side: 'bottom',
        value: sides.bottom,
        rect: {
          left: outerOrInnerRect.left,
          top: rect.top + rect.height,
          width: outerOrInnerRect.width,
          height: sides.bottom,
        },
      })
    }
    if (sides.left > 0) {
      result.push({
        side: 'left',
        value: sides.left,
        rect: {
          left: outerOrInnerRect.left,
          top: rect.top,
          width: sides.left,
          height: rect.height,
        },
      })
    }
    if (sides.right > 0) {
      result.push({
        side: 'right',
        value: sides.right,
        rect: {
          left: rect.left + rect.width,
          top: rect.top,
          width: sides.right,
          height: rect.height,
        },
      })
    }
  } else {
    // paddingRect sits inside `rect`. Each strip fills the corresponding gap
    // between rect edge and paddingRect edge.
    if (sides.top > 0) {
      result.push({
        side: 'top',
        value: sides.top,
        rect: {
          left: rect.left,
          top: rect.top,
          width: rect.width,
          height: sides.top,
        },
      })
    }
    if (sides.bottom > 0) {
      result.push({
        side: 'bottom',
        value: sides.bottom,
        rect: {
          left: rect.left,
          top: outerOrInnerRect.top + outerOrInnerRect.height,
          width: rect.width,
          height: sides.bottom,
        },
      })
    }
    if (sides.left > 0) {
      result.push({
        side: 'left',
        value: sides.left,
        rect: {
          left: rect.left,
          // Span the full element height so the strip fills the entire left
          // edge, not just the shrunken content-rect height.
          top: rect.top,
          width: sides.left,
          height: rect.height,
        },
      })
    }
    if (sides.right > 0) {
      result.push({
        side: 'right',
        value: sides.right,
        rect: {
          // paddingRect right edge = where the right strip begins
          left: outerOrInnerRect.left + outerOrInnerRect.width,
          top: rect.top,
          width: sides.right,
          height: rect.height,
        },
      })
    }
  }

  return result
}

// -----------------------------------------------------------------------------
// Label positioning — one label per side, shown when the strip is large enough.
// -----------------------------------------------------------------------------

type LabeledSide = SideRect & { labelStyle: CSSProperties }

// Minimum strip dimensions (px) to show a label without it overflowing.
const LABEL_MIN_W = 16
const LABEL_MIN_H = 12

function makeLabeledSides(sides: SideRect[]): LabeledSide[] {
  return sides
    .filter((s) => s.rect.width >= LABEL_MIN_W && s.rect.height >= LABEL_MIN_H)
    .map((s) => ({
      ...s,
      labelStyle: {
        left: `${s.rect.left + s.rect.width / 2}px`,
        top: `${s.rect.top + s.rect.height / 2}px`,
        transform: 'translate(-50%, -50%)',
      } as CSSProperties,
    }))
}

const marginLabels = computed(() => makeLabeledSides(marginSides.value))
const paddingLabels = computed(() => makeLabeledSides(paddingSides.value))

// -----------------------------------------------------------------------------
// Gap zones
// -----------------------------------------------------------------------------

const gapRects = computed(() => (props.showGap ? props.bandSet.gapRects : []))
const gapValue = computed(() => props.bandSet.gapValue)

const gapLabelStyle = computed<CSSProperties | null>(() => {
  if (!props.showGap || gapRects.value.length === 0) return null
  // Label the first gap zone (mid-point of its rect) to avoid label spam.
  const r = gapRects.value[0]
  return {
    left: `${r.left + r.width / 2}px`,
    top: `${r.top + r.height / 2}px`,
    transform: 'translate(-50%, -50%)',
  }
})

// -----------------------------------------------------------------------------
// Dimension tag (w × h)
// -----------------------------------------------------------------------------

const dimensionText = computed(() => {
  const { rect } = props.bandSet
  return `${Math.round(rect.width)} × ${Math.round(rect.height)}`
})

const dimensionStyle = computed<CSSProperties | null>(() => {
  if (!effectiveShowDimensions.value) return null
  const { rect } = props.bandSet
  if (props.depth === 0) {
    // Below the element, centred.
    return {
      left: `${rect.left + rect.width / 2}px`,
      top: `${rect.top + rect.height + 6}px`,
      transform: 'translateX(-50%)',
    }
  }
  // Inside top-left for deeper levels.
  return {
    left: `${rect.left + 4}px`,
    top: `${rect.top + 4}px`,
  }
})

// -----------------------------------------------------------------------------
// Inline style for fill + outline. Kept inline so modern-screenshot captures
// them reliably (no reliance on parent scoped CSS for the band tint).
// -----------------------------------------------------------------------------

function fillStyle(color: string, depthAlphas: readonly number[]): CSSProperties {
  const alpha = depthAlphas[depthIndex.value] ?? 0
  if (isDashedOnly.value || alpha === 0) {
    return {
      background: 'transparent',
      outline: `1px dashed color-mix(in srgb, ${color} 70%, transparent)`,
      outlineOffset: '-1px',
    }
  }
  return {
    background: `color-mix(in srgb, ${color} ${Math.round(alpha * 100)}%, transparent)`,
  }
}

const marginFillStyle = computed(() =>
  fillStyle('var(--agentation-color-orange)', MARGIN_BAND_ALPHAS),
)
const paddingFillStyle = computed(() =>
  fillStyle('var(--agentation-color-green)', PADDING_BAND_ALPHAS),
)
const gapFillStyle = computed(() =>
  fillStyle('var(--agentation-color-yellow)', GAP_ALPHAS),
)

// Label font scales down with depth.
const labelFontSize = computed(() => {
  if (props.depth === 0) return '11px'
  if (props.depth === 1) return '10px'
  return '9px'
})
</script>

<template>
  <div class="handoff-band-set-layer" aria-hidden="true">
    <!-- Margin bands (outside element) -->
    <template v-if="effectiveShowMargin">
      <div
        v-for="side in marginSides"
        :key="`m-${side.side}`"
        class="band-strip"
        :style="{ ...rectStyle(side.rect), ...marginFillStyle }"
      />
      <template v-if="!isDashedOnly">
        <div
          v-for="lab in marginLabels"
          :key="`ml-${lab.side}`"
          class="band-label"
          :style="{ ...lab.labelStyle, fontSize: labelFontSize }"
        >{{ Math.round(lab.value) }}</div>
      </template>
    </template>

    <!-- Padding bands (inside element) -->
    <div
      v-for="side in paddingSides"
      :key="`p-${side.side}`"
      class="band-strip"
      :style="{ ...rectStyle(side.rect), ...paddingFillStyle }"
    />
    <template v-if="!isDashedOnly">
      <div
        v-for="lab in paddingLabels"
        :key="`pl-${lab.side}`"
        class="band-label"
        :style="{ ...lab.labelStyle, fontSize: labelFontSize }"
      >{{ Math.round(lab.value) }}</div>
    </template>

    <!-- Gap zones between flex/grid children -->
    <template v-if="showGap && gapRects.length > 0">
      <div
        v-for="(r, i) in gapRects"
        :key="`g-${i}`"
        class="band-strip"
        :style="{ ...rectStyle(r), ...gapFillStyle }"
      />
      <div
        v-if="gapLabelStyle && !isDashedOnly"
        class="band-label"
        :style="{ ...gapLabelStyle, fontSize: labelFontSize }"
      >
        {{ Math.round(gapValue) }}
      </div>
    </template>

    <!-- Dimension tag (w × h) -->
    <div
      v-if="dimensionStyle"
      class="band-dim-tag"
      :style="{ ...dimensionStyle, fontSize: labelFontSize }"
    >
      {{ dimensionText }}
    </div>
  </div>
</template>

<style scoped>
.handoff-band-set-layer {
  /* Layer is a positioning context only; children use fixed positioning
     anchored to viewport so they track scroll without needing to track
     parent offset. */
  pointer-events: none;
}

.band-strip {
  position: fixed;
  pointer-events: none;
  box-sizing: border-box;
  z-index: var(--ag-z-popup, 100000);
  contain: layout style;
}

.band-label {
  position: fixed;
  pointer-events: none;
  padding: 1px 4px;
  border-radius: 3px;
  font-variant-numeric: tabular-nums;
  line-height: 1.2;
  white-space: nowrap;
  user-select: none;
  background: var(--agm-tag-bg, rgba(0, 0, 0, 0.8));
  color: var(--agm-tag-text, #fff);
  z-index: calc(var(--ag-z-popup, 100000) + 1);
}

.band-dim-tag {
  position: fixed;
  pointer-events: none;
  padding: 2px 6px;
  border-radius: 4px;
  font-variant-numeric: tabular-nums;
  line-height: 1.2;
  white-space: nowrap;
  user-select: none;
  background: var(--agm-tag-bg, rgba(0, 0, 0, 0.8));
  color: var(--agm-tag-text, #fff);
  z-index: calc(var(--ag-z-popup, 100000) + 1);
}
</style>
