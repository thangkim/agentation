import { describe, expect, it } from 'vitest'
import {
  HDS_COMPONENT_MAP,
  findRegisteredMapping,
} from './hds-component-map'
import { HDS_ICON_LIBRARY } from './hds-icon-library'

describe('findRegisteredMapping — HButton (full)', () => {
  it('translates type drift and emits Label text override', () => {
    const hint = findRegisteredMapping('HButton', { type: 'primary-highlight', label: 'Save' })
    expect(hint).not.toBeNull()
    expect(hint).toMatchObject({
      figmaKey: '8616f8dfac93463127f0e72a3beee3e9fe165e46',
      mode: 'full',
      coverage: 'full',
      variantOverrides: expect.objectContaining({ Type: 'Primary/Highlight' }),
      slotOverrides: expect.objectContaining({ Label: { type: 'text', value: 'Save' } }),
    })
  })

  it('falls to partial coverage when a Vue prop has no matching PropMapping', () => {
    const hint = findRegisteredMapping('HButton', {
      type: 'outline-danger',
      label: 'Delete',
      loading: true,
    })
    expect(hint?.coverage).toBe('partial')
    expect(hint?.unmappedProps).toEqual(['loading'])
    expect(hint?.variantOverrides?.Type).toBe('Outline/Danger')
  })

  it('icon presence flips the BOOLEAN slot and the icon-swap slot', () => {
    const hint = findRegisteredMapping('HButton', {
      type: 'primary-highlight',
      label: 'Refresh',
      icon: 'refresh',
    })
    // Icon Left is a BOOLEAN component-property on the Figma side — emitted
    // via slotOverrides so the plugin can resolve the runtime '#NN:NN' suffix.
    expect(hint?.slotOverrides?.['Icon Left']).toEqual({ type: 'boolean', value: true })
    expect(hint?.slotOverrides?.['Icon Right']).toBeUndefined()
    expect(hint?.slotOverrides?.['↳ Icon']).toEqual({
      type: 'instance-swap',
      figmaKey: HDS_ICON_LIBRARY.refresh,
    })
  })

  it('disabled overrides State after active (later mapping wins)', () => {
    const hint = findRegisteredMapping('HButton', {
      type: 'primary-highlight',
      label: 'X',
      active: true,
      disabled: true,
    })
    expect(hint?.variantOverrides?.State).toBe('Disabled')
  })

  it('unknown icon name silently no-ops the icon-swap', () => {
    const hint = findRegisteredMapping('HButton', {
      type: 'primary-highlight',
      label: 'Mystery',
      icon: 'definitely-not-a-real-icon-zzz',
    })
    // The BOOLEAN slot still flips True — the icon prop was present even
    // though it pointed to an unknown icon name.
    expect(hint?.slotOverrides?.['Icon Left']).toEqual({ type: 'boolean', value: true })
    expect(hint?.slotOverrides?.['↳ Icon']).toBeUndefined()
  })

  it('icon + no label forces Icon Only=True even without the unified prop', () => {
    const hint = findRegisteredMapping('HButton', {
      type: 'clear-default',
      size: 'md',
      icon: 'control',
    })
    expect(hint?.variantOverrides?.['Icon Only']).toBe('True')
  })

  it('iconRight + no label also forces Icon Only=True', () => {
    const hint = findRegisteredMapping('HButton', {
      type: 'clear-default',
      iconRight: 'chevron-down',
    })
    expect(hint?.variantOverrides?.['Icon Only']).toBe('True')
  })

  it('a real label keeps Icon Only=False even when an icon is present', () => {
    const hint = findRegisteredMapping('HButton', {
      type: 'primary-highlight',
      label: 'Refresh',
      icon: 'refresh',
    })
    expect(hint?.variantOverrides?.['Icon Only']).toBe('False')
  })

  it('label without an icon stays Icon Only=False', () => {
    const hint = findRegisteredMapping('HButton', { type: 'primary-highlight', label: 'Save' })
    expect(hint?.variantOverrides?.['Icon Only']).toBe('False')
  })

  it('explicit unified=true still drives Icon Only=True', () => {
    const hint = findRegisteredMapping('HButton', { type: 'clear-default', unified: true, icon: 'control' })
    expect(hint?.variantOverrides?.['Icon Only']).toBe('True')
  })
})

describe('findRegisteredMapping — HIcon (sentinel)', () => {
  it('resolves a known icon name to its library key with default md size', () => {
    const hint = findRegisteredMapping('HIcon', { name: 'cancel' })
    expect(hint).toEqual({
      figmaKey: HDS_ICON_LIBRARY.cancel,
      mode: 'full',
      coverage: 'full',
      instanceSize: { w: 16, h: 16 },
      stretchPolicy: 'never',
    })
  })

  it('maps explicit size prop to instanceSize px', () => {
    const lg = findRegisteredMapping('HIcon', { name: 'cancel', size: 'lg' })
    expect(lg?.instanceSize).toEqual({ w: 20, h: 20 })
    const two = findRegisteredMapping('HIcon', { name: 'cancel', size: '2x' })
    expect(two?.instanceSize).toEqual({ w: 32, h: 32 })
  })

  it('aliases bundled `Icon` Vue name to HIcon registry entry', () => {
    const hint = findRegisteredMapping('Icon', { name: 'cancel', size: 'md' })
    expect(hint?.figmaKey).toBe(HDS_ICON_LIBRARY.cancel)
  })

  it('returns null when the icon name is unknown', () => {
    const hint = findRegisteredMapping('HIcon', { name: 'totally-made-up-icon-name' })
    expect(hint).toBeNull()
  })

  it('returns null when name prop is missing', () => {
    const hint = findRegisteredMapping('HIcon', {})
    expect(hint).toBeNull()
  })

  it('resolves the slash-style chart icons', () => {
    const hint = findRegisteredMapping('HIcon', { name: 'chart/bar' })
    expect(hint?.figmaKey).toBe(HDS_ICON_LIBRARY['chart/bar'])
  })

  it('resolves catalog `ds/*` names to the `data-source / *` library keys', () => {
    const hint = findRegisteredMapping('HIcon', { name: 'ds/postgresql' })
    expect(hint?.figmaKey).toBe(HDS_ICON_LIBRARY['data-source / Postgre'])
  })

  it('resolves catalog `onboarding/*` names to the TitleCase library keys', () => {
    const hint = findRegisteredMapping('HIcon', { name: 'onboarding/chat' })
    expect(hint?.figmaKey).toBe(HDS_ICON_LIBRARY['onboarding / Chat'])
  })

  it('resolves the `ai/sparkle-solid` catalog shorthand', () => {
    const hint = findRegisteredMapping('HIcon', { name: 'ai/sparkle-solid' })
    expect(hint?.figmaKey).toBe(HDS_ICON_LIBRARY['ai / solid'])
  })

  it('resolves catalog `warning` shorthand to alert/warning/solid', () => {
    const hint = findRegisteredMapping('HIcon', { name: 'warning' })
    expect(hint?.figmaKey).toBe(HDS_ICON_LIBRARY['alert / warning / solid'])
  })

  it('resolves the `chart/heatmap` catalog drift to chart/heat-map', () => {
    const hint = findRegisteredMapping('HIcon', { name: 'chart/heatmap' })
    expect(hint?.figmaKey).toBe(HDS_ICON_LIBRARY['chart/heat-map'])
  })
})

describe('findRegisteredMapping — HBadge (Intent/Tier drift)', () => {
  it('reverses kebab order to Figma Intent/Tier', () => {
    const hint = findRegisteredMapping('HBadge', { type: 'info-primary', label: 'New' })
    expect(hint?.variantOverrides?.Type).toBe('Primary/Info')
  })

  it('preserves the Primar/Warning typo in the Figma source', () => {
    const hint = findRegisteredMapping('HBadge', { type: 'warning-primary', label: 'Hold' })
    expect(hint?.variantOverrides?.Type).toBe('Primar/Warning')
  })
})

describe('findRegisteredMapping — stretchPolicy (Phase 5 Task 5.6)', () => {
  it('threads stretchPolicy=never from HIcon registry entry', () => {
    const hint = findRegisteredMapping('HIcon', { name: 'cancel' })
    expect(hint?.stretchPolicy).toBe('never')
  })

  it('threads stretchPolicy=never from HBadge registry entry', () => {
    const hint = findRegisteredMapping('HBadge', { type: 'info-primary', label: 'New' })
    expect(hint?.stretchPolicy).toBe('never')
  })

  it('threads stretchPolicy=never from HTag registry entry', () => {
    const hint = findRegisteredMapping('HTag', { theme: 'gray', tag: 'beta' })
    expect(hint?.stretchPolicy).toBe('never')
  })

  it('omits stretchPolicy for entries that leave it default (HButton stays auto)', () => {
    const hint = findRegisteredMapping('HButton', { type: 'primary-highlight', label: 'Save' })
    expect(hint?.stretchPolicy).toBeUndefined()
  })
})

