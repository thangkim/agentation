# HDS ↔ Figma component map

`src/figma-export/hds-component-map.ts` is the hand-maintained registry that tells the Agentation Figma export pipeline how to convert a Vue HDS component into a native Figma library instance.

## Why hand-maintained

Auto-discovery is impossible — `figma.teamLibrary` exposes no method to list components, so component keys must be sourced from a live introspection pass. Drift between Vue prop names and Figma variant values needs human judgement (see `Primar/Warning` typo in HDS source).

Adding a new component is one PR: update the registry, run the validator, run the vitest spec, commit.

## Three mapping modes

| Mode | What happens in the plugin | When to choose |
|---|---|---|
| `full` | Instance + variant + slot overrides. Prompts user only if the source node carries Vue props the registry didn't cover (partial coverage). | The Vue prop surface maps cleanly to Figma properties. |
| `default-instance` | Instance only; always prompts user to choose between default Figma instance and HTML/CSS clone. | The Figma component exists but the prop surface is too sparse, too rich, or too data-shaped to map mechanically (e.g. HTable, HTree). |
| `fallback-only` | `findRegisteredMapping` returns `null`. The source walker recurses and the plugin renders the subtree via the HTML clone path. | No Figma counterpart exists, or the Vue component is composable-only (HForm). |

Two signals carried back to the plugin on `MappingHint`:

- `mode` — locked at registry author time.
- `coverage` — computed at lookup time. `'full'` iff every Vue prop on the captured node has a matching `PropMapping`. Otherwise `'partial'`, which triggers the prompt even in `full` mode.

## Adding a `full` entry — recipe

1. **Find the Figma component key.** From the spike plugin or from a fresh `figma-remote-mcp` round trip: `mcp__figma-remote-mcp__get_metadata` on the HDS Components file, then walk to the component. Capture `key`, `properties` (variants + slots).
2. **Read the codebase contract.** `.claude/skills/holistics-ds/references/components/<name>.md` is the authoritative Vue prop list. Cross-reference each Vue prop to a Figma property.
3. **Author a `ComponentMapEntry`.** Pick `mappingMode: 'full'`. For each Vue prop, pick a `PropMapping` kind:

| Vue prop shape | PropMapping kind |
|---|---|
| Enum of strings → VARIANT | `variant` (add a `values` translator if the strings differ) |
| Free-form string → TEXT slot | `text` |
| Boolean → BOOLEAN slot | `boolean` |
| Boolean → VARIANT True/False | `variant` with `values: BOOL_VARIANT_VALUES` |
| Conditional presence (prop defined → variant flips) | `presence` |
| Icon name string → INSTANCE_SWAP slot | `icon-swap` with `iconLibraryKeyByName: HDS_ICON_LIBRARY` |

4. **Order matters.** Mappings on the same `figmaProperty` apply in order — later mappings overwrite earlier ones. HButton uses this to make `disabled: true` win over `active: true` on the `State` variant.
5. **List in `notes` what you didn't map.** Vue props with no Figma counterpart (e.g. HButton `loading`) stay listed for future readers and are surfaced to the user via `coverage: 'partial'`.

## Variant translator drift (R4)

Figma variant values do not match Vue prop values mechanically:

| Vue value | Figma value | Component |
|---|---|---|
| `primary-highlight` | `Primary/Highlight` | HButton, HSplitButton |
| `info-primary` | `Primary/Info` | HBadge (note the reversed order vs HButton) |
| `warning-primary` | `Primar/Warning` | HBadge (Figma source typo — keep as-is) |
| `sm` / `md` / `lg` | `sm - 300` / `md - 600` / ... | HModal (pixel suffix; translator deferred) |
| `sm` / `md` / `lg` | `sm (20rem)` / ... | HDrawer (rem suffix; translator deferred) |
| `xs` / `sm` / `md` / `lg` | `sm - 24` / `md - 32` / ... | HAvatar (numeric suffix; translator deferred) |

Each component needs its own `values` dict. Shared dicts (`BUTTON_TYPE_VALUES`, `BADGE_TYPE_VALUES`, `THEME_LIGHT_DARK_VALUES`, `BOOL_VARIANT_VALUES`) sit at the top of the registry file.

## Slot suffix handling

Figma slot identifiers carry a `#NN:NN` suffix (e.g. `Label#26730:2255`). The registry stores only the human-readable name (`Label`). The Figma plugin resolves the suffix at runtime by walking `instance.componentProperties`. Always include the `↳` arrow character when it appears in the Figma source — Figma reports the property name verbatim including the arrow.

## Icon swap

`HDS_ICON_LIBRARY` in `hds-icon-library.ts` ships 444 (name → key) tuples generated from the phase 1 spike. Pass the same reference to every `icon-swap` mapping in components that use HDS icons (HButton, HBadge, etc.). When HDS publishes new icons, regenerate the file from a fresh `mcp__figma-remote-mcp` capture of the `😀 ICONS` page.

## HIcon — special case

HIcon's `figmaKey` is a sentinel string `'__icon_by_name__'`. `findRegisteredMapping` detects the sentinel and re-resolves through `HDS_ICON_LIBRARY[name]`. Validator enforces that no other entry uses this sentinel.

## HSelect / HTabs subcomponent disambiguation (open)

A single Vue component can render multiple Figma components depending on its state (HSelect → `Select / Trigger` when closed, `Select / Option` for each visible row). Both entries live in the registry; the first match wins at lookup time. The source pipeline is expected to refine this using `data-hui-comp` / `data-hui-key` attributes shipped by HDS internals — strategy deferred to phase 3.

## Sealed subtree invariant

When `findRegisteredMapping` returns a non-null hint, the source walker does NOT recurse into that subtree (`packet-validation.ts` enforces empty `children` when `mapping` is set). Nested content reaches Figma only via `slotOverrides` of type `'instance-swap'` — mode `'full'` only.

## Running the validator

```bash
pnpm --filter vue-agentation run validate-figma-map
```

Checks:

- No duplicate `(vueName, figmaSubcomponent)` pairs.
- `figmaKey` matches the `mappingMode` rules (empty for fallback-only, sentinel reserved for HIcon, non-empty otherwise).
- `propMap` is empty when mode is not `'full'`.
- Each `PropMapping` has the required shape per kind.
- `HDS_ICON_LIBRARY` keys look like Figma component-key hex strings.

## Adding a new HDS component (checklist)

1. New component lands in HDS Figma and codebase.
2. `figma-remote-mcp` capture or rerun phase 1 spike → get key + properties.
3. Edit `hds-component-map.ts` — append entry to `FULL_ENTRIES` / `DEFAULT_INSTANCE_ENTRIES` / `FALLBACK_ONLY_ENTRIES` as appropriate.
4. If icons are involved, ensure they're already in `HDS_ICON_LIBRARY` (or extend it).
5. Update `hds-component-map.spec.ts` with a smoke-test for the new entry.
6. `pnpm test` and `pnpm validate-figma-map` from this package.
7. PR.

## Open questions (deferred from spike)

- Container components with variant-encoded child counts (Avatar Group, Tag List, Breadcrumb) — what happens when the rendered child count exceeds the Figma variant cap?
- HFormField's `Input Type` INSTANCE_SWAP slot — wire to the captured input child, or emit label + input as siblings?
- HTabs per-tab labels — Figma containers expose `No. Tabs` only; no per-tab TEXT property.
- Canonical key for the duplicate `Select / Trigger` and `Select / Option` ComponentSets — pending HDS team confirmation.
- Default prompt highlight for HTable / HTree — "default Figma instance" vs "HTML clone" UX placement.
