// =============================================================================
// HDS ↔ Figma component map
//
// Hand-maintained registry mapping Vue HDS components to Figma library
// components. Read by the source pipeline to seal mapped subtrees and emit a
// `MappingHint`; read by the Figma plugin to import library instances and
// apply variant/slot overrides.
//
// Seeded from the phase 1 spike (plans/.../hds-figma-keys.json) and the
// codebase H-component contracts (.claude/skills/holistics-ds/references/).
// When a component changes in HDS or Vue, edit this file by PR; CI runs the
// validator.
//
// Mapping intent (per entry):
//   • `full`             — propMap covers the expected Vue prop surface.
//                          Plugin instances + applies overrides. Coverage
//                          flips to `partial` when the captured node carries
//                          Vue props the propMap doesn't cover.
//   • `default-instance` — instance creatable but propMap is intentionally
//                          empty. Plugin prompts user at paste time.
//   • `fallback-only`    — never instance. findRegisteredMapping returns null
//                          so phase 3 walker recurses to fallback path.
//
// HIcon is the only non-standard case: figmaKey is a sentinel; the lookup
// resolves `props.name` through HDS_ICON_LIBRARY to the actual icon key.
// =============================================================================

import { HDS_ICON_LIBRARY } from './hds-icon-library'
import { HDS_ICON_NAME_ALIASES } from './hds-icon-name-aliases'

// HDS Icon `size` prop → pixel dimensions. Source of truth:
// node_modules/@holistics/icon/src/constants/sizes.ts (ICON_SIZE). Icons are
// published at a single intrinsic size in Figma; we resize the instance to
// the requested size in the plugin.
const HDS_ICON_SIZE_PX: Record<string, number> = {
  xs: 8,
  sm: 12,
  md: 16,
  lg: 20,
  xl: 24,
  '2x': 32,
  '3x': 48,
  '4x': 64,
  onboarding: 36,
  100: 100,
}
import type { MappingHint, NestedOverride, SlotOverride } from './types'

export type ComponentMapEntry = {
  /** Vue component name as captured on FigmaExportNode.vueComponent.name. */
  vueName: string
  /**
   * Figma component (or component-set) key. Empty for fallback-only.
   * Sentinel `'__icon_by_name__'` for HIcon — resolved via HDS_ICON_LIBRARY.
   */
  figmaKey: string
  /**
   * Disambiguator when one Vue component maps to multiple Figma components
   * (HSelect → Trigger | Option; HTabs → Horizontal | Vertical). The first
   * entry by insertion order wins at lookup time; phase 3 / phase 6 may
   * refine the choice using HDS internal data attributes.
   */
  figmaSubcomponent?: string
  mappingMode: 'full' | 'default-instance' | 'fallback-only'
  /** Applied before propMap; overwritten by matching mappings. */
  defaultVariant?: Record<string, string>
  /** Empty for default-instance and fallback-only. */
  propMap: PropMapping[]
  /**
   * Vue props that carry no Figma visual signal — event handlers, model
   * binders, runtime-only flags, routing tokens, CSS-only effects. Suppressed
   * from `MappingHint.unmappedProps` so smart-mode coverage stops warning on
   * them. The per-component audit doc under
   * `plans/260523-1700-figma-pipeline-overhaul/phase-05-audit/` is the source
   * of truth for each entry.
   */
  silentProps?: string[]
  /**
   * Walker-derived `_<prop>` keys this component consumes via PropMapping.
   * Declarations only — compute functions live in `walk-dom.ts` (Task 5.2).
   *
   * - `source`: human description of how the walker computes the value
   *   (e.g. "items.length, clamped to [2, 6]").
   * - `sourceProps`: Vue prop names this synthetic consumes. Each gets
   *   suppressed from `MappingHint.unmappedProps`. Empty/omitted for
   *   DOM-only or named-slot-only synthetics (those values never appear on
   *   the consumer's props object so nothing needs suppression).
   * - `description`: short note for the walker author / future readers.
   *
   * Convention: keys start with `_`. The `_` does NOT encode the source
   * prop name (audit reality: `_segmentCount` ← `items`, not `segmentCount`).
   */
  syntheticProps?: Record<
    string,
    { source: string; sourceProps?: string[]; description: string }
  >
  /**
   * Vue props with no Figma cpd entry today; HDS-side design follow-up
   * needed. Value is the rationale string. Suppressed from `unmappedProps`
   * but kept distinct from `silent` so the future plugin "gap log" surface
   * (Task 5.3) can split deferred-HDS-work from genuinely-silent props.
   */
  deferredProps?: Record<string, string>
  /**
   * Instance layout-fit policy for smart mode (Phase 5 Task 5.6).
   * - `'auto'` (default when omitted): the plugin's `applyInstanceLayoutFit`
   *   heuristic may set `layoutSizing*` to `FILL` on this instance when the
   *   captured CSS signals stretch / grow against the parent's autolayout.
   * - `'never'`: short-circuit the heuristic. Reserved for intrinsically
   *   sized leaves (icons, badges, tags) whose Figma masters were authored
   *   at a specific size and must never be stretched by the parent
   *   autolayout — stretching them produces visible distortion (the icon's
   *   aspect lock + tag's pill radius both break under FILL).
   */
  stretchPolicy?: 'auto' | 'never' | 'fill'
  /**
   * When true, skip the `bindTokens` step entirely on the smart instance.
   * Use for components whose Figma master owns its visible chrome on
   * INNER layers (not the outer frame the captured tokens would target).
   * The published Divider master is the canonical example: its visible
   * 1px line is an inner Rectangle with its own bound color; applying
   * the captured `border-color` token to the outer Frame paints a stroke
   * on the wrong layer and produces a doubled / mis-coloured render.
   */
  suppressTokens?: boolean
  notes?: string
}

export type PropMapping =
  | VariantMapping
  | TextMapping
  | BooleanMapping
  | PresenceMapping
  | BooleanPresenceMapping
  | IconSwapMapping
  | NestedVariantMapping
  | NestedTextMapping
  | NestedBooleanPresenceMapping
  | NestedPresenceMapping
  | NestedIconSwapMapping
  | NestedArrayPayloadMapping
  | SlotContentMapping

/** Map a Vue prop value to a Figma VARIANT-typed property. */
type VariantMapping = {
  kind: 'variant'
  vueProp: string
  figmaProperty: string
  /** Vue value → Figma variant value. Missing entries pass through verbatim. */
  values?: Record<string, string>
}

/** Map a Vue prop scalar (string/number/boolean) to a Figma TEXT slot. */
type TextMapping = {
  kind: 'text'
  vueProp: string
  /** Slot name as it appears in Figma source (without `#NN:NN` suffix). */
  figmaSlot: string
}

/** Map a Vue boolean to a Figma BOOLEAN slot. */
type BooleanMapping = {
  kind: 'boolean'
  vueProp: string
  figmaSlot: string
}

/**
 * Vue prop's presence (defined, non-empty) flips a Figma VARIANT property.
 * Treats empty strings, false, null, undefined, and empty arrays as absent.
 */
type PresenceMapping = {
  kind: 'presence'
  vueProp: string
  figmaProperty: string
  trueValue: string
  falseValue: string
}

/**
 * Vue prop's presence (defined, non-empty) flips a Figma BOOLEAN slot.
 * Same presence semantics as `presence` but the target is a BOOLEAN
 * `componentProperties` entry (needs the runtime '#NN:NN' suffix), not a
 * VARIANT. The plugin's slot resolver maps `figmaSlot` to its suffixed key.
 *
 * Use this for any property whose spike entry shows `"type": "BOOLEAN"`
 * (always with a `#NN:NN` suffix in the spike data).
 */
type BooleanPresenceMapping = {
  kind: 'boolean-presence'
  vueProp: string
  figmaSlot: string
}

/**
 * Vue prop holds an icon name (e.g. HButton `icon`). The matching icon's
 * library key replaces the INSTANCE_SWAP slot's default icon.
 */
type IconSwapMapping = {
  kind: 'icon-swap'
  vueProp: string
  figmaSlot: string
  iconLibraryKeyByName: Record<string, string>
}

// --- Nested overrides (composite components) --------------------------------
// These three kinds target a NAMED descendant INSTANCE inside the main
// instance. The plugin matches every descendant whose name equals
// `nestedLayerName` and applies the override to each — required for cases
// like HAvatarGroup which renders multiple Avatars with identical names.

/** Set a variant on the nested INSTANCE's main component. */
type NestedVariantMapping = {
  kind: 'nested-variant'
  vueProp: string
  nestedLayerName: string
  figmaProperty: string
  values?: Record<string, string>
}

/** Set a TEXT slot on the nested INSTANCE. */
type NestedTextMapping = {
  kind: 'nested-text'
  vueProp: string
  nestedLayerName: string
  figmaSlot: string
}

/**
 * Vue prop's presence flips a BOOLEAN slot on a NESTED INSTANCE — same semantics
 * as `boolean-presence` but the target is a property on a named descendant
 * instance, not the outer one. Use when a composite component has visibility
 * gates on its inner instance (e.g. HCollapsibleSection's data-model TitleText
 * sub-component gates icon visibility via its own `hasIconLeft?` boolean).
 */
type NestedBooleanPresenceMapping = {
  kind: 'nested-boolean-presence'
  vueProp: string
  nestedLayerName: string
  figmaSlot: string
}

/**
 * Vue prop's presence flips a VARIANT on a NESTED INSTANCE — mirror of outer
 * `presence` but targeting a property on a named descendant. Use when the
 * nested instance's cpd has a VARIANT (with True/False or similar binary
 * options) that should reflect presence of a Vue string/value prop.
 * Example: HModal.leftText → nested Footer's `Left text?` VARIANT.
 */
type NestedPresenceMapping = {
  kind: 'nested-presence'
  vueProp: string
  nestedLayerName: string
  figmaProperty: string
  trueValue: string
  falseValue: string
}

/** Swap a nested INSTANCE_SWAP slot using the icon library. */
type NestedIconSwapMapping = {
  kind: 'nested-icon-swap'
  vueProp: string
  nestedLayerName: string
  figmaSlot: string
  iconLibraryKeyByName: Record<string, string>
}

/**
 * Per-position fan-out into nested INSTANCEs. The resolver reads
 * `props[vueProp]` as an array of per-item payloads
 * `{ variantOverrides?, slotOverrides? }` (same shape as `NestedOverride`
 * minus `layerName` / `index`) and emits one `NestedOverride` per occupied
 * position.
 *
 * Two layer-name modes:
 *
 * - `nestedLayerName: string` — All positions share the same layer name;
 *   the resolver disambiguates via per-position `index: i` (Task 5.8.A
 *   primitive). Used when the master repeats a single layer name N times
 *   (HAvatarGroup `Avatar`, HCollapsibleSection `Button`).
 *
 * - `nestedLayerName: string[]` — One unique layer name per position; no
 *   index is emitted (each name resolves to one instance via plain
 *   `findAll(name === X)`). Used when the master gives each position a
 *   distinct name (HFloatingToolbar `Button 1` … `Button 6`).
 *
 * Surplus array entries (beyond `maxIndex`) are dropped; empty payloads
 * emit nothing — the baked default at that position shows through.
 *
 * Convention: `vueProp` is a walker synthetic (`_<name>`) so all
 * Vue → Figma value derivation lives in the walker; the registry only
 * declares the wiring.
 */
type NestedArrayPayloadMapping = {
  kind: 'nested-array-payload'
  vueProp: string
  nestedLayerName: string | string[]
  maxIndex: number
}

/**
 * Fill a Figma SLOT node by appending the captured Vue default-slot children.
 * `vueProp` is conventionally `_defaultSlot` (synthesised by the walker from
 * the component's DOM children after sealing is removed in Phase 1).
 * `slotIdentifier` is the value of `componentPropertyReferences.slotContentId`
 * on the target Figma SLOT node — verified via the Phase 0 audit.
 */
type SlotContentMapping = {
  kind: 'slot-content'
  vueProp: string
  slotIdentifier: string
}

// =============================================================================
// Shared variant translators
// =============================================================================

const BOOL_VARIANT_VALUES: Record<string, string> = { true: 'True', false: 'False' }

/**
 * Resolve a Vue prop value to a Figma VARIANT value through an optional
 * `values` lookup, with one coercion: Vue serializes a *bare* boolean
 * attribute (`<HAccordion hasSwitch>`) as the empty string `''`, which means
 * the prop is present/true. For boolean variants (the `values` map carries a
 * `true` key) we treat `''` as `'true'` before the lookup — otherwise the
 * empty string would pass straight to Figma's `setProperties`, which rejects
 * it and drops the whole instance to fallback. Non-boolean variants (no
 * `true` key) are unaffected.
 */
function resolveVariantValue(value: unknown, values?: Record<string, string>): string {
  const lookupKey = value === '' && values?.true !== undefined ? 'true' : String(value)
  return values?.[lookupKey] ?? lookupKey
}

/** HButton + HSplitButton — kebab `tier-intent` → title-case `Tier/Intent`.
 *  Exported so the walker can pre-resolve `type` on per-button payloads
 *  (Task 5.8.D — HCollapsibleSection buttons[]; Task 5.8.C — HFloatingToolbar
 *  actions[]) without re-implementing the translation table. */
export const BUTTON_TYPE_VALUES: Record<string, string> = {
  'primary-highlight': 'Primary/Highlight',
  'primary-danger': 'Primary/Danger',
  'primary-warning': 'Primary/Warning',
  'primary-success': 'Primary/Success',
  'secondary-default': 'Secondary/Default',
  'tertiary-default': 'Tertiary/Default',
  'tertiary-highlight': 'Tertiary/Highlight',
  'tertiary-danger': 'Tertiary/Danger',
  'clear-default': 'Clear/Default',
  'clear-highlight': 'Clear/Highlight',
  'clear-danger': 'Clear/Danger',
  'outline-highlight': 'Outline/Highlight',
  'outline-danger': 'Outline/Danger',
  'outline-warning': 'Outline/Warning',
  'outline-success': 'Outline/Success',
}

/** HBadge — note reversed `Intent/Tier` order and `Primar/Warning` typo. */
const BADGE_TYPE_VALUES: Record<string, string> = {
  default: 'Default',
  'info-primary': 'Primary/Info',
  'danger-primary': 'Primary/Danger',
  'warning-primary': 'Primar/Warning',
  'success-primary': 'Primary/Success',
  'info-secondary': 'Secondary/Info',
  'danger-secondary': 'Secondary/Danger',
  'warning-secondary': 'Secondary/Warning',
  'success-secondary': 'Secondary/Success',
}

/** HAlert + HBanner. */
const ALERT_TYPE_VALUES: Record<string, string> = {
  info: 'Info', danger: 'Danger', warning: 'Warning', success: 'Success', neutral: 'Neutral',
}

const LIGHT_DARK_VALUES: Record<string, string> = { light: 'Light', dark: 'Dark' }

export const TAG_THEME_VALUES: Record<string, string> = {
  green: 'Green', blue: 'Blue', orange: 'Orange', red: 'Red',
  purple: 'Purple', gray: 'Gray', white: 'White',
}

const ORIENTATION_VALUES: Record<string, string> = {
  horizontal: 'Horizontal', vertical: 'Vertical',
}

const ROUND_SQUARE_VALUES: Record<string, string> = { round: 'Round', square: 'Square' }

/** HAvatar — Vue `sm`/`md`/`lg`/`xl` → Figma `sm - 24` etc. */
const AVATAR_SIZE_VALUES: Record<string, string> = {
  sm: 'sm - 24', md: 'md - 32', lg: 'lg - 40', xl: 'xl - 64',
}

const AVATAR_BADGE_VALUES: Record<string, string> = { sm: 'Small', lg: 'Large' }

/** HModal — Vue size token → Figma pixel-suffixed variant. */
const MODAL_SIZE_VALUES: Record<string, string> = {
  sm: 'sm - 300', md: 'md - 600', lg: 'lg - 900',
  xl: 'xl - 1200', full: 'full', fullscreen: 'full',
}

/** HDrawer — Vue size token → Figma rem-suffixed variant. */
const DRAWER_SIZE_VALUES: Record<string, string> = {
  sm: 'sm (20rem)', md: 'md (28rem)', lg: 'lg (32rem)',
}

/** HPopover floatingPadding → Padding variant. */
const POPOVER_PADDING_VALUES: Record<string, string> = {
  default: 'Compact (8px)', thick: 'Loose (16px)',
}

/** HCollapsibleSection size → Padding size variant. */
const COLLAPSIBLE_PADDING_VALUES: Record<string, string> = { sm: 'S', md: 'M' }

/** HSelectOption — runtime State (walker-synthetic _state) → Figma variant. */
const SELECT_OPTION_STATE_VALUES: Record<string, string> = {
  default: 'Default', hovered: 'Hovered', active: 'Active', selected: 'Selected',
}

/** HDropdownOption — runtime State (walker-synthetic _state) → Figma variant. */
const DROPDOWN_OPTION_STATE_VALUES: Record<string, string> = {
  default: 'Default', hovered: 'Hovered', active: 'Active',
}

/** TreeNode nest level (Vue exposes via tmNode.level) — capped at 3 in Figma. */
const TREE_NEST_LEVEL_VALUES: Record<string, string> = {
  '0': '0', '1': '1', '2': '2', '3': '3',
}

/** TreeNode state — derived from DOM data-state attribute by the walker. */
const TREE_STATE_VALUES: Record<string, string> = {
  default: 'Default',
  hovered: 'Hovered',
  active: 'Active',
  renaming: 'Renaming',
  'hovered-on-node-line': 'Hovered on Node line',
}

/** HHeroBanner color. */
const HERO_COLOR_VALUES: Record<string, string> = {
  blue: 'Blue', white: 'White', green: 'Green',
}

/** HCopyBox multiline → Type variant. */
const COPYBOX_TYPE_VALUES: Record<string, string> = {
  true: 'Multi-line Textarea', false: 'Single-line TextInput',
}

/** HSelect theme. */
const SELECT_THEME_VALUES: Record<string, string> = {
  normal: 'Default', underline: 'Underline',
}

/** HBanner theme → "is Full width?" variant. */
const BANNER_WIDTH_VALUES: Record<string, string> = {
  inline: 'False', 'full-width': 'True',
}

// =============================================================================
// Registry — `full` entries
// =============================================================================

