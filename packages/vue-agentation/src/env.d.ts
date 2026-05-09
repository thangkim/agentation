/// <reference types="vite/client" />

// Optional peer dependency — dynamic import with fallback
declare module 'modern-screenshot' {
  export function domToCanvas(
    node: Node,
    options?: Record<string, unknown>,
  ): Promise<HTMLCanvasElement>
}