describe('findRegisteredMapping — HSegmentedControl per-segment threading', () => {
  // Walker-synthesized _segmentItems (one payload per visible segment).
  const segmentItems = [
    {
      variantOverrides: { State: 'Selected', Size: 'sm' },
      slotOverrides: {
        Label: { type: 'text', value: 'Recents' },
        'hasLeftIcon?': { type: 'boolean', value: true },
        '↳ Icon': { type: 'instance-swap', figmaKey: HDS_ICON_LIBRARY.clock },
      },
    },
    {
      variantOverrides: { State: 'Default', Size: 'sm' },
      slotOverrides: {
        Label: { type: 'text', value: 'Favorites' },
        'hasLeftIcon?': { type: 'boolean', value: true },
        '↳ Icon': { type: 'instance-swap', figmaKey: HDS_ICON_LIBRARY.favorite },
      },
    },
  ]

  it('threads each segment into the #N Item nested instances by position', () => {
    const hint = findRegisteredMapping('HSegmentedControl', {
      _segmentCount: '2',
      _segmentItems: segmentItems,
    })
    expect(hint?.variantOverrides?.['No. Segments']).toBe('2')
    // Array-of-names form: each position matched by its unique layer name
    // (`#N Item`), so `index` is intentionally omitted.
    const item1 = hint?.nestedOverrides?.find(n => n.layerName === '#1 Item')
    const item2 = hint?.nestedOverrides?.find(n => n.layerName === '#2 Item')
    expect(item1?.slotOverrides?.Label).toEqual({ type: 'text', value: 'Recents' })
    expect(item1?.variantOverrides?.State).toBe('Selected')
    expect(item1?.variantOverrides?.Size).toBe('sm')
    expect(item2?.slotOverrides?.Label).toEqual({ type: 'text', value: 'Favorites' })
    expect(item2?.variantOverrides?.State).toBe('Default')
  })
})

describe('findRegisteredMapping — HAccordion right-button threading', () => {
  it('threads a string button into the nested Button instance label', () => {
    const hint = findRegisteredMapping('HAccordion', {
      label: 'Settings',
      button: 'Manage',
      _buttonLabel: 'Manage', // walker-synthesized (string passthrough)
    })
    expect(hint?.variantOverrides?.['hasRightButton?']).toBe('True')
    const nested = hint?.nestedOverrides?.find(n => n.layerName === 'Button')
    expect(nested?.slotOverrides?.Label).toEqual({ type: 'text', value: 'Manage' })
  })

  it('threads object-form button label (walker unwraps button.label)', () => {
    const hint = findRegisteredMapping('HAccordion', {
      label: 'Settings',
      button: { label: 'Edit', icon: 'pencil', type: 'tertiary-default' },
      _buttonLabel: 'Edit', // walker-synthesized (object-unwrap)
    })
    const nested = hint?.nestedOverrides?.find(n => n.layerName === 'Button')
    expect(nested?.slotOverrides?.Label).toEqual({ type: 'text', value: 'Edit' })
  })
})

describe('findRegisteredMapping — bare boolean attribute coercion', () => {
  it('HAccordion hasSwitch passed bare ("") resolves to the True variant, not ""', () => {
    // <HAccordion hasSwitch> serializes the prop as '' in Vue; '' means present/true.
    const hint = findRegisteredMapping('HAccordion', {
      defaultExpanded: true,
      label: 'Notification preferences',
      hasSwitch: '',
      switchLabel: 'Enabled',
      switchChecked: false,
    })
    expect(hint?.variantOverrides?.['hasSwitch?']).toBe('True')
    // Regression guard: never emit an empty string (Figma setProperties rejects it).
    expect(hint?.variantOverrides?.['hasSwitch?']).not.toBe('')
  })

  it('explicit boolean values still map correctly', () => {
    const on = findRegisteredMapping('HAccordion', { hasSwitch: true })
    expect(on?.variantOverrides?.['hasSwitch?']).toBe('True')
    const off = findRegisteredMapping('HAccordion', { hasSwitch: false })
    expect(off?.variantOverrides?.['hasSwitch?']).toBe('False')
  })

  it('coercion also covers custom boolean maps (HCollapsibleSection bare defaultExpanded)', () => {
    // <HCollapsibleSection defaultExpanded> → '' → must resolve to 'Expanded',
    // never pass '' through to the State variant.
    const hint = findRegisteredMapping('HCollapsibleSection', { defaultExpanded: '' })
    expect(hint?.variantOverrides?.State).toBe('Expanded')
  })

  it('does not coerce non-boolean variants given an empty string', () => {
    // A non-boolean enum variant has no `true` key — '' passes through as-is
    // (still wrong input, but we must not invent 'true').
    const hint = findRegisteredMapping('HButton', { type: 'primary-highlight', size: '' })
    expect(hint?.variantOverrides?.Size).toBe('')
  })
})

describe('findRegisteredMapping — global silent props (dataTest* hooks)', () => {
  it('does not flag dataTestcase as an unmapped gap on a full-mode component', () => {
    const hint = findRegisteredMapping('HButton', {
      type: 'primary-highlight',
      label: 'Save',
      dataTestcase: 'save-btn',
    })
    expect(hint?.unmappedProps ?? []).not.toContain('dataTestcase')
    // type + label map; dataTestcase is globally silent → full coverage.
    expect(hint?.coverage).toBe('full')
  })

  it('suppresses any dataTest* casing variant by prefix', () => {
    const hint = findRegisteredMapping('HButton', {
      type: 'primary-highlight',
      label: 'Save',
      dataTestId: 'x',
      dataTestCase: 'y',
    })
    const unmapped = hint?.unmappedProps ?? []
    expect(unmapped).not.toContain('dataTestId')
    expect(unmapped).not.toContain('dataTestCase')
  })

  it('filters dataTest* from default-instance unmappedProps too', () => {
    const hint = findRegisteredMapping('HCopyButton', { content: 'copy me', dataTestcase: 'cb' })
    expect(hint?.mode).toBe('default-instance')
    expect(hint?.unmappedProps ?? []).not.toContain('dataTestcase')
    expect(hint?.unmappedProps ?? []).toContain('content')
  })
})

describe('findRegisteredMapping — HSwitch/HCheckbox (boolean → variant)', () => {
  it('HSwitch maps modelValue=true to isChecked? = True', () => {
    const hint = findRegisteredMapping('HSwitch', { modelValue: true, label: 'Dark mode' })
    expect(hint?.variantOverrides?.['isChecked?']).toBe('True')
    // hasLabel? is a BOOLEAN slot, emitted via slotOverrides for runtime suffix resolution.
    expect(hint?.slotOverrides?.['hasLabel?']).toEqual({ type: 'boolean', value: true })
    expect(hint?.slotOverrides?.Label).toEqual({ type: 'text', value: 'Dark mode' })
  })

  it('HSwitch maps modelValue=false to isChecked? = False (overriding defaultVariant)', () => {
    const hint = findRegisteredMapping('HSwitch', { modelValue: false })
    expect(hint?.variantOverrides?.['isChecked?']).toBe('False')
  })

  it('HCheckbox description triggers hasDescription? and writes text slot', () => {
    const hint = findRegisteredMapping('HCheckbox', {
      modelValue: true, label: 'Accept', description: 'You agree to the terms',
    })
    // hasDescription? is BOOLEAN per spike — emitted via slotOverrides.
    expect(hint?.slotOverrides?.['hasDescription?']).toEqual({ type: 'boolean', value: true })
    expect(hint?.slotOverrides?.Description).toEqual({ type: 'text', value: 'You agree to the terms' })
  })
})