const FULL_ENTRIES: ComponentMapEntry[] = [
  // ---- Actions ------------------------------------------------------------
  {
    vueName: 'HButton',
    figmaKey: '8616f8dfac93463127f0e72a3beee3e9fe165e46',
    mappingMode: 'full',
    defaultVariant: { State: 'Default', Theme: 'Light', Size: 'md', 'Icon Only': 'False' },
    propMap: [
      { kind: 'variant', vueProp: 'type', figmaProperty: 'Type', values: BUTTON_TYPE_VALUES },
      { kind: 'variant', vueProp: 'size', figmaProperty: 'Size' },
      { kind: 'variant', vueProp: 'theme', figmaProperty: 'Theme', values: LIGHT_DARK_VALUES },
      { kind: 'text', vueProp: 'label', figmaSlot: 'Label' },
      { kind: 'boolean-presence', vueProp: 'icon', figmaSlot: 'Icon Left' },
      { kind: 'icon-swap', vueProp: 'icon', figmaSlot: '↳ Icon', iconLibraryKeyByName: HDS_ICON_LIBRARY },
      { kind: 'boolean-presence', vueProp: 'iconRight', figmaSlot: 'Icon Right' },
      { kind: 'icon-swap', vueProp: 'iconRight', figmaSlot: '↳ Icon Right', iconLibraryKeyByName: HDS_ICON_LIBRARY },
      { kind: 'boolean-presence', vueProp: 'shortcut', figmaSlot: 'hasShortcut?' },
      // Order matters — `disabled` after `active` so it wins when both are set.
      { kind: 'presence', vueProp: 'active', figmaProperty: 'State', trueValue: 'Active', falseValue: 'Default' },
      { kind: 'presence', vueProp: 'disabled', figmaProperty: 'State', trueValue: 'Disabled', falseValue: 'Default' },
      { kind: 'presence', vueProp: 'unified', figmaProperty: 'Icon Only', trueValue: 'True', falseValue: 'False' },
    ],
    silentProps: ['nativeType', 'href', 'to', 'replace', 'target', 'iconSpin', 'iconRightSpin', 'iconSize'],
    notes: 'Per phase-05-audit/HButton.md (2026-05-26). Reference-shape full coverage. `block` is deferred to Phase 5.6 stretchPolicy heuristic (Vue `block=true` may want STRETCH against parent autolayout). `loading` stays a true gap — no Vue→Figma surface today, intentionally trips partial-coverage. `shortcut` text threads into nested HShortcut via walker recursion.',
  },

  // HSplitButton's Figma surface only exposes top-level `Type`, but its two
  // children ("Left Button" and "Arrow Button") are full Button instances —
  // we propagate `type`, `size`, and `theme` to both via nested mappings.
  {
    vueName: 'HSplitButton',
    figmaKey: '7b1d97f144a920b67c8288878b0eaefe3be069ce',
    mappingMode: 'full',
    propMap: [
      { kind: 'variant', vueProp: 'type', figmaProperty: 'Type', values: BUTTON_TYPE_VALUES },
      { kind: 'nested-variant', vueProp: 'type', nestedLayerName: 'Left Button', figmaProperty: 'Type', values: BUTTON_TYPE_VALUES },
      { kind: 'nested-variant', vueProp: 'type', nestedLayerName: 'Arrow Button', figmaProperty: 'Type', values: BUTTON_TYPE_VALUES },
      { kind: 'nested-variant', vueProp: 'size', nestedLayerName: 'Left Button', figmaProperty: 'Size' },
      { kind: 'nested-variant', vueProp: 'size', nestedLayerName: 'Arrow Button', figmaProperty: 'Size' },
      // Button labels — Vue's leftButton/rightButton are string OR ButtonProps.
      // Walker normalises to _<prop>Label synthetic (extracts .label if object).
      { kind: 'nested-text', vueProp: '_leftButtonLabel', nestedLayerName: 'Left Button', figmaSlot: 'Label' },
      { kind: 'nested-text', vueProp: '_rightButtonLabel', nestedLayerName: 'Arrow Button', figmaSlot: 'Label' },
    ],
    deferredProps: {
      'leftButton.icon': 'Object-form leftButton with icon → nested Button icon-swap not yet threaded. Requires deeper walker synthesis (object unwrap + nested-icon-swap).',
      'rightButton.icon': 'Same as leftButton.icon.',
      rightDropdown: 'Dropdown overlay — Phase 8 territory.',
    },
    notes: 'Figma Split Button exposes only Type at the top level; size + type propagate to the two nested Button instances. Walker normalises leftButton/rightButton (string|ButtonProps) → _leftButtonLabel/_rightButtonLabel synthetic strings. Per phase-05-audit/HSplitButton.md (2026-05-26): object-form button icon threading + rightDropdown overlay deferred.',
  },

  // ---- Icon (special-case sentinel) --------------------------------------
  {
    vueName: 'HIcon',
    figmaKey: '__icon_by_name__',
    mappingMode: 'full',
    propMap: [],
    silentProps: ['spin', 'border'],
    stretchPolicy: 'never',
    notes: 'Sentinel figmaKey — `name` prop drives icon import via HDS_ICON_LIBRARY (444 entries). spin/border are CSS-only effects. `stretchPolicy: never` because the icon master is aspect-locked at the size resolved from `size` prop — letting the parent autolayout FILL would visibly distort the glyph. Per phase-05-audit/HIcon.md (2026-05-26).',
  },

  // ---- Feedback ----------------------------------------------------------
  {
    vueName: 'HAlert',
    figmaKey: 'fff3f35a01c19d160dbb5d481bd9cec8ab5f24fc',
    mappingMode: 'full',
    propMap: [
      { kind: 'variant', vueProp: 'type', figmaProperty: 'Semantic', values: ALERT_TYPE_VALUES },
      { kind: 'text', vueProp: 'title', figmaSlot: 'Title' },
      { kind: 'boolean-presence', vueProp: 'description', figmaSlot: 'hasDescription?' },
      // Figma slot retains the misspelling "Decription" — preserve verbatim.
      { kind: 'text', vueProp: 'description', figmaSlot: '↳ Decription' },
      { kind: 'boolean-presence', vueProp: 'dismissible', figmaSlot: 'isDismissable?' },
      { kind: 'boolean-presence', vueProp: 'dismissable', figmaSlot: 'isDismissable?' },
      { kind: 'boolean-presence', vueProp: 'button', figmaSlot: 'hasButton?' },
    ],
    silentProps: ['hideIcon', 'duration'],
    deferredProps: {
      'button.label': 'Object-form button label not threaded to nested HButton instance. Resolution: _buttonLabel object-unwrap synthetic + nested-text on the nested HButton (same pattern as HHeroBanner _buttonLabel/_secondaryButtonLabel). Task 5.5.B + 5.2 walker work.',
    },
    notes: 'Per phase-05-audit/HAlert.md (2026-05-26). `↳ Decription` Figma typo preserved verbatim. hideIcon + duration silent; object-form button label deferred to Task 5.5.B (mirrors HHeroBanner pattern).',
  },

  {
    vueName: 'HBanner',
    figmaKey: '31f2029a5306c99573dc36520dba165df53d79dc',
    mappingMode: 'full',
    defaultVariant: { Type: 'Info', 'is Full width?': 'False' },
    propMap: [
      { kind: 'variant', vueProp: 'type', figmaProperty: 'Type', values: ALERT_TYPE_VALUES },
      { kind: 'text', vueProp: 'title', figmaSlot: 'Title' },
      { kind: 'boolean-presence', vueProp: 'description', figmaSlot: 'hasDescription?' },
      { kind: 'text', vueProp: 'description', figmaSlot: '↳ Description' },
      { kind: 'boolean-presence', vueProp: 'dismissible', figmaSlot: 'isDismissable?' },
      { kind: 'boolean-presence', vueProp: 'dismissable', figmaSlot: 'isDismissable?' },
      { kind: 'boolean-presence', vueProp: 'button', figmaSlot: 'hasButton?' },
      { kind: 'variant', vueProp: 'theme', figmaProperty: 'is Full width?', values: BANNER_WIDTH_VALUES },
    ],
    silentProps: ['hideIcon'],
    deferredProps: {
      'button.label': 'Same gap as HAlert — object-form button label needs _buttonLabel object-unwrap synthetic + nested-text on the nested HButton. Task 5.5.B + 5.2.',
    },
    notes: 'Per phase-05-audit/HBanner.md (2026-05-26). Same shape as HAlert (`theme → is Full width?` is the only added axis). hideIcon silent; object-form button label deferred to Task 5.5.B.',
  },

  {
    vueName: 'HProgressBar',
    figmaKey: '2758fad0bb0080fdfefd8e9ca087494d272ee4e7',
    mappingMode: 'full',
    defaultVariant: { State: 'Default', Size: 'sm' },
    propMap: [
      { kind: 'variant', vueProp: 'type', figmaProperty: 'State', values: { default: 'Default', error: 'Error' } },
      { kind: 'variant', vueProp: 'size', figmaProperty: 'Size' },
      { kind: 'text', vueProp: 'percentage', figmaSlot: 'Progress value' },
    ],
  },

  // ---- Data display ------------------------------------------------------
  {
    vueName: 'HBadge',
    figmaKey: '03033b74834ed5f847a2278a510068fe7acf9634',
    mappingMode: 'full',
    defaultVariant: { State: 'Default', 'iconOnly?': 'False' },
    propMap: [
      { kind: 'variant', vueProp: 'type', figmaProperty: 'Type', values: BADGE_TYPE_VALUES },
      { kind: 'text', vueProp: 'label', figmaSlot: 'Badge Value' },
      { kind: 'boolean-presence', vueProp: 'icon', figmaSlot: 'Icon Left' },
      { kind: 'icon-swap', vueProp: 'icon', figmaSlot: '↳ Badge Icon', iconLibraryKeyByName: HDS_ICON_LIBRARY },
      { kind: 'boolean-presence', vueProp: 'iconRight', figmaSlot: 'Right icon?' },
      { kind: 'presence', vueProp: 'disabled', figmaProperty: 'State', trueValue: 'Disabled', falseValue: 'Default' },
    ],
    silentProps: ['size', 'as', 'asDiv', 'to', 'href', 'target', 'rel'],
    stretchPolicy: 'never',
    notes: '"Primar/Warning" preserves the Figma source typo. Per phase-05-audit/HBadge.md (2026-05-26): size silent (no Size variant on master); as/asDiv/to/href/target/rel are HTML render-as / routing tokens. `stretchPolicy: never` because the badge master has fixed corner radius + intrinsic chrome — FILL on the parent autolayout flattens the pill shape (Phase 5 Task 5.6).',
  },

  {
    vueName: 'HTag',
    figmaKey: '4b307ec102c6177365b05a1eac7c081c6bf4d841',
    mappingMode: 'full',
    defaultVariant: { State: 'Default', 'Nested tag?': 'False', 'has Border?': 'True', 'Dashed border?': 'False' },
    propMap: [
      { kind: 'text', vueProp: 'tag', figmaSlot: 'Text' },
      { kind: 'variant', vueProp: 'theme', figmaProperty: 'Theme', values: TAG_THEME_VALUES },
      { kind: 'boolean-presence', vueProp: 'icon', figmaSlot: 'Left icon?' },
      { kind: 'icon-swap', vueProp: 'icon', figmaSlot: '↳ Left Icon', iconLibraryKeyByName: HDS_ICON_LIBRARY },
      { kind: 'boolean-presence', vueProp: 'iconRight', figmaSlot: 'Right icon?' },
      { kind: 'icon-swap', vueProp: 'iconRight', figmaSlot: '↳ Right Icon', iconLibraryKeyByName: HDS_ICON_LIBRARY },
      { kind: 'boolean-presence', vueProp: 'closeable', figmaSlot: 'Closable?' },
      { kind: 'presence', vueProp: 'disabled', figmaProperty: 'State', trueValue: 'Disabled', falseValue: 'Default' },
      { kind: 'presence', vueProp: 'rootTag', figmaProperty: 'Nested tag?', trueValue: 'True', falseValue: 'False' },
      { kind: 'text', vueProp: 'rootTag', figmaSlot: 'Nested group' },
      // Walker-synthetic Dashed border? gate (Task 5.2.A).
      { kind: 'variant', vueProp: '_isDashed', figmaProperty: 'Dashed border?', values: BOOL_VARIANT_VALUES },
    ],
    silentProps: ['maxWidthInRem'],
    stretchPolicy: 'never',
    syntheticProps: {
      _isDashed: {
        source: 'borderStyle',
        sourceProps: ['borderStyle'],
        description: "True iff borderStyle === 'dashed'. Drives the Dashed border? variant.",
      },
    },
    notes: 'Hex `theme` values (e.g. "#8B5CF6") fall through the translator and trip partial coverage. _isDashed walker synthetic drives Dashed border? variant (compute lands in Task 5.2). maxWidthInRem is CSS-only. Icon-swap rows are variant-conditional in Figma (leftIcon1 / rightIcon1 INSTANCE_SWAP cpd exist only on the Nested tag?=False branch); when rootTag is true the Nested group TEXT path takes over instead. `stretchPolicy: never` (Phase 5 Task 5.6) — tag chrome (pill radius + 1px border) breaks under FILL.',
  },

  {
    vueName: 'HAvatar',
    figmaKey: '1ad3b06c5023dcae3ba55972038ad290c65ab4ed',
    mappingMode: 'full',
    defaultVariant: { Type: 'Text', Shape: 'Round', Badge: 'None' },
    propMap: [
      { kind: 'variant', vueProp: 'size', figmaProperty: 'Size', values: AVATAR_SIZE_VALUES },
      { kind: 'variant', vueProp: 'shape', figmaProperty: 'Shape', values: ROUND_SQUARE_VALUES },
      { kind: 'variant', vueProp: 'badge', figmaProperty: 'Badge', values: AVATAR_BADGE_VALUES },
      // Avatar Type variant has three states: Text (initials), Icon, Image.
      // initials row fires first (no-op trueValue/falseValue both Text — kept
      // for historical compatibility, will be cleaned up alongside the Icon
      // falseValue fix once 5.7 smoke confirms no regression). image row
      // overrides Type to Image when the photo prop is passed.
      { kind: 'presence', vueProp: 'initials', figmaProperty: 'Type', trueValue: 'Text', falseValue: 'Text' },
      { kind: 'presence', vueProp: 'image', figmaProperty: 'Type', trueValue: 'Image', falseValue: 'Text' },
    ],
    silentProps: ['name', 'tag', 'href', 'target', 'to', 'replace'],
    syntheticProps: {
      _imageFill: {
        source: 'DOM <img>.src on the Avatar root (or [data-image-src]).',
        description: 'Captures the prototype\'s actual photo URL so the Image variant\'s placeholder fill can be swapped at apply time. Walker reads img.currentSrc / src; the Figma applier writes it as an ImagePaint on the variant\'s fill after setProperties resolves Type=Image. Wiring in Task 5.2 (walker-synthetics module + applier hook).',
        sourceProps: ['image'],
      },
    },
    deferredProps: {},
    notes: 'Type variant has three states (Text/Icon/Image) — image presence flips Type=Image. _imageFill walker synthetic (Task 5.2) carries the actual <img> src so the Image variant\'s placeholder fill can be overridden as ImagePaint at apply time.',
  },

  // ---- Input & control ---------------------------------------------------
  {
    vueName: 'HCheckbox',
    figmaKey: '89b31ba669f404f1e249b67c24ced37fada63236',
    mappingMode: 'full',
    defaultVariant: { 'isChecked?': 'False', 'isIndeterminate?': 'False', 'isDisabled?': 'False' },
    propMap: [
      { kind: 'variant', vueProp: 'modelValue', figmaProperty: 'isChecked?', values: BOOL_VARIANT_VALUES },
      { kind: 'variant', vueProp: 'disabled', figmaProperty: 'isDisabled?', values: BOOL_VARIANT_VALUES },
      { kind: 'boolean-presence', vueProp: 'label', figmaSlot: 'hasLabel?' },
      { kind: 'text', vueProp: 'label', figmaSlot: 'Label' },
      { kind: 'boolean-presence', vueProp: 'description', figmaSlot: 'hasDescription?' },
      { kind: 'text', vueProp: 'description', figmaSlot: 'Description' },
      // Walker-synthetic isIndeterminate? gate (Task 5.2.C — DOM input.indeterminate).
      { kind: 'variant', vueProp: '_isIndeterminate', figmaProperty: 'isIndeterminate?', values: BOOL_VARIANT_VALUES },
    ],
    syntheticProps: {
      _isIndeterminate: {
        source: 'DOM input.indeterminate (or [aria-checked=mixed])',
        description: 'Indeterminate state lives on the input DOM, not on Vue props. Walker reads it at capture time (Task 5.2). Drives the isIndeterminate? variant when the propMap row lands in Track C.',
      },
    },
    silentProps: ['name', 'value', 'required'],
    suppressTokens: true,
    notes: 'Indeterminate state is DOM-only on Vue HCheckbox — walker synthesises _isIndeterminate from input.indeterminate / aria-checked. Per phase-05-audit/HCheckbox.md (2026-05-26). `suppressTokens`: the captured `<label>`/`<input>` wrapper carries text-color and border-color tokens that target the outer frame; the Figma master\'s chrome (box, checkmark, label spacing) lives on inner layers with their own bound colors. Outer-frame token application produced double-painted strokes and mis-tinted labels.',
  },

  {
    vueName: 'HRadio',
    figmaKey: '0ba452cd96c77f98cff07b45e65f513bea19cd91',
    mappingMode: 'full',
    defaultVariant: { 'isChecked?': 'False', 'isDisabled?': 'False' },
    propMap: [
      // HRadio's checked state is parent-driven (HRadioGroup `modelValue ===
      // this.value`). Phase 3 must compute it from DOM `[data-state=checked]`
      // and emit as `_isChecked` for this mapping to fire.
      { kind: 'variant', vueProp: '_isChecked', figmaProperty: 'isChecked?', values: BOOL_VARIANT_VALUES },
      { kind: 'variant', vueProp: 'disabled', figmaProperty: 'isDisabled?', values: BOOL_VARIANT_VALUES },
      { kind: 'boolean-presence', vueProp: 'label', figmaSlot: 'hasLabel?' },
      { kind: 'text', vueProp: 'label', figmaSlot: 'Label' },
    ],
    syntheticProps: {
      _isChecked: {
        source: 'DOM [data-state=checked] / [aria-checked=true]',
        description: 'Radio "checked" lives on the parent HRadioGroup (modelValue === this.value), not on HRadio. Walker reads the DOM attribute at capture time (Task 5.2).',
      },
    },
    silentProps: ['value'],
    suppressTokens: true,
    notes: 'Per phase-05-audit/HRadio.md (2026-05-26). `_isChecked` is a Task 5.2 walker synthetic — until it lands, smart-instanced radios all render as unchecked. `suppressTokens`: same reasoning as HCheckbox/HSwitch — radio chrome (circle + dot + label) lives on inner layers with their own bound colors; captured outer-frame tokens mis-paint.',
  },

  {
    vueName: 'HSwitch',
    figmaKey: '365554bcfca9405d36be5241e18c3dcad5cd5c50',
    mappingMode: 'full',
    defaultVariant: { Size: 'md', 'isChecked?': 'False', 'isDisabled?': 'False' },
    propMap: [
      { kind: 'variant', vueProp: 'size', figmaProperty: 'Size' },
      { kind: 'variant', vueProp: 'modelValue', figmaProperty: 'isChecked?', values: BOOL_VARIANT_VALUES },
      { kind: 'variant', vueProp: 'disabled', figmaProperty: 'isDisabled?', values: BOOL_VARIANT_VALUES },
      { kind: 'boolean-presence', vueProp: 'label', figmaSlot: 'hasLabel?' },
      { kind: 'text', vueProp: 'label', figmaSlot: 'Label' },
    ],
    silentProps: ['name', 'value', 'required'],
    suppressTokens: true,
    notes: 'Per phase-05-audit/HSwitch.md (2026-05-26). Bottom Helper Text + hasInfo? Figma cpds have no Vue counterpart — defaults are False, matching Vue render. `suppressTokens`: the captured wrapper carries text-color and surface-color tokens that target the outer frame; the master\'s track + thumb + label live on inner layers with their own bound colors, and applying the outer tokens overrode every internal paint (user-reported regression — switch chrome appeared fully tinted).',
  },

  {
    vueName: 'HTextInput',
    figmaKey: 'b870558629eb71e2df8c91b59c3f87caa1ad5806',
    mappingMode: 'full',
    defaultVariant: { State: 'Default', 'hasTag?': 'False' },
    propMap: [
      // Placeholder is the Figma `Value` slot's content when the input is in
      // its Default (empty) state — write it first, then let modelValue
      // overwrite when the consumer has actual content. The text mapping
      // skips empty / undefined values, so placeholder stays through when
      // modelValue is absent.
      { kind: 'text', vueProp: 'placeholder', figmaSlot: 'Value' },
      { kind: 'text', vueProp: 'modelValue', figmaSlot: 'Value' },
      { kind: 'boolean-presence', vueProp: 'iconLeft', figmaSlot: 'Icon Left?' },
      { kind: 'icon-swap', vueProp: 'iconLeft', figmaSlot: '↳ Icon Left', iconLibraryKeyByName: HDS_ICON_LIBRARY },
      { kind: 'boolean-presence', vueProp: 'iconRight', figmaSlot: 'Icon Right?' },
      { kind: 'icon-swap', vueProp: 'iconRight', figmaSlot: '↳ Icon Right', iconLibraryKeyByName: HDS_ICON_LIBRARY },
      { kind: 'boolean-presence', vueProp: 'topText', figmaSlot: 'Top Helper Text' },
      { kind: 'text', vueProp: 'topText', figmaSlot: '↳ Top Helper Text' },
      { kind: 'boolean-presence', vueProp: 'bottomText', figmaSlot: 'Bottom Helper Text' },
      { kind: 'text', vueProp: 'bottomText', figmaSlot: '↳ Bottom Helper Text' },
      // State order matters — later presence mappings overwrite earlier ones
      // when both fire. Inputted (walker-synthetic, non-empty modelValue)
      // sits first so Error / Disabled still win when also set.
      { kind: 'presence', vueProp: '_isInputted', figmaProperty: 'State', trueValue: 'Inputted', falseValue: 'Default' },
      { kind: 'presence', vueProp: 'isInvalid', figmaProperty: 'State', trueValue: 'Error', falseValue: 'Default' },
      { kind: 'presence', vueProp: 'disabled', figmaProperty: 'State', trueValue: 'Disabled', falseValue: 'Default' },
    ],
    syntheticProps: {
      _isInputted: {
        source: 'modelValue (non-empty after String() coercion)',
        sourceProps: ['modelValue'],
        description: 'True iff modelValue is a defined non-empty scalar — flips the State variant to Inputted so the Figma master renders the entered-value styling instead of the Default placeholder. Empty string explicitly does NOT trigger Inputted (it\'s the natural "no input yet" form, even though Vue\'s bare-boolean idiom treats empty string as present elsewhere).',
      },
    },
    silentProps: ['id', 'containerClass'],
    notes: 'Per phase-05-audit/HTextInput.md (2026-05-26). Reference-shape full coverage. hasTag?=True is driven by the HTagInput alias entry; HTextInput itself locks at False. `placeholder` writes to the `Value` slot first; `modelValue` overrides when the consumer has actual content — gives the Figma master\'s Default-state placeholder rendering when no value is set, real text otherwise. When modelValue is non-empty the walker also emits `_isInputted` which flips State=Inputted (still overridden by Error / Disabled when applicable).',
  },

  {
    vueName: 'HTextArea',
    figmaKey: 'b88c1695e71e0766debd8fdb88396de6c28cff5a',
    mappingMode: 'full',
    defaultVariant: { State: 'Default', 'hasTag?': 'False' },
    propMap: [
      // Same placeholder → modelValue ordering and Inputted state logic as
      // HTextInput; see that entry for the full rationale.
      { kind: 'text', vueProp: 'placeholder', figmaSlot: 'Value' },
      { kind: 'text', vueProp: 'modelValue', figmaSlot: 'Value' },
      { kind: 'boolean-presence', vueProp: 'iconLeft', figmaSlot: 'Icon Left?' },
      { kind: 'icon-swap', vueProp: 'iconLeft', figmaSlot: '↳ Icon Left', iconLibraryKeyByName: HDS_ICON_LIBRARY },
      { kind: 'boolean-presence', vueProp: 'iconRight', figmaSlot: 'Icon Right?' },
      { kind: 'icon-swap', vueProp: 'iconRight', figmaSlot: '↳ Icon Right', iconLibraryKeyByName: HDS_ICON_LIBRARY },
      { kind: 'boolean-presence', vueProp: 'topText', figmaSlot: 'Top Helper Text' },
      { kind: 'text', vueProp: 'topText', figmaSlot: '↳ Top Helper Text' },
      { kind: 'boolean-presence', vueProp: 'bottomText', figmaSlot: 'Bottom Helper Text' },
      { kind: 'text', vueProp: 'bottomText', figmaSlot: '↳ Bottom Helper Text' },
      { kind: 'presence', vueProp: '_isInputted', figmaProperty: 'State', trueValue: 'Inputted', falseValue: 'Default' },
      { kind: 'presence', vueProp: 'isInvalid', figmaProperty: 'State', trueValue: 'Error', falseValue: 'Default' },
      { kind: 'presence', vueProp: 'disabled', figmaProperty: 'State', trueValue: 'Disabled', falseValue: 'Default' },
    ],
    syntheticProps: {
      _isInputted: {
        source: 'modelValue (non-empty after String() coercion)',
        sourceProps: ['modelValue'],
        description: 'See HTextInput entry — same synthesis. Flips State=Inputted when modelValue has content.',
      },
    },
    silentProps: ['id', 'containerClass'],
    notes: 'Per phase-05-audit/HTextArea.md (2026-05-26). Identical Vue surface + Figma cpd to HTextInput — see that audit for full breakdown. Only difference is the rendered HTML element (`<textarea>` vs `<input>`). Placeholder / modelValue / Inputted state behave identically.',
  },

  // HField — form-field layout wrapper. Promoted from fallback-only per
  // phase-05-audit/HField.md (2026-05-26). The dead `HFormField` duplicate
  // (was pointing to the same figmaKey, never matched any Vue export) was
  // deleted in the same audit pass.
  //
  // Nested-instance threading: Form Field's outer cpd exposes only
  // `Direction` + `Input Type` INSTANCE_SWAP. The label / asterisk / icons /
  // tooltip-icon all live on a nested 'Form Label' INSTANCE — which is a real
  // library instance of the published "Title Text" component (figmaKey
  // dc121697152cf59fbcd72d5488e70415d2f7ea18, see audit-output.json:844).
  // Title Text has its own cpd (Text Value / Required? / hasIconLeft? +
  // ↳ Icon Left / hasHelperIcon? + ↳ Helper Icon), so the existing
  // nested-text / nested-boolean-presence / nested-icon-swap primitives
  // address it through layerName 'Form Label' without any new walker shape.
  //
  // Description has no Form Field surface — the swapped child (Text Input,
  // etc.) carries Bottom Helper Text. That threading lands when the walker
  // recurses into the wrapped Vue input, which has its own registry entry.
  //
  // INSTANCE_SWAP wiring for `Input Type` is a separate Task 5.5 workstream.
  {
    vueName: 'HField',
    figmaKey: 'e8046dd36fd1644da161ae3bc8751403a8b9a9b5',
    mappingMode: 'full',
    propMap: [
      { kind: 'variant', vueProp: 'labelPosition', figmaProperty: 'Direction', values: { top: 'Vertical', left: 'Horizontal' } },
      // Nested 'Form Label' is a Title Text instance with its own cpd.
      { kind: 'nested-text', vueProp: 'label', nestedLayerName: 'Form Label', figmaSlot: 'Text Value#22531:31' },
      // necessityIndicator is `'asterisk' | 'never'`; walker synthesises
      // `_hasAsterisk` so only the explicit asterisk case flips Required?.
      { kind: 'nested-boolean-presence', vueProp: '_hasAsterisk', nestedLayerName: 'Form Label', figmaSlot: 'Required?#1014:17' },
      { kind: 'nested-boolean-presence', vueProp: 'leftIcon', nestedLayerName: 'Form Label', figmaSlot: 'hasIconLeft?#1014:4' },
      { kind: 'nested-icon-swap', vueProp: 'leftIcon', nestedLayerName: 'Form Label', figmaSlot: '↳ Icon Left#1014:0', iconLibraryKeyByName: HDS_ICON_LIBRARY },
      // tooltip flips the Title Text helper-icon (which renders the info
      // affordance designers click to read the tooltip body in static design).
      { kind: 'nested-boolean-presence', vueProp: 'tooltip', nestedLayerName: 'Form Label', figmaSlot: 'hasHelperIcon?#1014:6' },
      // description threads into the SWAPPED child (Input Type INSTANCE_SWAP)
      // — Form Field has no description area of its own. The default swap is
      // Text Input, whose Bottom Helper Text is the canonical landing slot.
      // errorLabel writes to the SAME slot (the State variant decides which
      // text is rendered) so it's not duplicated as a propMap row — runtime
      // already collapses description/errorLabel into one DOM text node, and
      // the Figma instance follows.
      //
      // Multi-swap-target threading (Textarea / Select / Switch / Checkbox /
      // Radio): each swap target uses different cpd suffix IDs. Add per-
      // target rows when their audits land — Phase 5 Task 5.5 INSTANCE_SWAP
      // wiring will unify these once it materialises.
      { kind: 'nested-boolean-presence', vueProp: 'description', nestedLayerName: 'Text Input', figmaSlot: 'Bottom Helper Text#24375:96' },
      { kind: 'nested-text', vueProp: 'description', nestedLayerName: 'Text Input', figmaSlot: '↳ Bottom Helper Text#24375:102' },
    ],
    notes: 'Per phase-05-audit/HField.md (2026-05-26). Label / asterisk / icons / tooltip thread into the nested Form Label (Title Text) instance. Description threads into the swapped child input — default Text Input only; Select / Textarea / etc. need additional propMap rows once their audits land. errorLabel reuses description\'s Bottom Helper Text slot (State variant gates visibility). `name`, `aria-describedby`, `validationMode`, `labelAlign` carry no Figma signal — kept silent per audit doc.',
  },

  // HSelect Trigger entry — the closed-state instance. Open-state Options
  // are emitted separately by phase 3 walker via DOM-as-truth, and resolved
  // through the Option-subcomponent default-instance entry below.
  {
    vueName: 'HSelect',
    figmaKey: 'e57764dddfa68e13258ff1cd34d53bb8470c1fc4',
    figmaSubcomponent: 'Trigger',
    mappingMode: 'full',
    defaultVariant: { Theme: 'Default', State: 'Default', 'hasTag?': 'False' },
    propMap: [
      { kind: 'variant', vueProp: 'theme', figmaProperty: 'Theme', values: SELECT_THEME_VALUES },
      { kind: 'text', vueProp: 'placeholder', figmaSlot: 'Value' },
      { kind: 'boolean-presence', vueProp: 'icon', figmaSlot: 'Icon Left?' },
      { kind: 'icon-swap', vueProp: 'icon', figmaSlot: '↳ Icon Left', iconLibraryKeyByName: HDS_ICON_LIBRARY },
      { kind: 'boolean-presence', vueProp: 'clearable', figmaSlot: 'isRemovable?' },
      // Refresh icon gate. Prototypes write `<HSelect refreshable @refresh="fn" />`
      // — `refreshable` is a passthrough boolean attribute that materialises
      // in vnode.props (HDS doesn't formally declare it, but Vue forwards the
      // bare attribute as `refreshable: ""`). `onRefresh` / `@refresh` are
      // event listeners and get stripped by extractUserDefinedProps
      // (component-detection.ts isEventKey filter), so they never reach the
      // registry. Drive the gate off the attribute we actually capture.
      { kind: 'boolean-presence', vueProp: 'refreshable', figmaSlot: 'isRefreshable?' },
      // Selected-value display: the walker injects `_resolvedValue` when
      // modelValue resolves against options. Overrides the placeholder text
      // mapping above (last writer wins on the same Figma slot/property) and
      // flips State to 'Selected'.
      { kind: 'text', vueProp: '_resolvedValue', figmaSlot: 'Value' },
      { kind: 'presence', vueProp: '_resolvedValue', figmaProperty: 'State', trueValue: 'Selected', falseValue: 'Default' },
      // hasTag? VARIANT flips when a multi-select trigger has 2+ resolved
      // selections rendered as removable tag chips. _hasTag synthetic
      // (Task 5.2) consumes `multiple` + resolved option count.
      { kind: 'variant', vueProp: '_hasTag', figmaProperty: 'hasTag?', values: BOOL_VARIANT_VALUES },
      // `disabled` MUST stay last so it overrides 'Selected' when the
      // component is both selected and disabled.
      { kind: 'presence', vueProp: 'disabled', figmaProperty: 'State', trueValue: 'Disabled', falseValue: 'Default' },
    ],
    syntheticProps: {
      _resolvedValue: {
        source: 'modelValue resolved against options[].value → .label',
        sourceProps: ['modelValue', 'options'],
        description: 'Walker looks up the selected option by modelValue and emits its label. Drives Value TEXT + State=Selected. Empty/undefined modelValue → empty synthetic, State stays Default.',
      },
      _hasTag: {
        source: 'multiple + resolved-option count from modelValue',
        sourceProps: ['multiple', 'modelValue'],
        description: 'True iff `multiple === true` AND the resolved option count is ≥ 2 (the threshold where HSelect switches the trigger from single-value text to a row of removable tag chips). Drives the hasTag? VARIANT.',
      },
      _showCheckmark: {
        source: 'showCheckmark prop, propagated to child HSelectOptions',
        sourceProps: ['showCheckmark'],
        description: 'Parent-level gate for the per-option checkmark on the selected state. Walker stamps this value onto each HSelectOption node so its `_isChecked` synthetic only flips `hasCheck?` BOOLEAN when both the option is selected AND the parent allows checkmarks. No HSelect Trigger cpd consumes this directly.',
      },
    },
    silentProps: [
      // Vue API surface that has no Figma cpd on the closed Trigger.
      'inputId', 'iconSpin',
      'refreshFn', 'refreshLoading',
      'groupSelectable', 'indeterminateKeys',
      'checkable', 'checkCascade', 'checkStrategy',
      'filterable', 'searchText', 'preserveSearchText', 'searchDebounce',
      'filterIncludeDirectChildren', 'filterIncludeStickyOptions',
      'filterAdvancedSearch', 'onSearch', 'searchLoading',
      'createable', 'createFn', 'createAtTop',
      'maxHeight', 'onScrollBottom', 'scrollBottomLoading',
      'preserveFocus', 'inline', 'matchAnchorSize', 'floatingClass',
      'optionProps', 'optionContentProps', 'optionDescriptionProps',
      'optionIndent', 'optionEmptyParentText',
    ],
    deferredProps: {},
    notes: 'Trigger (closed-state) mapping — open-menu via HSelectOptions/HSelectOption. _resolvedValue synthetic (modelValue+options) drives Value TEXT + State=Selected; _hasTag synthetic (multiple + resolved count ≥ 2) drives hasTag? VARIANT. `refreshable` passthrough attribute presence drives isRefreshable? (prototypes write `<HSelect refreshable @refresh="fn" />`; @refresh becomes vnode.props.onRefresh which the walker strips as an event key). State VARIANT also has runtime DOM modes (Hover/Focus/Error) — Task 5.2 _state synthetic. Top/Bottom Helper Text cpd are HField-threaded, not direct. hasTransformation? + isEditable? cpd both still exist on the Trigger master (use_figma drill 2026-05-26); neither has a Vue prop counterpart — designers toggle them in Figma. Duplicate key `0457285194fa…` exists in HDS source; picked older canonical pending HDS confirmation.',
  },

  // ---- Overlays ----------------------------------------------------------
  {
    vueName: 'HModal',
    figmaKey: '4c93a29a98a187b1b257a7ecde27f1a331940f0a',
    mappingMode: 'full',
    // Outer Modal cpd has ONLY `Size` VARIANT + `Footer#23449:23` BOOLEAN
    // (MCP-verified 2026-05-26 on COMPONENT_SET 23449:72277). The previous
    // entry treated `Footer` as a VARIANT — wrong; it's a BOOLEAN slot.
    defaultVariant: { Size: 'md - 600' },
    propMap: [
      { kind: 'variant', vueProp: 'size', figmaProperty: 'Size', values: MODAL_SIZE_VALUES },
      // Vue's `noFooter` inverts to Figma's `Footer` BOOLEAN slot. Walker
      // computes the synthetic `_hasFooter = noFooter !== true` so a normal
      // boolean mapping can fire; without inversion an explicit Vue
      // noFooter=false would still be dropped by the boolean kind check.
      { kind: 'boolean', vueProp: '_hasFooter', figmaSlot: 'Footer' },
      // Pattern 3: HModal is the ONLY component with a true Figma SLOT
      // (verified Phase 0 audit). The default-slot DOM children captured by
      // the walker are appended into this slot in smart mode.
      // NOTE: Title/Description text refs ('↳ Label#23449:15' and
      // '↳ Description#23449:17') sit on the nested Modal Inner/Header
      // instance, NOT on the outer Modal cpd — Phase 5 handles those via
      // nested-instance recursion (Task 5.5.A propMap row additions).
      { kind: 'slot-content', vueProp: '_defaultSlot', slotIdentifier: 'Slot#33638:5' },
      // Footer subcomponent props (added 2026-05-24): the nested Footer
      // instance has its own cpd including `↳ Left text` TEXT gated by
      // `Left text?` VARIANT. HModal's outer cpd does NOT expose these —
      // walker writes to the matched 'Footer' nested INSTANCE.
      { kind: 'nested-text', vueProp: 'leftText', nestedLayerName: 'Footer', figmaSlot: '↳ Left text' },
      { kind: 'nested-presence', vueProp: 'leftText', nestedLayerName: 'Footer', figmaProperty: 'Left text?', trueValue: 'True', falseValue: 'False' },
      // Header nested-instance threading (Task 5.5.A — original Phase 5 anchor).
      // The outer Modal cpd does not expose title/description/hasCheckbox; they
      // resolve via `setProperties` on the nested Header / Footer instances.
      // MCP-verified 2026-05-26 against _Modal/Header (23449:70112) and
      // _Modal/Footer (23449:70361).
      { kind: 'nested-text', vueProp: 'title', nestedLayerName: 'Header', figmaSlot: '↳ Label' },
      { kind: 'nested-text', vueProp: 'description', nestedLayerName: 'Header', figmaSlot: '↳ Description' },
      // Description#23449:18 BOOLEAN gates visibility on the Header instance
      // (defaultValue=true per MCP 2026-05-26). When Vue's `description` prop
      // is absent, the modal should render WITHOUT description — the previous
      // nested-boolean-presence row broke on undefined and the Figma default
      // text leaked through. Walker emits `_hasDescription` as an always-
      // defined boolean so this row always overrides the slot explicitly.
      { kind: 'nested-boolean-presence', vueProp: '_hasDescription', nestedLayerName: 'Header', figmaSlot: 'Description' },
      { kind: 'nested-variant', vueProp: 'hasCheckbox', nestedLayerName: 'Footer', figmaProperty: 'Checkbox?', values: BOOL_VARIANT_VALUES },
      // Footer Right Buttons are nested HButton instances (Secondary Action /
      // Primary Action) whose Label TEXT cpd carries the button text. Vue's
      // dismissButton / resolveButton accept a string or { label } object; the
      // walker unwraps the label into _dismissLabel / _resolveLabel. findAll
      // reaches these instances through the Footer → Right Buttons subtree, so
      // a single layer-name match threads the label two levels deep.
      { kind: 'nested-text', vueProp: '_dismissLabel', nestedLayerName: 'Secondary Action', figmaSlot: 'Label' },
      { kind: 'nested-text', vueProp: '_resolveLabel', nestedLayerName: 'Primary Action', figmaSlot: 'Label' },
    ],
    silentProps: [
      'shown', 'position', 'fullHeight', 'maskTransparent', 'maskBlurred',
      'checkbox',
      'disableFocusTrap', 'initialFocus', 'documentScrollable', 'transitionDisabled',
      'preventClickOutside', 'preventPressEscape', 'preventCloseAnimationDisabled',
      'disableOutsidePointerEvents', 'autoFocusElement', 'immediate',
      'onDismiss', 'onResolve', 'dismissLoading', 'resolveLoading',
      'teleportTo', 'teleportDisabled', 'teleportDefer',
    ],
    syntheticProps: {
      _hasFooter: {
        source: 'noFooter inverted (bare-attribute aware: noFooter === true || noFooter === "")',
        sourceProps: ['noFooter'],
        description: 'Figma exposes Footer visibility as a BOOLEAN slot (Footer#23449:23, defaultValue=true). Vue inverts the sense via `noFooter`. Walker emits `_hasFooter = !(noFooter === true || noFooter === "")` — the bare boolean attribute `<HModal noFooter>` serializes to "" and must read as no-footer, otherwise Figma renders its footer chrome on a footerless modal. MCP-verified 2026-05-26 against COMPONENT_SET 23449:72277.',
      },
      _hasDescription: {
        source: 'description (presence: non-empty string)',
        sourceProps: ['description'],
        description: 'Nested Header has Description#23449:18 BOOLEAN gating visibility (defaultValue=true per MCP 2026-05-26). When Vue omits the description prop, the modal should render without description — but the default-true cpd leaks placeholder text through. Walker emits an always-defined boolean so the nested-boolean-presence row explicitly overrides the slot to false on absence.',
      },
      _dismissLabel: {
        source: 'dismissButton (unwrapped: string | { label })',
        sourceProps: ['dismissButton'],
        description: 'Footer Secondary Action button Label TEXT cpd. dismissButton is a string or ButtonProps object; the walker unwraps its label so the nested-text row threads it onto the nested HButton instance. Empty/absent label → no override (Figma default stands).',
      },
      _resolveLabel: {
        source: 'resolveButton (unwrapped: string | { label })',
        sourceProps: ['resolveButton'],
        description: 'Footer Primary Action button Label TEXT cpd. Same unwrap shape as _dismissLabel.',
      },
    },
    deferredProps: {
      noCloseButton: 'HDS gap (MCP-verified 2026-05-26): Modal Header always renders Close Button across all variants — no visibility cpd on _Modal/Header. Design follow-up needed (request `Close button?` BOOLEAN on `_Modal/Header`).',
      noHeader: 'Task 5.5.B — partial workaround exists (NOT an HDS gap). Setting nested Header `label1` BOOLEAN to False collapses the title+description block to a minimal close-button-only header (h-52 per MCP-verified ModalHeaderProps 2026-05-26). Add nested-variant propMap row: layerName="Header", figmaProperty="Label?" (or whatever the cpd suffix resolves to), values: { true: "False", false: "True" } (inverted). Note: this still renders the Close Button — full Header removal would need outer Modal `Header?` BOOLEAN (which does not exist; that part IS an HDS gap).',
      checkboxLabel: 'Task 5.2 walker two-level nested recursion. Footer Checkbox?=True variant exposes a nested HCheckbox instance (23449:70580) with addressable Label TEXT (currently shows "Don\'t show again"). Walker path: Modal → Footer → Checkbox.Label.',
    },
    notes: 'MCP refresh 2026-05-26 (_Modal/Header at 23449:70112 and _Modal/Footer at 23449:70361 drilled fresh). Outer Modal cpd exposes only Size + Footer? + Slot. title/description/hasCheckbox addressed via nested-instance recursion on Header / Footer (Task 5.5.A). Right Buttons are nested HButton instances (Secondary Action / Primary Action) — their Label TEXT cpd is threaded from _dismissLabel / _resolveLabel (walker unwraps the string|object button prop; nested-text rows reach the instances via findAll through Footer → Right Buttons). Real HDS gaps are limited to noCloseButton (no visibility cpd on Close Button) and noHeader (no outer Header? BOOLEAN; partial workaround via nested Header Label variant — Task 5.5.B).',
  },

  {
    vueName: 'HDrawer',
    figmaKey: '224f6c8a0c7190629a8fce28640d3f3f0c46067a',
    mappingMode: 'full',
    defaultVariant: { Type: 'Inline', Size: 'sm (20rem)' },
    propMap: [
      { kind: 'variant', vueProp: 'size', figmaProperty: 'Size', values: DRAWER_SIZE_VALUES },
      { kind: 'text', vueProp: 'title', figmaSlot: 'Title' },
      { kind: 'boolean-presence', vueProp: 'description', figmaSlot: 'hasDescription?' },
      { kind: 'text', vueProp: 'description', figmaSlot: '↳ Description' },
      { kind: 'boolean', vueProp: 'dismissible', figmaSlot: 'showCloseButton?' },
      { kind: 'boolean', vueProp: 'resizable', figmaSlot: 'Resizable?' },
      // info is fully covered by boolean-presence — Figma exposes hasInfo?
      // BOOLEAN to toggle the info-icon trigger. The Vue string content shows
      // via runtime hover tooltip (not a Figma surface). MCP-verified
      // 2026-05-26 on Drawer COMPONENT_SET 26796:61677.
      { kind: 'boolean-presence', vueProp: 'info', figmaSlot: 'hasInfo?' },
      // Real SLOT (added 2026-05-24, HDS refactor from INSTANCE_SWAP).
      { kind: 'slot-content', vueProp: '_defaultSlot', slotIdentifier: 'Content Slot#34529:7' },
      // Walker-synthetic hasActions? gate (Task 5.2.D — named-slot presence).
      { kind: 'boolean-presence', vueProp: '_hasActions', figmaSlot: 'hasActions?' },
      // Unmapped Figma cpd (intentional, no Vue counterpart):
      //   show Resize tooltip?#28859:7 — design polish, default true; no Vue prop.
      //   Type (Inline/Surface) — no Vue counterpart; locked to Inline via defaultVariant.
    ],
    syntheticProps: {
      _hasActions: {
        source: 'named-slot presence: actions',
        description: 'True when prototype passes content into the named `actions` slot. Drives the outer `hasActions?` BOOLEAN gate (Task 5.5.B propMap row addition pending). Slot content itself is intentionally lossy — the cpd only exposes a boolean gate, not addressable per-action labels/icons. Same pattern as HCopyBox `_hasAdditionalButtons`.',
      },
    },
    notes: 'Per phase-05-audit/HDrawer.md (2026-05-26) + MCP refresh 2026-05-26 (Drawer COMPONENT_SET 26796:61677 drilled fresh). All Vue props resolve through the outer Drawer cpd via bubble-up keys — no nested-instance recursion needed. `info` is fully mapped via boolean-presence (Figma only gates icon visibility; string content is runtime tooltip). `Type` (Inline/Surface) and `show Resize tooltip?` Figma cpd have no Vue counterpart. _hasActions synthetic declared for Task 5.5.B propMap row addition.',
  },

  {
    vueName: 'HPopover',
    figmaKey: '6dca7afb107a75ba4563dd24e4f0e56d0ab1133e',
    mappingMode: 'full',
    defaultVariant: { Padding: 'Compact (8px)', 'has Caret?': 'False' },
    propMap: [
      { kind: 'variant', vueProp: 'floatingPadding', figmaProperty: 'Padding', values: POPOVER_PADDING_VALUES },
      { kind: 'variant', vueProp: 'arrow', figmaProperty: 'has Caret?', values: BOOL_VARIANT_VALUES },
      // Real SLOT (added 2026-05-24). Vue's `default` slot is the trigger;
      // body content lives in Vue's `content` slot, so walker synthesises
      // `_contentSlot` from `<template #content>` children.
      { kind: 'slot-content', vueProp: '_contentSlot', slotIdentifier: 'Popover Slot#34529:21' },
    ],
    syntheticProps: {
      _contentSlot: {
        source: 'named-slot vnodes: content',
        description: 'Vue content-slot children captured as slot-content packet for the outer Popover Slot#34529:21 SLOT. The default slot is the trigger and lives outside the popover instance (Phase 8 territory).',
      },
    },
    silentProps: [
      // Runtime / floating-ui / portal / focus props inherited from
      // PopperPropsPreTriggered. None have Figma surface.
      'open', 'trigger', 'delay', 'disableHoverableContent',
      'forceHoverProviderSafeAreas', 'disabled',
      'floatingTeleportTo', 'floatingTeleportDisabled', 'floatingTeleportDefer',
      'floatingClass', 'floatingStyle',
      'contentAsChild', 'anchor', 'safeAreaDuration', 'transformOrigin',
      'placement', 'strategy',
      'autoFocusElement', 'autoFocus', 'disableOutsidePointerEvents', 'disableTransform',
      'distance', 'skidding',
      'allowCollisions', 'collisionBoundary', 'collisionPadding',
      'noShift', 'noFlip', 'prioritizePlacement',
      'arrowPadding', 'autoAvailableSize', 'matchAnchorSize',
      'hideWhenDetached', 'updatePositionStrategy', 'trapFocus',
      'floatingProps', 'contentProps', 'contentClass', 'contentStyle',
    ],
    notes: 'Per phase-05-audit/HPopover.md (2026-05-26). Outer cpd is intentionally tiny (Padding + has Caret? + SLOT). Vue surface is mostly inherited PopperPropsPreTriggered — runtime positioning/portal/focus props with no Figma counterpart. Default slot is the trigger (lives outside the popover instance; Phase 8); content slot fills the SLOT.',
  },

  {
    vueName: 'HPopoverOnboarding',
    figmaKey: 'a64abcb864267c3ab2191964956134e980d62ed7',
    mappingMode: 'full',
    propMap: [
      { kind: 'text', vueProp: 'title', figmaSlot: 'Title' },
      { kind: 'text', vueProp: 'description', figmaSlot: 'Description' },
      { kind: 'boolean-presence', vueProp: 'leftButton', figmaSlot: 'leftButton?' },
      { kind: 'boolean-presence', vueProp: 'rightButton', figmaSlot: 'rightButton?' },
      { kind: 'boolean-presence', vueProp: 'stepText', figmaSlot: 'hasSteps?' },
      { kind: 'text', vueProp: 'stepText', figmaSlot: '↳ Step' },
      // Button labels via nested HButton instances. Vue's leftButton/rightButton
      // can be string OR ButtonProps; walker normalises to _<prop>Label synthetic
      // (extracts .label if object). Layer names "Left Button" / "Right Button"
      // disambiguate the two nested HButton instances (verified via audit).
      { kind: 'nested-text', vueProp: '_leftButtonLabel', nestedLayerName: 'Left Button', figmaSlot: 'Label' },
      { kind: 'nested-text', vueProp: '_rightButtonLabel', nestedLayerName: 'Right Button', figmaSlot: 'Label' },
      // Real SLOT (added 2026-05-24, HDS refactor). Vue's `content` slot
      // overrides the built-in layout — walker synthesises `_contentSlot`.
      { kind: 'slot-content', vueProp: '_contentSlot', slotIdentifier: 'Popover Slot#34529:20' },
      // Unmapped Figma cpd (intentional, no Vue counterpart):
      //   hasActions?#26793:9, hasText?#20510:30 — design polish booleans
      //   gating the buttons row + main-text block; default true; no Vue prop.
    ],
    syntheticProps: {
      _leftButtonLabel: {
        source: 'leftButton (string | ButtonPropsPreTyped) — object-unwrap .label, else passthrough',
        sourceProps: ['leftButton'],
        description: 'Threads into nested HButton instance Label TEXT cpd (layerName="Left Button"). Object-form .icon/.iconRight/.type deferred to Task 5.2.',
      },
      _rightButtonLabel: {
        source: 'rightButton (string | ButtonPropsPreTyped) — object-unwrap .label, else passthrough',
        sourceProps: ['rightButton'],
        description: 'Same shape as _leftButtonLabel for rightButton.',
      },
      _contentSlot: {
        source: 'named-slot vnodes: content',
        description: 'Captures Vue content-slot children for the outer Popover Slot#34529:20 SLOT. Overrides the built-in title/description/buttons layout when provided.',
      },
    },
    silentProps: [
      'open',
      'trigger', 'delay', 'disableHoverableContent', 'forceHoverProviderSafeAreas', 'disabled',
      'floatingTeleportTo', 'floatingTeleportDisabled', 'floatingTeleportDefer',
      'floatingClass', 'floatingStyle',
      'contentAsChild', 'anchor', 'safeAreaDuration', 'transformOrigin',
      'placement', 'strategy',
      'autoFocusElement', 'autoFocus', 'disableOutsidePointerEvents', 'disableTransform',
      'distance', 'skidding',
      'allowCollisions', 'collisionBoundary', 'collisionPadding',
      'noShift', 'noFlip', 'prioritizePlacement',
      'arrowPadding', 'autoAvailableSize', 'matchAnchorSize',
      'hideWhenDetached', 'updatePositionStrategy', 'trapFocus',
      'floatingProps', 'contentProps', 'contentClass', 'contentStyle',
    ],
    deferredProps: {
      'leftButton.icon': 'Object-form .icon / .iconRight / .type not threaded to nested HButton. Same gap as HAlert / HBanner / HHeroBanner / HSplitButton object-form. Task 5.2 generic object-unwrap.',
      'rightButton.icon': 'Same as leftButton.icon.',
    },
    notes: 'Per phase-05-audit/HPopoverOnboarding.md (2026-05-26). Refactored 2026-05-24 — INSTANCE_SWAP + hasSlot? removed in favour of real SLOT. Vue surface is title/description/leftButton/rightButton/stepText + open + inherited PopperPropsPreTriggered (minus arrow). Object-form button labels threaded via _<prop>Label synthetics; icons deferred. hasActions?#26793:9 and hasText?#20510:30 design-polish booleans have no Vue counterpart.',
  },

  // ---- Layout ------------------------------------------------------------
  {
    vueName: 'HDivider',
    figmaKey: 'f207e4bb1630720aa2f6f122c5ac320fbd4cafc0',
    mappingMode: 'full',
    defaultVariant: { Orientation: 'Horizontal', 'Compact?': 'False' },
    propMap: [
      { kind: 'variant', vueProp: 'orientation', figmaProperty: 'Orientation', values: ORIENTATION_VALUES },
      { kind: 'variant', vueProp: 'compact', figmaProperty: 'Compact?', values: BOOL_VARIANT_VALUES },
    ],
    suppressTokens: true,
    notes: 'Divider master owns its visible 1px line on an INNER Rectangle with its own bound color. Vue `<hr>` carries `border-gray-300` which captures as a `border-color: Light/Gray/300` token on the FigmaExportNode; binding that to the outer Frame paints a stroke on the wrong layer (doubled or mis-coloured render). `suppressTokens` skips token binding entirely on this instance — the master\'s authored color is correct.',
  },

  {
    vueName: 'HAccordion',
    figmaKey: 'bc65199a212334e550b39c79889b5301891b13f1',
    mappingMode: 'full',
    defaultVariant: { State: 'Default', 'isExpanded?': 'False', 'hasRightButton?': 'False', 'hasSwitch?': 'False' },
    propMap: [
      { kind: 'variant', vueProp: 'modelValue', figmaProperty: 'isExpanded?', values: BOOL_VARIANT_VALUES },
      { kind: 'variant', vueProp: 'defaultExpanded', figmaProperty: 'isExpanded?', values: BOOL_VARIANT_VALUES },
      { kind: 'boolean-presence', vueProp: 'description', figmaSlot: 'hasDescription?' },
      { kind: 'text', vueProp: 'description', figmaSlot: '↳ Description' },
      // Outer hasBadge? gate fires when either pillIcon or pillLabel is set.
      { kind: 'boolean-presence', vueProp: 'pillLabel', figmaSlot: 'hasBadge?' },
      { kind: 'boolean-presence', vueProp: 'pillIcon', figmaSlot: 'hasBadge?' },
      // Pill content lives on a nested HBadge instance (layerName='Badge').
      { kind: 'nested-text', vueProp: 'pillLabel', nestedLayerName: 'Badge', figmaSlot: 'Badge Value' },
      { kind: 'nested-boolean-presence', vueProp: 'pillIcon', nestedLayerName: 'Badge', figmaSlot: 'Icon Left' },
      { kind: 'nested-icon-swap', vueProp: 'pillIcon', nestedLayerName: 'Badge', figmaSlot: '↳ Badge Icon', iconLibraryKeyByName: HDS_ICON_LIBRARY },
      // hasRightButton? is the only VARIANT in HAccordion's boolean-ish surface.
      { kind: 'presence', vueProp: 'button', figmaProperty: 'hasRightButton?', trueValue: 'True', falseValue: 'False' },
      // Right-button content lives entirely on a nested HButton INSTANCE
      // (layerName 'Button', drilled fresh 2026-05-27 on COMPONENT_SET
      // 16959:273362 — sole 'Button' layer, no disambiguation needed). Vue
      // `button` is string | ButtonPropsPreTyped; walker normalises to the
      // _buttonLabel synthetic (object-unwrap), same pattern as HHeroBanner.
      { kind: 'nested-text', vueProp: '_buttonLabel', nestedLayerName: 'Button', figmaSlot: 'Label' },
      { kind: 'variant', vueProp: 'hasSwitch', figmaProperty: 'hasSwitch?', values: BOOL_VARIANT_VALUES },
      // Header label (added to outer cpd 2026-05-24).
      { kind: 'text', vueProp: 'label', figmaSlot: 'Label' },
      // Switch sub-instance — HAccordion's outer cpd does NOT expose Switch
      // props; the nested HSwitch instance has its own cpd (verified 2026-05-24).
      // Walker writes directly to the matched 'Switch' INSTANCE via setProperties.
      { kind: 'nested-text', vueProp: 'switchLabel', nestedLayerName: 'Switch', figmaSlot: 'Label' },
      { kind: 'nested-boolean-presence', vueProp: 'switchLabel', nestedLayerName: 'Switch', figmaSlot: 'hasLabel?' },
      { kind: 'nested-variant', vueProp: 'switchChecked', nestedLayerName: 'Switch', figmaProperty: 'isChecked?', values: BOOL_VARIANT_VALUES },
      { kind: 'nested-variant', vueProp: 'switchDisabled', nestedLayerName: 'Switch', figmaProperty: 'isDisabled?', values: BOOL_VARIANT_VALUES },
      // Real SLOT for body content (added 2026-05-24, HDS refactor). Only
      // present on isExpanded?=True variants — walker drives expansion via
      // modelValue, so slot-fill works whenever the accordion is expanded.
      { kind: 'slot-content', vueProp: '_defaultSlot', slotIdentifier: 'Content Slot#34529:60' },
      // Accordion header left/right icon cpd (componentPropertyDefinitions
      // drilled fresh 2026-05-26 via use_figma on COMPONENT_SET 16959:273362).
      // Asymmetric naming reflects an HDS migration:
      //   • Left icon: 'Icon?' BOOLEAN + '↳ Icon' INSTANCE_SWAP
      //   • Right icon: 'hasIconRight?' BOOLEAN + '↳ Icon Right?' SWAP
      // (The right SWAP literally has a trailing '?' in its display name.)
      { kind: 'boolean-presence', vueProp: 'icon', figmaSlot: 'Icon?' },
      { kind: 'icon-swap', vueProp: 'icon', figmaSlot: '↳ Icon', iconLibraryKeyByName: HDS_ICON_LIBRARY },
      { kind: 'boolean-presence', vueProp: 'iconRight', figmaSlot: 'hasIconRight?' },
      { kind: 'icon-swap', vueProp: 'iconRight', figmaSlot: '↳ Icon Right?', iconLibraryKeyByName: HDS_ICON_LIBRARY },
    ],
    silentProps: ['withFocusStyles'],
    syntheticProps: {
      _buttonLabel: {
        source: 'button (object-unwrap: typeof button === "string" ? button : button?.label)',
        sourceProps: ['button'],
        description: "Label string for the nested right-Button instance. Vue `button` is string | ButtonPropsPreTyped; walker unwraps to the label.",
      },
    },
    notes: 'Per phase-05-audit/HAccordion.md (2026-05-26); button mapping re-drilled 2026-05-27. Right-button content threads via _buttonLabel → nested HButton (layerName "Button"). Comprehensive coverage with nested Badge + Switch instances. icon/iconRight INSTANCE_SWAP exists (MCP-verified) but propMap rows pending. Former hasInfo? cpd was consolidated into iconRight/hasIconRight in a recent HDS publish.',
  },

  {
    vueName: 'HCollapsibleSection',
    figmaKey: '19267a632d63790319579da595bfc8dac941612b',
    mappingMode: 'full',
    defaultVariant: { State: 'Expanded', 'Padding size': 'M' },
    propMap: [
      // State variant grew 2→4 (Hovered states added 2026-05-24) — Vue's
      // modelValue boolean only reaches Expanded/Collapsed; the Hovered
      // variants are design-handoff illustrations, not driven by Vue.
      { kind: 'variant', vueProp: 'modelValue', figmaProperty: 'State', values: { true: 'Expanded', false: 'Collapsed' } },
      { kind: 'variant', vueProp: 'defaultExpanded', figmaProperty: 'State', values: { true: 'Expanded', false: 'Collapsed' } },
      { kind: 'variant', vueProp: 'size', figmaProperty: 'Padding size', values: COLLAPSIBLE_PADDING_VALUES },
      { kind: 'boolean', vueProp: 'divider', figmaSlot: 'show Divider?' },
      // Header label + icon live on a nested 'data-model' TitleText instance.
      { kind: 'nested-text', vueProp: 'label', nestedLayerName: 'data-model', figmaSlot: 'Text Value' },
      { kind: 'nested-boolean-presence', vueProp: 'icon', nestedLayerName: 'data-model', figmaSlot: 'hasIconLeft?' },
      { kind: 'nested-icon-swap', vueProp: 'icon', nestedLayerName: 'data-model', figmaSlot: '↳ Icon Left', iconLibraryKeyByName: HDS_ICON_LIBRARY },
      // labelHelper sits on the wrapping '_Collapsible section: header' sub-
      // component (NEW 2026-05-24): ↳ Helper text TEXT gated by Title helper
      // text? BOOLEAN. Walker writes to the header instance via setProperties.
      { kind: 'nested-text', vueProp: 'labelHelper', nestedLayerName: '_Collapsible section: header', figmaSlot: '↳ Helper text' },
      { kind: 'nested-boolean-presence', vueProp: 'labelHelper', nestedLayerName: '_Collapsible section: header', figmaSlot: 'Title helper text?' },
      // Header BOOLEAN gates for the 2 baked Button INSTANCEs (Task 5.8.D).
      // Vue's `buttons` tuple has up to 3 slots; Figma's master only renders
      // 2 — the 3rd is silently dropped. Walker synthesises _hasLeftButton /
      // _hasRightButton from buttons.length to flip the cpd visibility gates.
      { kind: 'nested-boolean-presence', vueProp: '_hasLeftButton', nestedLayerName: '_Collapsible section: header', figmaSlot: 'Left button?' },
      { kind: 'nested-boolean-presence', vueProp: '_hasRightButton', nestedLayerName: '_Collapsible section: header', figmaSlot: 'Right button?' },
      // Per-position threading into the 2 baked Button INSTANCEs in the
      // header's `Button group` FRAME (layer name "Button"). Walker emits
      // _headerButtonSlots with pre-resolved Figma cpd payloads
      // (Type/Size/Theme/State variants + Label/Icon Left/Icon Right/Shortcut
      // slot overrides). The 5.8.A index primitive targets index 0 = left,
      // index 1 = right.
      { kind: 'nested-array-payload', vueProp: '_headerButtonSlots', nestedLayerName: 'Button', maxIndex: 2 },
      // Real SLOT for body content (added 2026-05-24, HDS refactor).
      { kind: 'slot-content', vueProp: '_defaultSlot', slotIdentifier: 'Content Slot#34529:44' },
    ],
    syntheticProps: {
      _hasLeftButton: {
        source: 'buttons.filter(Boolean).length >= 1',
        sourceProps: ['buttons'],
        description: 'True iff at least one button occupies the buttons tuple. Drives the header `Left button?` BOOLEAN gate.',
      },
      _hasRightButton: {
        source: 'buttons.filter(Boolean).length >= 2',
        sourceProps: [],
        description: 'True iff at least two buttons occupy the buttons tuple. Drives the header `Right button?` BOOLEAN gate. (sourceProps reuses buttons via _hasLeftButton so the prop is suppressed once.)',
      },
      _headerButtonSlots: {
        source: 'buttons[i] → per-position { variantOverrides, slotOverrides } resolved to Figma cpd shape',
        sourceProps: [],
        description: 'Per-position payload for the 2 baked Button INSTANCEs in the header. Walker resolves Type via BUTTON_TYPE_VALUES, icons via HDS_ICON_LIBRARY (+ HDS_ICON_NAME_ALIASES), and State from active/disabled. Clamped at 2 positions to match the master variant layout; Vue allows 3 but the 3rd is dropped.',
      },
    },
    notes: 'Per phase-05-audit/HCollapsibleSection.md (refreshed 2026-05-26). Header cpd verified via use_figma on COMPONENT_SET 33131:11480 + header set d41baa12761b4d73baf54ae451903661871fea2a: 2 button gates (Left button?#31439:5 + Right button?#31439:8) — NOT 3 as the prior comment said. Per-button threading uses the 5.8.A index primitive against `nestedLayerName: "Button"`. State variant grew 2→4 (Hovered states added 2026-05-24) — Vue drives Expanded/Collapsed only.',
  },

  {
    vueName: 'HHeroBanner',
    figmaKey: 'edff30908558562a4cbeb5cd10ae5919ff2f436c',
    mappingMode: 'full',
    defaultVariant: { Direction: 'Horizontal', Color: 'White' },
    propMap: [
      { kind: 'text', vueProp: 'title', figmaSlot: 'Title' },
      // HHeroBanner has NO `description` Vue prop. The description content is
      // the DEFAULT SLOT children (e.g. `<HHeroBanner :title>Description text
      // here</HHeroBanner>`). Drive hasDescription? + ↳ Description from a
      // _descriptionText walker synthetic (default-slot text capture) — same
      // pattern as HShortcut's _shortcutText. Walker compute lands in Task 5.2.
      { kind: 'boolean-presence', vueProp: '_descriptionText', figmaSlot: 'hasDescription?' },
      { kind: 'text', vueProp: '_descriptionText', figmaSlot: '↳ Description' },
      { kind: 'variant', vueProp: 'color', figmaProperty: 'Color', values: HERO_COLOR_VALUES },
      { kind: 'variant', vueProp: 'direction', figmaProperty: 'Direction', values: ORIENTATION_VALUES },
      { kind: 'boolean', vueProp: 'decoration', figmaSlot: 'Background decor?' },
      { kind: 'boolean', vueProp: 'dismissible', figmaSlot: 'isDismissible?' },
      { kind: 'boolean-presence', vueProp: 'button', figmaSlot: 'hasActions?' },
      { kind: 'boolean-presence', vueProp: 'secondaryButton', figmaSlot: 'hasSecondaryAction?' },
      // Button labels via nested HButton instances. HHeroBanner's buttons are
      // disambiguated by layer name (verified 2026-05-24): "Primary Button"
      // (always visible when hasActions?=True), "Secondary Button" (gated by
      // hasSecondaryAction?). Vue `button`/`secondaryButton` are string OR
      // ButtonProps — walker normalises to _<prop>Label synthetic.
      { kind: 'nested-text', vueProp: '_buttonLabel', nestedLayerName: 'Primary Button', figmaSlot: 'Label' },
      { kind: 'nested-text', vueProp: '_secondaryButtonLabel', nestedLayerName: 'Secondary Button', figmaSlot: 'Label' },
      // Dismiss Button layer is purely visual (close icon, no Vue prop drives
      // its label) — gated by isDismissible? above; no nested-text needed.
      // Real SLOT for the image area (added 2026-05-24, HDS refactor).
      // Maps to Vue's NAMED `image` slot — walker synthesises `_imageSlot`.
      { kind: 'slot-content', vueProp: '_imageSlot', slotIdentifier: 'Image Slot#34529:53' },
    ],
    syntheticProps: {
      _buttonLabel: {
        source: 'button (object-unwrap: typeof button === "object" ? button.label : button)',
        sourceProps: ['button'],
        description: 'Primary button label. Threads into nested HButton instance (layerName="Primary Button") `Label` TEXT. Compute in Task 5.2.',
      },
      _secondaryButtonLabel: {
        source: 'secondaryButton (string only — HHeroBanner does not accept object-form for secondary)',
        sourceProps: ['secondaryButton'],
        description: 'Secondary button label. Threads into nested HButton instance (layerName="Secondary Button") `Label` TEXT. Compute in Task 5.2.',
      },
      _imageSlot: {
        source: 'named-slot presence: image',
        description: 'Captures the named `image` slot VNode children for the outer `Image Slot#34529:53` SLOT. Walker emits slot-content packet. No Vue prop source — slot-only.',
      },
      _descriptionText: {
        source: 'default-slot text content (HHeroBanner has no `description` Vue prop — description is default slot children)',
        description: 'Captures default-slot text content. Drives both `hasDescription?` BOOLEAN (presence) and `↳ Description` TEXT (content). Same pattern as HShortcut _shortcutText. Compute in Task 5.2.',
      },
    },
    notes: 'Per phase-05-audit/HHeroBanner.md (2026-05-26) — corrected 2026-05-26: HHeroBanner has NO `description` prop; description content is the default slot children (`<HHeroBanner>Description here</HHeroBanner>`). Previously-dead `description` propMap rows rewired to _descriptionText synthetic (default-slot text capture, mirrors HShortcut _shortcutText pattern). title/color/direction/decoration/dismissible mapped directly; button/secondaryButton via _<prop>Label nested-text synthetics; image SLOT via _imageSlot.',
  },

  {
    vueName: 'HFloatingToolbar',
    figmaKey: 'afa40d3eb820a4b924c2f2b3b88b07c3421ebffb',
    mappingMode: 'full',
    defaultVariant: { Orientation: 'Horizontal', Theme: 'Light', 'has Text?': 'False' },
    propMap: [
      { kind: 'variant', vueProp: 'orientation', figmaProperty: 'Orientation', values: ORIENTATION_VALUES },
      { kind: 'variant', vueProp: 'theme', figmaProperty: 'Theme', values: LIGHT_DARK_VALUES },
      { kind: 'boolean', vueProp: 'draggable', figmaSlot: 'Draggable?' },
      { kind: 'boolean', vueProp: 'closeable', figmaSlot: 'Closeable?' },
      // Walker-synthetic has Text? gate (Task 5.2.A — actions.some(a => a.label)).
      { kind: 'variant', vueProp: '_hasText', figmaProperty: 'has Text?', values: BOOL_VARIANT_VALUES },
      // Per-action threading (Task 5.8.C). The first button group exposes 6
      // baked Button INSTANCEs named 'Button 1' … 'Button 6' (verified
      // 2026-05-26 via use_figma). Button 1 is always visible; Buttons 2-6
      // are gated by BOOLEAN cpd on the inner '_Floating toolbar / Button
      // group' instance. Walker emits per-position payloads in
      // _toolbarActionSlots; nested-array-payload uses the array-of-names
      // mode (no index since each layer name is unique).
      { kind: 'nested-boolean-presence', vueProp: '_hasButton2', nestedLayerName: '_Floating toolbar / Button group', figmaSlot: 'Button 2' },
      { kind: 'nested-boolean-presence', vueProp: '_hasButton3', nestedLayerName: '_Floating toolbar / Button group', figmaSlot: 'Button 3' },
      { kind: 'nested-boolean-presence', vueProp: '_hasButton4', nestedLayerName: '_Floating toolbar / Button group', figmaSlot: 'Button 4' },
      { kind: 'nested-boolean-presence', vueProp: '_hasButton5', nestedLayerName: '_Floating toolbar / Button group', figmaSlot: 'Button 5' },
      { kind: 'nested-boolean-presence', vueProp: '_hasButton6', nestedLayerName: '_Floating toolbar / Button group', figmaSlot: 'Button 6' },
      {
        kind: 'nested-array-payload',
        vueProp: '_toolbarActionSlots',
        nestedLayerName: ['Button 1', 'Button 2', 'Button 3', 'Button 4', 'Button 5', 'Button 6'],
        maxIndex: 6,
      },
    ],
    syntheticProps: {
      _hasText: {
        source: 'actions.some(a => Boolean(a.label))',
        sourceProps: ['actions'],
        description: 'True iff any action in the actions array carries a non-empty label. Drives the outer `has Text?` VARIANT.',
      },
      _hasButton2: { source: 'actions.filter(Boolean).length >= 2', sourceProps: [], description: 'Drives the Button group `Button 2` BOOLEAN gate.' },
      _hasButton3: { source: 'actions.filter(Boolean).length >= 3', sourceProps: [], description: 'Drives the Button group `Button 3` BOOLEAN gate.' },
      _hasButton4: { source: 'actions.filter(Boolean).length >= 4', sourceProps: [], description: 'Drives the Button group `Button 4` BOOLEAN gate.' },
      _hasButton5: { source: 'actions.filter(Boolean).length >= 5', sourceProps: [], description: 'Drives the Button group `Button 5` BOOLEAN gate.' },
      _hasButton6: { source: 'actions.filter(Boolean).length >= 6', sourceProps: [], description: 'Drives the Button group `Button 6` BOOLEAN gate.' },
      _toolbarActionSlots: {
        source: 'actions[i] → per-position { variantOverrides, slotOverrides } resolved to Figma cpd shape',
        sourceProps: [],
        description: 'Per-position payload for the 6 baked Button INSTANCEs (Button 1..Button 6). Walker resolves Type via BUTTON_TYPE_VALUES, icons via HDS_ICON_LIBRARY (+ HDS_ICON_NAME_ALIASES), and State from active/disabled. Clamped at 6 positions; the 2nd group (overflow) is not threaded.',
      },
    },
    silentProps: ['position'],
    deferredProps: {
      'actions[6+] (overflow)': 'Past the first 6 actions, Vue can pass more but the only render path is the secondary `_Floating toolbar / Button group` (2nd: Button 1, 2nd: Button 2 + Separator) — currently not threaded. Future work: surface the outer `2nd button group?#28339:44` BOOLEAN gate and add a separate _toolbarOverflowSlots payload targeting `2nd: Button 1` / `2nd: Button 2`.',
    },
    notes: 'Per phase-05-audit/HFloatingToolbar.md (refreshed 2026-05-26). Outer cpd verified via use_figma on COMPONENT_SET 27358:75831. First button group exposes per-button BOOLEAN visibility on the inner instance (cc1754f8dd5cd695601140d4d7e786648c50624a). Per-action threading uses nested-array-payload in array-of-names mode against `Button 1`..`Button 6`. `↖ Text has right icon?` BOOLEAN has no Vue counterpart — left at default. 2nd group (overflow) deferred.',
  },

  // ---- Navigation --------------------------------------------------------
  {
    vueName: 'HPagination',
    figmaKey: '8f78ba625a8fba3a523a3dce7a71d0128e370654',
    mappingMode: 'full',
    propMap: [
      // Figma has no per-page TEXT slot. The booleans toggle visible elements
      // we approximate from Vue's `max` (range select hint) and presence of
      // info slot — out of scope for static mapping, left unmapped.
    ],
    silentProps: ['modelValue', 'pages', 'max', 'disabled'],
    notes: 'Vue surface (pages, modelValue) drives dynamic rendering with no Figma counterpart — instance shows default layout. Per phase-05-audit/HPagination.md (2026-05-26): both Figma BOOLEAN cpds (hasInfo, hasRangeSelect) gate accessory elements Vue HPagination does not expose. Defaults are False, matching the Vue render.',
  },

  {
    vueName: 'HCopyBox',
    figmaKey: '928f822cc894304d6c04d248f9796453e7c84b7e',
    mappingMode: 'full',
    defaultVariant: { Type: 'Single-line TextInput' },
    propMap: [
      { kind: 'variant', vueProp: 'multiline', figmaProperty: 'Type', values: COPYBOX_TYPE_VALUES },
      // Walker-synthetic 2nd button? gate (Task 5.2.D — named-slot presence).
      { kind: 'boolean-presence', vueProp: '_hasAdditionalButtons', figmaSlot: '2nd button?' },
    ],
    syntheticProps: {
      _hasAdditionalButtons: {
        source: 'named-slot presence: additionalButtons',
        description: 'True when the prototype passes content into the named slot `additionalButtons`. Drives the outer `2nd button?` BOOLEAN. No Vue prop source — slot presence is walker-only.',
      },
    },
    silentProps: ['text', 'autoSelect', 'selectOnClick', 'name', 'textClass', 'hideCopyBtn', 'customCopyText'],
    notes: 'Text content (`text` prop) renders into the input but has no Figma TEXT slot — lossy by design. Per phase-05-audit/HCopyBox.md (2026-05-26): _hasAdditionalButtons synthetic from named-slot presence drives `2nd button?` BOOLEAN once the propMap row lands in Track C.',
  },

  // ---- Composite containers (use nested mappings) ------------------------
  // HAvatarGroup: 5 hard-baked "Avatar" instances at depth 1. `size` fans
  // out to every match via nested-variant. Per-position Type / Badge thread
  // via `_avatarSlots` (walker synthetic) + `nested-array-payload` mapping
  // (Task 5.8.F). Outer cpd verified 2026-05-26 via use_figma on
  // COMPONENT_SET 19991:263008: only `Size` exists — the `No. Avatar`
  // variant referenced in prior notes does not exist.
  {
    vueName: 'HAvatarGroup',
    figmaKey: 'aa3a59d59210ed08512c28fe1e4e361abde4347b',
    mappingMode: 'full',
    propMap: [
      { kind: 'nested-variant', vueProp: 'size', nestedLayerName: 'Avatar', figmaProperty: 'Size', values: AVATAR_SIZE_VALUES },
      { kind: 'nested-array-payload', vueProp: '_avatarSlots', nestedLayerName: 'Avatar', maxIndex: 5 },
    ],
    syntheticProps: {
      _avatarSlots: {
        source: 'avatars[i] → per-position { variantOverrides: { Type, Badge } }',
        sourceProps: ['avatars'],
        description: 'Per-position payload for the 5 baked nested Avatar instances. Resolves Type (Image|Text) from AvatarInfo.image / .initials presence and Badge (Small|Large) from AvatarInfo.badge (sm|lg). Clamped at 5 positions to match the master variant layout; surplus avatars are dropped.',
      },
    },
    notes: 'Per phase-05-audit/HAvatarGroup.md (refreshed 2026-05-26). Outer cpd verified via use_figma on COMPONENT_SET 19991:263008: only `Size` (xl|lg|md|sm) — no `No. Avatar` variant. Each variant contains exactly 5 baked Avatar INSTANCEs sharing the layer name "Avatar"; per-position threading uses `_avatarSlots` + `nested-array-payload` against the 5.8.A index primitive. Per-avatar image-fill / initials-text content are not threaded (HAvatar has no per-instance Image fill cpd; per-position Initials TEXT cpd pending HDS follow-up).',
  },

  // HBreadcrumb: each variant bakes N Breadcrumb/Item INSTANCEs with
  // position-from-end layer names (`Up 3/2/1 Level Item` + `Current Level
  // Item`). Each is addressable via setProperties — exposes Label (TEXT),
  // State (VARIANT), Icon Only? (VARIANT), Icon Left? (BOOLEAN), ↳ Icon Left
  // (INSTANCE_SWAP). Per-crumb threading uses `_breadcrumbSlots` + nested-
  // array-payload with left-padding (5.8.B). Outer cpd verified via use_figma
  // on COMPONENT_SET 17878:304048 (2026-05-27).
  {
    vueName: 'HBreadcrumb',
    figmaKey: '563b6f644b4706a4318f1919770b968e1cc6697a',
    mappingMode: 'full',
    propMap: [
      { kind: 'variant', vueProp: '_itemCount', figmaProperty: 'No. items', values: { '1': '1', '2': '2', '3': '3', '4': '4' } },
      { kind: 'nested-array-payload', vueProp: '_breadcrumbSlots', nestedLayerName: ['Up 3 Level Item', 'Up 2 Level Item', 'Up 1 Level Item', 'Current Level Item'], maxIndex: 4 },
    ],
    silentProps: ['showRoot'],
    syntheticProps: {
      _itemCount: {
        source: 'items.length adjusted for showRoot (clamped to [1, 4])',
        sourceProps: ['items'],
        description: 'Visible crumb count, capped at the master variant ceiling. When showRoot=false, items[0] is subtracted before clamping.',
      },
      _breadcrumbSlots: {
        source: 'items[i] → per-position { variantOverrides: { State }, slotOverrides: { Label, Icon Left?, ↳ Icon Left } }',
        sourceProps: [],
        description: 'Per-position payload for the 4 baked Breadcrumb/Item slots (`Up 3/2/1 Level Item`, `Current Level Item`). Left-padded so the visible items occupy the last `_itemCount` positions (matches the master\'s position-from-end naming). Resolves Label from items[i].label, Icon Left? + ↳ Icon Left from items[i].icon (via HDS_ICON_LIBRARY), State from items[i].disabled (Disabled) / last-crumb (Selected) / else (Default).',
      },
    },
    notes: 'Per phase-05-audit/HBreadcrumb.md (refreshed 2026-05-27 via use_figma on COMPONENT_SET 17878:304048). Earlier audit incorrectly claimed nested crumbs were baked Frames not INSTANCEs — fresh drill confirms they are addressable Breadcrumb/Item instances with full per-crumb cpd (Label, State, Icon Only?, Icon Left?, ↳ Icon Left). Per-crumb label/icon/disabled now thread via `_breadcrumbSlots` + nested-array-payload (array-of-names form, left-padded for shorter variants). Item layer naming follows position-from-end: `Up N Level Item` for non-current, `Current Level Item` for the last. Breadcrumb / Separator and Breadcrumb / Ellipsis nested instances are decorative (no cpd) and inherit master defaults.',
  },

  // ---- Open-state menu wrappers (HSelect / HDropdown popover bodies) ------
  // Both HSelectOptions and HDropdownOptions map to the SAME Figma "Menu
  // Container" component — a SLOT-bearing wrapper that hosts N option
  // instances inside its Content Slot. The walker captures these Vue
  // components when their parent HSelect/HDropdown is open, and recurses
  // into the option children (HSelectOption / HDropdownOptionDefault) which
  // map per-row via their own entries below.
  {
    vueName: 'HSelectOptions',
    figmaKey: '4afd955772a2b5c5bdc01026d3fa8dc61b8f92ce',
    mappingMode: 'full',
    propMap: [
      { kind: 'slot-content', vueProp: '_defaultSlot', slotIdentifier: 'Content Slot#34529:73' },
    ],
    silentProps: ['menuContext', 'menuHolder', 'inline'],
    notes: 'Per phase-05-audit/HSelectOptions.md (2026-05-26). Open-state wrapper around HSelectOption children — slot-fill via Figma Menu Container. Single-SLOT cpd; all 3 Vue props are runtime/context-binding (silent). Shares figmaKey with HDropdownOptions and HDropdown (same Menu Container component); child-option type discriminates at walker level.',
  },
  {
    vueName: 'HDropdownOptions',
    figmaKey: '4afd955772a2b5c5bdc01026d3fa8dc61b8f92ce',
    mappingMode: 'full',
    propMap: [
      { kind: 'slot-content', vueProp: '_defaultSlot', slotIdentifier: 'Content Slot#34529:73' },
    ],
    silentProps: ['maxHeight'],
    deferredProps: {
      options: 'Task 8.6 / 5.8 per-item array iteration synthesis. Walker emits HDropdownOptionDefault / Group / Divider / Render children from options[]. Mirrors HDropdown.options threading.',
    },
    notes: 'Per phase-05-audit/HDropdownOptions.md (2026-05-26). Open-state wrapper around HDropdownOptionDefault children — slot-fill via Figma Menu Container. Shared figmaKey with HSelectOptions and HDropdown.',
  },

  // HDropdown — passthrough: render the default-slot trigger, not the dropdown
  // chrome. Usage is `<HDropdown :options="..."><HButton/></HDropdown>` where
  // the visible element is the trigger (HButton); the menu lives in a teleport
  // portal and only renders when open. Mapping HDropdown itself to Figma's
  // Menu Container produced an empty wrapper sitting around (or over) the real
  // trigger — the rows aren't in HDropdown's DOM subtree because they're
  // either teleported (open) or unmounted (closed). The open-state menu is
  // captured separately via HDropdownOptions (which IS mapped to Menu
  // Container, with its option rows present in the same subtree).
  {
    vueName: 'HDropdown',
    figmaKey: '',
    mappingMode: 'fallback-only',
    propMap: [],
    notes: 'Passthrough: render the default-slot trigger, not HDropdown. The menu only exists in the live DOM when open (teleported); HDropdownOptions handles that case via its own mapping. Re-enabling a full mapping requires synthesising option rows from `options[]` (see Task 8.6 / 5.8).',
  },

  // HSelectOption — per-option component rendered inside HSelectOptions when
  // an HSelect popover is open. Vue exposes option fields via props
  // (option.label/.description/.icon/.disabled/.shortcut/.children).
  // Walker-synthetic props (added during walk in Phase 1) drive the runtime-
  // state and parent-derived variants:
  //   _state       ← from DOM data-state ('default'|'hovered'|'active'|'selected')
  //   _isChecked   ← from DOM aria-selected/[data-state=checked]
  //   _checkable   ← propagated from parent HSelect.checkable
  //   _isAccordionParent ← option.children?.length > 0 && childrenAsSubmenu !== true
  //   _hasSubmenu  ← option.children?.length > 0 && childrenAsSubmenu === true
  // Static option props (label/description/icon/disabled/shortcut) map directly.
  {
    vueName: 'HSelectOption',
    figmaKey: '39049b41c0aa20dc7491dbbf103df2e4503b9e90',
    mappingMode: 'full',
    defaultVariant: { State: 'Default', 'hasCheckbox?': 'False', 'hasDescription?': 'False' },
    propMap: [
      // Static option props
      { kind: 'text', vueProp: 'label', figmaSlot: 'Option Value' },
      { kind: 'text', vueProp: 'description', figmaSlot: '↳ Description' },
      { kind: 'presence', vueProp: 'description', figmaProperty: 'hasDescription?', trueValue: 'True', falseValue: 'False' },
      { kind: 'boolean-presence', vueProp: 'icon', figmaSlot: 'Icon Left?' },
      { kind: 'icon-swap', vueProp: 'icon', figmaSlot: '↳ Icon Left', iconLibraryKeyByName: HDS_ICON_LIBRARY },
      { kind: 'boolean-presence', vueProp: 'shortcut', figmaSlot: 'hasRightSlot?' },
      // Shortcut text — the Right Slot wrapper contains a nested HShortcut
      // INSTANCE (verified 2026-05-24, parentSetKey matches HShortcut). The
      // resolver walks ALL descendants by layer name, so depth isn't a
      // limitation — `nested-text` on layerName='Shortcut' targets the
      // HShortcut INSTANCE and figmaSlot='Shortcut' writes to its TEXT cpd.
      { kind: 'nested-text', vueProp: 'shortcut', nestedLayerName: 'Shortcut', figmaSlot: 'Shortcut' },
      // disabled MUST come before _state so runtime states can override only
      // when explicitly set; defaultVariant covers the all-absent case.
      { kind: 'presence', vueProp: 'disabled', figmaProperty: 'State', trueValue: 'Disabled', falseValue: 'Default' },
      // Walker-synthetic runtime/parent-derived props (no-op until walker enriches).
      { kind: 'variant', vueProp: '_state', figmaProperty: 'State', values: SELECT_OPTION_STATE_VALUES },
      { kind: 'boolean-presence', vueProp: '_isChecked', figmaSlot: 'hasCheck?' },
      { kind: 'presence', vueProp: '_checkable', figmaProperty: 'hasCheckbox?', trueValue: 'True', falseValue: 'False' },
      { kind: 'boolean-presence', vueProp: '_isAccordionParent', figmaSlot: 'isParent?' },
      { kind: 'boolean-presence', vueProp: '_hasSubmenu', figmaSlot: 'hasSubmenu?' },
    ],
    syntheticProps: {
      _state: { source: 'DOM data-state (default/hovered/active/selected)', description: 'Per-option runtime state → State VARIANT.' },
      _isChecked: {
        source: 'SelectSlotOptionProps.selected && .showCheckmark && !.checkable (Select/types.d.ts:404)',
        description: 'Drives hasCheck? BOOLEAN — the ✓ glyph at the trailing edge of a selected option in checkmark mode. Walker re-derives the runtime slot props from registry inputs: `selected` from option.value vs parent HSelect.modelValue (strict eq for single, array.includes for multiple); `showCheckmark` and `checkable` propagated from parent HSelect. hasCheck? stays False in checkbox mode (checkable=true) — the nested Checkbox instance owns the visual there.',
      },
      _checkable: { source: 'parent HSelect.checkable prop (propagated by walker)', description: 'Propagated from parent HSelect → hasCheckbox? VARIANT.' },
      _isAccordionParent: { source: 'option.children?.length > 0 && childrenAsSubmenu !== true', description: 'Drives isParent? BOOLEAN.' },
      _hasSubmenu: { source: 'option.children?.length > 0 && childrenAsSubmenu === true', description: 'Drives hasSubmenu? BOOLEAN.' },
    },
    silentProps: [
      'value', 'checkDisabled', 'class', 'style',
      'stickyTop', 'stickyBottom', 'action', 'creating',
      'childrenAsSubmenu', 'childrenSubmenuProps', 'initialExpanded',
      'slot', 'slotToggle', 'slotPrepend', 'slotContent',
      'slotAppend', 'slotDescription',
      'props', 'toggleProps', 'contentProps', 'descriptionProps',
      'tooltip',
    ],
    deferredProps: {
      withDivider: 'SelectOption field (Select/types.d.ts: `withDivider?: boolean — render a divider at the top of this option`). Resolution: walker injects a sibling HDivider before the option when true (Task 5.5.B sibling emission), OR HDS adds `withDivider?` cpd on Option master.',
    },
    stretchPolicy: 'fill',
    notes: 'Per phase-05-audit/HSelectOption.md (2026-05-26). Per-option render inside HSelectOptions. Walker enriches _state/_isChecked/_checkable/_isAccordionParent/_hasSubmenu (Task 5.2 compute). Shortcut threading uses nested-text on layerName="Shortcut" (HShortcut INSTANCE at depth 1+). withDivider is a SelectOption field awaiting walker work. tooltip is a runtime-only hover affordance (silent). Figma exposes `Icon Right?` + `↳ Icon Right` swap cpd but SelectOption interface has no `iconRight` field (Figma-side cpd with no Vue counterpart — designers toggle manually in Figma). `stretchPolicy: fill` so the option row spans the Menu Container width — the auto heuristic misses because the Figma master padding differs from the captured `p-1`.',
  },

  // HDropdownOptionDefault — per-option HDropdown row rendered inside
  // HDropdownOptions. Mirrors HSelectOption pattern.
  // Walker-synthetic props:
  //   _state        ← from DOM data-state ('default'|'hovered'|'active')
  //   _hasChildren  ← option.children?.length > 0 (drives isNested?)
  // Multi-icon (Vue option.icons IconName[]) maps the single/first icon to
  // Icon Left; positions 2+ require walker synthetics (_icon2, _icon3).
  {
    vueName: 'HDropdownOptionDefault',
    figmaKey: 'c932e01d9b3ed4a7d44145c975aa79dab9a3560c',
    mappingMode: 'full',
    defaultVariant: { State: 'Default', 'Description?': 'False' },
    propMap: [
      { kind: 'text', vueProp: 'label', figmaSlot: 'Label' },
      { kind: 'text', vueProp: 'description', figmaSlot: '↳ Description' },
      { kind: 'presence', vueProp: 'description', figmaProperty: 'Description?', trueValue: 'True', falseValue: 'False' },
      { kind: 'boolean-presence', vueProp: 'shortcut', figmaSlot: 'hasShortcut?' },
      // Shortcut text writes through to a nested HShortcut INSTANCE (same
      // pattern as HSelectOption — layerName matching, walker recurses to
      // any depth). MCP-verified 2026-05-26 against COMPONENT_SET 12096:131134.
      { kind: 'nested-text', vueProp: 'shortcut', nestedLayerName: 'Shortcut', figmaSlot: 'Shortcut' },
      { kind: 'presence', vueProp: 'disabled', figmaProperty: 'State', trueValue: 'Disabled', falseValue: 'Default' },
      // Position 1: direct binding on `icons` covers the string-form case
      // today. When walker wires array support (Task 5.2), `_icon1` would
      // override here with the normalised first element; same target so no
      // conflict. Positions 2-3 only resolve via the array-form walker
      // synthetics.
      { kind: 'boolean-presence', vueProp: 'icons', figmaSlot: 'Icon Left?' },
      { kind: 'icon-swap', vueProp: 'icons', figmaSlot: '↳ Icon Left', iconLibraryKeyByName: HDS_ICON_LIBRARY },
      { kind: 'boolean-presence', vueProp: '_icon2', figmaSlot: 'Icon Left 2?' },
      { kind: 'icon-swap', vueProp: '_icon2', figmaSlot: '↳ Icon Left 2', iconLibraryKeyByName: HDS_ICON_LIBRARY },
      { kind: 'boolean-presence', vueProp: '_icon3', figmaSlot: 'Icon Left 3?' },
      { kind: 'icon-swap', vueProp: '_icon3', figmaSlot: '↳ Icon Left 3', iconLibraryKeyByName: HDS_ICON_LIBRARY },
      // Walker-synthetic: parent indicator (option has children).
      { kind: 'boolean-presence', vueProp: '_hasChildren', figmaSlot: 'isNested?' },
      // Walker-synthetic: runtime state (Default / Hovered / Active / Disabled).
      { kind: 'variant', vueProp: '_state', figmaProperty: 'State', values: DROPDOWN_OPTION_STATE_VALUES },
      // Unmapped Figma cpd (no Vue counterpart on DropdownOption):
      //   Icon Right? + ↳ Icon Right — Vue option type has no iconRight field.
    ],
    syntheticProps: {
      _state: { source: 'parent HDropdown / HDropdownOptions runtime state propagated by walker', description: 'Per-option runtime state → State VARIANT (Default/Hovered/Active/Disabled). Vue runtime state is not part of the option object itself; the walker reads it from the rendering parent.' },
      _hasChildren: { source: 'option.children?.length > 0', description: 'Drives isNested? BOOLEAN.' },
      _icon2: {
        source: 'Array.isArray(option.icons) ? option.icons[1] : undefined',
        sourceProps: ['icons'],
        description: 'Second icon position — drives Icon Left 2? BOOLEAN + ↳ Icon Left 2 SWAP. Only fires when icons is an array of length ≥ 2.',
      },
      _icon3: {
        source: 'Array.isArray(option.icons) ? option.icons[2] : undefined',
        sourceProps: ['icons'],
        description: 'Third icon position — drives Icon Left 3? BOOLEAN + ↳ Icon Left 3 SWAP. Only fires when icons is an array of length ≥ 3.',
      },
    },
    silentProps: [
      'type', 'key', 'action',
      'href', 'to', 'replace', 'target',
      'childrenPopperProps',
      'slot', 'class', 'style',
      'tooltip',
    ],
    deferredProps: {
      children: 'Task 8.6 / 5.8 per-item array iteration. Walker emits a nested Menu Container as a secondary Figma frame when option.children?.length > 0 (submenu rendering).',
    },
    stretchPolicy: 'fill',
    notes: 'Per-option render inside HDropdownOptions / HDropdown. cpd drilled via use_figma on COMPONENT_SET 12096:131134 (2026-05-26). Walker enriches _state, _hasChildren, and _icon1/_icon2/_icon3 (normalises the IconName | IconName[] union into three positions). Shortcut text threads through a nested HShortcut INSTANCE via `nested-text` on layerName="Shortcut". Figma exposes `Icon Right?` + `↳ Icon Right` swap cpd but DropdownOption interface has no iconRight field — designers toggle manually in Figma. tooltip is runtime-only hover affordance (silent). `stretchPolicy: fill` so the option row spans the Menu Container width.',
  },

  // TreeNode — Figma's "Tree" COMPONENT_SET is actually a single-row template
  // (240×32, 40 variants for State × isExpanded × nestLevel), NOT the full
  // tree. Vue HTree's internal TreeNode.vue (no H prefix, vueComponent.name
  // === 'TreeNode' via __name) maps 1:1 to one Figma "Tree" instance per row.
  //
  // Synthetic props required from the walker. Per-row (rawNode unpack):
  //   _label            ← props.node.rawNode.label
  //   _icon             ← Boolean(props.node.rawNode.icon)
  //   _description      ← props.node.rawNode.description
  //   _hasChild         ← !props.node.isLeaf && Boolean(props.node.children?.length)
  //   _nestLevel        ← props.node.level (clamped to '0'|'1'|'2'|'3')
  //   _isExpanded       ← props.node.expanded (TmNode) — gated False when isLeaf
  //   _state            ← parent HTree runtime state (default/hovered/active/renaming)
  // Wrapper-propagated (HTree → per-row):
  //   _showCheckbox     ← HTree.checkable
  //   _showVerticalLine ← HTree.showLine && _nestLevel > 0
  // Sibling-context:
  //   _hasEmptyGap      ← !_hasChild && siblings.some(s => s.hasChild)
  // Without this enrichment hook, the registry resolves but emits no overrides.
  {
    vueName: 'TreeNode',
    figmaKey: '33685bc3df4d2b76e7cb0cba3098963a88b75251',
    mappingMode: 'full',
    defaultVariant: { State: 'Default', 'is Expanded': 'True', 'nest Level': '0' },
    propMap: [
      { kind: 'variant', vueProp: '_state', figmaProperty: 'State', values: TREE_STATE_VALUES },
      // _isExpanded is a walker synthetic — TreeNode has no `isExpanded` Vue
      // prop. The synthetic resolves from props.node.expanded (TmNode) or
      // HTree.expandedKeys.has(node.key) propagated via wrapper context.
      { kind: 'variant', vueProp: '_isExpanded', figmaProperty: 'is Expanded', values: BOOL_VARIANT_VALUES },
      { kind: 'variant', vueProp: '_nestLevel', figmaProperty: 'nest Level', values: TREE_NEST_LEVEL_VALUES },
      { kind: 'boolean-presence', vueProp: '_icon', figmaSlot: 'show Icon' },
      { kind: 'boolean-presence', vueProp: '_hasChild', figmaSlot: 'has Child' },
      // HTree wrapper props propagated per-row by the walker. Both BOOLEAN
      // cpd live on the per-row Tree set; presence of the synthetic flips
      // them. _showVerticalLine is gated on nestLevel > 0 by the synthetic
      // compute (Task 5.2) — level-0 rows leave the line off.
      { kind: 'boolean-presence', vueProp: '_showCheckbox', figmaSlot: 'show Checkbox' },
      { kind: 'boolean-presence', vueProp: '_showVerticalLine', figmaSlot: 'show Vertical line' },
      // Walker-synthetic has empty gap? gate (Task 5.2.F — sibling-aware).
      // Leaf rows whose tree-manager siblings include a parent need the
      // empty 16px chevron slot for column alignment.
      { kind: 'boolean-presence', vueProp: '_hasEmptyGap', figmaSlot: 'has empty gap?' },
      // Row label + icon (HDS update 2026-05-26): outer Tree cpd exposes
      // `Item name#34721:41` TEXT and a PAIR of INSTANCE_SWAPs — `↳ Icon`
      // (bound to the Collapsed variant's `folder` sublayer) and
      // `↳ Icon Expanded` (added 2026-05-27, bound to the Expanded variant's
      // `folder-open` sublayer). Two cpd entries because each variant binds
      // its own sublayer; emitting both is idempotent — the one whose
      // sublayer exists in the resolved variant applies, the other no-ops
      // gracefully (the plugin's "no nested instance bound" path).
      { kind: 'text', vueProp: '_label', figmaSlot: 'Item name' },
      { kind: 'icon-swap', vueProp: '_icon', figmaSlot: '↳ Icon', iconLibraryKeyByName: HDS_ICON_LIBRARY },
      { kind: 'icon-swap', vueProp: '_icon', figmaSlot: '↳ Icon Expanded', iconLibraryKeyByName: HDS_ICON_LIBRARY },
      // Description has no outer cpd surface — stays on the nested Checkbox.
      // Only visible when show Checkbox=true; otherwise the override is a no-op.
      { kind: 'nested-text', vueProp: '_description', nestedLayerName: 'Checkbox', figmaSlot: 'Description' },
    ],
    syntheticProps: {
      _state: { source: 'parent HTree runtime state (selectedKeys / hover / renaming)', description: 'Per-row runtime state (default/hovered/active/renaming) → State VARIANT.' },
      _isExpanded: { source: 'parent HTree.expandedKeys.includes(row.node.key)', description: 'Drives is Expanded VARIANT. Walker walks up to parent HTree, reads expandedKeys, matches against the row\'s node.key. Always emitted (never undefined) so the cpd default (True) cannot leak through and make every row look expanded.' },
      _nestLevel: { source: 'props.node.level (TmNode .level)', description: 'Clamped to "0"/"1"/"2"/"3".' },
      _icon: { source: 'Boolean(props.node.rawNode.icon)', description: 'Drives show Icon BOOLEAN gate.' },
      _hasChild: { source: '!props.node.rawNode.isLeaf && Boolean(props.node.rawNode.children?.length)', description: 'Drives has Child BOOLEAN gate (the angle-down chevron).' },
      _label: { source: 'props.node.rawNode.label', description: 'Drives nested Checkbox Label TEXT (the visible row text).' },
      _description: { source: 'props.node.rawNode.description', description: 'Drives nested Checkbox Description TEXT.' },
      _showCheckbox: { source: 'HTree wrapper.checkable propagated per-row', description: 'Drives show Checkbox BOOLEAN. HTree wrapper owns checkable; walker propagates the value onto each TreeNode row.' },
      _hasEmptyGap: { source: '!_hasChild', description: 'Drives `has empty gap?` BOOLEAN. Every leaf row reserves the 16px chevron column for consistent label alignment — including standalone single-row trees and pages with multiple trees where one is all-leaves. Parent rows return false (their chevron already fills the slot).' },
      _showVerticalLine: { source: 'HTree wrapper.showLine && _nestLevel > 0 (propagated)', description: 'Drives show Vertical line BOOLEAN. cpd entry exists on every variant per fresh use_figma drill 2026-05-26 (COMPONENT_SET 12161:130384); whether the line actually renders is variant-dependent (level-0 hides it visually). The synthetic gates on _nestLevel > 0 so the BOOLEAN only flips True on levels 1/2/3.' },
    },
    silentProps: ['node', 'index', 'virtualForwardRef', 'virtualStyle'],
    notes: 'Per-row template — HDS published "Tree" COMPONENT_SET (12161:130384, key 33685bc3…) IS the per-row template, NOT the full tree. HTree wrapper is fallback-only. cpd drilled via use_figma 2026-05-26: State / is Expanded / nest Level VARIANTs + has Child / has empty gap? / show Checkbox / show Icon / show Vertical line / show Noti dot / show Git status / show Button 1-3 BOOLEANs. Ownership split: TreeNode owns label/icon/description/hasChild/nestLevel via node.rawNode unpack; HTree wrapper owns checkable→_showCheckbox and showLine→_showVerticalLine (gated on _nestLevel > 0). _hasEmptyGap requires sibling enumeration at the parent level. show Noti dot / show Git status / show Button 1-3 have no Vue counterpart — designers toggle manually in Figma. Nested Checkbox state threading (isChecked?/isIndeterminate?/isDisabled? from HTree.selectedKeys/indeterminateKeys propagation) is Task 5.2 future work.',
  },

  // ---- Tier 2 promotions ------------------------------------------------
  // Components promoted from default-instance to full per Task 5.1 sweep.
  // Each has its audit doc reference inline.

  // HShortcut — slot-text-only component. Walker captures default-slot text
  // into _shortcutText synthetic so the outer Shortcut TEXT cpd can receive it.
  {
    vueName: 'HShortcut',
    figmaKey: 'be149a1bee55643c49b50771e389314d2d9ebdae',
    mappingMode: 'full',
    propMap: [
      { kind: 'variant', vueProp: 'theme', figmaProperty: 'Theme', values: { Dark: 'Dark', Light: 'Light', Semantic: 'Semantic' } },
      { kind: 'variant', vueProp: 'outline', figmaProperty: 'Outline', values: BOOL_VARIANT_VALUES },
      { kind: 'text', vueProp: '_shortcutText', figmaSlot: 'Shortcut' },
    ],
    syntheticProps: {
      _shortcutText: {
        source: 'default-slot text content',
        description: 'Captures the rendered default-slot text (e.g. "⌘K", "Ctrl+Shift+P") into a synthetic so the outer Shortcut TEXT cpd can receive it. Task 5.2 walker compute.',
      },
    },
    notes: 'Per phase-05-audit/HShortcut.md (2026-05-26). Promoted from default-instance. Default-slot text threads through walker synthetic _shortcutText (Task 5.2 framework — collectDefaultSlotText recurses VNode default-slot children).',
  },

  // HSegmentedControl — items.length drives No. Segments via _segmentCount.
  // Per-segment items rendered inside are nested INSTANCES with their own cpd
  // (label/icon/state) — addressable via Task 5.8 per-item array iteration,
  // NOT baked design. modelValue (active segment) needs walker synthesis from
  // matching items[i].value against modelValue.
  {
    vueName: 'HSegmentedControl',
    figmaKey: '907d1e1aeb9a33562d54d420fdf5355e10e06d85',
    mappingMode: 'full',
    propMap: [
      { kind: 'variant', vueProp: '_segmentCount', figmaProperty: 'No. Segments', values: { '2': '2', '3': '3', '4': '4', '5': '5', '6': '6' } },
      // Per-segment label/icon/active-state thread into the baked nested
      // segment instances `#1 Item` … `#6 Item` (position-from-start, names
      // verified consistent via use_figma 2026-05-27).
      { kind: 'nested-array-payload', vueProp: '_segmentItems', nestedLayerName: ['#1 Item', '#2 Item', '#3 Item', '#4 Item', '#5 Item', '#6 Item'], maxIndex: 6 },
    ],
    syntheticProps: {
      _segmentCount: {
        source: 'items.length',
        sourceProps: ['items'],
        description: 'Visible segment count, clamped to [2, 6] to match the master variant ceiling. Task 5.2 walker compute.',
      },
      _segmentItems: {
        source: 'items[i] → per-position { variantOverrides: { State, Size }, slotOverrides: { Label, hasLeftIcon?, ↳ Icon } }',
        sourceProps: ['items', 'modelValue', 'size'],
        description: 'Per-segment payload for the `#N Item` nested instances. Label from items[i].label; hasLeftIcon? + ↳ Icon from items[i].icon (via HDS_ICON_LIBRARY); State = Selected when items[i].value === modelValue, else Default; Size from the parent `size` prop ("sm"/"md") applied to every segment.',
      },
    },
    notes: 'Per phase-05-audit/HSegmentedControl.md (2026-05-26); per-segment threading re-drilled 2026-05-27 on COMPONENT_SET 26725:183604. Outer cpd is just `No. Segments` VARIANT. Per-segment items are nested INSTANCEs `#1 Item` … `#6 Item` (position-from-start, now consistently named), each exposing Label/hasLeftIcon?/↳ Icon/State/Size — threaded via `_segmentItems` + nested-array-payload. Active segment = items[i].value === modelValue → State=Selected. Parent `size` ("sm"/"md") propagates to every segment Size variant. The Figma source has a stray "No. Segments6" duplicate at the 6 slot; the value translator only emits canonical "2".."6".',
  },

  // HTabs (Horizontal) — tabs.length drives No. Tabs via _tabCount; per-tab
  // payload via _tabItems threads label / icon / state / disabled onto the
  // nested Tab instances (all named "Tab", disambiguated by index 0..N-1).
  // MCP-verified 2026-05-28: Tab COMPONENT_SET 20589:262772 cpd is
  //   Label#20851:0 (TEXT), hasIcon?#26797:78 (BOOLEAN),
  //   ↳ Icon#26797:83 (INSTANCE_SWAP), hasInfo?/hasBadge?/isOverflow? (no Vue
  //   counterpart — left at master defaults), State / Size / Orientation /
  //   isDisabled? VARIANTs.
  {
    vueName: 'HTabs',
    figmaKey: 'f4feb4b9fc5a19b22fe5465c6af9192e28fe3cb3',
    figmaSubcomponent: 'Horizontal',
    mappingMode: 'full',
    propMap: [
      { kind: 'variant', vueProp: '_tabCount', figmaProperty: 'No. Tabs', values: { '2': '2', '3': '3', '4': '4', '5': '5', '6': '6', '7': '7', '8': '8', '9': '9', '10': '10' } },
      // Per-position layer names (array-of-names mode of nested-array-payload).
      // Each `No. Tabs=N` variant of Tabs/Horizontal bakes its Tab instances
      // as `#1 Tab` … `#N Tab` — positional, distinct names. Verified via
      // use_figma drill of variant 26823:247402 (2026-05-28) — the earlier
      // `nestedLayerName: 'Tab'` guess produced "found 0 Tab" errors in the
      // plugin because the bare `"Tab"` name only appears in usage-example
      // panels, NOT inside the master variants.
      {
        kind: 'nested-array-payload', vueProp: '_tabItems', maxIndex: 10,
        nestedLayerName: ['#1 Tab', '#2 Tab', '#3 Tab', '#4 Tab', '#5 Tab', '#6 Tab', '#7 Tab', '#8 Tab', '#9 Tab', '#10 Tab'],
      },
    ],
    syntheticProps: {
      _tabCount: {
        source: 'tabs.length',
        sourceProps: ['tabs'],
        description: 'Visible tab count, clamped to [2, 10] for Horizontal orientation. Task 5.2 walker compute (orientation-specific clamp shared with Vertical).',
      },
      _tabItems: {
        source: 'tabs[i] → { Label, hasIcon?/↳ Icon, State (Selected when id===selected), isDisabled? }',
        sourceProps: ['tabs', 'selected'],
        description: 'Per-tab payload for nested-array-payload. tabs[i].label → Label TEXT; tabs[i].icon → hasIcon?=true + ↳ Icon swap; selected===tabs[i].id → State=Selected; tabs[i].disabled → isDisabled?=True. Walker normalises HTabs.modelValue or v-model:selected on the way in.',
      },
      _tabsFillHorizontal: {
        source: 'props.fillWidth (true OR empty string — Vue bare-boolean idiom)',
        sourceProps: ['fillWidth'],
        description: 'Set when the consumer wants the N tabs to split the Tabs width equally. findRegisteredMapping translates to nestedChildFill on the MappingHint; plugin walks `#1 Tab` … `#10 Tab` descendants and flips each to layoutSizingHorizontal=FILL.',
      },
    },
    notes: 'Per phase-05-audit/HTabs.md (2026-05-26) + MCP refresh 2026-05-28 (Tab COMPONENT_SET 20589:262772 cpd drilled fresh; variant 26823:247402 drilled for nested-instance naming). Horizontal orientation — count caps at 10 and floors at 2. Per-tab items are nested INSTANCEs named `#1 Tab` … `#10 Tab` (positional) — array-of-names mode of nested-array-payload. `stretchPolicy: fill` because HTabs is a layout-block element (renders as a flex column wrapper that naturally spans its parent\'s width); in an autolayout parent it fills the counter-axis, outside autolayout the walker also emits `instanceSize.w` from the captured rect (via CAPTURE_WIDTH_FIGMA_KEYS). `fillWidth=true` OR bare-boolean `<HTabs fillWidth>` adds `nestedChildFill` with the `#1 Tab`…`#10 Tab` name set so the plugin distributes the N tabs across the Tabs width after creation. `minWidth` / `maxWidth` Vue props thread through as Figma autolayout constraints via `instanceConstraints`.',
    stretchPolicy: 'fill',
  },

  // HTabs (Vertical) — same shape as Horizontal but caps at 15 and floors at 1.
  // Tab nested-instance cpd is shared with the Horizontal variant.
  {
    vueName: 'HTabs',
    figmaKey: 'b3cfeb3cf061d06df5bdcf512814b16a0c2b4adf',
    figmaSubcomponent: 'Vertical',
    mappingMode: 'full',
    propMap: [
      { kind: 'variant', vueProp: '_tabCount', figmaProperty: 'No. Tabs', values: { '1': '1', '2': '2', '3': '3', '4': '4', '5': '5', '6': '6', '7': '7', '8': '8', '9': '9', '10': '10', '11': '11', '12': '12', '13': '13', '14': '14', '15': '15' } },
      // Same `#N Tab` positional naming as Horizontal — verified via
      // use_figma drill of Tabs/Vertical No. Tabs=2 (26952:259354) on
      // 2026-05-28. Names extend through #15 for the vertical max.
      {
        kind: 'nested-array-payload', vueProp: '_tabItems', maxIndex: 15,
        nestedLayerName: [
          '#1 Tab', '#2 Tab', '#3 Tab', '#4 Tab', '#5 Tab',
          '#6 Tab', '#7 Tab', '#8 Tab', '#9 Tab', '#10 Tab',
          '#11 Tab', '#12 Tab', '#13 Tab', '#14 Tab', '#15 Tab',
        ],
      },
    ],
    syntheticProps: {
      _tabCount: {
        source: 'tabs.length',
        sourceProps: ['tabs'],
        description: 'Visible tab count, clamped to [1, 15] for Vertical orientation. Shared synthetic with Horizontal entry; walker picks bounds based on orientation prop.',
      },
      _tabItems: {
        source: 'tabs[i] → { Label, hasIcon?/↳ Icon, State (Selected when id===selected), isDisabled? }',
        sourceProps: ['tabs', 'selected'],
        description: 'Same per-tab payload as Horizontal — walker computes once based on orientation, both entries consume.',
      },
    },
    silentProps: ['fillWidth'],
    notes: 'Per phase-05-audit/HTabs.md (2026-05-26) + MCP refresh 2026-05-28. Vertical orientation — same Tab cpd as Horizontal, count caps at 15 and starts at 1. `fillWidth` is silent for Vertical (the master already lays each tab out at the same counter-axis width). No `stretchPolicy: fill` — vertical Tabs should NOT auto-fill the parent\'s counter-axis. Instead, the walker emits `instanceSize.w` from the captured browser rect (via CAPTURE_WIDTH_FIGMA_KEYS) so the Figma instance matches the developer\'s actual container width instead of the master\'s baked 248px. `minWidth` / `maxWidth` Vue props clamp that via `instanceConstraints`.',
  },

  // HDropdownOptionGroup — group-header row inside an HDropdown. Pulls
  // option.label via _groupLabel synthetic. Children render as sibling
  // option VNodes (walker recurses), not nested in the Group.
  // figmaKey re-pointed from the placeholder Dropdown / Option key (c932e01d…)
  // to the dedicated Dropdown / Group component (8723e38…).
  {
    vueName: 'HDropdownOptionGroup',
    figmaKey: '8723e38240d094541d9e1b3fed94a2c6dc610b50',
    mappingMode: 'full',
    propMap: [
      { kind: 'text', vueProp: '_groupLabel', figmaSlot: 'Group Label' },
    ],
    syntheticProps: {
      _groupLabel: {
        source: 'option.label',
        sourceProps: ['option'],
        description: 'Object-unwrap from option.label — needed because the text-mapping primitive does not traverse object props. Task 5.2 walker compute.',
      },
    },
    deferredProps: {
      'option.icons': 'HDS follow-up: Dropdown / Group master has no icon swap cpd today. Add ↳ Icon Left INSTANCE_SWAP if/when needed.',
    },
    stretchPolicy: 'fill',
    notes: 'Per phase-05-audit/HDropdownOptionGroup.md (2026-05-26). Re-pointed from the shared Dropdown / Option key (c932e01d…) to the dedicated Dropdown / Group component (8723e38…) — the prior key was inherited from a pre-publish placeholder. Children of the group render as sibling option VNodes via walker recursion, not as nested instances of the Group. figmaSlot for the label text is `Group Label` (verified user-reported; the previous `groupLabel` camelCase was a guess that didn\'t match the master). `stretchPolicy: fill` so the group header spans the Menu Container width.',
  },

  // HDropdownOptionDivider — visual separator row inside an HDropdown.
  // figmaKey re-pointed from the placeholder Dropdown / Option key (c932e01d…)
  // to the published Divider component (f207e4bb…) — same COMPONENT_SET HDivider uses.
  // Locked to Horizontal + Compact?=False so the divider spans the menu width.
  {
    vueName: 'HDropdownOptionDivider',
    figmaKey: 'f207e4bb1630720aa2f6f122c5ac320fbd4cafc0',
    mappingMode: 'full',
    defaultVariant: { Orientation: 'Horizontal', 'Compact?': 'False' },
    propMap: [],
    stretchPolicy: 'fill',
    suppressTokens: true,
    notes: 'Per phase-05-audit/HDropdownOptionDivider.md (2026-05-26). Re-pointed from the shared Dropdown / Option key (c932e01d…) to the published Divider component (f207e4bb…) — the same COMPONENT_SET HDivider uses. Locked to Horizontal + Compact?=False; the Compact? variant on the Divider master shortens it for inline use, but in a dropdown the divider should span the full menu width. `stretchPolicy: fill` enforces that span at the autolayout level. `suppressTokens` matches HDivider: the Vue `<hr class="border-gray-300">` captures a `border-color` token that would paint a stroke on the wrong layer (the master owns its visible line on an inner Rectangle). Vue surface is a single object prop (`option: { type: "divider", key }`) with no addressable visual signal.',
  },
]

