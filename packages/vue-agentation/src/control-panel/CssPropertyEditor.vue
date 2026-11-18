<script setup lang="ts">
// =============================================================================
// CssPropertyEditor — the inspect panel body. Every section is on one scrolling
// page; fields write inline styles (or swap HDS token classes) on the element.
// =============================================================================

import { ref, reactive, computed, watch, provide, onMounted, onUnmounted } from 'vue'
import SliderControl from './controls/SliderControl.vue'
import ColorControl from './controls/ColorControl.vue'
import SelectControl from './controls/SelectControl.vue'
import TextControl from './controls/TextControl.vue'
import EditSection from './controls/EditSection.vue'
import PillToggle from './controls/PillToggle.vue'
import IconOptions from './controls/IconOptions.vue'
import SizeField, { type SizeMode } from './controls/SizeField.vue'
import AddRow from './controls/AddRow.vue'
import PropertyField from './controls/PropertyField.vue'
import ExportSelection from './controls/ExportSelection.vue'
import { useCssInspection } from './composables/use-css-inspection'
import { useCssManipulation } from './composables/use-css-manipulation'
import { useChangeTracker } from './composables/use-change-tracker'
import { getControlPanelStore } from './composables/use-control-panel-store'
import { useInspectPanel } from '../composables/use-inspect-panel'
import { ensureStylesLoaded, getStyleOf, isRemoteElement } from '../utils/frame-pierce'
import { classifyElement } from './inspectors/element-classifier'
import { findEditableTextNode } from './inspectors/find-editable-text-node'
import { getTokenField, TOKEN_FIELDS, findMatchingToken, describeToken, type TokenSpec } from './inspectors/design-tokens'
import { onDesignSystemChange } from './inspectors/design-system'
import { EDITOR_CONTEXT, type EditorContext, type FieldSpec, type TokenInfo } from './editor-context'
import type { CssProperty, ElementCategory } from './types'

const props = defineProps<{
  element: HTMLElement
}>()

const emit = defineEmits<{
  'change': [property: string, value: string]
}>()

const manipulation = useCssManipulation()
const tracker = useChangeTracker()
const store = getControlPanelStore()
const inspectPanel = useInspectPanel()
const { SELECT_OPTIONS } = useCssInspection()

// Values typed into registered custom controls (see useInspectPanel)
const valueOverrides = ref<Map<string, string>>(new Map())

// Bumped after every edit so fields re-read the element's styles
const revision = ref(0)
// Re-keys the fields when the element changes, so each re-derives its mode
const elementKey = ref(0)

const elementCategory = computed<ElementCategory>(() =>
  props.element ? classifyElement(props.element) : 'unknown',
)

// -----------------------------------------------------------------------------
// Reading and writing
// -----------------------------------------------------------------------------

const NORMALIZE: Record<string, Record<string, string>> = {
  'text-align': { start: 'left', end: 'right' },
}

// Shorthands have no usable computed value when sides differ; read one side
const READ_AS: Record<string, string> = {
  'padding': 'padding-top',
  'padding-x': 'padding-left',
  'padding-y': 'padding-top',
  'margin': 'margin-top',
  'margin-x': 'margin-left',
  'margin-y': 'margin-top',
  'border-width': 'border-top-width',
  'border-color': 'border-top-color',
  'border-radius': 'border-top-left-radius',
}

// A pseudo-property that sets two sides at once
const AXIS_SIDES: Record<string, string[]> = {
  'padding-x': ['padding-left', 'padding-right'],
  'padding-y': ['padding-top', 'padding-bottom'],
  'margin-x': ['margin-left', 'margin-right'],
  'margin-y': ['margin-top', 'margin-bottom'],
}

const SIDES = ['top', 'right', 'bottom', 'left']
const CORNERS = ['top-left', 'top-right', 'bottom-right', 'bottom-left']

// Inline longhands that mean the shorthand was edited
const LONGHANDS: Record<string, string[]> = {
  'padding': SIDES.map(s => `padding-${s}`),
  'margin': SIDES.map(s => `margin-${s}`),
  'border-width': SIDES.map(s => `border-${s}-width`),
  'border-radius': CORNERS.map(c => `border-${c}-radius`),
}

function read(prop: string): string {
  void revision.value
  if (!props.element) return ''
  const value = getStyleOf(props.element).getPropertyValue(READ_AS[prop] ?? prop)
  return NORMALIZE[prop]?.[value] ?? value
}

function edited(...names: string[]): boolean {
  void revision.value
  const style = props.element?.style
  if (!style) return false
  return names.some(name => {
    const cssProps = [...(specFor(name)?.cssProps ?? [name]), ...(LONGHANDS[name] ?? [])]
    return cssProps.some(cssProp => style.getPropertyValue(cssProp) !== '')
  })
}

// Tokens come from the selected element's own document: an iframe ships its own CSS
// (or, when it has none, the page's design system adapted to render there).
function specFor(prop: string): TokenSpec | null {
  return props.element ? getTokenField(prop, props.element.ownerDocument).spec : null
}

