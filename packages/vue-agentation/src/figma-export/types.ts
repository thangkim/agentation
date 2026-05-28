// =============================================================================
// Figma export — Shared contracts
//
// Pure types travelling from the Agentation source pipeline through the
// clipboard into the Figma plugin. No DOM, no Vue. The packet shape is the
// public export contract — keep it stable across phases 3-8.
//
// Privacy: text/image/pagePreview/svgSource fields may carry rendered customer
// data when the prototype renders real data. The source pipeline gates these
// behind the existing handoff `includeTextContent` preference (default off);
// see phase-02-export-packet-schema.md → Security Considerations.
// =============================================================================

export type FigmaExportPacket = {
  kind: 'agentation-figma-export-packet'
  id: string
  generatedAt: number
  page: {
    pathname: string
    viewport: { width: number; height: number }
  }
  /** Semantic labels registered via `useAgentationContext` at export time. */
  semanticContext?: Record<string, string>
  /** The right-clicked subtree. */
  root: FigmaExportNode
  /**
   * Opt-in PNG thumbnail of the entire export root for the plugin's commit
   * preview. Gated by the same opt-in as text/image capture.
   */
  pagePreview?: { mimeType: string; data: string }
}

export type FigmaExportNode = {
  /** Local, stable within this packet. */
  id: string
  /** Lowercase HTML tag. */
  tag: string
  /** Relative to the packet root. */
  rect: { x: number; y: number; w: number; h: number }
  /**
   * Direct text node content, capped at FIGMA_EXPORT_LIMITS.textMax
   * (truncation produces `value.slice(0, textMax - 1) + '…'`). Opt-in.
   */
  text?: string
  /**
   * Inline-flow content emitted when this element's children are a mix of
   * text + inline-display elements (e.g. `<p>Hello <span class="bold">world
   * </span>!</p>`). When set, the node's `children` array is empty — the
   * inline structure lives inside `richText`. The plugin maps path A
   * (`segments`) to one Figma TextNode with per-range styling and path B
   * (`lines`) to a vertical frame of horizontal-row frames (one per browser
   * line box). Mutually exclusive with element `children`.
   */
  richText?: RichTextContent
  /**
   * Computed CSS used by the plugin's HTML-clone fallback path. Always
   * present (Phase 1.3) — the prior optional shape allowed the walker to
   * omit it on sealed mapped nodes, but since Phase 1.2 unsealed mapped
   * nodes, every node may be cloned and the plugin needs `computed`
   * uniformly. The packet-size cost is minimal vs. the rendering
   * correctness gained.
   */
  computed: ComputedStyles
  /** Design-token bindings detected by the source pipeline. */
  tokens?: TokenRef[]
  /**
   * Raw class list captured from `el.classList` at walk time. The Figma
   * plugin reads these to recognize Tailwind sizing utilities (`w-64`,
   * `h-12`, `w-full`, `flex-1`, `max-w-*`) and set the corresponding
   * Figma `layoutSizingHorizontal/Vertical` per axis. Computed CSS values
   * can't distinguish `w-64` from `width: auto` (both resolve to a pixel
   * value); the class list carries the author's intent.
   */
  classes?: string[]
  vueComponent?: { name: string; props: Record<string, unknown> }
  /**
   * Present iff a registry entry matched (decision made by the source
   * pipeline using the registry in hds-component-map.ts). Phase 1.2:
   * mapped nodes are NO LONGER sealed — `children` is always populated
   * alongside `mapping` so the plugin can choose per-mode (smart mode
   * renders the instance; default mode clones the subtree).
   */
  mapping?: MappingHint
  /** Base64 bytes for <img> tags; opt-in. */
  image?: { mimeType: string; data: string }
  /**
   * The raw `src` URL of an <img> tag. Always captured (no PII gate) so the
   * destination renderer can either inline the asset itself or show a
   * labelled placeholder with the source URL visible. Separate from
   * `image.data` so callers can choose between cheap (URL only) and
   * expensive (fetch + inline bytes) capture.
   */
  imageSrc?: string
  /** Raw <svg> markup when tag === 'svg'. */
  svgSource?: string
  /**
   * When the captured SVG's paths follow `currentColor` (the dominant pattern
   * for HDS / @holistics/icon icons and any SVG colored via Vue scoped CSS),
   * `getComputedStyle().color` on the live SVG resolves to a specific rgb,
   * and an ancestor of the SVG carries an HDS color token (e.g. `text-weak`).
   * Recording both lets the plugin walk the `createNodeFromSvg` result tree
   * and rebind any vector whose paint matches `rgb` to the Figma Variable
   * named by `token` — so SVGs colored by inheritance stay token-bound in
   * Figma instead of getting baked as raw rgb. Absent when the SVG has no
   * recognizable inherited color token or no currentColor-driven paints.
   */
  svgInheritColor?: { rgb: string; token: string }
  /**
   * Scrubbed `<svg>` XML for a `background-image: url(*.svg)` declaration.
   * Figma's `createImageAsync` only supports PNG/JPG/GIF/WebP — SVG URLs
   * have to be fetched + inlined separately. The renderer creates a synthetic
   * SVG child via `createNodeFromSvg(backgroundSvgSource)` positioned
   * absolutely behind walked content. Captured by the same
   * `fetchSvgWithFallback` + `scrubSvgForFigma` pipeline used for inline
   * SVG and `<img src="*.svg">`.
   */
  backgroundSvgSource?: string
  /**
   * When true, the element's box is preserved for layout but painted
   * nothing in the source DOM (`visibility: hidden` or `opacity: 0`). The
   * renderer applies `opacity: 0` to the resulting Figma frame so the box
   * stays a layout placeholder without showing any paint. Affects both the
   * fallback path and the smart-instance path.
   */
  paintSuppressed?: boolean
  children: FigmaExportNode[]
}

