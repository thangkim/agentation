// =============================================================================
// Figma export — Packet validation
//
// The plugin mirrors this same validator on its side. Returns a structured
// rejection reason so the plugin can surface "Invalid packet — update the
// plugin" with diagnostic context, rather than silently coercing bad input.
// =============================================================================

import { FIGMA_EXPORT_LIMITS } from './limits'
import type { FigmaExportNode, FigmaExportPacket } from './types'

export type ValidationResult =
  | { ok: true }
  | { ok: false; reason: string }

type Dict = Record<string, unknown>

export function validateFigmaExportPacket(input: unknown): ValidationResult {
  if (!isDict(input)) return fail('packet is not an object')
  if (input.kind !== 'agentation-figma-export-packet') {
    return fail(`expected kind 'agentation-figma-export-packet', got ${stringify(input.kind)}`)
  }
  if (typeof input.id !== 'string' || !input.id) return fail('id is missing or empty')
  if (typeof input.generatedAt !== 'number' || !Number.isFinite(input.generatedAt)) {
    return fail('generatedAt is missing or not a finite number')
  }
  const pageResult = validatePage(input.page)
  if (!pageResult.ok) return pageResult
  if (!isDict(input.root)) return fail('root node is missing or not an object')

  let nodeCount = 0
  const rootResult = validateNode(input.root, 1, () => ++nodeCount)
  if (!rootResult.ok) return rootResult
  if (nodeCount > FIGMA_EXPORT_LIMITS.nodesMax) {
    return fail(`tree has ${nodeCount} nodes (limit ${FIGMA_EXPORT_LIMITS.nodesMax})`)
  }

  if (input.semanticContext !== undefined && !isStringRecord(input.semanticContext)) {
    return fail('semanticContext must be a string-to-string map when present')
  }

  if (input.pagePreview !== undefined) {
    const previewResult = validateImage(input.pagePreview, 'pagePreview')
    if (!previewResult.ok) return previewResult
  }

  const packetBytes = approxByteLength(input)
  if (packetBytes > FIGMA_EXPORT_LIMITS.packetBytesMax) {
    return fail(`packet is ${packetBytes} bytes (limit ${FIGMA_EXPORT_LIMITS.packetBytesMax})`)
  }

  return { ok: true }
}

function validatePage(input: unknown): ValidationResult {
  if (!isDict(input)) return fail('page is missing or not an object')
  if (typeof input.pathname !== 'string') return fail('page.pathname must be a string')
  if (!isDict(input.viewport)) return fail('page.viewport is missing or not an object')
  if (typeof input.viewport.width !== 'number' || typeof input.viewport.height !== 'number') {
    return fail('page.viewport.width and height must be numbers')
  }
  return { ok: true }
}

function validateNode(input: unknown, depth: number, tick: () => number): ValidationResult {
  if (!isDict(input)) return fail(`node at depth ${depth} is not an object`)
  if (depth > FIGMA_EXPORT_LIMITS.depthMax) {
    return fail(`tree depth ${depth} exceeds limit ${FIGMA_EXPORT_LIMITS.depthMax}`)
  }
  tick()

  if (typeof input.id !== 'string' || !input.id) return fail(`node at depth ${depth}: id missing`)
  if (typeof input.tag !== 'string' || !input.tag) return fail(`node ${input.id}: tag missing`)
  if (!isRect(input.rect)) return fail(`node ${input.id}: rect malformed`)
  // `computed` is optional now — the source pipeline omits it on always-instance
  // mapped nodes (mode: 'full' + coverage: 'full') because the plugin never
  // reads it for those. Validate the shape only when present.
  if (input.computed !== undefined && !isDict(input.computed)) {
    return fail(`node ${input.id}: computed styles malformed`)
  }

  if (input.text !== undefined) {
    if (typeof input.text !== 'string') return fail(`node ${input.id}: text must be a string`)
    if (input.text.length > FIGMA_EXPORT_LIMITS.textMax) {
      return fail(`node ${input.id}: text length ${input.text.length} exceeds limit ${FIGMA_EXPORT_LIMITS.textMax}`)
    }
  }

  if (input.richText !== undefined) {
    const rtResult = validateRichText(input.richText, String(input.id))
    if (!rtResult.ok) return rtResult
  }

  if (input.image !== undefined) {
    const imageResult = validateImage(input.image, `node ${input.id}.image`)
    if (!imageResult.ok) return imageResult
  }

  if (input.svgSource !== undefined) {
    if (typeof input.svgSource !== 'string') return fail(`node ${input.id}: svgSource must be a string`)
    if (input.svgSource.length > FIGMA_EXPORT_LIMITS.svgMax) {
      return fail(`node ${input.id}: svgSource length ${input.svgSource.length} exceeds limit ${FIGMA_EXPORT_LIMITS.svgMax}`)
    }
  }

  if (input.imageSrc !== undefined) {
    if (typeof input.imageSrc !== 'string') return fail(`node ${input.id}: imageSrc must be a string`)
  }

  if (input.mapping !== undefined) {
    const mappingResult = validateMapping(input.mapping, String(input.id))
    if (!mappingResult.ok) return mappingResult
    // Mapped nodes are NOT sealed (Phase 1.2). The walker emits the mapping
    // hint AND walks the subtree so the plugin can fall back to a clone when
    // the user picks html-clone over instance. Children + mapping coexist.
  }

  const children = input.children
  if (!Array.isArray(children)) return fail(`node ${input.id}: children must be an array`)
  for (const child of children) {
    const childResult = validateNode(child, depth + 1, tick)
    if (!childResult.ok) return childResult
  }
  return { ok: true }
}