// Token choices are resolved once per element: probing every class is the slow part
// (and again when the document's vocabulary is replaced, e.g. a frame reporting new values)
let tokenOptions = new Map<string, { spec: TokenSpec; options: TokenInfo['options'] }>()

function optionsFor(prop: string, spec: TokenSpec) {
  const cached = tokenOptions.get(prop)
  if (cached?.spec === spec) return cached.options
  const doc = props.element?.ownerDocument ?? document
  const options = spec.tokens.map(token => ({ value: token, label: token, hint: describeToken(token, spec, doc) }))
  tokenOptions.set(prop, { spec, options })
  return options
}

function token(prop: string): TokenInfo | null {
  if (!props.element) return null
  void revision.value
  const field = getTokenField(prop, props.element.ownerDocument)
  const spec = field.spec
  // A token field stays a token field without tokens, so the choice is always offered
  if (!spec) {
    if (!TOKEN_FIELDS.has(prop)) return null
    return { current: null, options: [], empty: field.reason ?? 'No tokens for this property.' }
  }
  // Tokens of equal value render alike; the one picked last for this element is the one it uses.
  const path = manipulation.selectedPath.value
  const picked = path ? store.getLatestValue(path, prop) : null
  return {
    current: findMatchingToken(props.element, spec, picked),
    options: optionsFor(prop, spec),
    note: field.source === 'page' ? `From the page${field.system ? ` · ${field.system}` : ''}` : undefined,
  }
}

function didChange(prop: string, value: string) {
  revision.value++
  emit('change', prop, value)
}

// A border width needs a visible style to show anything
function ensureBorderStyle(prop: string, widths: string[]) {
  if (!prop.includes('border') || !prop.endsWith('width')) return
  if (!widths.some(width => parseFloat(width) > 0)) return
  if (read('border-style') === 'none') manipulation.applyStyle('border-style', 'solid')
}

// A frame the page cannot read answers computed styles asynchronously, so the
// fields re-read once the frame has taken the edit and reported back.
function refreshRemote() {
  const el = props.element
  if (!el || !isRemoteElement(el)) return
  void ensureStylesLoaded(el).then(() => { revision.value++ })
}

function apply(prop: string, value: string) {
  for (const cssProp of AXIS_SIDES[prop] ?? [prop]) manipulation.applyStyle(cssProp, value)
  ensureBorderStyle(prop, [value])
  didChange(prop, value)
  refreshRemote()
}

function applyToken(prop: string, className: string) {
  const spec = specFor(prop)
  if (!spec) return
  const previous = token(prop)?.current ?? read(prop)
  const inline = manipulation.applyToken(prop, className, spec, previous)
  if (!inline) return
  ensureBorderStyle(prop, Object.values(inline))
  didChange(prop, className)
  refreshRemote()
}

const context: EditorContext = {
  read,
  edited,
  token,
  apply,
  applyToken,
  applyCustom: apply,
}
provide(EDITOR_CONTEXT, context)

// Undo, redo and header resets change the element behind our back
watch(
  () => [store.undoStack.value, store.redoStack.value, store.changes.size],
  () => { revision.value++ },
)

// -----------------------------------------------------------------------------
// Text content
// -----------------------------------------------------------------------------

const textOverride = ref<string | null>(null)

const editableTextNode = computed(() =>
  props.element ? findEditableTextNode(props.element) : null,
)

const textContentValue = computed(() => {
  const node = editableTextNode.value
  if (!node?.nodeValue?.trim()) return null
  return textOverride.value ?? node.nodeValue.trim()
})

function handleTextContentChange(value: string) {
  textOverride.value = value
  manipulation.applyTextContent(value)
  emit('change', 'textContent', value)
}

const textContentControlRef = ref<InstanceType<typeof TextControl> | null>(null)

// T focuses the Text field while the editor is open
function handlePanelShortcut(e: KeyboardEvent) {
  const target = e.target as HTMLElement
  const isTyping = target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable
  if (isTyping || e.metaKey || e.ctrlKey || e.altKey) return
  if ((e.key === 't' || e.key === 'T') && textContentValue.value !== null) {
    e.preventDefault()
    textContentControlRef.value?.focus()
  }
}

// The vocabulary can change outside any tracked read (a frame's CSS or agent
// answering late), so fields re-read it. Deferred: discovery may report mid-render.
let offDesignSystem: (() => void) | null = null

onMounted(() => {
  document.addEventListener('keydown', handlePanelShortcut)
  offDesignSystem = onDesignSystemChange(() => queueMicrotask(() => { revision.value++ }))
})
onUnmounted(() => {
  document.removeEventListener('keydown', handlePanelShortcut)
  offDesignSystem?.()
})

// -----------------------------------------------------------------------------
// Per-element state: sizing, spacing modes and revealed optional fields
// -----------------------------------------------------------------------------

type BoxMode = 'none' | 'all' | 'xy' | 'individual'

const sizeMode = reactive<Record<'width' | 'height', SizeMode>>({ width: 'fixed', height: 'fixed' })
const boxMode = reactive<Record<'padding' | 'margin', BoxMode>>({ padding: 'all', margin: 'all' })
const revealed = reactive(new Set<string>())