export type ComputedStyles = {
  display: string
  position: string
  flexDirection?: string
  justifyContent?: string
  alignItems?: string
  alignContent?: string
  gap?: number
  rowGap?: number
  columnGap?: number
  flexWrap?: string
  /** flex-grow value on this element (child of a flex container). */
  flexGrow?: number
  /** flex-shrink value on this element (child of a flex container). */
  flexShrink?: number
  /**
   * Per-child counter-axis alignment override. Captured only when
   * non-default (computed value is not `auto`). The plugin's instance
   * layout-fit heuristic reads this to decide whether a smart-mode
   * instance should `FILL` its parent's counter axis. CSS default
   * `auto` means "inherit from the parent's `align-items`"; we don't
   * capture that case because the heuristic can't observe parent CSS
   * at apply time and falls back to its own block-in-column rule.
   */
  alignSelf?: string
  padding: BoxSides<number>
  margin: BoxSides<number>
  border: { width: BoxSides<number>; color: string; style: string }
  borderRadius: { tl: number; tr: number; br: number; bl: number }
  backgroundColor: string
  /** Raw CSS value; the plugin parses gradients + url() images. */
  backgroundImage?: string
  /** Raw CSS `background-position` (e.g. `'center'`, `'top left'`, `'50% 50%'`).
   * Used by the plugin to set Figma's per-paint `imageTransform` for url()
   * IMAGE fills. Captured only when non-default. */
  backgroundPosition?: string
  /** Raw CSS `background-size`. Maps to Figma `scaleMode`:
   *   - `cover`     → `'FILL'`
   *   - `contain`   → `'FIT'`
   *   - explicit (`100% 100%`) → `'CROP'`
   * Captured only when non-default. */
  backgroundSize?: string
  /** `'repeat'` → `'TILE'`; otherwise single instance. Captured only when
   * non-default. */
  backgroundRepeat?: string
  color: string
  fontFamily: string
  fontSize: number
  fontWeight: number
  lineHeight: number | 'normal'
  letterSpacing: number
  textAlign: string
  textTransform: string
  textDecoration: string
  opacity: number
  /**
   * Absolute-pixel min/max sizing constraints, captured only when CSS resolves
   * them to a fixed bound (percentage / viewport / keyword constraints are
   * dropped). The plugin maps these to Figma's native minWidth / maxWidth /
   * minHeight / maxHeight so resizable auto-layout frames honour the clamp.
   */
  minWidth?: number
  maxWidth?: number
  minHeight?: number
  maxHeight?: number
  /** Raw CSS value; the plugin parses the shadow list. */
  boxShadow: string
  filter?: string
  backdropFilter?: string
  overflow: string
  transform?: string
  zIndex?: number
}