// =============================================================================
// Registry — `default-instance` entries (instance creatable, propMap deferred)
// =============================================================================

const DEFAULT_INSTANCE_ENTRIES: ComponentMapEntry[] = [
  // Dynamic state — Vue exposes only async-derived state, no static prop.
  // Stays default-instance per phase-05-audit/HCopyButton.md (2026-05-26):
  // outer cpd is `State` VARIANT (Default/Copied), runtime-derived; no Vue
  // prop drives it. All Vue props either propagate to the inner HButton
  // (walker recurses) or are runtime/tooltip behaviour.
  {
    vueName: 'HCopyButton',
    figmaKey: '238b4dbd81aa241098e883ba9f81456637961ded',
    mappingMode: 'default-instance',
    propMap: [],
    silentProps: ['showLabel', 'showCheckIcon', 'itemName', 'tooltip', 'tooltipPlacement', 'textForCopy', 'btnClass'],
    notes: 'Per phase-05-audit/HCopyButton.md (2026-05-26). Stays default-instance — outer cpd is `State` VARIANT (Default/Copied) runtime-derived; smart-instance always lands Default. Inner HButton receives type/icon/disabled/btnSize via walker DOM recursion through its own registry entry.',
  },

  // HTagList: N baked Tag INSTANCEs (`#1 Tag`..`#N Tag`) per `No. Tags` variant
  // (1-5). Per-position label/theme/closeable thread via _tagSlots walker
  // synthetic + nested-array-payload (5.8.G). Counter chip text ("+N") is baked
  // per-variant — no TEXT cpd; deferred HDS follow-up. Outer cpd verified via
  // use_figma on COMPONENT_SET 26575:227633 (2026-05-27).
  {
    vueName: 'HTagList',
    figmaKey: '0718b90cbb8f703b4813e2b177c284ebb3c7a5c8',
    mappingMode: 'full',
    propMap: [
      { kind: 'variant', vueProp: '_noTags', figmaProperty: 'No. Tags', values: { '1': '1', '2': '2', '3': '3', '4': '4', '5': '5' } },
      { kind: 'boolean-presence', vueProp: '_showRemainingCount', figmaSlot: 'showRemainingCount?' },
      { kind: 'nested-array-payload', vueProp: '_tagSlots', nestedLayerName: ['#1 Tag', '#2 Tag', '#3 Tag', '#4 Tag', '#5 Tag'], maxIndex: 5 },
    ],
    silentProps: ['getLabel', 'gap', 'minTagSize', 'counterTagSize', 'popover'],
    syntheticProps: {
      _noTags: {
        source: 'modelValue.length clamped to [1,5]',
        sourceProps: ['modelValue'],
        description: 'Visible chip slot count, capped at the master variant range. Empty modelValue falls through to master default "1".',
      },
      _showRemainingCount: {
        source: 'modelValue.length > 5',
        sourceProps: [],
        description: 'Toggles the trailing "+N" counter chip. True when modelValue overflows the 5-slot visible range. Counter chip text is baked per-variant — see notes.',
      },
      _tagSlots: {
        source: 'modelValue[i] → per-position { variantOverrides: { Theme }, slotOverrides: { Text, Closable? } }',
        sourceProps: ['closeable', 'theme'],
        description: 'Per-position payload for the N baked nested Tag instances. Resolves Text from string items in modelValue, Theme from HTagList.theme (TAG_THEME_VALUES), Closable? from HTagList.closeable. Object items leak the master default label until a future synthesizer can invoke user getLabel functions.',
      },
    },
    notes: 'Per phase-05-audit/HTagList.md (refreshed 2026-05-27 with Option B index-primitive resolution). Outer cpd verified via use_figma on COMPONENT_SET 26575:227633: `No. Tags` VARIANT (1-5) + `showRemainingCount?` BOOLEAN. Each variant bakes N nested Tag INSTANCEs with unique layer names `#1 Tag`..`#N Tag`; per-position threading uses `_tagSlots` + nested-array-payload (array-of-names form). Per-chip label threads only for string `modelValue` items — object items with user `getLabel` leak the master default. Counter-chip text ("+N") is baked per-variant (no TEXT cpd) — designers pick the right variant manually until HDS adds a TEXT cpd.',
  },
]