const EMPTY_SHADOW = /^(?:rgba\(0, 0, 0, 0\) 0px 0px 0px 0px(?:, )?)+$/

function parentFlex(el: HTMLElement): { column: boolean } | null {
  const parent = el.parentElement
  if (!parent) return null
  const style = getStyleOf(parent)
  return style.display.includes('flex') ? { column: style.flexDirection.startsWith('column') } : null
}

function detectSizeMode(el: HTMLElement, axis: 'width' | 'height'): SizeMode {
  const flex = parentFlex(el)
  const measure = () => (axis === 'width' ? el.offsetWidth : el.offsetHeight)
  const inline = el.style.getPropertyValue(axis)

  if (/^(fit-content|max-content)$/.test(inline)) return 'hug'
  if (/^100(\.0+)?%$/.test(inline)) return 'fill'
  if (flex && (flex.column ? axis === 'height' : axis === 'width') && parseFloat(getStyleOf(el).flexGrow) > 0) return 'fill'

  const actual = measure()
  // Briefly size to content to see what the element would hug to, then put everything back
  const priority = el.style.getPropertyPriority(axis)
  const transition = el.style.getPropertyValue('transition')
  const transitionPriority = el.style.getPropertyPriority('transition')
  let hugged = actual
  try {
    el.style.setProperty('transition', 'none', 'important')
    el.style.setProperty(axis, axis === 'width' ? 'fit-content' : 'auto', 'important')
    hugged = measure()
  } finally {
    if (inline) el.style.setProperty(axis, inline, priority)
    else el.style.removeProperty(axis)
    if (transition) el.style.setProperty('transition', transition, transitionPriority)
    else el.style.removeProperty('transition')
  }
  if (Math.abs(actual - hugged) < 1) return 'hug'

  const parent = el.parentElement
  if (parent) {
    const style = getStyleOf(parent)
    const inner = axis === 'width'
      ? parent.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
      : parent.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom)
    if (Math.abs(actual - inner) < 1) return 'fill'
  }
  return 'fixed'
}

function detectBoxMode(el: HTMLElement, kind: 'padding' | 'margin'): BoxMode {
  const style = getStyleOf(el)
  const [top, right, bottom, left] = SIDES.map(side => style.getPropertyValue(`${kind}-${side}`))
  if ([top, right, bottom, left].every(value => parseFloat(value) === 0)) return 'none'
  if (top === right && right === bottom && bottom === left) return 'all'
  if (left === right && top === bottom) return 'xy'
  return 'individual'
}

function seedRevealed(el: HTMLElement) {
  const style = getStyleOf(el)
  const get = (prop: string) => style.getPropertyValue(prop)
  revealed.clear()

  const shadow = get('box-shadow')
  if (shadow !== 'none' && !EMPTY_SHADOW.test(shadow)) revealed.add('shadow')
  if (get('text-shadow') !== 'none') revealed.add('text-shadow')
  if (get('transform') !== 'none') revealed.add('transform')
  if (get('filter') !== 'none') revealed.add('filter')
  if (get('background-image') !== 'none') revealed.add('gradient')

  const corners = CORNERS.map(c => get(`border-${c}-radius`))
  if (corners.some(value => value !== corners[0])) revealed.add('corners')
  const widths = SIDES.map(s => get(`border-${s}-width`))
  if (widths.some(value => value !== widths[0])) revealed.add('sides')

  if (get('min-width') !== '0px' || get('min-height') !== '0px' || get('max-width') !== 'none' || get('max-height') !== 'none') {
    revealed.add('minmax')
  }

  const position = get('position')
  const offset = (prop: string) => get(prop) !== 'auto' && get(prop) !== '0px'
  if (position === 'relative' && (offset('top') || offset('left'))) revealed.add('offset')
  if (position !== 'static' && position !== 'relative' && (get('bottom') !== 'auto' || get('right') !== 'auto')) {
    revealed.add('bottom-right')
  }
}

watch(() => props.element, (el) => {
  textOverride.value = null
  valueOverrides.value = new Map()
  tokenOptions = new Map()
  elementKey.value++
  if (!el) return
  if (isRemoteElement(el)) void ensureStylesLoaded(el).then(() => { revision.value++ })
  sizeMode.width = detectSizeMode(el, 'width')
  sizeMode.height = detectSizeMode(el, 'height')
  boxMode.padding = detectBoxMode(el, 'padding')
  boxMode.margin = detectBoxMode(el, 'margin')
  seedRevealed(el)
}, { immediate: true })

function reveal(key: string) {
  revealed.add(key)
}

// -----------------------------------------------------------------------------
// Sizing
// -----------------------------------------------------------------------------

const flexParent = computed(() => {
  void elementKey.value
  return props.element ? parentFlex(props.element) : null
})

function sizeOf(axis: 'width' | 'height'): number {
  void revision.value
  const el = props.element
  // A mirror element has no layout of its own; its rect carries the frame's real geometry
  if (isRemoteElement(el)) return el.getBoundingClientRect()[axis]
  return axis === 'width' ? el.offsetWidth : el.offsetHeight
}

