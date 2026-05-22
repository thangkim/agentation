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
})

describe('findRegisteredMapping — HIcon (sentinel)', () => {
  it('resolves a known icon name to its library key with default md size', () => {
    const hint = findRegisteredMapping('HIcon', { name: 'cancel' })
    expect(hint).toEqual({
      figmaKey: HDS_ICON_LIBRARY.cancel,
      mode: 'full',
      coverage: 'full',
      instanceSize: { w: 16, h: 16 },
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
})

describe('findRegisteredMapping — HModal/HDrawer (size pixel/rem suffix)', () => {
  it('HModal sm → sm - 300', () => {
    const hint = findRegisteredMapping('HModal', { size: 'sm', title: 'X' })
    expect(hint?.variantOverrides?.Size).toBe('sm - 300')
    expect(hint?.coverage).toBe('partial') // title not mapped
  })

  it('HDrawer md → md (28rem)', () => {
    const hint = findRegisteredMapping('HDrawer', { size: 'md', title: 'Settings', dismissible: true })
    expect(hint?.variantOverrides?.Size).toBe('md (28rem)')
    expect(hint?.slotOverrides?.Title).toEqual({ type: 'text', value: 'Settings' })
    expect(hint?.slotOverrides?.['showCloseButton?']).toEqual({ type: 'boolean', value: true })
  })

  it('HModal noFooter=true flips Footer to False', () => {
    const hint = findRegisteredMapping('HModal', { size: 'md', noFooter: true })
    expect(hint?.variantOverrides?.Footer).toBe('False')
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
})

describe('findRegisteredMapping — default-instance and fallback-only', () => {
  it('HTable returns default-instance with all props unmapped', () => {
    const hint = findRegisteredMapping('HTable', { rowData: [], columnDefs: [] })
    expect(hint).toEqual({
      figmaKey: '6c783ad321edf8ed7f749757f728abfa2e8b6337',
      mode: 'default-instance',
      coverage: 'partial',
      unmappedProps: ['rowData', 'columnDefs'],
    })
  })

  it('HShortcut returns default-instance (slot content not capturable)', () => {
    const hint = findRegisteredMapping('HShortcut', {})
    expect(hint?.mode).toBe('default-instance')
  })

  it('HForm (fallback-only) returns null', () => {
    expect(findRegisteredMapping('HForm', {})).toBeNull()
  })

  it('HField (fallback-only) returns null', () => {
    expect(findRegisteredMapping('HField', { name: 'email' })).toBeNull()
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

  it('omits nestedOverrides when no nested PropMapping fires', () => {
    // HButton has no nested mappings — nestedOverrides should be absent.
    const hint = findRegisteredMapping('HButton', { type: 'primary-highlight' })
    expect(hint?.nestedOverrides).toBeUndefined()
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
})