// =============================================================================
// Registry — `fallback-only` entries (no Figma counterpart)
// =============================================================================

const FALLBACK_ONLY_ENTRIES: ComponentMapEntry[] = [
  { vueName: 'HCodeBlock', figmaKey: '', mappingMode: 'fallback-only', propMap: [] },
  // HField promoted to FULL_ENTRIES per phase-05-audit/HField.md (2026-05-26).
  { vueName: 'HFileDropZone', figmaKey: '', mappingMode: 'fallback-only', propMap: [] },
  { vueName: 'HForm', figmaKey: '', mappingMode: 'fallback-only', propMap: [], silentProps: ['labelPosition', 'labelAlign', 'disabled', 'spacing'], notes: 'Logical <form> wrapper that provides labelPosition/disabled defaults to descendant HField via provide/inject. No HDS Figma counterpart — walker DOM-clones the form shell and recurses into children. Form-context inheritance into HField is a deferred walker-synthetic follow-up (phase-05-audit/HForm.md). silentProps documented even though fallback-only entries skip the filter — keeps the audit-doc recommendation auditable in code.' },
  { vueName: 'HHotspot', figmaKey: '', mappingMode: 'fallback-only', propMap: [] },
  { vueName: 'HPill', figmaKey: '', mappingMode: 'fallback-only', propMap: [] },
  { vueName: 'HTagInput', figmaKey: '', mappingMode: 'fallback-only', propMap: [] },
  { vueName: 'HTextHighlight', figmaKey: '', mappingMode: 'fallback-only', propMap: [] },
  // HTooltip is a hover-only overlay — rendering it inline in Figma at the
  // trigger position is visual noise. Treat as passthrough so the walker
  // recurses into the trigger child instead of sealing on the wrapper.
  { vueName: 'HTooltip', figmaKey: '', mappingMode: 'fallback-only', propMap: [], notes: 'Passthrough: render the trigger child, not the tooltip overlay.' },

  // Phase 0 audit (260523-1700): wrappers around dynamic per-row data.
  // Walker recurses into children; the child rows / cells / tags map through
  // their own registry entries (TreeNode, HTag, HDS components in cells).
  { vueName: 'HTree', figmaKey: '', mappingMode: 'fallback-only', propMap: [], notes: 'Wrapper around TreeNode children — TreeNode (no H prefix) maps per-row to the Figma "Tree" component.' },
  { vueName: 'HTable', figmaKey: '', mappingMode: 'fallback-only', propMap: [], notes: 'Fixed-shape Figma template cannot capture arbitrary data; clone the DOM and let each cell\'s HDS components map individually.' },
  // HTagList promoted to FULL_ENTRIES per phase-05-audit/HTagList.md (5.8.G).
]