describe('findRegisteredMapping — HAvatar (size token drift)', () => {
  it('translates Vue size to Figma pixel-suffixed variant', () => {
    const hint = findRegisteredMapping('HAvatar', { size: 'md', shape: 'square' })
    expect(hint?.variantOverrides?.Size).toBe('md - 32')
    expect(hint?.variantOverrides?.Shape).toBe('Square')
  })

  it('translates badge sm/lg to Small/Large', () => {
    const hint = findRegisteredMapping('HAvatar', { size: 'lg', badge: 'sm' })
    expect(hint?.variantOverrides?.Badge).toBe('Small')
  })

  it('surfaces _imageFill as mapping.imageFill for the applier hook (Task 5.2.G)', () => {
    const hint = findRegisteredMapping('HAvatar', {
      size: 'md',
      shape: 'round',
      _imageFill: 'https://example.com/avatars/huy.jpg',
    })
    expect(hint?.imageFill).toBe('https://example.com/avatars/huy.jpg')
  })

  it('omits mapping.imageFill when _imageFill is missing or empty', () => {
    expect(findRegisteredMapping('HAvatar', { size: 'md' })?.imageFill).toBeUndefined()
    expect(findRegisteredMapping('HAvatar', { size: 'md', _imageFill: '' })?.imageFill).toBeUndefined()
  })
})

describe('findRegisteredMapping — HModal/HDrawer (size pixel/rem suffix)', () => {
  it('HModal sm → sm - 300', () => {
    const hint = findRegisteredMapping('HModal', { size: 'sm', title: 'X' })
    expect(hint?.variantOverrides?.Size).toBe('sm - 300')
    // title is classified as deferred (Task 5.5.A — nested-text on Header
    // pending propMap row addition), so coverage is 'full' from the
    // classification filter's perspective.
    expect(hint?.coverage).toBe('full')
  })

  it('HDrawer md → md (28rem)', () => {
    const hint = findRegisteredMapping('HDrawer', { size: 'md', title: 'Settings', dismissible: true })
    expect(hint?.variantOverrides?.Size).toBe('md (28rem)')
    expect(hint?.slotOverrides?.Title).toEqual({ type: 'text', value: 'Settings' })
    expect(hint?.slotOverrides?.['showCloseButton?']).toEqual({ type: 'boolean', value: true })
  })

  it('HModal noFooter=true emits Footer BOOLEAN slot=false (cpd Footer#23449:23 verified 2026-05-26)', () => {
    const hint = findRegisteredMapping('HModal', { size: 'md', noFooter: true, _hasFooter: false })
    expect(hint?.slotOverrides?.Footer).toEqual({ type: 'boolean', value: false })
    // Outer Modal has only Size as a VARIANT — Footer is no longer a variant.
    expect(hint?.variantOverrides?.Footer).toBeUndefined()
  })

  it('HModal noFooter undefined emits Footer slot=true (matches Figma default)', () => {
    const hint = findRegisteredMapping('HModal', { size: 'md', _hasFooter: true })
    expect(hint?.slotOverrides?.Footer).toEqual({ type: 'boolean', value: true })
  })

  it('HModal threads _dismissLabel/_resolveLabel to footer button instances', () => {
    // The walker unwraps dismissButton/resolveButton (string | {label}) into
    // these synthetics; the registry threads them to the nested Secondary
    // Action / Primary Action HButton Label TEXT cpd.
    const hint = findRegisteredMapping('HModal', {
      size: 'md',
      title: 'Add AI block',
      _hasFooter: true,
      _dismissLabel: 'Cancel',
      _resolveLabel: 'Save',
    })
    const secondary = hint?.nestedOverrides?.find(n => n.layerName === 'Secondary Action')
    const primary = hint?.nestedOverrides?.find(n => n.layerName === 'Primary Action')
    expect(secondary?.slotOverrides?.Label).toEqual({ type: 'text', value: 'Cancel' })
    expect(primary?.slotOverrides?.Label).toEqual({ type: 'text', value: 'Save' })
  })

  it('HModal omits footer label overrides when labels are absent', () => {
    const hint = findRegisteredMapping('HModal', { size: 'md', title: 'X', _hasFooter: true })
    expect(hint?.nestedOverrides?.find(n => n.layerName === 'Secondary Action')).toBeUndefined()
    expect(hint?.nestedOverrides?.find(n => n.layerName === 'Primary Action')).toBeUndefined()
  })
})

describe('findRegisteredMapping — HTextInput (icon presence + state)', () => {
  it('isInvalid=true sets State to Error', () => {
    const hint = findRegisteredMapping('HTextInput', { isInvalid: true, modelValue: 'bad@' })
    expect(hint?.variantOverrides?.State).toBe('Error')
    expect(hint?.slotOverrides?.Value).toEqual({ type: 'text', value: 'bad@' })
  })

  it('iconLeft flips Icon Left? and swaps the slot', () => {
    const hint = findRegisteredMapping('HTextInput', { iconLeft: 'search', modelValue: '' })
    expect(hint?.slotOverrides?.['Icon Left?']).toEqual({ type: 'boolean', value: true })
    expect(hint?.slotOverrides?.['↳ Icon Left']).toEqual({
      type: 'instance-swap',
      figmaKey: HDS_ICON_LIBRARY.search,
    })
  })
})

describe('findRegisteredMapping — HProgressBar (number → text)', () => {
  it('converts number percentage to text slot', () => {
    const hint = findRegisteredMapping('HProgressBar', { percentage: 75, type: 'default' })
    expect(hint?.slotOverrides?.['Progress value']).toEqual({ type: 'text', value: '75' })
    expect(hint?.variantOverrides?.State).toBe('Default')
  })
})

describe('findRegisteredMapping — HTooltip (passthrough)', () => {
  // WYSIWYG: a tooltip only shows on hover, so it has no inline Figma
  // counterpart. The walker must recurse into the trigger child instead of
  // sealing the subtree on the wrapper.
  it('returns null so the walker recurses into the trigger child', () => {
    expect(findRegisteredMapping('HTooltip', { content: 'Hi', placement: 'top-start' })).toBeNull()
    expect(findRegisteredMapping('HTooltip', { content: 'Hi', shortcuts: ['⌘', 'S'] })).toBeNull()
  })
})

describe('findRegisteredMapping — HAccordion (multi-trigger hasBadge?)', () => {
  it('pillLabel fires hasBadge?', () => {
    const hint = findRegisteredMapping('HAccordion', { label: 'X', pillLabel: 'Beta' })
    expect(hint?.slotOverrides?.['hasBadge?']).toEqual({ type: 'boolean', value: true })
  })

  it('only pillIcon also fires hasBadge?', () => {
    const hint = findRegisteredMapping('HAccordion', { label: 'X', pillIcon: 'favorite' })
    expect(hint?.slotOverrides?.['hasBadge?']).toEqual({ type: 'boolean', value: true })
  })
})

describe('findRegisteredMapping — HSelect subcomponent (Trigger entry)', () => {
  it('HSelect resolves to the Trigger entry by default', () => {
    const hint = findRegisteredMapping('HSelect', { theme: 'underline', placeholder: 'Pick one' })
    expect(hint?.figmaKey).toBe('e57764dddfa68e13258ff1cd34d53bb8470c1fc4')
    expect(hint?.variantOverrides?.Theme).toBe('Underline')
    expect(hint?.slotOverrides?.Value).toEqual({ type: 'text', value: 'Pick one' })
  })

  it('HSelect refreshable passthrough attribute drives isRefreshable? slot', () => {
    // Prototypes write `<HSelect refreshable @refresh="fn" />`. The walker
    // captures `refreshable: ""` from vnode.props (Vue passthrough attr);
    // @refresh becomes `onRefresh` which the walker strips as an event key.
    // Empty-string `refreshable` is still "present" per isPresent().
    const hint = findRegisteredMapping('HSelect', { refreshable: '' })
    expect(hint?.slotOverrides?.['isRefreshable?']).toEqual({ type: 'boolean', value: true })
  })

  it('HSelect without refreshable leaves isRefreshable? unset', () => {
    const hint = findRegisteredMapping('HSelect', { placeholder: 'Pick one' })
    expect(hint?.slotOverrides?.['isRefreshable?']).toBeUndefined()
  })
})

