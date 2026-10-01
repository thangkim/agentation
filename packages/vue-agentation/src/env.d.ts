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

// @holistics/configs ships its generated token maps as untyped .mjs
declare module '@holistics/configs/tokens/tailwind.tokens.mjs' {
  type ColorMap = Record<string, string>
  export const baseColors: Record<string, string | Record<string, string>>
  export const backgroundColors: ColorMap
  export const borderColors: ColorMap
  export const iconColors: ColorMap
  export const textColors: ColorMap
  export const logoColors: ColorMap
  export const focusRingColors: ColorMap
}