export type BoxSides<T> = { top: T; right: T; bottom: T; left: T }

export type TokenRef = { cssProperty: string; tokenName: string }

export type MappingHint = {
  /** ComponentSetNode or ComponentNode key resolved from the phase-4 registry. */
  figmaKey: string
  /**
   * Registry intent for this component:
   * - `full` — registry covers the Vue prop set; produce instance + overrides.
   * - `default-instance` — instance creatable but the registry doesn't map
   *   specific props; the plugin prompts the user at paste time for
   *   "default instance" vs "HTML/CSS clone".
   *
   * Registry `fallback-only` entries are omitted from `MappingHint` entirely
   * so the walker recurses and produces a fallback subtree.
   */
  mode: 'full' | 'default-instance'
  /**
   * True iff every Vue prop on the source node has a PropMapping in the
   * registry. Drives the plugin prompt:
   * - mode='full' + coverage='full'    → instance + overrides, no prompt
   * - mode='full' + coverage='partial' → prompt (instance partial OR clone)
   * - mode='default-instance'          → always partial; always prompt
   */
  coverage: 'full' | 'partial'
  /** e.g. `{ Type: 'primary-highlight' }`. Only when `mode === 'full'`. */
  variantOverrides?: Record<string, string>
  /**
   * Keyed by Figma slot NAME (not `'<name>#NN:NN'`); the plugin resolves
   * the suffix at runtime against `instance.componentProperties`.
   * Only when `mode === 'full'`.
   */
  slotOverrides?: Record<string, SlotOverride>
  /** Vue prop names the registry didn't cover — drives the prompt text. */
  unmappedProps?: string[]
  /**
   * Explicit instance render size, derived from a Vue prop that the registry
   * understands but Figma doesn't expose as a Size variant. Used by HIcon
   * where `size="md"` → 16×16, `size="lg"` → 20×20 etc. The plugin calls
   * `inst.resize(w, h)` after the instance is created. Optional; absent
   * components inherit their component-definition size.
   */
  instanceSize?: InstanceSize
  /**
   * Overrides applied to nested INSTANCE descendants of the main instance.
   * Used for composite components whose Vue prop surface drives the inner
   * pieces (e.g. HSplitButton `size` propagates to both nested Buttons;
   * HAvatarGroup `size` propagates to every nested Avatar). Only when
   * `mode === 'full'`. Plugin's resolver walks the main instance's
   * descendants, matches by `layerName` (every match receives the override),
   * and applies via `setProperties`.
   */
  nestedOverrides?: NestedOverride[]
  /**
   * Non-cpd payload — the captured URL of an `<img>` rendered inside an
   * HAvatar root. The Figma plugin writes this as an ImagePaint on the
   * Avatar's image-bearing descendant AFTER `setProperties` resolves
   * `Type=Image` (Phase 5 Task 5.2.G). Only set for HAvatar with an
   * image-shaped variant; absent otherwise.
   */
  imageFill?: string
  /**
   * Phase 5 Task 5.6 — instance layout-fit policy carried through from the
   * registry's `ComponentMapEntry.stretchPolicy`. Omitted means `'auto'`.
   * - `'auto'`  — heuristic decides per CSS signals (align-self, flex-grow,
   *               block-in-column, counter-axis-match).
   * - `'never'` — short-circuit the heuristic; instance keeps its intrinsic
   *               size (HIcon / HBadge / HTag — chrome breaks under FILL).
   * - `'fill'`  — always FILL the parent's counter-axis when the parent has
   *               compatible autolayout. Used for menu rows
   *               (HSelectOption / HDropdownOption*) where the CSS heuristic
   *               misses because the Figma master's padding differs from the
   *               captured browser padding, leaving `rect.w` and the parent's
   *               inner counter-dim off by a few px past the match tolerance.
   */
  stretchPolicy?: 'auto' | 'never' | 'fill'
  /**
   * When true, the plugin skips applying captured `node.tokens` to the
   * resulting instance. Used for components whose Figma master paints its
   * visible chrome on inner layers (Divider's 1px line, etc.) — binding
   * the captured outer-frame paint would land on the wrong target and
   * produce a doubled / mis-coloured render. Carries
   * `ComponentMapEntry.suppressTokens`.
   */
  suppressTokens?: boolean
  /**
   * After the smart instance is created and prepared, walk its nested
   * descendants by `layerName` and apply `layoutSizingHorizontal: FILL`
   * (axis: 'horizontal') or `layoutSizingVertical: FILL` (axis: 'vertical')
   * to each one. Used by HTabs with `fillWidth=true`: the outer Tabs/Horizontal
   * cpd has no `Fill?` toggle, so distributing N tabs across the captured
   * Tabs width has to happen at autolayout-fit time on the nested instances.
   * Honoured iff the resolved nested instance's parent has compatible
   * autolayout — same guards as `applyInstanceLayoutFit`.
   */
  nestedChildFill?: { layerName: string | string[]; axis: 'horizontal' | 'vertical' }
  /**
   * Min/max width or height constraints to apply to the smart instance via
   * Figma's autolayout `minWidth` / `maxWidth` / `minHeight` / `maxHeight`
   * properties. Used by HTabs to honour Vue's `minWidth` / `maxWidth` props —
   * a vertical Tabs container kept at the master's intrinsic 248px should
   * clamp between user-provided bounds when those props are set. Applied
   * after `instanceSize` so explicit constraints win over the captured-rect
   * default.
   */
  instanceConstraints?: { minW?: number; maxW?: number; minH?: number; maxH?: number }
}