describe('findRegisteredMapping — default-instance and fallback-only', () => {
  it('HTable returns null (fallback-only per Phase 0 audit)', () => {
    // HTable now falls back to clone — walker recurses into rows/cells and
    // each cell's HDS components map through their own registry entries.
    expect(findRegisteredMapping('HTable', { rowData: [], columnDefs: [] })).toBeNull()
  })

  it('HShortcut returns full after Tier 2 promotion (slot text via _shortcutText synthetic)', () => {
    const hint = findRegisteredMapping('HShortcut', {})
    expect(hint?.mode).toBe('full')
  })

  it('HForm (fallback-only) returns null', () => {
    expect(findRegisteredMapping('HForm', {})).toBeNull()
  })

  it('HField maps Direction variant + nested Form Label text/booleans', () => {
    const mapping = findRegisteredMapping('HField', {
      name: 'email',
      label: 'Email address',
      labelPosition: 'top',
      necessityIndicator: 'asterisk',
      _hasAsterisk: true,
      leftIcon: 'envelope',
      tooltip: 'Your work email',
      description: 'We never share this.',
    })
    expect(mapping).not.toBeNull()
    expect(mapping?.figmaKey).toBe('e8046dd36fd1644da161ae3bc8751403a8b9a9b5')
    expect(mapping?.variantOverrides?.Direction).toBe('Vertical')
    const formLabel = mapping?.nestedOverrides?.find(n => n.layerName === 'Form Label')
    expect(formLabel?.slotOverrides?.['Text Value#22531:31']).toEqual({ type: 'text', value: 'Email address' })
    expect(formLabel?.slotOverrides?.['Required?#1014:17']).toEqual({ type: 'boolean', value: true })
    expect(formLabel?.slotOverrides?.['hasIconLeft?#1014:4']).toEqual({ type: 'boolean', value: true })
    expect(formLabel?.slotOverrides?.['hasHelperIcon?#1014:6']).toEqual({ type: 'boolean', value: true })
    const textInput = mapping?.nestedOverrides?.find(n => n.layerName === 'Text Input')
    expect(textInput?.slotOverrides?.['Bottom Helper Text#24375:96']).toEqual({ type: 'boolean', value: true })
    expect(textInput?.slotOverrides?.['↳ Bottom Helper Text#24375:102']).toEqual({ type: 'text', value: 'We never share this.' })
  })

  it('HField omits asterisk when necessityIndicator is "never"', () => {
    const mapping = findRegisteredMapping('HField', {
      name: 'email',
      necessityIndicator: 'never',
      _hasAsterisk: false,
    })
    const formLabel = mapping?.nestedOverrides?.find(n => n.layerName === 'Form Label')
    expect(formLabel?.slotOverrides?.['Required?#1014:17']).toEqual({ type: 'boolean', value: false })
  })

  it('unregistered component returns null', () => {
    expect(findRegisteredMapping('NotARealComponent', { whatever: 1 })).toBeNull()
  })
})

