---
name: agentation-handoff
description: Use when the input is an Agentation handoff packet (kind="agentation-handoff-packet"), when turning prototype annotations into a handoff, or when writing handoff files to the paths the Agentation toolbar reads.
allowed-tools: Read, Write, Edit, Glob, Grep, Skill, AskUserQuestion
---

# Agentation handoff

Convert an Agentation packet into an implementation-ready handoff and write the canonical files and runtime mirrors used by `packages/vue-agentation`.

This package-local skill owns the packet contract, privacy boundary, and runtime paths. The global `design-handoff` skill may improve drafting when installed, but it is optional: this workflow remains usable from its bundled references and templates alone.

## 1. Validate and extract

- Require `version: 1` and `kind: "agentation-handoff-packet"`. Name the invalid field and stop rather than partially converting the packet.
- Extract `page.pathname`, viewport, notes grouped by section type, and each element's name, component, and tokens.
- Read `references/packet-shape.md` and preserve section bodies verbatim.
- Do not include `textContent` unless the packet contains it and the user explicitly confirms its use.

## 2. Route notes into the handoff

Read `references/section-to-doc-mapping.md`. Use one flow per page by default and confirm before splitting one packet into multiple handoffs.

Draft from `templates/handoff-template.md`, omitting empty sections. Always include measurements and the component pick-list. Include new assets and open questions when the packet contains them. `templates/qa-checklist.template.md` supplies the matching verification structure.

If global `design-handoff` is available, load it for deeper interviewing and drafting patterns. Do not make it a prerequisite.

## 3. Emit interoperable acceptance criteria

Read `references/acceptance-criteria-v1.md` and include the `holistics-acceptance-criteria:v1` table. Cite the Agentation note or element context behind each criterion.

- Packet-stated behavior is `sourced`.
- Behavior inferred to make a note implementable is `inferred` and `proposed` until the user approves it.
- Never invent an Agentation-specific acceptance format.

## 4. Confirm and write

Before writing, show the pathname, slug, output paths, and whether existing files will be overwritten. Obtain confirmation.

Read `references/output-conventions.md`, enforce its path-safety checks, and write:

| Path | Purpose |
|---|---|
| `docs/handoff/{date}-{slug}.md` | Canonical human-owned handoff |
| `docs/handoff/.packets/{slug}.json` | Canonical packet archive |
| `public/handoff/{slug}.md` | Runtime handoff mirror; never date-prefixed |
| `public/handoff/.packets/{slug}.json` | Runtime packet mirror |

The public files ship in the built site. Treat packet text and box-model content as potentially sensitive. Report all four written paths and every proposed assumption that still needs approval.

## Related skills

- `design-handoff`: portable handoff from a PRD, Figma source, or prototype without an Agentation packet
- `design-qa`: verify an implementation against the resulting handoff
- `agentation-feedback`: attach semantic context labels to production-feedback annotations