function isMainAxis(axis: 'width' | 'height'): boolean {
  return !!flexParent.value && (flexParent.value.column ? axis === 'height' : axis === 'width')
}

function leaveFill(axis: 'width' | 'height') {
  if (!flexParent.value) return
  if (isMainAxis(axis) && parseFloat(read('flex-grow')) > 0) apply('flex-grow', '0')
  if (!isMainAxis(axis) && props.element.style.alignSelf === 'stretch') apply('align-self', 'auto')
}

// `width`/`height` size the content box unless the page sets border-box, so the
// field's outer measurement has to give up the padding and border to land right.
function cssSizeFor(axis: 'width' | 'height', outer: number): number {
  const style = getStyleOf(props.element)
  if (style.boxSizing === 'border-box') return outer
  const sides = axis === 'width' ? ['left', 'right'] : ['top', 'bottom']
  const edge = sides.reduce((sum, side) =>
    sum + (parseFloat(style.getPropertyValue(`padding-${side}`)) || 0) + (parseFloat(style.getPropertyValue(`border-${side}-width`)) || 0), 0)
  return Math.max(0, outer - edge)
}

// A fixed size the page quietly overrides (a flex item that shrinks, a min or
// max bound) looks like an input that does nothing, so lift whatever is in the way.
function makeSizeStick(axis: 'width' | 'height', outer: number) {
  const el = props.element
  if (isRemoteElement(el)) return
  const missed = () => Math.abs((axis === 'width' ? el.offsetWidth : el.offsetHeight) - outer) > 1
  if (!missed()) return

  if (isMainAxis(axis) && parseFloat(read('flex-shrink')) > 0) {
    apply('flex-shrink', '0')
    if (!missed()) return
  }
  const style = getStyleOf(el)
  const target = cssSizeFor(axis, outer)
  const min = parseFloat(style.getPropertyValue(`min-${axis}`))
  if (Number.isFinite(min) && min > target) apply(`min-${axis}`, `${target}px`)
  const max = parseFloat(style.getPropertyValue(`max-${axis}`))
  if (Number.isFinite(max) && max < target) apply(`max-${axis}`, `${target}px`)
}

function setSizeMode(axis: 'width' | 'height', mode: SizeMode) {
  sizeMode[axis] = mode
  if (mode !== 'fill') leaveFill(axis)

  if (mode === 'hug') {
    apply(axis, axis === 'width' ? 'fit-content' : 'auto')
  } else if (mode === 'fixed') {
    const outer = sizeOf(axis)
    apply(axis, `${cssSizeFor(axis, outer)}px`)
    makeSizeStick(axis, outer)
  } else if (flexParent.value && isMainAxis(axis)) {
    apply('flex-grow', '1')
    apply(axis, 'auto')
  } else if (flexParent.value) {
    apply('align-self', 'stretch')
    apply(axis, 'auto')
  } else {
    apply(axis, '100%')
  }
}

function setSize(axis: 'width' | 'height', px: number) {
  sizeMode[axis] = 'fixed'
  leaveFill(axis)
  apply(axis, `${cssSizeFor(axis, px)}px`)
  makeSizeStick(axis, px)
}

// -----------------------------------------------------------------------------
// Position
// -----------------------------------------------------------------------------

type PositionMode = 'inline' | 'absolute'

const POSITION_MODES: { value: PositionMode; label: string }[] = [
  { value: 'inline', label: 'Inline' },
  { value: 'absolute', label: 'Absolute' },
]
const POSITION_KINDS = [
  { value: 'absolute', label: 'Absolute' },
  { value: 'fixed', label: 'Fixed' },
  { value: 'sticky', label: 'Sticky' },
]

const position = computed(() => read('position'))
const positionMode = computed<PositionMode>(() =>
  position.value === 'static' || position.value === 'relative' ? 'inline' : 'absolute',
)

function setPositionMode(mode: PositionMode) {
  if (mode === positionMode.value) return
  apply('position', mode === 'absolute' ? 'absolute' : 'static')
}

function addOffset() {
  if (position.value === 'static') apply('position', 'relative')
  reveal('offset')
}

// -----------------------------------------------------------------------------
// Padding and margin
// -----------------------------------------------------------------------------

const BOX_MODES: { value: BoxMode; label: string }[] = [
  { value: 'none', label: 'None' },
  { value: 'all', label: 'All' },
  { value: 'xy', label: 'X & Y' },
  { value: 'individual', label: 'Individual' },
]

function setBoxMode(kind: 'padding' | 'margin', mode: BoxMode) {
  boxMode[kind] = mode
  if (mode !== 'none') return
  // The system's zero step where it has one (`p-0`, or a value token of 0); otherwise plain 0px.
  const spec = specFor(kind)
  const zero = spec?.tokens.find(t => t === (kind === 'padding' ? 'p-0' : 'm-0')
    || (spec.writes && parseFloat(spec.writes.get(t)?.[kind] ?? '') === 0))
  if (zero) applyToken(kind, zero)
  else apply(kind, '0px')
}