describe('findRegisteredMapping — nested overrides', () => {
  it('HSplitButton size + type propagate to both nested Buttons', () => {
    const hint = findRegisteredMapping('HSplitButton', {
      type: 'primary-highlight', size: 'lg',
      leftButton: { label: 'Save' }, rightDropdown: [],
    })
    expect(hint?.variantOverrides?.Type).toBe('Primary/Highlight')
    expect(hint?.nestedOverrides).toBeDefined()
    expect(hint?.nestedOverrides?.length).toBe(2)
    const left = hint!.nestedOverrides!.find(n => n.layerName === 'Left Button')
    const arrow = hint!.nestedOverrides!.find(n => n.layerName === 'Arrow Button')
    expect(left?.variantOverrides).toEqual({ Type: 'Primary/Highlight', Size: 'lg' })
    expect(arrow?.variantOverrides).toEqual({ Type: 'Primary/Highlight', Size: 'lg' })
  })

  it('HAvatarGroup size propagates to the nested Avatar layer', () => {
    const hint = findRegisteredMapping('HAvatarGroup', { size: 'md' })
    expect(hint?.mode).toBe('full')
    expect(hint?.nestedOverrides).toEqual([
      { layerName: 'Avatar', variantOverrides: { Size: 'md - 32' }, slotOverrides: {} },
    ])
  })

  it('HAvatarGroup per-position threading emits one indexed entry per occupied avatar', () => {
    // _avatarSlots is the walker synthetic; this test exercises the registry
    // resolver in isolation. Walker compute is covered in walk-dom.spec.ts.
    const hint = findRegisteredMapping('HAvatarGroup', {
      size: 'lg',
      _avatarSlots: [
        { variantOverrides: { Type: 'Image' } },                  // [0] image
        { variantOverrides: { Type: 'Text', Badge: 'Large' } },   // [1] initials + lg badge
        { variantOverrides: {} },                                  // [2] empty — must NOT emit
        { variantOverrides: { Badge: 'Small' } },                  // [3] badge only — keeps default Type
      ],
    })
    expect(hint?.mode).toBe('full')
    // Legacy fan-out (size) + 3 indexed entries (positions 0, 1, 3 only).
    expect(hint?.nestedOverrides).toEqual([
      { layerName: 'Avatar', variantOverrides: { Size: 'lg - 40' }, slotOverrides: {} },
      { layerName: 'Avatar', index: 0, variantOverrides: { Type: 'Image' } },
      { layerName: 'Avatar', index: 1, variantOverrides: { Type: 'Text', Badge: 'Large' } },
      { layerName: 'Avatar', index: 3, variantOverrides: { Badge: 'Small' } },
    ])
  })

  it('HAvatarGroup clamps surplus _avatarSlots entries at maxIndex=5', () => {
    const slots = new Array(8).fill(0).map(() => ({ variantOverrides: { Type: 'Text' as const } }))
    const hint = findRegisteredMapping('HAvatarGroup', {
      size: 'sm',
      _avatarSlots: slots,
    })
    // 1 legacy fan-out (size) + 5 indexed entries (positions 6, 7 dropped).
    const indexed = hint!.nestedOverrides!.filter(n => typeof n.index === 'number')
    expect(indexed.length).toBe(5)
    expect(indexed.map(n => n.index)).toEqual([0, 1, 2, 3, 4])
  })

  it('HCollapsibleSection threads per-button payload into Button[i] + flips header gates', () => {
    const hint = findRegisteredMapping('HCollapsibleSection', {
      modelValue: true,
      label: 'Pinned',
      // Pretend the walker already ran:
      _hasLeftButton: true,
      _hasRightButton: true,
      _headerButtonSlots: [
        {
          variantOverrides: { Type: 'Primary/Highlight' },
          slotOverrides: {
            Label: { type: 'text', value: 'Save' },
          },
        },
        {
          variantOverrides: { Type: 'Tertiary/Default', 'Icon Only': 'True' },
          slotOverrides: {
            'Icon Left': { type: 'boolean', value: true },
          },
        },
      ],
    })
    expect(hint?.mode).toBe('full')
    const headerEntry = hint!.nestedOverrides!.find(
      n => n.layerName === '_Collapsible section: header',
    )
    expect(headerEntry?.slotOverrides?.['Left button?']).toEqual({ type: 'boolean', value: true })
    expect(headerEntry?.slotOverrides?.['Right button?']).toEqual({ type: 'boolean', value: true })

    const buttons = hint!.nestedOverrides!.filter(n => n.layerName === 'Button')
    expect(buttons.length).toBe(2)
    expect(buttons[0]).toEqual({
      layerName: 'Button',
      index: 0,
      variantOverrides: { Type: 'Primary/Highlight' },
      slotOverrides: { Label: { type: 'text', value: 'Save' } },
    })
    expect(buttons[1]).toEqual({
      layerName: 'Button',
      index: 1,
      variantOverrides: { Type: 'Tertiary/Default', 'Icon Only': 'True' },
      slotOverrides: { 'Icon Left': { type: 'boolean', value: true } },
    })
  })

  it('HFloatingToolbar threads per-action payload across Button 1..6 (array-of-names mode)', () => {
    const hint = findRegisteredMapping('HFloatingToolbar', {
      _hasText: true,
      _hasButton2: true,
      _hasButton3: true,
      _hasButton4: false,
      _hasButton5: false,
      _hasButton6: false,
      _toolbarActionSlots: [
        { variantOverrides: { Type: 'Primary/Highlight' }, slotOverrides: { Label: { type: 'text', value: 'Save' } } },
        { variantOverrides: { Type: 'Tertiary/Default' }, slotOverrides: { Label: { type: 'text', value: 'Edit' } } },
        { variantOverrides: { Type: 'Tertiary/Default', 'Icon Only': 'True' }, slotOverrides: { 'Icon Left': { type: 'boolean', value: true } } },
      ],
    })
    expect(hint?.mode).toBe('full')
    const buttonEntries = hint!.nestedOverrides!.filter(
      n => n.layerName.startsWith('Button '),
    )
    expect(buttonEntries.length).toBe(3)
    // Array-of-names mode → no index field on the emitted overrides.
    expect(buttonEntries[0]).toEqual({
      layerName: 'Button 1',
      variantOverrides: { Type: 'Primary/Highlight' },
      slotOverrides: { Label: { type: 'text', value: 'Save' } },
    })
    expect(buttonEntries[1].layerName).toBe('Button 2')
    expect(buttonEntries[2].layerName).toBe('Button 3')
    expect(buttonEntries[2].variantOverrides).toEqual({ Type: 'Tertiary/Default', 'Icon Only': 'True' })

    // Inner-group BOOLEAN gates wired into one merged override on the
    // `_Floating toolbar / Button group` layer.
    const groupGate = hint!.nestedOverrides!.find(
      n => n.layerName === '_Floating toolbar / Button group',
    )
    expect(groupGate?.slotOverrides).toEqual({
      'Button 2': { type: 'boolean', value: true },
      'Button 3': { type: 'boolean', value: true },
      'Button 4': { type: 'boolean', value: false },
      'Button 5': { type: 'boolean', value: false },
      'Button 6': { type: 'boolean', value: false },
    })
  })

  it('HFloatingToolbar clamps _toolbarActionSlots at 6 (overflow dropped)', () => {
    const slots = new Array(9).fill(0).map((_, i) => ({
      variantOverrides: { Type: 'Tertiary/Default' },
      slotOverrides: { Label: { type: 'text', value: `A${i}` } },
    }))
    const hint = findRegisteredMapping('HFloatingToolbar', {
      _toolbarActionSlots: slots,
    })
    const buttonEntries = hint!.nestedOverrides!.filter(
      n => n.layerName.startsWith('Button '),
    )
    expect(buttonEntries.length).toBe(6)
    expect(buttonEntries.map(n => n.layerName)).toEqual([
      'Button 1', 'Button 2', 'Button 3', 'Button 4', 'Button 5', 'Button 6',
    ])
  })

  it('HCollapsibleSection with no buttons leaves Button overrides empty', () => {
    const hint = findRegisteredMapping('HCollapsibleSection', {
      modelValue: true,
      label: 'Pinned',
    })
    const buttonEntries = hint?.nestedOverrides?.filter(n => n.layerName === 'Button') ?? []
    expect(buttonEntries.length).toBe(0)
  })

  it('omits nestedOverrides when no nested PropMapping fires', () => {
    // HButton has no nested mappings — nestedOverrides should be absent.
    const hint = findRegisteredMapping('HButton', { type: 'primary-highlight' })
    expect(hint?.nestedOverrides).toBeUndefined()
  })

  it('HTagList resolves to the Tag List componentKey with full mapping (5.8.G)', () => {
    const hint = findRegisteredMapping('HTagList', {})
    expect(hint?.figmaKey).toBe('0718b90cbb8f703b4813e2b177c284ebb3c7a5c8')
    expect(hint?.mode).toBe('full')
  })

  it('HTagList threads per-tag payload across #1 Tag..#5 Tag (array-of-names mode)', () => {
    const hint = findRegisteredMapping('HTagList', {
      _noTags: '3',
      _showRemainingCount: false,
      _tagSlots: [
        {
          variantOverrides: { Theme: 'Blue' },
          slotOverrides: {
            Text: { type: 'text', value: 'First' },
            'Closable?': { type: 'boolean', value: true },
          },
        },
        {
          variantOverrides: { Theme: 'Blue' },
          slotOverrides: {
            Text: { type: 'text', value: 'Second' },
            'Closable?': { type: 'boolean', value: true },
          },
        },
        {
          variantOverrides: { Theme: 'Blue' },
          slotOverrides: {
            Text: { type: 'text', value: 'Third' },
            'Closable?': { type: 'boolean', value: true },
          },
        },
      ],
    })
    expect(hint?.mode).toBe('full')
    expect(hint?.variantOverrides).toMatchObject({ 'No. Tags': '3' })
    expect(hint?.slotOverrides?.['showRemainingCount?']).toEqual({ type: 'boolean', value: false })
    const tagEntries = hint!.nestedOverrides!.filter(n => n.layerName.endsWith(' Tag'))
    expect(tagEntries.length).toBe(3)
    // Array-of-names mode → no index field on the emitted overrides.
    expect(tagEntries[0]).toEqual({
      layerName: '#1 Tag',
      variantOverrides: { Theme: 'Blue' },
      slotOverrides: {
        Text: { type: 'text', value: 'First' },
        'Closable?': { type: 'boolean', value: true },
      },
    })
    expect(tagEntries[1].layerName).toBe('#2 Tag')
    expect(tagEntries[2].layerName).toBe('#3 Tag')
  })

  it('HBreadcrumb threads per-crumb payload across Up 3/2/1 Level Item + Current Level Item (5.8.B)', () => {
    const hint = findRegisteredMapping('HBreadcrumb', {
      _itemCount: '3',
      _breadcrumbSlots: [
        {}, // left-pad: visibleCount=3 → offset=1 empty leading slot
        {
          variantOverrides: { State: 'Default' },
          slotOverrides: { Label: { type: 'text', value: 'Home' } },
        },
        {
          variantOverrides: { State: 'Default' },
          slotOverrides: { Label: { type: 'text', value: 'Reports' } },
        },
        {
          variantOverrides: { State: 'Selected' },
          slotOverrides: { Label: { type: 'text', value: 'Revenue' } },
        },
      ],
    })
    expect(hint?.mode).toBe('full')
    expect(hint?.variantOverrides).toMatchObject({ 'No. items': '3' })
    const itemEntries = hint!.nestedOverrides!.filter(
      n => n.layerName.endsWith(' Item') && !n.layerName.startsWith('Up 3'),
    )
    // Up 3 Level Item slot got empty payload → skipped by engine.
    // Remaining three layer names emit.
    expect(itemEntries.map(n => n.layerName)).toEqual([
      'Up 2 Level Item', 'Up 1 Level Item', 'Current Level Item',
    ])
    expect(itemEntries[0]).toEqual({
      layerName: 'Up 2 Level Item',
      variantOverrides: { State: 'Default' },
      slotOverrides: { Label: { type: 'text', value: 'Home' } },
    })
    expect(itemEntries[2].variantOverrides).toEqual({ State: 'Selected' })
  })

  it('HBreadcrumb full-4 variant fills every slot (no left-pad)', () => {
    const hint = findRegisteredMapping('HBreadcrumb', {
      _itemCount: '4',
      _breadcrumbSlots: [
        { variantOverrides: { State: 'Default' }, slotOverrides: { Label: { type: 'text', value: 'A' } } },
        { variantOverrides: { State: 'Default' }, slotOverrides: { Label: { type: 'text', value: 'B' } } },
        { variantOverrides: { State: 'Default' }, slotOverrides: { Label: { type: 'text', value: 'C' } } },
        { variantOverrides: { State: 'Selected' }, slotOverrides: { Label: { type: 'text', value: 'D' } } },
      ],
    })
    const itemEntries = hint!.nestedOverrides!.filter(n => n.layerName.endsWith(' Item'))
    expect(itemEntries.map(n => n.layerName)).toEqual([
      'Up 3 Level Item', 'Up 2 Level Item', 'Up 1 Level Item', 'Current Level Item',
    ])
  })

  it('HTagList clamps _tagSlots at 5 (overflow handled by counter chip)', () => {
    const slots = new Array(7).fill(0).map((_, i) => ({
      variantOverrides: { Theme: 'Red' },
      slotOverrides: { Text: { type: 'text', value: `tag-${i}` } },
    }))
    const hint = findRegisteredMapping('HTagList', {
      _noTags: '5',
      _showRemainingCount: true,
      _tagSlots: slots,
    })
    const tagEntries = hint!.nestedOverrides!.filter(n => n.layerName.endsWith(' Tag'))
    expect(tagEntries.length).toBe(5)
    expect(tagEntries.map(n => n.layerName)).toEqual([
      '#1 Tag', '#2 Tag', '#3 Tag', '#4 Tag', '#5 Tag',
    ])
    expect(hint?.slotOverrides?.['showRemainingCount?']).toEqual({ type: 'boolean', value: true })
  })
})