/**
 * Optional explicit render size for a mapped instance. Set when the
 * component has no Figma `Size` variant but the source-side Vue prop
 * controls visual dimensions (HIcon `size="md"` → 16×16, `size="lg"` → 20×20).
 * The plugin calls `inst.resize(w, h)` after the instance is created.
 *
 * Per-axis optionality: omit an axis to keep the master's intrinsic
 * dimension on that axis. Menu Container (HSelectOptions / HDropdownOptions /
 * HDropdown) overrides only `w` — its height is driven by the row stack
 * inside the slot and must remain HUG.
 */
export type InstanceSize = { w?: number; h?: number }

export type NestedOverride = {
  /**
   * Layer name of the target nested INSTANCE node. The plugin matches every
   * descendant INSTANCE whose name equals this value — necessary for cases
   * like HAvatarGroup which renders multiple Avatars with identical names.
   * Empty string is not allowed.
   */
  layerName: string
  /**
   * Per-position match (Phase 5 Task 5.8.A). When set, the override applies
   * ONLY to the N-th descendant matching `layerName` (0-indexed in
   * `findAll` document order). When omitted, applies to ALL matches —
   * preserves today's behavior for HAvatarGroup/HSplitButton size
   * propagation.
   *
   * Out-of-range indices are silently skipped (logged); they aren't a hard
   * error because the variant in use may render fewer instances than the
   * source-side array.
   */
  index?: number
  /** Variant overrides applied to the matched nested instance(s). */
  variantOverrides?: Record<string, string>
  /** Slot overrides applied to the matched nested instance(s). */
  slotOverrides?: Record<string, SlotOverride>
}

