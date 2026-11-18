# Design systems in the inspect panel

The inspect panel offers token dropdowns (text style, text color, border color, radius, shadow,
spacing, border width). Agentation hard-codes no design system. The list comes from the document the
selected element lives in, in this order:

1. **A registered or published design system** (below). It applies to the page's own document only.
   Its groups replace discovery's; a group it leaves out has no tokens. The CSS variables the page
   uses (point 3) still apply, because a descriptor cannot name them.
2. **HDS**, where the document's CSS defines at least three of the Holistics Design System text styles
   (`text-heading-hero`, `text-body-sm`, …). This is the prototypes app.
3. **The utility classes the document's CSS defines.** The panel reads the page's stylesheets
   (including `@layer`, `@media` and adopted sheets) and groups every single-class rule by what it
   sets: `text-*` with a font size is a text style, `text-*` with only a colour is a text colour,
   `shadow*`, `rounded*`, `border*` and numeric spacing steps likewise. An anfra page therefore offers
   `text-title`, `text-weak`, `shadow-e2` and `rounded-xl` with no configuration. Variants
   (`hover:…`), arbitrary values (`text-[12px]`) and component classes (`.kpi`) are not tokens.

   The CSS variables the document's CSS uses fill the roles no class covers. The role comes from
   how the CSS uses a variable, whatever it is called: `color` makes it a text colour, a border or
   outline a border colour, a background a fill, `box-shadow` a shadow, a radius property a radius,
   and `font-family`, `font-size`, `font-weight`, `line-height` or `letter-spacing` (or the `font`
   shorthand) a typography token. Only variables defined on `:root`/`html` count. A page of plain
   CSS over `:root` variables (the anfra interaction-patterns gallery) so offers `var(--text)` for
   Color, `var(--surface)` for Fill and `var(--mono)` for Font, and picking one writes that `var()`
   reference inline. A property the CSS sets with literal values (`font-size: 12px`) has no tokens
   to offer and keeps its plain control. Spacing and border widths have no variable form.

   Where no class is a text style, the rules that set a whole type role are the text styles: every
   rule with a font size and a line height (or the `font` shorthand), named after its selector
   (`h1`, `.kicker`), largest first, with rules that render the same values merged. Picking one
   writes its size, line height and weight inline, plus the family and letter spacing when the rule
   sets them (a family given as `var(--sans)` stays that reference). Publish `typography` (below) to
   offer named roles such as `title` and `caption` instead.

A descriptor that names classes carries no values: the panel reads them from the document by probing
each class, so the dropdown shows what the page renders. A descriptor can also give tokens by value
(`typography`, and the value maps below) for a page with no token classes.

A document with no such classes or variables has no tokens of its own, because a list naming classes the
document does not define would change nothing when picked (see "Token fields are always available"
for what the field shows then). Stylesheets from another origin without CORS are
skipped for the same reason.

4. **CSS variables, inside a sandboxed iframe.** The toolbar cannot read the CSS of an iframe it
   mirrors (an anfra Data App), so the frame describes itself: its frame agent
   (`frame-agent.js`) applies the same variable rules as above. It scans the frame's stylesheets
   for `var(--x)` used by colour, border, outline, background, shadow, radius and font properties,
   keeps the variables defined on the frame's root, resolves each one
   to a computed value and reports them over the `frame-agent/1` channel (`tokens` message). The
   panel offers them as `var(--ink)`, `var(--border)`, `var(--shadow-e1)` for Color, Border color,
   Fill, Shadow, Radius and the typography fields, and picking one writes that `var()` reference inline in the frame.

   The agent also reports `vars`: every custom property the frame's CSS declares that its root
   resolves, with that value, so the panel knows which of the page's `var(--x)` render there (below).

   Limits: only variables the frame's CSS actually uses (and defines on `:root`/`html`) are
   offered as the frame's own; it has no text style, spacing or border-width tokens of its own,
   because a Data App ships no shared utility classes; values are those of the theme at the time of
   the scan and refresh about every 3 seconds.

With discovery the list holds only classes the build emitted. Tailwind v4 emits a utility only when
the project uses it, so a role nobody uses yet is missing. Publish a descriptor when the list must be
the full design system.

## Token fields are always available

Text style, Color, Fill, Border color, Border width, Radius, Shadow, Padding, Margin and Gap are
always token fields, whether or not anything matches. When the element's value matches no token the
field shows "Custom" with the raw value control, and the token button returns to the list. Text
style has no raw control, so with no tokens at all it shows "None".

**An iframe borrows the page's tokens.** The element's own document wins, property by property. Where
an iframe has no tokens for a property, the top page's design system stands in, but only the parts
that carry their own values: tokens given by value, text styles given by value, and the page's CSS
variables, offered as values still named `var(--x)`. A literal value renders anywhere; `var(--x)`
renders only where `--x` is defined; a class renders only where the frame's CSS defines it, so class
groups never cross. The dropdown then starts with "From the page · <system>".