describe('findRegisteredMapping — slot-content (Phase 0 round-2 SLOT refactor)', () => {
  it('HModal _defaultSlot emits a slot-content entry with the original slotIdentifier', () => {
    const hint = findRegisteredMapping('HModal', { _defaultSlot: 'placeholder', size: 'md' })
    expect(hint?.slotOverrides?.['Slot#33638:5']).toEqual({
      type: 'slot-content', slotIdentifier: 'Slot#33638:5', nodes: [],
    })
  })

  it('HDrawer maps _defaultSlot to the new Content Slot#34529:7 (post-refactor)', () => {
    const hint = findRegisteredMapping('HDrawer', { _defaultSlot: 'placeholder', size: 'md', title: 'T' })
    expect(hint?.slotOverrides?.['Content Slot#34529:7']).toMatchObject({
      type: 'slot-content', slotIdentifier: 'Content Slot#34529:7',
    })
  })

  it('HPopover uses _contentSlot (Vue content slot, not default which is the trigger)', () => {
    const hint = findRegisteredMapping('HPopover', { _contentSlot: 'placeholder' })
    expect(hint?.slotOverrides?.['Popover Slot#34529:21']).toMatchObject({
      type: 'slot-content', slotIdentifier: 'Popover Slot#34529:21',
    })
  })

  it('HPopoverOnboarding uses _contentSlot for the popover body override', () => {
    const hint = findRegisteredMapping('HPopoverOnboarding', { _contentSlot: 'placeholder' })
    expect(hint?.slotOverrides?.['Popover Slot#34529:20']).toMatchObject({
      type: 'slot-content', slotIdentifier: 'Popover Slot#34529:20',
    })
  })

  it('HHeroBanner uses _imageSlot (named Vue slot, not default)', () => {
    const hint = findRegisteredMapping('HHeroBanner', { _imageSlot: 'placeholder', title: 'T' })
    expect(hint?.slotOverrides?.['Image Slot#34529:53']).toMatchObject({
      type: 'slot-content', slotIdentifier: 'Image Slot#34529:53',
    })
  })

  it('HAccordion and HCollapsibleSection both map _defaultSlot to their Content Slot', () => {
    const accordion = findRegisteredMapping('HAccordion', { _defaultSlot: 'placeholder' })
    expect(accordion?.slotOverrides?.['Content Slot#34529:60']).toMatchObject({
      type: 'slot-content', slotIdentifier: 'Content Slot#34529:60',
    })
    const collapsible = findRegisteredMapping('HCollapsibleSection', { _defaultSlot: 'placeholder' })
    expect(collapsible?.slotOverrides?.['Content Slot#34529:44']).toMatchObject({
      type: 'slot-content', slotIdentifier: 'Content Slot#34529:44',
    })
  })

  it('HSelectOptions / HDropdownOptions map to the SAME Menu Container key', () => {
    const menuKey = '4afd955772a2b5c5bdc01026d3fa8dc61b8f92ce'
    const selectOptions = findRegisteredMapping('HSelectOptions', { _defaultSlot: 'placeholder' })
    const dropdownOptions = findRegisteredMapping('HDropdownOptions', { _defaultSlot: 'placeholder' })
    expect(selectOptions?.figmaKey).toBe(menuKey)
    expect(dropdownOptions?.figmaKey).toBe(menuKey)
    for (const hint of [selectOptions, dropdownOptions]) {
      expect(hint?.slotOverrides?.['Content Slot#34529:73']).toMatchObject({
        type: 'slot-content', slotIdentifier: 'Content Slot#34529:73',
      })
    }
  })

  it('HDropdown is passthrough — no mapping emitted (trigger child renders instead)', () => {
    const hint = findRegisteredMapping('HDropdown', { options: [] })
    expect(hint).toBeNull()
  })

  it('Menu Container figmaKey is reachable via TWO Vue names (HSelectOptions, HDropdownOptions)', () => {
    const menuKey = '4afd955772a2b5c5bdc01026d3fa8dc61b8f92ce'
    const entries = HDS_COMPONENT_MAP.filter(e => e.figmaKey === menuKey && e.mappingMode === 'full')
    const vueNames = entries.map(e => e.vueName).sort()
    expect(vueNames).toEqual(['HDropdownOptions', 'HSelectOptions'])
  })
})

describe('findRegisteredMapping — outer TEXT additions (Phase 0 round-2)', () => {
  it('HAlert title writes to the new Title TEXT slot', () => {
    const hint = findRegisteredMapping('HAlert', { type: 'info', title: 'Heads up' })
    expect(hint?.slotOverrides?.Title).toEqual({ type: 'text', value: 'Heads up' })
  })

  it('HBanner title writes to its new Title TEXT slot', () => {
    const hint = findRegisteredMapping('HBanner', { type: 'success', title: 'Saved' })
    expect(hint?.slotOverrides?.Title).toEqual({ type: 'text', value: 'Saved' })
  })

  it('HAccordion label writes to the new outer Label TEXT slot', () => {
    const hint = findRegisteredMapping('HAccordion', { label: 'Advanced options' })
    expect(hint?.slotOverrides?.Label).toEqual({ type: 'text', value: 'Advanced options' })
  })

  it('HPopoverOnboarding stepText sets both hasSteps? presence AND ↳ Step text', () => {
    const hint = findRegisteredMapping('HPopoverOnboarding', { stepText: 'Step 1 of 3' })
    expect(hint?.slotOverrides?.['hasSteps?']).toEqual({ type: 'boolean', value: true })
    expect(hint?.slotOverrides?.['↳ Step']).toEqual({ type: 'text', value: 'Step 1 of 3' })
  })

  it('HHeroBanner _descriptionText (default-slot capture) fires hasDescription? AND writes ↳ Description text', () => {
    // HHeroBanner has NO `description` Vue prop — description content is the
    // default slot children, captured by walker as `_descriptionText` synthetic.
    const hint = findRegisteredMapping('HHeroBanner', { title: 'Welcome', _descriptionText: 'Build dashboards' })
    expect(hint?.slotOverrides?.['hasDescription?']).toEqual({ type: 'boolean', value: true })
    expect(hint?.slotOverrides?.['↳ Description']).toEqual({ type: 'text', value: 'Build dashboards' })
  })

  it('HHeroBanner dismissible=false writes the boolean to isDismissible? (Round-2 new prop)', () => {
    const hint = findRegisteredMapping('HHeroBanner', { title: 'X', dismissible: false })
    expect(hint?.slotOverrides?.['isDismissible?']).toEqual({ type: 'boolean', value: false })
  })
})

describe('findRegisteredMapping — nested-boolean-presence kind (Phase 0 round-2)', () => {
  it('HCollapsibleSection icon presence flips nested data-model hasIconLeft? AND swaps the icon', () => {
    const hint = findRegisteredMapping('HCollapsibleSection', {
      label: 'Settings', icon: 'configuration', size: 'md',
    })
    const dataModel = hint!.nestedOverrides!.find(n => n.layerName === 'data-model')
    expect(dataModel?.slotOverrides?.['hasIconLeft?']).toEqual({ type: 'boolean', value: true })
    expect(dataModel?.slotOverrides?.['↳ Icon Left']).toMatchObject({
      type: 'instance-swap', figmaKey: HDS_ICON_LIBRARY.configuration,
    })
  })

  it('HAccordion pillIcon flips nested Badge Icon Left? boolean AND swaps the badge icon', () => {
    const hint = findRegisteredMapping('HAccordion', { pillIcon: 'add', pillLabel: 'New' })
    const badge = hint!.nestedOverrides!.find(n => n.layerName === 'Badge')
    expect(badge?.slotOverrides?.['Icon Left']).toEqual({ type: 'boolean', value: true })
    expect(badge?.slotOverrides?.['↳ Badge Icon']).toMatchObject({
      type: 'instance-swap', figmaKey: HDS_ICON_LIBRARY.add,
    })
    expect(badge?.slotOverrides?.['Badge Value']).toEqual({ type: 'text', value: 'New' })
  })
})

describe('findRegisteredMapping — nested-presence kind (Phase 0 round-2)', () => {
  it('HModal leftText fires nested Footer Left text? VARIANT AND writes ↳ Left text', () => {
    const hint = findRegisteredMapping('HModal', { size: 'md', leftText: 'Powered by AI' })
    const footer = hint!.nestedOverrides!.find(n => n.layerName === 'Footer')
    expect(footer).toBeDefined()
    expect(footer?.variantOverrides?.['Left text?']).toBe('True')
    expect(footer?.slotOverrides?.['↳ Left text']).toEqual({ type: 'text', value: 'Powered by AI' })
  })

  it('HModal without leftText leaves Left text? at its default (no nested-presence fires)', () => {
    const hint = findRegisteredMapping('HModal', { size: 'md' })
    const footer = hint?.nestedOverrides?.find(n => n.layerName === 'Footer')
    // Footer override only emitted when at least one nested mapping fires.
    expect(footer).toBeUndefined()
  })
})

