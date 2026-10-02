# vue-agentation

The Agentation toolbar — an in-page feedback, inspect, and design-handoff overlay for Holistics prototypes. Self-contained Vue 3 package, no Holistics Design System imports.

## What it does

- **Inspect mode** — hover/click any element on the page, see its CSS box-model, computed styles, design tokens, and the Vue component tree it belongs to.
- **Multi-element handoff** — marquee-select related elements, label the selection, and produce a design-handoff packet ready to drop into the Holistics design handoff skill.
- **Production feedback** — reviewers leave inline annotations (text + element-bounded screenshot) on shipped previews, backed by a Cloudflare D1 store.
- **Copy to Figma** — emit a structured export packet so a paired Figma plugin (see [`packages/figma-holistics`](../figma-holistics)) can reconstruct the prototype as native Figma frames + HDS component instances.

## Copy to Figma flow

1. In any Holistics prototype, enter inspect mode on the Agentation toolbar.
2. Click an element. Optionally climb the Vue component breadcrumb chips to widen the selection.
3. Click **Copy to Figma** in the spec card footer.
4. Open the **Holistics Design** plugin in Figma (see `figma-holistics` for install instructions).
5. Click **Read from clipboard** → review any per-node prompts → confirm and render.

The packet is plain JSON on the clipboard (no envelope, no prelude). Mapped HDS components (HButton, HSelect, HBadge, etc.) render as Figma component instances with variant + slot overrides applied. Everything else renders via an HTML-clone fallback that preserves auto-layout, fills, gradients, drop shadows, fonts, and binds detected design tokens (Tailwind utilities like `bg-default`, `text-heading-page`, `shadow-md`) to published HDS Variables and Styles.

The source pipeline only emits packets from Holistics-internal prototype pages — external Community installers of the Figma plugin have nothing to feed it.

## Local development

```
pnpm install
pnpm --filter vue-agentation test
pnpm --filter vue-agentation typecheck
```

Tests cover the figma-export packet schema, walker, clipboard format, HDS component registry, and the handoff design-system token recogniser.

## Semantic context for feedback

Prototype owners can attach semantic labels to annotations via `useAgentationContext` — see the top-level `CLAUDE.md` for examples.
