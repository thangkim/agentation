// =============================================================================
// Agentation extension build
// =============================================================================
//
// One bundle: src/page.ts → dist/page.js (IIFE, Vue + vue-agentation inlined).
// public/ (manifest, bridge.js, background.js) is copied to dist as-is.
//
//   pnpm dev    rebuild on every save in this package or vue-agentation, and
//               write dist/build-stamp.json so the loaded extension reloads
//   pnpm build  one production build, no stamp
//

import { readdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import vue from '@vitejs/plugin-vue'

// Content scripts can't load the extracted CSS file into the page, so move every
// stylesheet into page.js; page.ts injects it on mount and removes it on unmount.
function inlineCss(): Plugin {
  return {
    name: 'agentation-inline-css',
    apply: 'build',
    enforce: 'post',
    generateBundle(_options, bundle) {
      const cssFiles = Object.values(bundle).filter(f => f.type === 'asset' && f.fileName.endsWith('.css'))
      const css = cssFiles.map(f => (f.type === 'asset' ? String(f.source) : '')).join('\n')
      for (const file of cssFiles) delete bundle[file.fileName]
      const page = Object.values(bundle).find(f => f.type === 'chunk' && f.fileName === 'page.js')
      if (page && page.type === 'chunk') {
        page.code = `globalThis.__AGENTATION_EXTENSION_CSS__ = ${JSON.stringify(css)};\n${page.code}`
      }
    },
  }
}

// Dev only: a new stamp after each rebuild tells bridge.js to reload. Vite
// copies public/ but doesn't watch it, so its files are added to the watch list.
function buildStamp(outDir: string, publicDir: string): Plugin {
  return {
    name: 'agentation-build-stamp',
    apply: 'build',
    buildStart() {
      for (const file of readdirSync(publicDir)) this.addWatchFile(resolve(publicDir, file))
    },
    // writeBundle runs only when the build succeeded; closeBundle also runs after
    // a failed rebuild, which would reload the browser into a missing page.js.
    writeBundle() {
      writeFileSync(resolve(outDir, 'build-stamp.json'), JSON.stringify({ id: Date.now().toString(36) }))
    },
  }
}

export default defineConfig(({ mode }) => {
  const isDev = mode === 'development'
  const outDir = resolve(__dirname, 'dist')
  const publicDir = resolve(__dirname, 'public')
  return {
    publicDir,
    plugins: [vue(), inlineCss(), ...(isDev ? [buildStamp(outDir, publicDir)] : [])],
    resolve: {
      alias: {
        'vite-plugin-vue-tracer/client/record': resolve(__dirname, 'src/stubs/vue-tracer-record.ts'),
      },
    },
    define: {
      'process.env.NODE_ENV': JSON.stringify(isDev ? 'development' : 'production'),
    },
    build: {
      outDir,
      emptyOutDir: true,
      // Chrome and Brave only: keep native CSS nesting instead of transpiling it
      target: 'chrome120',
      cssTarget: 'chrome120',
      // A separate .map keeps page.js small; DevTools fetches it on demand
      sourcemap: isDev,
      minify: !isDev,
      lib: {
        entry: resolve(__dirname, 'src/page.ts'),
        formats: ['iife'],
        name: 'AgentationExtension',
        fileName: () => 'page.js',
      },
      rollupOptions: {
        output: { inlineDynamicImports: true },
      },
      watch: isDev ? { exclude: ['**/dist/**', '**/node_modules/**'] } : null,
    },
  }
})
