# Section To Doc Mapping

Map packet content to doc sections. Only emit sections that have matching notes or are always-present (component pick-list, measurements). Never emit empty boilerplate.

## Packet section → doc block

| Packet section type | Doc block | Handling |
|---|---|---|
| `development` | Component pick-list + What's new | HDS components → pick-list row. Novel/custom elements → "What's new" annotation. |
| `writing` | UX Writing section | Preserve body verbatim. Render properties as bullets. Include exact copy when provided. |
| `accessibility` | Accessibility section | Surface aria, focus, keyboard, role, contrast, and screen-reader requirements. |
| `edge-case` | Edge cases | Preserve boundary conditions, overflow rules, loading/stale states, responsive constraints. |
| `question` | Open questions | Render as `> [!QUESTION]`; never merge into another section silently. |
| `asset` | New assets table | Render source/status/usage table. If icon, recommend checking HDS icon catalog. |

## Element naming rules

**Prefer Vue component name over DOM-derived name.** The packet `elementName` field is already formatted by `formatComponentName()` in `element-context.ts` — use it as-is.

- ✅ `### Navigation global sidebar`
- ✅ `### H button`
- ❌ `### flex flex · .flex.items-center.gap-2` — raw CSS fragments
- ❌ `### div.wrapper > button:nth-child(2)` — CSS selectors in headings

Element block format:

```md
### {element.elementName}

{section body}

- **{property key}**: {property value}
```

Drop the CSS selector from the heading. Include it in a spec table row only when needed for QA precision.

## Routing

| Component detection result | Routing |
|---|---|
| Standard HDS component (`HButton`, `HTabs`, `HTree`, etc.) | → Component pick-list row |
| Novel/custom component or unknown element | → "What's new" section with annotation |
| `asset` section note | → New assets table |
| `question` section note | → Open questions block |

**Standard HDS components never get spec paragraphs.** A pick-list row is sufficient:

```md
| `HButton` | Save action | `type="primary-highlight"` | — |
```

**Novel elements always get an annotation in "What's new"** — but only the part that's NOT obvious from looking at the prototype:

```md
### {Novel element name}

{The non-obvious part: tokens, behavior on edge states, animation timing, permission rules}

> 📷 Add screenshot: {element in context}
```

## Implementation snippet rules

- Prefer H-prefix components when `boxModel.component` is present.
- Recommend semantic tokens over raw Tailwind color utilities.
- If component data is absent, emit guidance instead of fabricated code.
- Keep snippets short and tied to the note.
- All icon values must use `IconName` type — never bare `string`.

## Open question format

```md
> [!QUESTION]
> **{element.elementName}** — {body}
```
