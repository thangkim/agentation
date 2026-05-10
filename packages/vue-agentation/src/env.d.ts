/// <reference types="vite/client" />

// Optional peer dependency — dynamic import with fallback
declare module 'modern-screenshot' {
  export function domToCanvas(
    node: Node,
    options?: Record<string, unknown>,
  ): Promise<HTMLCanvasElement>
}

// Optional dev-only dep — provided by the host app's Vite config in dev,
// dynamically imported at runtime. Declared here so vue-tsc can type-check
// the source without the package being a direct workspace dep.
declare module 'vite-plugin-vue-tracer/client/record' {
  export interface TracerTrace {
    pos?: [string, number, number?]
    name?: string
    fullpath?: string
  }
  export function findTraceFromElement(el: HTMLElement | EventTarget | null): TracerTrace | null | undefined
}

interface ImportMeta {
  readonly hot?: { readonly data: Record<string, unknown> } & Record<string, unknown>
}