// =============================================================================
// Aggregated registry + lookup
// =============================================================================

export const HDS_COMPONENT_MAP: readonly ComponentMapEntry[] = [
  ...FULL_ENTRIES,
  ...DEFAULT_INSTANCE_ENTRIES,
  ...FALLBACK_ONLY_ENTRIES,
]

const ENTRIES_BY_VUE_NAME = new Map<string, ComponentMapEntry>()
for (const entry of HDS_COMPONENT_MAP) {
  if (!ENTRIES_BY_VUE_NAME.has(entry.vueName)) {
    ENTRIES_BY_VUE_NAME.set(entry.vueName, entry)
  }
}

/**
 * Resolve a `MappingHint` for the source pipeline, or `null` to recurse.
 * See ./types.ts for the MappingHint shape.
 */
// Some HDS exports are aliases for components defined in sub-packages.
// At runtime `component.__name` reports the source-package name (`Icon`,
// `Badge`), not the `H`-prefixed alias the consumer imports. Registry
// entries use the consumer-facing name (`HIcon`, `HBadge`) for readability,
// so we translate here. Verified by inspecting node_modules/@holistics/
// design-system/dist/design-system.js — only these two have no `HXxx`
// declaration in the bundle.
const VUE_NAME_ALIASES: Record<string, string> = {
  Icon: 'HIcon',
  Badge: 'HBadge',
}