Each `var(--x)` without a fallback in such a value is checked against the frame: kept where the frame
defines `--x` (so the token follows the frame's theme), replaced by the page's own value of `--x`
where only the page defines it, and dropped where neither does. A text style is dropped if any of its
values cannot render. `var(--x, 4px)` renders anywhere and is kept as is. A same-origin frame is
checked on its root's computed style; a mirrored frame against the `vars` its agent reported, and its
hints and matches are probed in the page with those values filled in.

**When there is nothing to offer**, the field says why in place of the tokens:

- "anfra defines no border width tokens." (a registered system) or "No radius tokens in this
  page's CSS." (discovery), on the page itself.
- "Waiting for the frame to report its tokens." for a mirrored frame whose agent has not answered.
- "None of anfra's shadow tokens work in this frame." when the page has tokens for the role but none
  would render there (they are all classes, or reference variables neither defines).
- "Neither this frame nor the page has spacing tokens."

Padding and Margin's "None" mode writes the system's zero step (`p-0`, or a value token of 0) where
there is one, and `0px` otherwise.

## The descriptor

```ts
interface DesignSystem {
  name: string
  textStyles?: string[]    // full classes: size, line height and weight together
  textColors?: string[]    // full classes
  borderColors?: string[]  // full classes
  shadows?: string[]       // full classes
  radii?: string[]         // `rounded` suffixes; '' is the bare `rounded`
  spacing?: string[]       // steps for padding, margin, gap, inset
  borderWidths?: string[]  // `border` suffixes; '' is the bare `border`
  typography?: Record<string, {   // text styles given by value, in DESIGN.md form
    fontSize: string              // required
    lineHeight?: string
    fontWeight?: string | number
    fontFamily?: string           // a family stack or `var(--sans)`
    letterSpacing?: string
  }>
  // Tokens given by value: name → one CSS value. Any of the groups above may be
  // an object instead of a class list.
  textColors?: Record<string, string>    // Color
  fills?: Record<string, string>         // Fill
  borderColors?: Record<string, string>  // Border color
  shadows?: Record<string, string>       // Shadow
  radii?: Record<string, string>         // every radius field
  spacing?: Record<string, string>       // padding, margin, gap, inset
  borderWidths?: Record<string, string>  // every border width field
  colors?: Record<string, string>        // DESIGN.md: Color, Fill and Border color, where their own map is absent
  rounded?: Record<string, string>       // DESIGN.md: same as `radii`
}
```

`typography` is for a project whose text styles are values rather than classes. Each entry is a
Text style option; picking it writes those declarations inline and clears the ones it leaves out
(so `title` after `mono-label` drops the mono family). Other keys (`fontFeature`) are ignored. When
`textStyles` is also given, the classes win.

The value maps do the same for the other fields: picking `on-surface` writes `color: var(--text)`,
picking `lg` writes `border-radius: 10px`, and a padding axis writes both of its sides. A value can be
a `var()` reference to the page's own variable, which keeps the page the one place the value lives,
or a literal. The map's order is the dropdown's. A role given by value replaces the CSS variables
discovery would offer for it; a class list for the same role wins over both. DESIGN.md's `colors` is
one palette for every colour field, so a descriptor that wants text and fill colours apart gives
`textColors` and `fills` instead.

## Publishing one

Optional: discovery covers most projects. Pick one. Neither needs a change to Agentation, so this works in the browser extension on any page
of the project.

1. A file on the page's own origin, linked from `<head>`:

   ```html
   <link rel="agentation-design-system" href="/agentation.design-system.json">
   ```

2. Inline JSON:

   ```html
   <script type="application/json" data-agentation-design-system>{ "name": "…" }</script>
   ```

A host app that mounts `<Agentation>` itself can call `registerDesignSystem(ds)` instead
(exported from `vue-agentation`). Published JSON is validated: anything that is not a plain class
name (or, in `typography`, a single CSS value) is dropped, and a linked file on another origin is ignored.

The descriptor lives with the project whose tokens it names, so the design system and its list change
in the same commit. When a project adds a token or role, it adds the class to its descriptor.

## Example: the anfra interaction-patterns gallery

The gallery is plain CSS over `:root` variables, with no utility classes. It publishes its design
system inline (`gallery/gallery.src.html`), named after the anfra app's DESIGN.md and pointing each
name at the gallery's variable: `typography`, `textColors` (`on-surface` → `var(--text)`), `fills`
(`surface-chrome` → `var(--paper)`), `borderColors`, `shadows` (`e1` → `var(--e1)`), `rounded` and
`spacing`. When DESIGN.md changes, that block changes with it.

## Example: the anfra app

From `holistics/anfra-landing` `docs/app-DESIGN.md` (the app's type roles and semantic colors):

```json
{
  "name": "anfra",
  "textStyles": ["text-title", "text-heading", "text-body", "text-label", "text-caption", "text-code"],
  "textColors": ["text-default", "text-weak", "text-placeholder", "text-highlight-default", "text-link-default", "text-danger-default"],
  "borderColors": ["border-default", "border-strong", "border-input"],
  "shadows": ["shadow-none", "shadow-e1", "shadow-e2"],
  "radii": ["md", "lg", "xl", "pill"]
}
```

## Not covered yet

Handoff notes and the Figma export still recognize tokens with the HDS vocabulary
(`src/handoff/design-system-context.ts`). They need to read the active design system too.
