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

The prototypes repo keeps a synced copy of both packages under `packages/`, so its builds and installs need no access to this private repository. `agentation-source.json` there records the tag and commit the copy came from.

To ship a change to prototypes:

1. Merge it to `master` here and tag a release (`git tag vX.Y.Z && git push --tags`).
2. In the prototypes repo, run `node scripts/sync-agentation.mjs vX.Y.Z`, then `pnpm install`.
3. Commit the two packages, `agentation-source.json` and `pnpm-lock.yaml` together.

Never edit the copy in prototypes: the next sync overwrites it.

## History

This repository was split from the `agentation` branch of holistics/prototypes, with history kept for the two packages. Prototype code stays in that repository.