// Props that carry no Figma visual signal on ANY component — test hooks and
// tooling attributes present across the whole HDS surface. Filtered globally
// so each of the ~45 registry entries doesn't have to re-declare them in its
// own `silentProps`. Applied in addition to the per-entry silent / deferred /
// synthetic sets when computing `unmappedProps`.
const GLOBAL_SILENT_PROPS = new Set<string>([
  // `dataTestcase` / `dataTestId` are testing hooks HDS exposes on virtually
  // every component; they never map to a Figma property.
])

function isGloballySilent(prop: string): boolean {
  // Any `dataTest*` variant (dataTestcase, dataTestId, dataTestCase) is a
  // test hook with no visual role — match by prefix so we don't have to
  // enumerate every casing.
  return GLOBAL_SILENT_PROPS.has(prop) || /^dataTest/i.test(prop)
}

export function findRegisteredMapping(
  componentName: string,
  props: Record<string, unknown>,
): MappingHint | null {
  const resolvedName = VUE_NAME_ALIASES[componentName] ?? componentName
  const entry = ENTRIES_BY_VUE_NAME.get(resolvedName)
  if (!entry) return null
  if (entry.mappingMode === 'fallback-only') return null

  if (entry.mappingMode === 'default-instance') {
    const hint: MappingHint = {
      figmaKey: entry.figmaKey,
      mode: 'default-instance',
      coverage: 'partial',
      unmappedProps: Object.keys(props).filter((p) => !isGloballySilent(p)),
    }
    if (entry.stretchPolicy) hint.stretchPolicy = entry.stretchPolicy
    if (entry.suppressTokens) hint.suppressTokens = true
    return hint
  }

  // HIcon sentinel — figmaKey resolved per-name via HDS_ICON_LIBRARY.
  // size prop maps to a pixel size we apply via instance.resize() in the
  // plugin (HDS icon components are published at a single intrinsic size;
  // there's no Figma Size variant to set).
  if (entry.figmaKey === '__icon_by_name__') {
    const name = typeof props.name === 'string' ? props.name : null
    if (!name) return null
    // Catalog/codebase HIcon names diverge from Figma's literal component
    // names (spaces around slashes, `ds/*` vs `data-source / *`, TitleCase
    // onboarding labels, legacy renames). HDS_ICON_NAME_ALIASES bridges
    // the two; fall through to the raw library if no alias matches so
    // already-correct names keep working.
    const libraryKey = HDS_ICON_NAME_ALIASES[name] ?? name
    const iconKey = HDS_ICON_LIBRARY[libraryKey]
    if (!iconKey) return null
    const sizeValue = typeof props.size === 'string' ? props.size : 'md'
    const px = HDS_ICON_SIZE_PX[sizeValue] ?? 16
    const hint: MappingHint = {
      figmaKey: iconKey,
      mode: 'full',
      coverage: 'full',
      instanceSize: { w: px, h: px },
    }
    if (entry.stretchPolicy) hint.stretchPolicy = entry.stretchPolicy
    if (entry.suppressTokens) hint.suppressTokens = true
    return hint
  }

  // Standard `full` resolution.
  const variantOverrides: Record<string, string> = entry.defaultVariant ? { ...entry.defaultVariant } : {}
  const slotOverrides: Record<string, SlotOverride> = {}
  const nestedByLayer = new Map<string, NestedOverride>()
  // Per-position nested entries (Task 5.8.F) — kept in a separate list so
  // index-bearing overrides don't collapse with the legacy layer-name-keyed
  // fan-out (HAvatarGroup `size` propagation, HSplitButton `size` etc.).
  const nestedArrayEntries: NestedOverride[] = []
  const handledVueProps = new Set<string>()

  function getOrCreateNested(layerName: string): NestedOverride {
    let n = nestedByLayer.get(layerName)
    if (!n) {
      n = { layerName, variantOverrides: {}, slotOverrides: {} }
      nestedByLayer.set(layerName, n)
    }
    return n
  }

  for (const mapping of entry.propMap) {
    const value = props[mapping.vueProp]
    handledVueProps.add(mapping.vueProp)

    switch (mapping.kind) {
      case 'variant': {
        if (value === undefined) break
        variantOverrides[mapping.figmaProperty] = resolveVariantValue(value, mapping.values)
        break
      }
      case 'text': {
        if (value === undefined || value === null) break
        const str = String(value)
        if (str.length === 0) break
        slotOverrides[mapping.figmaSlot] = { type: 'text', value: str }
        break
      }
      case 'boolean': {
        if (typeof value !== 'boolean') break
        slotOverrides[mapping.figmaSlot] = { type: 'boolean', value }
        break
      }
      case 'presence': {
        // Only fire when the Vue prop was explicitly passed — avoids
        // earlier-mapping wins being overwritten when a later mapping's
        // value is simply absent. defaultVariant covers the all-absent case.
        if (value === undefined) break
        variantOverrides[mapping.figmaProperty] = isPresent(value)
          ? mapping.trueValue
          : mapping.falseValue
        break
      }
      case 'boolean-presence': {
        // BOOLEAN slot toggled by presence — emitted to slotOverrides so the
        // plugin can resolve the runtime '#NN:NN' suffix via slotMap.
        if (value === undefined) break
        slotOverrides[mapping.figmaSlot] = { type: 'boolean', value: isPresent(value) }
        break
      }
      case 'icon-swap': {
        if (typeof value !== 'string' || value.length === 0) break
        const iconKey = mapping.iconLibraryKeyByName[value]
        if (!iconKey) break
        slotOverrides[mapping.figmaSlot] = { type: 'instance-swap', figmaKey: iconKey }
        break
      }
      case 'nested-variant': {
        if (value === undefined) break
        const nested = getOrCreateNested(mapping.nestedLayerName)
        nested.variantOverrides![mapping.figmaProperty] = resolveVariantValue(value, mapping.values)
        break
      }
      case 'nested-text': {
        if (value === undefined || value === null) break
        const str = String(value)
        if (str.length === 0) break
        const nested = getOrCreateNested(mapping.nestedLayerName)
        nested.slotOverrides![mapping.figmaSlot] = { type: 'text', value: str }
        break
      }
      case 'nested-boolean-presence': {
        if (value === undefined) break
        const nested = getOrCreateNested(mapping.nestedLayerName)
        nested.slotOverrides![mapping.figmaSlot] = { type: 'boolean', value: isPresent(value) }
        break
      }
      case 'nested-presence': {
        if (value === undefined) break
        const nested = getOrCreateNested(mapping.nestedLayerName)
        nested.variantOverrides![mapping.figmaProperty] = isPresent(value)
          ? mapping.trueValue
          : mapping.falseValue
        break
      }
      case 'nested-icon-swap': {
        if (typeof value !== 'string' || value.length === 0) break
        const iconKey = mapping.iconLibraryKeyByName[value]
        if (!iconKey) break
        const nested = getOrCreateNested(mapping.nestedLayerName)
        nested.slotOverrides![mapping.figmaSlot] = { type: 'instance-swap', figmaKey: iconKey }
        break
      }
      case 'nested-array-payload': {
        if (!Array.isArray(value)) break
        const layerNames = mapping.nestedLayerName
        const namesIsArray = Array.isArray(layerNames)
        // In array-of-names mode, maxIndex is intersected with the names array
        // length so a too-short names array can't blow past its end.
        const effectiveMax = namesIsArray
          ? Math.min(mapping.maxIndex, (layerNames as string[]).length)
          : mapping.maxIndex
        const limit = Math.min(value.length, effectiveMax)
        for (let i = 0; i < limit; i++) {
          const item = value[i] as
            | { variantOverrides?: Record<string, string>; slotOverrides?: Record<string, SlotOverride> }
            | null
            | undefined
          if (!item || typeof item !== 'object') continue
          const vo = item.variantOverrides
          const so = item.slotOverrides
          const hasVariants = vo && Object.keys(vo).length > 0
          const hasSlots = so && Object.keys(so).length > 0
          if (!hasVariants && !hasSlots) continue
          const layerNameForI = namesIsArray
            ? (layerNames as string[])[i]
            : (layerNames as string)
          // `effectiveMax` clamps `i` to `nestedLayerNames.length` in array
          // mode, so indexing is safe — but TS's noUncheckedIndexedAccess
          // can't see that. Guard explicitly.
          if (typeof layerNameForI !== 'string' || layerNameForI.length === 0) continue
          const entryOut: NestedOverride = { layerName: layerNameForI }
          if (!namesIsArray) entryOut.index = i
          if (hasVariants) entryOut.variantOverrides = { ...vo }
          if (hasSlots) entryOut.slotOverrides = { ...so }
          nestedArrayEntries.push(entryOut)
        }
        break
      }
      case 'slot-content': {
        // Phase 4: the walker fills `nodes` AFTER recursing into the
        // component's DOM children (now possible because Phase 1 stops
        // sealing mapped nodes). The registry only declares intent here.
        slotOverrides[mapping.slotIdentifier] = {
          type: 'slot-content',
          slotIdentifier: mapping.slotIdentifier,
          nodes: [],
        }
        break
      }
    }
  }

  // HButton — derive `Icon Only` from rendered content when `unified` is absent.
  // The Figma `Icon Only` VARIANT is normally set by the `unified` presence
  // mapping above. But icon-only buttons are commonly authored as just
  // `<HButton icon="x" />` — no label, no `unified` — which leaves Icon Only at
  // its `False` default, and Figma then renders a stray empty label slot beside
  // the icon. Detect the unambiguous case (no label text + at least one icon)
  // and force Icon Only=True. A real label always wins and keeps it False; the
  // label can arrive as the `label` prop OR default-slot text, but both land on
  // the same `Label` slot by resolution time, so one check covers both. Mirrors
  // the nested-button path in walk-dom's resolveButtonPropsToFigmaPayload, which
  // already derives Icon Only from label-absent + icon-present.
  if (entry.vueName === 'HButton') {
    const labelSlot = slotOverrides['Label']
    const hasLabel = labelSlot?.type === 'text' && labelSlot.value.length > 0
    const leftSlot = slotOverrides['Icon Left']
    const rightSlot = slotOverrides['Icon Right']
    const hasIcon =
      (leftSlot?.type === 'boolean' && leftSlot.value) ||
      (rightSlot?.type === 'boolean' && rightSlot.value)
    if (!hasLabel && hasIcon) {
      variantOverrides['Icon Only'] = 'True'
    }
  }

  // Suppress classified props so only true "gap" props raise warnings.
  // - silentProps: no visual signal (events, refs, runtime flags).
  // - deferredProps: no Figma cpd today; HDS follow-up tracked in the value.
  // - syntheticProps: walker derives _<prop>; the synthetic record's
  //   `sourceProps` lists which Vue props feed it (and get suppressed).
  //   DOM/slot-only synthetics have empty sourceProps — nothing to suppress.
  const silentSet = new Set(entry.silentProps ?? [])
  const deferredSet = new Set(Object.keys(entry.deferredProps ?? {}))
  const syntheticSourceSet = new Set<string>()
  for (const synth of Object.values(entry.syntheticProps ?? {})) {
    for (const p of synth.sourceProps ?? []) syntheticSourceSet.add(p)
  }
  const unmappedProps = Object.keys(props).filter(
    (p) =>
      !handledVueProps.has(p) &&
      !silentSet.has(p) &&
      !deferredSet.has(p) &&
      !syntheticSourceSet.has(p) &&
      !isGloballySilent(p),
  )
  const coverage: 'full' | 'partial' = unmappedProps.length === 0 ? 'full' : 'partial'

  const nestedOverrides = [
    ...[...nestedByLayer.values()].filter(
      (n) => Object.keys(n.variantOverrides ?? {}).length > 0 || Object.keys(n.slotOverrides ?? {}).length > 0,
    ),
    ...nestedArrayEntries,
  ]

  const hint: MappingHint = {
    figmaKey: entry.figmaKey,
    mode: 'full',
    coverage,
    variantOverrides,
    slotOverrides,
    unmappedProps,
  }
  if (nestedOverrides.length > 0) hint.nestedOverrides = nestedOverrides
  // HAvatar non-cpd payload: walker captures the rendered <img>.src into
  // props._imageFill (Task 5.2.C). Surface it on the MappingHint so the
  // Figma plugin can write it as an ImagePaint after setProperties resolves
  // Type=Image (applier hook lands in Task 5.2.G).
  if (entry.vueName === 'HAvatar' && typeof props._imageFill === 'string' && props._imageFill.length > 0) {
    hint.imageFill = props._imageFill
  }
  // HTabs non-cpd payload: `fillWidth=true` on a Horizontal HTabs distributes
  // the nested Tab instances across the parent's width. The Tabs/Horizontal
  // master has no Fill? variant so this has to happen at autolayout-fit time
  // on the nested instances — surfaced as `nestedChildFill` for the plugin.
  if (entry.vueName === 'HTabs' && props._tabsFillHorizontal === true) {
    // Match the same positional naming the nested-array-payload uses — the
    // baked Tab instances inside the variant are `#1 Tab` … `#10 Tab`, NOT
    // a bare `Tab`. Without this list the plugin's `applyNestedChildFill`
    // walks find zero matches and fillWidth becomes a silent no-op.
    hint.nestedChildFill = {
      layerName: ['#1 Tab', '#2 Tab', '#3 Tab', '#4 Tab', '#5 Tab', '#6 Tab', '#7 Tab', '#8 Tab', '#9 Tab', '#10 Tab'],
      axis: 'horizontal',
    }
  }
  // HTabs min/max width — Vue props are numbers in px. Apply as Figma
  // autolayout constraints on the smart instance; both orientations consume.
  if (entry.vueName === 'HTabs') {
    const minW = typeof props.minWidth === 'number' && props.minWidth > 0 ? props.minWidth : undefined
    const maxW = typeof props.maxWidth === 'number' && props.maxWidth > 0 ? props.maxWidth : undefined
    if (minW !== undefined || maxW !== undefined) {
      hint.instanceConstraints = {}
      if (minW !== undefined) hint.instanceConstraints.minW = minW
      if (maxW !== undefined) hint.instanceConstraints.maxW = maxW
    }
  }
  if (entry.stretchPolicy) hint.stretchPolicy = entry.stretchPolicy
  if (entry.suppressTokens) hint.suppressTokens = true
  return hint
}