function validateMapping(input: unknown, nodeId: string): ValidationResult {
  if (!isDict(input)) return fail(`node ${nodeId}: mapping must be an object`)
  if (typeof input.figmaKey !== 'string' || !input.figmaKey) {
    return fail(`node ${nodeId}: mapping.figmaKey missing`)
  }
  if (input.mode !== 'full' && input.mode !== 'default-instance') {
    return fail(`node ${nodeId}: mapping.mode must be 'full' or 'default-instance'`)
  }
  if (input.coverage !== 'full' && input.coverage !== 'partial') {
    return fail(`node ${nodeId}: mapping.coverage must be 'full' or 'partial'`)
  }
  if (input.instanceSize !== undefined) {
    if (!isDict(input.instanceSize)) {
      return fail(`node ${nodeId}: mapping.instanceSize must be an object`)
    }
    // Per-axis optional: omit an axis to keep the master's intrinsic size on
    // that axis (Menu Container sets only `w`; HIcon sets both). When set,
    // each axis must be a positive number — undefined means "skip this axis".
    const { w, h } = input.instanceSize
    if (w !== undefined && typeof w !== 'number') {
      return fail(`node ${nodeId}: mapping.instanceSize.w must be a number when set`)
    }
    if (h !== undefined && typeof h !== 'number') {
      return fail(`node ${nodeId}: mapping.instanceSize.h must be a number when set`)
    }
    if (w === undefined && h === undefined) {
      return fail(`node ${nodeId}: mapping.instanceSize requires at least one of w/h`)
    }
  }
  if (input.nestedOverrides !== undefined) {
    if (!Array.isArray(input.nestedOverrides)) {
      return fail(`node ${nodeId}: mapping.nestedOverrides must be an array`)
    }
    for (let i = 0; i < input.nestedOverrides.length; i++) {
      const n = input.nestedOverrides[i]
      if (!isDict(n)) return fail(`node ${nodeId}: nestedOverrides[${i}] must be an object`)
      if (typeof n.layerName !== 'string' || n.layerName.length === 0) {
        return fail(`node ${nodeId}: nestedOverrides[${i}].layerName must be a non-empty string`)
      }
    }
  }
  return { ok: true }
}

function validateImage(input: unknown, label: string): ValidationResult {
  if (!isDict(input)) return fail(`${label} must be an object`)
  if (typeof input.mimeType !== 'string' || !input.mimeType) return fail(`${label}.mimeType missing`)
  if (typeof input.data !== 'string' || !input.data) return fail(`${label}.data missing`)
  const bytes = approxBase64Bytes(input.data)
  if (bytes > FIGMA_EXPORT_LIMITS.imageBytesMax) {
    return fail(`${label} is ~${bytes} bytes (limit ${FIGMA_EXPORT_LIMITS.imageBytesMax})`)
  }
  return { ok: true }
}

function isDict(input: unknown): input is Dict {
  return typeof input === 'object' && input !== null && !Array.isArray(input)
}

function isStringRecord(input: unknown): input is Record<string, string> {
  if (!isDict(input)) return false
  for (const value of Object.values(input)) {
    if (typeof value !== 'string') return false
  }
  return true
}

function isRect(input: unknown): input is FigmaExportNode['rect'] {
  return (
    isDict(input) &&
    typeof input.x === 'number' &&
    typeof input.y === 'number' &&
    typeof input.w === 'number' &&
    typeof input.h === 'number'
  )
}

function fail(reason: string): { ok: false; reason: string } {
  return { ok: false, reason }
}

function stringify(value: unknown): string {
  if (typeof value === 'string') return `'${value}'`
  if (value === null) return 'null'
  if (value === undefined) return 'undefined'
  return String(value)
}

/** Shallow shape check for richText. Nested segment / line text validation is
 *  permissive: we verify the discriminant + array shapes but trust the walker
 *  to produce conforming computed styles inside. */
function validateRichText(input: unknown, nodeId: string): ValidationResult {
  if (!isDict(input)) return fail(`node ${nodeId}: richText must be an object`)
  const kind = input.kind
  if (kind !== 'segments' && kind !== 'lines') {
    return fail(`node ${nodeId}: richText.kind must be 'segments' or 'lines'`)
  }
  if (kind === 'segments') {
    if (!Array.isArray(input.segments)) {
      return fail(`node ${nodeId}: richText.segments must be an array`)
    }
    for (const s of input.segments) {
      if (!isDict(s)) return fail(`node ${nodeId}: segment must be an object`)
      if (typeof s.text !== 'string') {
        return fail(`node ${nodeId}: segment.text must be a string`)
      }
      if (s.computed !== undefined && !isDict(s.computed)) {
        return fail(`node ${nodeId}: segment.computed must be an object`)
      }
    }
    return { ok: true }
  }
  if (!Array.isArray(input.lines)) {
    return fail(`node ${nodeId}: richText.lines must be an array`)
  }
  for (const line of input.lines) {
    if (!isDict(line)) return fail(`node ${nodeId}: line must be an object`)
    if (!isRect(line.rect)) return fail(`node ${nodeId}: line.rect malformed`)
    if (!Array.isArray(line.items)) {
      return fail(`node ${nodeId}: line.items must be an array`)
    }
  }
  return { ok: true }
}

/** Base64 → byte length (ignores padding nuance — close enough for cap checks). */
function approxBase64Bytes(data: string): number {
  return Math.floor((data.length * 3) / 4)
}

/** Serialize-and-measure. Used for the overall packet-byte cap. */
function approxByteLength(packet: unknown): number {
  try {
    return JSON.stringify(packet).length
  }
  catch {
    return Number.POSITIVE_INFINITY
  }
}

export type { FigmaExportPacket }
