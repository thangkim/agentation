// The toolbar optionally imports vite-plugin-vue-tracer for exact source lines.
// The prototype app's Vite config provides it; the Holistics app doesn't, so
// the extension resolves it here and the toolbar falls back to the
// __vueParentComponent.__file path Vue sets in dev builds.
export function findTraceFromElement(): null {
  return null
}