/**
 * Returns the list of `slot-content` mappings declared on a registered
 * component, or an empty array if none. The walker uses this after children
 * are walked to attach captured DOM body content into the corresponding
 * `slotOverrides[slotIdentifier].nodes`.
 *
 * VUE_NAME_ALIASES is applied so callers can pass the raw `component.__name`.
 */
export function findSlotContentMappings(
  componentName: string,
): Array<{ slotIdentifier: string; vueProp: string }> {
  const resolvedName = VUE_NAME_ALIASES[componentName] ?? componentName
  const entry = ENTRIES_BY_VUE_NAME.get(resolvedName)
  if (!entry || entry.mappingMode !== 'full') return []
  const out: Array<{ slotIdentifier: string; vueProp: string }> = []
  for (const p of entry.propMap) {
    if (p.kind === 'slot-content') {
      out.push({ slotIdentifier: p.slotIdentifier, vueProp: p.vueProp })
    }
  }
  return out
}

function isPresent(value: unknown): boolean {
  if (value === undefined || value === null) return false
  if (value === false) return false
  // Empty arrays mean "no items provided" (e.g. shortcuts: []) — treat as absent.
  if (Array.isArray(value) && value.length === 0) return false
  // Empty string IS present: matches Vue/HTML's bare boolean attribute idiom.
  //   <HSelect refreshable />     → vnode.props.refreshable === ''
  //   <HSelect :refreshable="''" /> → same
  // Both forms mean "this prop was passed", so the BOOLEAN slot should flip.
  // Text mappings have their own zero-length check that still skips empty
  // strings, so this only changes presence semantics.
  return true
}