// -----------------------------------------------------------------------------
// Border
// -----------------------------------------------------------------------------

const BORDER_PROPS = [
  'border-style', 'border-color', 'border-width',
  ...SIDES.map(side => `border-${side}-width`),
]

function resetBorder() {
  const path = manipulation.selectedPath.value
  if (!path) return
  tracker.resetProperties(path, BORDER_PROPS)
  revision.value++
  elementKey.value++
}

const hasBorderChanges = computed(() => edited('border-style', 'border-color', 'border-width'))

// -----------------------------------------------------------------------------
// Field specs
// -----------------------------------------------------------------------------

const num = (prop: string, label: string, extra: Partial<FieldSpec> = {}): FieldSpec =>
  ({ prop, label, kind: 'number', unit: 'px', ...extra })
const text = (prop: string, label: string, extra: Partial<FieldSpec> = {}): FieldSpec =>
  ({ prop, label, kind: 'text', ...extra })
const select = (prop: string, label: string, options: string[], extra: Partial<FieldSpec> = {}): FieldSpec =>
  ({ prop, label, kind: 'select', options, ...extra })

const WEIGHTS = ['100', '200', '300', '400', '500', '600', '700', '800', '900']

const F = {
  fill: { prop: 'background-color', label: 'Fill', kind: 'color', allowNone: true } as FieldSpec,
  opacity: num('opacity', 'Opacity', { unit: '', step: 0.01, min: 0, max: 1 }),
  radius: num('border-radius', 'Radius', { min: 0 }),
  corners: CORNERS.map(c => num(`border-${c}-radius`, c.replace('-', ' ').replace(/^./, ch => ch.toUpperCase()), { min: 0 })),
  shadow: text('box-shadow', 'Shadow'),
  gradient: text('background-image', 'Image'),
  transform: text('transform', 'Transform'),
  filter: text('filter', 'Filter'),
  textShadow: text('text-shadow', 'Text shadow'),

  grow: num('flex-grow', 'Grow', { unit: '', min: 0 }),
  alignSelf: select('align-self', 'Align self', ['auto', 'flex-start', 'center', 'flex-end', 'stretch', 'baseline']),
  minmax: [
    num('min-width', 'Min W', { min: 0 }),
    num('max-width', 'Max W', { min: 0 }),
    num('min-height', 'Min H', { min: 0 }),
    num('max-height', 'Max H', { min: 0 }),
  ],

  top: num('top', 'Top'),
  left: num('left', 'Left'),
  bottom: num('bottom', 'Bottom'),
  right: num('right', 'Right'),
  zIndex: num('z-index', 'Z-index', { unit: '', step: 1 }),

  display: select('display', 'Display', SELECT_OPTIONS['display']),
  wrap: select('flex-wrap', 'Wrap', SELECT_OPTIONS['flex-wrap']),
  gap: num('gap', 'Gap', { min: 0 }),

  padding: num('padding', 'All', { min: 0 }),
  paddingX: num('padding-x', 'X', { min: 0 }),
  paddingY: num('padding-y', 'Y', { min: 0 }),
  paddingSides: SIDES.map(s => num(`padding-${s}`, s.charAt(0).toUpperCase() + s.slice(1), { min: 0 })),
  margin: num('margin', 'All'),
  marginX: num('margin-x', 'X'),
  marginY: num('margin-y', 'Y'),
  marginSides: SIDES.map(s => num(`margin-${s}`, s.charAt(0).toUpperCase() + s.slice(1))),

  borderStyle: select('border-style', 'Style', SELECT_OPTIONS['border-style']),
  borderWidth: num('border-width', 'Width', { min: 0 }),
  borderColor: { prop: 'border-color', label: 'Color', kind: 'color' } as FieldSpec,
  borderSides: SIDES.map(s => num(`border-${s}-width`, s.charAt(0).toUpperCase() + s.slice(1), { min: 0 })),

  textStyle: select('text-style', 'Text style', []),
  fontSize: num('font-size', 'Size', { min: 1 }),
  fontWeight: select('font-weight', 'Weight', WEIGHTS),
  fontFamily: text('font-family', 'Font'),
  lineHeight: num('line-height', 'Line height', { step: 1, min: 0 }),
  letterSpacing: num('letter-spacing', 'Letter spacing', { step: 0.5 }),
  decoration: select('text-decoration-line', 'Decoration', ['none', 'underline', 'line-through', 'overline']),
  transformText: select('text-transform', 'Case', SELECT_OPTIONS['text-transform']),
  wordSpacing: num('word-spacing', 'Word spacing', { step: 0.5 }),
  color: { prop: 'color', label: 'Color', kind: 'color' } as FieldSpec,

  advanced: [
    select('cursor', 'Cursor', SELECT_OPTIONS['cursor']),
    select('pointer-events', 'Pointer events', ['auto', 'none']),
    select('overflow-x', 'Overflow X', SELECT_OPTIONS['overflow-x']),
    select('overflow-y', 'Overflow Y', SELECT_OPTIONS['overflow-y']),
    select('object-fit', 'Object fit', ['fill', 'contain', 'cover', 'none', 'scale-down']),
    select('white-space', 'White space', ['normal', 'nowrap', 'pre', 'pre-wrap', 'pre-line', 'break-spaces']),
    select('text-overflow', 'Text overflow', ['clip', 'ellipsis']),
    { prop: 'text-decoration-color', label: 'Decoration color', kind: 'color' } as FieldSpec,
    select('box-sizing', 'Box sizing', ['border-box', 'content-box']),
    text('aspect-ratio', 'Aspect ratio'),
    text('grid-template-columns', 'Grid columns'),
    text('grid-template-rows', 'Grid rows'),
    text('backdrop-filter', 'Backdrop filter'),
    text('transition', 'Transition'),
    text('animation', 'Animation'),
  ],
}

