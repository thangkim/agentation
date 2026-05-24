// =============================================================================
// SVG scrubber — strips constructs Figma's createNodeFromSvg rejects.
//
// Figma's parser silently produces an empty placeholder frame when given:
//   - <style> blocks (CSS rules don't apply to Figma's static SVG import)
//   - <foreignObject> (HTML inside SVG, not Figma's SVG-only renderer)
//   - <filter> / filter="…" (Figma has no SVG filter primitives)
//
// Pure-string regex transforms — zero-dep, browser-runnable from inside the
// walker. Targets the common HDS icon shapes; not hardened against
// adversarial SVGs (the destination Figma parser handles that further).
// =============================================================================

export function scrubSvgForFigma(xml: string): string {
  let out = xml
  // <style>...</style> blocks
  out = out.replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '')
  // <foreignObject>...</foreignObject> AND self-closing
  out = out.replace(/<foreignObject\b[^>]*>[\s\S]*?<\/foreignObject>/gi, '')
  out = out.replace(/<foreignObject\b[^/>]*\/>/gi, '')
  // <filter>...</filter> AND self-closing
  out = out.replace(/<filter\b[^>]*>[\s\S]*?<\/filter>/gi, '')
  out = out.replace(/<filter\b[^/>]*\/>/gi, '')
  // filter="…" / filter='…' attributes on any element
  out = out.replace(/\sfilter\s*=\s*"[^"]*"/gi, '')
  out = out.replace(/\sfilter\s*=\s*'[^']*'/gi, '')
  return out
}