describe('findRegisteredMapping — HModal Header nested threading (Task 5.5.A)', () => {
  it('title writes ↳ Label TEXT on nested Header', () => {
    const hint = findRegisteredMapping('HModal', { size: 'md', title: 'Modal Title' })
    const header = hint!.nestedOverrides!.find(n => n.layerName === 'Header')
    expect(header).toBeDefined()
    expect(header?.slotOverrides?.['↳ Label']).toEqual({ type: 'text', value: 'Modal Title' })
  })

  it('description writes ↳ Description TEXT AND flips Description BOOLEAN on nested Header', () => {
    const hint = findRegisteredMapping('HModal', { size: 'md', description: 'Confirm to continue.', _hasDescription: true })
    const header = hint!.nestedOverrides!.find(n => n.layerName === 'Header')
    expect(header).toBeDefined()
    expect(header?.slotOverrides?.['↳ Description']).toEqual({ type: 'text', value: 'Confirm to continue.' })
    expect(header?.slotOverrides?.['Description']).toEqual({ type: 'boolean', value: true })
  })

  it('absent description hides Description BOOLEAN on nested Header (avoids Figma default leak)', () => {
    // When Vue HModal is used without a `description` prop, the walker emits
    // _hasDescription=false. Without an explicit override the Figma default
    // (true) would leak placeholder text through.
    const hint = findRegisteredMapping('HModal', { size: 'md', title: 'Confirm', _hasDescription: false })
    const header = hint!.nestedOverrides!.find(n => n.layerName === 'Header')
    expect(header?.slotOverrides?.['Description']).toEqual({ type: 'boolean', value: false })
  })

  it('hasCheckbox=true flips nested Footer Checkbox? variant to True', () => {
    const hint = findRegisteredMapping('HModal', { size: 'md', hasCheckbox: true })
    const footer = hint!.nestedOverrides!.find(n => n.layerName === 'Footer')
    expect(footer?.variantOverrides?.['Checkbox?']).toBe('True')
  })

  it('hasCheckbox=false flips nested Footer Checkbox? variant to False', () => {
    const hint = findRegisteredMapping('HModal', { size: 'md', hasCheckbox: false })
    const footer = hint!.nestedOverrides!.find(n => n.layerName === 'Footer')
    expect(footer?.variantOverrides?.['Checkbox?']).toBe('False')
  })

  it('title and description coexist on the same Header nested override', () => {
    const hint = findRegisteredMapping('HModal', { size: 'md', title: 'T', description: 'D', _hasDescription: true })
    const headers = hint!.nestedOverrides!.filter(n => n.layerName === 'Header')
    expect(headers).toHaveLength(1)
    expect(headers[0]!.slotOverrides?.['↳ Label']).toEqual({ type: 'text', value: 'T' })
    expect(headers[0]!.slotOverrides?.['↳ Description']).toEqual({ type: 'text', value: 'D' })
    expect(headers[0]!.slotOverrides?.['Description']).toEqual({ type: 'boolean', value: true })
  })
})

describe('findRegisteredMapping — HAccordion Switch nested instance (Phase 0 round-2)', () => {
  it('switchLabel writes to nested Switch Label + hasLabel? boolean', () => {
    const hint = findRegisteredMapping('HAccordion', { hasSwitch: true, switchLabel: 'Enabled' })
    const switchLayer = hint!.nestedOverrides!.find(n => n.layerName === 'Switch')
    expect(switchLayer).toBeDefined()
    expect(switchLayer?.slotOverrides?.Label).toEqual({ type: 'text', value: 'Enabled' })
    expect(switchLayer?.slotOverrides?.['hasLabel?']).toEqual({ type: 'boolean', value: true })
  })

  it('switchChecked=true flips nested Switch isChecked? variant', () => {
    const hint = findRegisteredMapping('HAccordion', { hasSwitch: true, switchChecked: true })
    const switchLayer = hint!.nestedOverrides!.find(n => n.layerName === 'Switch')
    expect(switchLayer?.variantOverrides?.['isChecked?']).toBe('True')
  })

  it('switchDisabled=true flips nested Switch isDisabled? variant', () => {
    const hint = findRegisteredMapping('HAccordion', { hasSwitch: true, switchDisabled: true })
    const switchLayer = hint!.nestedOverrides!.find(n => n.layerName === 'Switch')
    expect(switchLayer?.variantOverrides?.['isDisabled?']).toBe('True')
  })
})

describe('findRegisteredMapping — HCollapsibleSection labelHelper (Phase 0 round-2)', () => {
  it('labelHelper writes nested header ↳ Helper text + Title helper text? boolean', () => {
    const hint = findRegisteredMapping('HCollapsibleSection', {
      label: 'Section', labelHelper: '(optional)',
    })
    const header = hint!.nestedOverrides!.find(n => n.layerName === '_Collapsible section: header')
    expect(header).toBeDefined()
    expect(header?.slotOverrides?.['↳ Helper text']).toEqual({ type: 'text', value: '(optional)' })
    expect(header?.slotOverrides?.['Title helper text?']).toEqual({ type: 'boolean', value: true })
  })
})

describe('findRegisteredMapping — HHeroBanner button labels (walker-synthetic)', () => {
  it('_buttonLabel and _secondaryButtonLabel target nested Primary/Secondary Button layers', () => {
    const hint = findRegisteredMapping('HHeroBanner', {
      title: 'Hi', button: true, secondaryButton: true,
      _buttonLabel: 'Get started', _secondaryButtonLabel: 'Learn more',
    })
    const primary = hint!.nestedOverrides!.find(n => n.layerName === 'Primary Button')
    const secondary = hint!.nestedOverrides!.find(n => n.layerName === 'Secondary Button')
    expect(primary?.slotOverrides?.Label).toEqual({ type: 'text', value: 'Get started' })
    expect(secondary?.slotOverrides?.Label).toEqual({ type: 'text', value: 'Learn more' })
  })
})

describe('findRegisteredMapping — HSelectOption (per-option full mapping)', () => {
  it('static option props map directly: label, description, icon', () => {
    const hint = findRegisteredMapping('HSelectOption', {
      label: 'Apple', description: 'A fruit', icon: 'favorite',
    })
    expect(hint?.figmaKey).toBe('39049b41c0aa20dc7491dbbf103df2e4503b9e90')
    expect(hint?.mode).toBe('full')
    expect(hint?.slotOverrides?.['Option Value']).toEqual({ type: 'text', value: 'Apple' })
    expect(hint?.slotOverrides?.['↳ Description']).toEqual({ type: 'text', value: 'A fruit' })
    expect(hint?.variantOverrides?.['hasDescription?']).toBe('True')
    expect(hint?.slotOverrides?.['Icon Left?']).toEqual({ type: 'boolean', value: true })
    expect(hint?.slotOverrides?.['↳ Icon Left']).toMatchObject({
      type: 'instance-swap', figmaKey: HDS_ICON_LIBRARY.favorite,
    })
  })

  it('shortcut flips hasRightSlot? AND writes the nested HShortcut Shortcut text', () => {
    const hint = findRegisteredMapping('HSelectOption', { label: 'Save', shortcut: '⌘S' })
    expect(hint?.slotOverrides?.['hasRightSlot?']).toEqual({ type: 'boolean', value: true })
    const shortcut = hint!.nestedOverrides!.find(n => n.layerName === 'Shortcut')
    expect(shortcut?.slotOverrides?.Shortcut).toEqual({ type: 'text', value: '⌘S' })
  })

  it('disabled flips State to Disabled', () => {
    const hint = findRegisteredMapping('HSelectOption', { label: 'X', disabled: true })
    expect(hint?.variantOverrides?.State).toBe('Disabled')
  })

  it('walker-synthetic _state overrides the State variant', () => {
    const hint = findRegisteredMapping('HSelectOption', { label: 'X', _state: 'hovered' })
    expect(hint?.variantOverrides?.State).toBe('Hovered')
  })

  it('walker-synthetic _checkable flips hasCheckbox? variant; _isChecked sets hasCheck? boolean', () => {
    const checkable = findRegisteredMapping('HSelectOption', { label: 'X', _checkable: true })
    expect(checkable?.variantOverrides?.['hasCheckbox?']).toBe('True')
    const checked = findRegisteredMapping('HSelectOption', { label: 'X', _isChecked: true })
    expect(checked?.slotOverrides?.['hasCheck?']).toEqual({ type: 'boolean', value: true })
  })

  it('walker-synthetic _isAccordionParent and _hasSubmenu target the right cpd booleans', () => {
    const parent = findRegisteredMapping('HSelectOption', { label: 'X', _isAccordionParent: true })
    expect(parent?.slotOverrides?.['isParent?']).toEqual({ type: 'boolean', value: true })
    const submenu = findRegisteredMapping('HSelectOption', { label: 'X', _hasSubmenu: true })
    expect(submenu?.slotOverrides?.['hasSubmenu?']).toEqual({ type: 'boolean', value: true })
  })
})