const DIRECTIONS = ['row', 'column', 'row-reverse', 'column-reverse']
const JUSTIFY = ['flex-start', 'center', 'flex-end', 'space-between', 'space-around', 'space-evenly']
const ALIGN = ['stretch', 'flex-start', 'center', 'flex-end', 'baseline']
const TEXT_ALIGN = ['left', 'center', 'right', 'justify']

const display = computed(() => read('display'))
const isFlex = computed(() => display.value.includes('flex'))
const isGrid = computed(() => display.value.includes('grid'))
const isColumn = computed(() => read('flex-direction').startsWith('column'))

// Typography is hidden for elements with no text to style
const hasText = computed(() =>
  elementCategory.value === 'text' || !!props.element?.textContent?.trim(),
)
const typographyFirst = computed(() =>
  elementCategory.value === 'text' || elementCategory.value === 'interactive',
)

const appearanceAdds = computed(() => [
  { key: 'shadow', label: 'shadow' },
  { key: 'corners', label: 'corners' },
  { key: 'gradient', label: 'gradient' },
  { key: 'transform', label: 'transform' },
  { key: 'filter', label: 'filter' },
].filter(item => !revealed.has(item.key)))

const sizingAdds = computed(() => revealed.has('minmax') ? [] : [{ key: 'minmax', label: 'min / max' }])
const borderAdds = computed(() => revealed.has('sides') ? [] : [{ key: 'sides', label: 'sides' }])
const typographyAdds = computed(() => revealed.has('text-shadow') ? [] : [{ key: 'text-shadow', label: 'text shadow' }])

// -----------------------------------------------------------------------------
// Registered custom controls replace the sections (see useInspectPanel)
// -----------------------------------------------------------------------------

const customProperties = computed<CssProperty[]>(() => {
  if (!props.element) return []
  return inspectPanel.getCustomProperties(props.element).map(cp => ({
    name: cp.name,
    label: cp.label,
    value: valueOverrides.value.get(cp.name) ?? cp.value,
    type: cp.type === 'toggle' || cp.type === 'segmented' ? 'select' as const : cp.type as CssProperty['type'],
    min: cp.min,
    max: cp.max,
    step: cp.step,
    unit: cp.unit,
    options: cp.type === 'toggle'
      ? ['true', 'false']
      : cp.options?.map(o => o.value),
  }))
})

const isCustomRegistration = computed(() => customProperties.value.length > 0)

function handleCustomChange(propName: string, value: string | number) {
  const strValue = String(value)
  valueOverrides.value = new Map(valueOverrides.value).set(propName, strValue)
  // blur is a shorthand for filter: blur(Xpx)
  if (propName === 'blur') {
    manipulation.applyStyle('filter', `blur(${strValue})`)
    emit('change', 'filter', `blur(${strValue})`)
    return
  }
  manipulation.applyStyle(propName, strValue)
  revision.value++
  emit('change', propName, strValue)
}

function parseNumericValue(value: string): number {
  const match = value.match(/^(-?[\d.]+)/)
  return match ? parseFloat(match[1]) : 0
}

function getUnit(value: string): string {
  const match = value.match(/(-?[\d.]+)(px|em|rem|%|vh|vw|deg)?$/)
  return match?.[2] || ''
}
</script>

