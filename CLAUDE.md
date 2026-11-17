# Agentation

This repository holds only Agentation: `packages/vue-agentation` (the toolbar, inspect panel, Draw
mode, handoff, feedback overlay, skills and MCP server) and `packages/agentation-extension` (the
browser extension). Prototype pages and app code live in holistics/prototypes, which keeps a synced,
read-only copy of both packages taken from a tag here.

Every Agentation change is made here. Never edit `packages/vue-agentation` or
`packages/agentation-extension` inside a prototypes checkout: the next sync overwrites the edit.

## Workflow

1. Branch from `master`, make the change, and merge it back through a pull request.
2. Before committing, run `pnpm test` and `pnpm typecheck`; when the extension changed, also run
   `pnpm build:extension`.
3. To try an unreleased change in the prototypes app, push the branch (the sync fetches from GitHub),
   run `pnpm sync:agentation <branch>` in a prototypes checkout and start `pnpm dev` there. Do not commit a branch sync; undo it
   with `git checkout -- agentation-source.json && pnpm sync:agentation`, which restores the recorded tag.
4. To ship to prototypes, tag a release on `master` (`git tag vX.Y.Z && git push origin vX.Y.Z`),
   then in prototypes run `pnpm sync:agentation vX.Y.Z` and `pnpm install`, and commit both
   packages, `agentation-source.json` and `pnpm-lock.yaml` together.

## Commands

```sh
pnpm install           # needs NPM_TOKEN with read:packages for @holistics/configs
pnpm test              # vitest
pnpm typecheck         # vue-tsc
pnpm build:extension   # packages/agentation-extension/dist
pnpm dev:extension     # rebuild the extension on change
```

## Extension bundle

The browser extension and the BB `agentation-draw` plugin both load
`packages/agentation-extension/dist/page.js` from a checkout of this repository. Rebuild it after
toolbar changes that should reach them. The BB plugin defaults to
`~/agentation/packages/agentation-extension/dist/page.js`; its bundle path setting must point at this
checkout instead.

## Constraints

- `vue-agentation` must not import from a host app (no `~/`, `#app` or Nuxt auto-imports). It runs
  inside the prototypes app and inside the extension on arbitrary pages.
- `@holistics/configs` is declared as an optional peer, but `src/handoff/design-system-context.ts`
  imports its tokens statically, so a host app must install it.
- The extension loads `vue-agentation` through `workspace:*`.
- The prototypes app imports a few files by path (`src/components/AgentationWithInspectPanel.vue`,
  `src/figma-export/hds-icon-library.ts`, `src/figma-export/hds-icon-name-aliases.ts`,
  `src/handoff/prod-paths.ts`), includes `mcp/` in its tsconfig, and links
  `skills/agentation-feedback` and `skills/agentation-handoff` into its `.claude/skills/`. Renaming
  or moving any of them breaks prototypes at the next sync.