describe('findRegisteredMapping — HDropdownOptionDefault (per-option full mapping)', () => {
  it('static props (label, description, icons) and disabled map correctly', () => {
    const hint = findRegisteredMapping('HDropdownOptionDefault', {
      label: 'Edit', description: 'Modify item', icons: 'pencil',
    })
    expect(hint?.figmaKey).toBe('c932e01d9b3ed4a7d44145c975aa79dab9a3560c')
    expect(hint?.slotOverrides?.Label).toEqual({ type: 'text', value: 'Edit' })
    expect(hint?.slotOverrides?.['↳ Description']).toEqual({ type: 'text', value: 'Modify item' })
    expect(hint?.variantOverrides?.['Description?']).toBe('True')
    expect(hint?.slotOverrides?.['Icon Left?']).toEqual({ type: 'boolean', value: true })
    expect(hint?.slotOverrides?.['↳ Icon Left']).toMatchObject({
      type: 'instance-swap', figmaKey: HDS_ICON_LIBRARY.pencil,
    })
  })

  it('walker-synthetic _hasChildren flips isNested? boolean', () => {
    const hint = findRegisteredMapping('HDropdownOptionDefault', { label: 'More', _hasChildren: true })
    expect(hint?.slotOverrides?.['isNested?']).toEqual({ type: 'boolean', value: true })
  })

  it('shortcut presence flips hasShortcut? boolean', () => {
    const hint = findRegisteredMapping('HDropdownOptionDefault', { label: 'Cut', shortcut: '⌘X' })
    expect(hint?.slotOverrides?.['hasShortcut?']).toEqual({ type: 'boolean', value: true })
  })

  it('shortcut also writes Shortcut TEXT on the nested HShortcut instance', () => {
    const hint = findRegisteredMapping('HDropdownOptionDefault', { label: 'Cut', shortcut: '⌘X' })
    const shortcut = hint?.nestedOverrides?.find(n => n.layerName === 'Shortcut')
    expect(shortcut?.slotOverrides?.Shortcut).toEqual({ type: 'text', value: '⌘X' })
  })

  it('walker-synthetic _icon2/_icon3 flip the 2nd/3rd Icon Left positions', () => {
    const hint = findRegisteredMapping('HDropdownOptionDefault', {
      label: 'Settings', _icon2: 'add', _icon3: 'trash-alt',
    })
    expect(hint?.slotOverrides?.['Icon Left 2?']).toEqual({ type: 'boolean', value: true })
    expect(hint?.slotOverrides?.['↳ Icon Left 2']).toMatchObject({
      type: 'instance-swap', figmaKey: HDS_ICON_LIBRARY.add,
    })
    expect(hint?.slotOverrides?.['Icon Left 3?']).toEqual({ type: 'boolean', value: true })
    expect(hint?.slotOverrides?.['↳ Icon Left 3']).toMatchObject({
      type: 'instance-swap', figmaKey: HDS_ICON_LIBRARY['trash-alt'],
    })
  })
})

describe('findRegisteredMapping — TreeNode (Task 5.5.B synthetics)', () => {
  it('_isExpanded synthetic drives the is Expanded VARIANT', () => {
    const hint = findRegisteredMapping('TreeNode', { _isExpanded: true })
    expect(hint?.variantOverrides?.['is Expanded']).toBe('True')
  })

  it('_showCheckbox synthetic flips show Checkbox BOOLEAN', () => {
    const hint = findRegisteredMapping('TreeNode', { _showCheckbox: true })
    expect(hint?.slotOverrides?.['show Checkbox']).toEqual({ type: 'boolean', value: true })
  })

  it('_showVerticalLine synthetic flips show Vertical line BOOLEAN', () => {
    const hint = findRegisteredMapping('TreeNode', { _showVerticalLine: true })
    expect(hint?.slotOverrides?.['show Vertical line']).toEqual({ type: 'boolean', value: true })
  })

  it('_icon writes both ↳ Icon (Collapsed cpd) and ↳ Icon Expanded (Expanded cpd) for variant-aware swap', () => {
    const hint = findRegisteredMapping('TreeNode', { _icon: 'add' })
    // HDS_ICON_LIBRARY['add'] = '49e94b9c3387c7e393d2ca37062b36fb59127b7e'
    expect(hint?.slotOverrides?.['↳ Icon']).toEqual({
      type: 'instance-swap',
      figmaKey: '49e94b9c3387c7e393d2ca37062b36fb59127b7e',
    })
    expect(hint?.slotOverrides?.['↳ Icon Expanded']).toEqual({
      type: 'instance-swap',
      figmaKey: '49e94b9c3387c7e393d2ca37062b36fb59127b7e',
    })
  })
})

describe('Registry shape', () => {
  it('icon library has the expected size (3 dups deduped from 444)', () => {
    expect(Object.keys(HDS_ICON_LIBRARY).length).toBe(441)
  })

  it('every registry entry has a valid mappingMode', () => {
    for (const e of HDS_COMPONENT_MAP) {
      expect(['full', 'default-instance', 'fallback-only']).toContain(e.mappingMode)
    }
  })

  it('full-mode count is at least the priority set', () => {
    const fullCount = HDS_COMPONENT_MAP.filter(e => e.mappingMode === 'full').length
    expect(fullCount).toBeGreaterThanOrEqual(25)
  })

  it('Phase 0 round-2 round-trip: every new full entry resolves via findRegisteredMapping', () => {
    // HDropdown intentionally omitted — it's `fallback-only` so the trigger
    // child (default-slot element) renders instead of an empty Menu Container.
    const newFullEntries = [
      'HSelectOptions', 'HDropdownOptions', 'HSelectOption',
      'HDropdownOptionDefault',
    ]
    for (const name of newFullEntries) {
      const hint = findRegisteredMapping(name, {})
      expect(hint, `${name} must resolve to a non-null MappingHint`).not.toBeNull()
      expect(hint?.mode).toBe('full')
    }
  })
})

describe('findRegisteredMapping — Task 5.1 coverage classification', () => {
  // HBreadcrumb landed silentProps + syntheticProps with the foundation
  // commit as the test fixture (Tier 5 sneak-peek of the audit doc).

  it('silentProps suppresses showRoot from unmappedProps', () => {
    const hint = findRegisteredMapping('HBreadcrumb', { showRoot: false })
    expect(hint).not.toBeNull()
    expect(hint?.unmappedProps).toEqual([])
    expect(hint?.coverage).toBe('full')
  })

  it('syntheticProps.sourceProps suppresses items from unmappedProps', () => {
    const hint = findRegisteredMapping('HBreadcrumb', { items: [{ label: 'Home' }, { label: 'Reports' }] })
    expect(hint).not.toBeNull()
    expect(hint?.unmappedProps).toEqual([])
    expect(hint?.coverage).toBe('full')
  })

  it('classified + unclassified props together: only the unclassified prop surfaces', () => {
    const hint = findRegisteredMapping('HBreadcrumb', {
      showRoot: false,                          // silent
      items: [{ label: 'Home' }],               // synthetic source
      somethingUnknown: 'foo',                  // genuine gap
    })
    expect(hint?.unmappedProps).toEqual(['somethingUnknown'])
    expect(hint?.coverage).toBe('partial')
  })

  it('existing HButton "loading" still surfaces (gap-still-warns regression)', () => {
    // Cross-check: the foundation commit must NOT silently widen suppression
    // for entries without explicit silentProps/syntheticProps/deferredProps.
    // HButton's audit does not silent-classify `loading` — it stays a gap.
    const hint = findRegisteredMapping('HButton', {
      type: 'primary-highlight',
      label: 'Save',
      loading: true,
    })
    expect(hint?.unmappedProps).toEqual(['loading'])
    expect(hint?.coverage).toBe('partial')
  })
})