<template>
  <div class="css-property-editor">
    <div class="edit-scroll">
      <div v-if="textContentValue !== null" class="text-block">
        <TextControl
          ref="textContentControlRef"
          label="Text"
          multiline
          :model-value="textContentValue"
          @update:model-value="handleTextContentChange"
        />
      </div>

      <!-- Registered controls -->
      <div v-if="isCustomRegistration" :key="elementKey" class="custom-controls">
        <template v-for="prop in customProperties" :key="prop.name">
          <SliderControl
            v-if="prop.type === 'slider'"
            :label="prop.label"
            :model-value="parseNumericValue(prop.value)"
            :min="prop.min ?? 0"
            :max="prop.max ?? 100"
            :step="prop.step ?? 1"
            :unit="prop.unit || getUnit(prop.value)"
            @update:model-value="handleCustomChange(prop.name, $event + (prop.unit || getUnit(prop.value)))"
          />
          <ColorControl
            v-else-if="prop.type === 'color'"
            :label="prop.label"
            :model-value="prop.value"
            @update:model-value="handleCustomChange(prop.name, $event)"
          />
          <SelectControl
            v-else-if="prop.type === 'select' && prop.options"
            :label="prop.label"
            :model-value="prop.value"
            :options="prop.options"
            @update:model-value="handleCustomChange(prop.name, $event)"
          />
          <TextControl
            v-else
            :label="prop.label"
            :model-value="prop.value"
            @update:model-value="handleCustomChange(prop.name, $event)"
          />
        </template>
      </div>

      <div v-else :key="elementKey" class="edit-sections">
        <!-- Typography -->
        <EditSection v-if="hasText" title="Typography" :style="{ order: typographyFirst ? 0 : 2 }">
          <div class="field-grid">
            <PropertyField :spec="F.textStyle" class="cell-full" />
            <PropertyField :spec="F.fontSize" />
            <PropertyField :spec="F.fontWeight" />
            <PropertyField :spec="F.fontFamily" class="cell-full" />
            <PropertyField :spec="F.lineHeight" />
            <PropertyField :spec="F.letterSpacing" />
            <IconOptions
              class="cell-full"
              label="Align"
              kind="text-align"
              :options="TEXT_ALIGN"
              :model-value="read('text-align')"
              :edited="edited('text-align')"
              @update:model-value="apply('text-align', $event)"
            />
            <PropertyField :spec="F.decoration" />
            <PropertyField :spec="F.transformText" />
            <PropertyField :spec="F.wordSpacing" />
            <PropertyField :spec="F.color" class="cell-full" />
            <PropertyField v-if="revealed.has('text-shadow')" :spec="F.textShadow" class="cell-full" />
          </div>
          <AddRow :items="typographyAdds" @add="reveal" />
        </EditSection>

        <!-- Appearance -->
        <EditSection title="Appearance" style="order: 1">
          <div class="field-grid">
            <PropertyField :spec="F.fill" class="cell-full" />
            <PropertyField :spec="F.opacity" class="cell-full" />
            <PropertyField :spec="F.radius" class="cell-full" />
            <template v-if="revealed.has('corners')">
              <PropertyField v-for="corner in F.corners" :key="corner.prop" :spec="corner" class="cell-full" />
            </template>
            <PropertyField v-if="revealed.has('shadow')" :spec="F.shadow" class="cell-full" />
            <PropertyField v-if="revealed.has('gradient')" :spec="F.gradient" class="cell-full" />
            <PropertyField v-if="revealed.has('transform')" :spec="F.transform" class="cell-full" />
            <PropertyField v-if="revealed.has('filter')" :spec="F.filter" class="cell-full" />
          </div>
          <AddRow :items="appearanceAdds" @add="reveal" />
        </EditSection>

        <!-- Sizing -->
        <EditSection title="Sizing" style="order: 3">
          <SizeField
            label="W"
            :size="sizeOf('width')"
            :mode="sizeMode.width"
            :edited="edited('width')"
            @update:mode="setSizeMode('width', $event)"
            @update:size="setSize('width', $event)"
          />
          <SizeField
            label="H"
            :size="sizeOf('height')"
            :mode="sizeMode.height"
            :edited="edited('height')"
            @update:mode="setSizeMode('height', $event)"
            @update:size="setSize('height', $event)"
          />
          <div v-if="flexParent || revealed.has('minmax')" class="field-grid">
            <template v-if="flexParent">
              <PropertyField :spec="F.grow" />
              <PropertyField :spec="F.alignSelf" />
            </template>
            <template v-if="revealed.has('minmax')">
              <PropertyField v-for="field in F.minmax" :key="field.prop" :spec="field" />
            </template>
          </div>
          <AddRow :items="sizingAdds" @add="reveal" />
        </EditSection>

        <!-- Position -->
        <EditSection title="Position" style="order: 4">
          <template #actions>
            <PillToggle
              variant="header"
              aria-label="Position type"
              :options="POSITION_MODES"
              :model-value="positionMode"
              @update:model-value="setPositionMode"
            />
          </template>
          <template v-if="positionMode === 'absolute'">
            <div class="field-grid">
              <PropertyField :spec="F.top" />
              <PropertyField :spec="F.left" />
              <template v-if="revealed.has('bottom-right')">
                <PropertyField :spec="F.bottom" />
                <PropertyField :spec="F.right" />
              </template>
              <PropertyField :spec="F.zIndex" />
            </div>
            <PillToggle
              variant="field"
              aria-label="Positioning"
              :options="POSITION_KINDS"
              :model-value="position"
              @update:model-value="apply('position', $event)"
            />
            <AddRow
              :items="revealed.has('bottom-right') ? [] : [{ key: 'bottom-right', label: 'bottom · right' }]"
              @add="reveal"
            />
          </template>
          <template v-else>
            <div class="field-grid">
              <template v-if="revealed.has('offset')">
                <PropertyField :spec="F.top" />
                <PropertyField :spec="F.left" />
              </template>
              <PropertyField :spec="F.zIndex" />
            </div>
            <AddRow :items="revealed.has('offset') ? [] : [{ key: 'offset', label: 'offset' }]" @add="addOffset" />
          </template>
        </EditSection>

        <!-- Contents layout -->
        <EditSection title="Contents layout" style="order: 5">
          <PropertyField :spec="F.display" />
          <template v-if="isFlex">
            <IconOptions
              label="Direction"
              kind="direction"
              :options="DIRECTIONS"
              :model-value="read('flex-direction')"
              :edited="edited('flex-direction')"
              @update:model-value="apply('flex-direction', $event)"
            />
            <IconOptions
              label="Justify"
              kind="justify"
              :column="isColumn"
              :options="JUSTIFY"
              :model-value="read('justify-content')"
              :edited="edited('justify-content')"
              @update:model-value="apply('justify-content', $event)"
            />
            <IconOptions
              label="Align"
              kind="align"
              :column="isColumn"
              :options="ALIGN"
              :model-value="read('align-items')"
              :edited="edited('align-items')"
              @update:model-value="apply('align-items', $event)"
            />
          </template>
          <div v-if="isFlex || isGrid" class="field-grid">
            <PropertyField :spec="F.gap" />
            <PropertyField v-if="isFlex" :spec="F.wrap" />
          </div>
        </EditSection>

        <!-- Padding -->
        <EditSection title="Padding" style="order: 6">
          <template #actions>
            <PillToggle
              variant="header"
              aria-label="Padding sides"
              :options="BOX_MODES"
              :model-value="boxMode.padding"
              @update:model-value="setBoxMode('padding', $event)"
            />
          </template>
          <div v-if="boxMode.padding !== 'none'" class="field-grid">
            <PropertyField v-if="boxMode.padding === 'all'" :spec="F.padding" class="cell-full" />
            <template v-else-if="boxMode.padding === 'xy'">
              <PropertyField :spec="F.paddingX" />
              <PropertyField :spec="F.paddingY" />
            </template>
            <template v-else>
              <PropertyField v-for="field in F.paddingSides" :key="field.prop" :spec="field" />
            </template>
          </div>
        </EditSection>

        <!-- Margin -->
        <EditSection title="Margin" style="order: 7">
          <template #actions>
            <PillToggle
              variant="header"
              aria-label="Margin sides"
              :options="BOX_MODES"
              :model-value="boxMode.margin"
              @update:model-value="setBoxMode('margin', $event)"
            />
          </template>
          <div v-if="boxMode.margin !== 'none'" class="field-grid">
            <PropertyField v-if="boxMode.margin === 'all'" :spec="F.margin" class="cell-full" />
            <template v-else-if="boxMode.margin === 'xy'">
              <PropertyField :spec="F.marginX" />
              <PropertyField :spec="F.marginY" />
            </template>
            <template v-else>
              <PropertyField v-for="field in F.marginSides" :key="field.prop" :spec="field" />
            </template>
          </div>
        </EditSection>

        <!-- Border -->
        <EditSection title="Border" style="order: 8">
          <template #actions>
            <button v-if="hasBorderChanges" type="button" class="section-action" @click="resetBorder">Reset</button>
          </template>
          <div class="field-grid">
            <PropertyField :spec="F.borderStyle" class="cell-full" />
            <PropertyField :spec="F.borderWidth" class="cell-full" />
            <PropertyField :spec="F.borderColor" class="cell-full" />
            <template v-if="revealed.has('sides')">
              <PropertyField v-for="field in F.borderSides" :key="field.prop" :spec="field" />
            </template>
          </div>
          <AddRow :items="borderAdds" @add="reveal" />
        </EditSection>

        <!-- Advanced -->
        <EditSection title="Advanced" collapsible collapsed style="order: 9">
          <div class="field-grid">
            <PropertyField v-for="field in F.advanced" :key="field.prop" :spec="field" class="cell-full" />
          </div>
        </EditSection>

        <!-- Export -->
        <EditSection title="Export selection" collapsible style="order: 10">
          <ExportSelection :element="element" :revision="revision" />
        </EditSection>
      </div>
    </div>
  </div>
</template>

<style scoped>
.css-property-editor {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-width: 0;
  min-height: 0;
}

/* The whole editor scrolls as one page; the panel header stays put */
.edit-scroll {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  overflow-x: hidden;
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-width: thin;
  scrollbar-color: rgba(255, 255, 255, 0.18) transparent;
  cursor: default;
}

.edit-sections {
  display: flex;
  flex-direction: column;
}

.text-block {
  flex-shrink: 0;
  padding: 12px 16px 14px;
}

.custom-controls {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 12px 16px 14px;
}

.field-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
}

.cell-full {
  grid-column: 1 / -1;
}

.section-action {
  padding: 0;
  font-family: inherit;
  font-size: 13px;
  color: var(--cp-text-secondary);
  background: none;
  border: none;
  cursor: pointer;

  &:hover {
    color: var(--cp-text-primary);
  }
}
</style>