export type SlotOverride =
  | { type: 'text'; value: string }
  | { type: 'boolean'; value: boolean }
  /** Nested icon/instance swap by Figma component key. */
  | { type: 'instance-swap'; figmaKey: string }
  /**
   * Fill a Figma SLOT node with captured DOM body children. Currently HModal
   * is the only component with a real SLOT (verified via Phase 0 audit,
   * slotContentId `Slot#33638:5`). HDrawer / HPopover / HCollapsibleSection
   * are pending an HDS refactor to use real SLOT nodes — until then they
   * fall back to clone for body content.
   *
   * Plugin recipe: find SlotNode by `componentPropertyReferences
   * .slotContentId === slotIdentifier`, remove the default placeholder
   * (`placeholder.remove()` is verified safe on the SLOT sublayer), append
   * each captured child via the clone path.
   */
  | { type: 'slot-content'; slotIdentifier: string; nodes: FigmaExportNode[] }
  /**
   * Set a TEXT property AND restyle its bound TextNode with per-range styling.
   * Used for rich slot content that must land on an existing TEXT cpd rather
   * than as standalone nodes — e.g. HModal's `#description` slot, which can
   * carry inline links/bold. The plugin sets the cpd to the concatenated
   * segment text (so characters + cpd binding + visibility resolve normally),
   * then locates the TextNode bound to that cpd and applies each segment's
   * color/weight/decoration as a character range. A plain TEXT cpd can't hold
   * per-range styling, so the styling is layered on after.
   */
  | { type: 'rich-text'; segments: TextSegment[] }

/**
 * Rich-text content emitted by the walker for inline-flow containers
 * (`<p>` with `<span>`/`<a>`/inline elements). Mutually exclusive with
 * element children on the owning node.
 *
 * Path A (`kind: 'segments'`): all inline descendants are pure text-styled,
 * collapsing into one Figma TextNode with per-range styling.
 *
 * Path B (`kind: 'lines'`): at least one inline descendant has visible box
 * styling (bg/padding/border/radius/shadow) or is a non-text element
 * (svg/img/button/etc). Browser line boxes are captured frozen at the
 * exporter's viewport — the renderer emits one horizontal row frame per
 * line stacked in a vertical auto-layout parent.
 */
export type RichTextContent =
  | { kind: 'segments'; segments: TextSegment[] }
  | { kind: 'lines'; lines: TextLine[] }

export type TextSegment = {
  /** Characters verbatim from Text.nodeValue. Whitespace is preserved —
   *  the browser already collapsed it per CSS white-space rules. */
  text: string
  /** Resolved at the segment's owning element via getComputedStyle. */
  computed: ComputedStyles
  /** Own + inherited color/font tokens for this segment's owning element. */
  tokens?: TokenRef[]
  /** When this segment is inside an `<a>` ancestor — drives setRangeHyperlink. */
  href?: string
}

export type TextLine = {
  /** Parent-relative line-box rect (union of items, from getClientRects). */
  rect: { x: number; y: number; w: number; h: number }
  items: TextLineItem[]
}

export type TextLineItem =
  | {
      kind: 'text'
      segments: TextSegment[]
      /** Item bbox relative to the parent line's origin. Captures the
       *  browser's inline-flow horizontal position so the renderer can
       *  preserve gaps between text runs and inline elements without
       *  relying on auto-layout itemSpacing or whitespace inside the
       *  TextNode characters. */
      rect: { x: number; y: number; w: number; h: number }
    }
  | {
      kind: 'inline'
      node: FigmaExportNode
      rect: { x: number; y: number; w: number; h: number }
    }
