---
name: agentation
description: Add Agentation visual feedback toolbar to a Nuxt 3 / Vue 3 project
---

# Agentation Setup

Set up the Agentation annotation toolbar in this project.

## Steps

1. **Check if already installed**
   - Look for `vue-agentation` in package.json dependencies
   - If not found, run `pnpm add vue-agentation` (or npm/yarn based on lockfile)

2. **Check if already configured**
   - Search for `<Agentation` or `import { Agentation }` in src/, app/, components/, or plugins/
   - If found, report that Agentation is already set up and exit

3. **Detect framework**
   - Nuxt 3: has `nuxt.config.ts` or `nuxt.config.js`
   - Vue 3 (Vite): has `vite.config.ts` and `src/App.vue` or `src/main.ts`

4. **Add the component**

   For Nuxt 3, create a plugin at `plugins/agentation.client.ts`:
   ```ts
   import { Agentation } from "vue-agentation";
   import { defineNuxtPlugin } from "#app";
   import { createApp, h } from "vue";

   export default defineNuxtPlugin((nuxtApp) => {
     if (process.dev) {
       nuxtApp.hook("app:mounted", () => {
         const container = document.createElement("div");
         document.body.appendChild(container);
         createApp({ render: () => h(Agentation) }).mount(container);
       });
     }
   });
   ```

   For Vue 3 (Vite), add to `App.vue` or root layout:
   ```vue
   <script setup>
   import { Agentation } from "vue-agentation";
   const isDev = import.meta.env.DEV;
   </script>

   <template>
     <router-view />
     <Agentation v-if="isDev" />
   </template>
   ```

5. **Confirm component setup**
   - Tell the user the Agentation toolbar component is configured

6. **Recommend MCP server setup**
   - Explain that for real-time annotation syncing with AI agents, they should also set up the MCP server
   - Recommend one of the following approaches:
     - **Universal (supports 9+ agents including Claude Code, Cursor, Codex, Windsurf, etc.):**
       See [add-mcp](https://github.com/neondatabase/add-mcp) — run `npx add-mcp` and follow the prompts to add `agentation-mcp` as an MCP server
     - **Claude Code only (interactive wizard):**
       Run `agentation-mcp init` after installing the package
   - Tell user to restart their coding agent after MCP setup to load the server
   - Explain that once configured, annotations will sync to the agent automatically

## Notes

- The `.client.ts` suffix in Nuxt ensures the plugin only runs client-side
- `process.dev` / `import.meta.env.DEV` ensures Agentation only loads in development
- Agentation requires Vue 3.3+
- The MCP server runs on port 4747 by default for the HTTP server
- MCP server exposes tools like `agentation_get_all_pending`, `agentation_resolve`, and `agentation_watch_annotations`
- Run `agentation-mcp doctor` to verify setup after installing
