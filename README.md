# Agentation

A visual feedback toolbar for Vue apps, and a Chrome/Brave extension that mounts it on any page.

| Package | Contents |
|---|---|
| `packages/vue-agentation` | The toolbar, inspect panel, Draw mode, handoff and feedback overlay. Ships as TypeScript source. Also holds the Agentation skills (`skills/`) and the MCP server (`mcp/`). |
| `packages/agentation-extension` | The browser extension. Builds `dist/page.js`, which the BB `agentation-draw` plugin also loads. |

## Commands

```sh
pnpm install           # needs NPM_TOKEN with read:packages for @holistics/configs
pnpm test              # vitest
pnpm typecheck         # vue-tsc
pnpm build:extension   # packages/agentation-extension/dist
pnpm dev:extension     # rebuild the extension on change
```

## Use in another app

The prototypes repo installs the toolbar as a pnpm git dependency, pinned to a tag:

```json
"vue-agentation": "github:thangkimle/agentation#v0.1.0&path:/packages/vue-agentation"
```

To develop against a local checkout, run `pnpm link <path-to-agentation>/packages/vue-agentation` in that app, and `pnpm unlink vue-agentation` when done.

## History

This repository was split from the `agentation` branch of holistics/prototypes, with history kept for the two packages. Prototype code stays in that repository.
