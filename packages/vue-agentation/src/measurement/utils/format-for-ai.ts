// =============================================================================
// Format for AI — Prepares measurement data + annotations for handoff skill
// =============================================================================

import type { MeasurementExport } from '../types'

/**
 * Combines measurement export data with annotation output into a single
 * AI-consumable prompt block. Used by the /holistics-handoff CLI skill.
 */
export function formatForAI(
  measurementExport: MeasurementExport,
  annotationsOutput?: string,
): string {
  let output = '# Handoff Data\n\n'
  output += `**Page:** ${measurementExport.page}\n`
  output += `**Timestamp:** ${new Date(measurementExport.timestamp).toISOString()}\n\n`

  // Measurements
  if (measurementExport.measurements.length > 0) {
    output += '## Measurements\n\n'
    output += '| # | Element | Component | Size | Position | Content |\n'
    output += '|---|---------|-----------|------|----------|---------|\n'
    measurementExport.measurements.forEach((m, i) => {
      const content = m.textContent
        ? `"${m.textContent.slice(0, 50)}${m.textContent.length > 50 ? '...' : ''}"`
        : '—'
      output += `| ${i + 1} | \`${m.elementType}\` | \`${m.componentPath || '—'}\` | ${Math.round(m.rect.width)}x${Math.round(m.rect.height)} | (${Math.round(m.rect.left)}, ${Math.round(m.rect.top)}) | ${content} |\n`
    })
    output += '\n'
  }

  // Guides
  if (measurementExport.guides.length > 0) {
    output += '## Guides\n\n'
    for (const g of measurementExport.guides) {
      output += `- ${g.orientation} guide at ${g.position}px\n`
    }
    output += '\n'
  }

  // Distances
  if (measurementExport.distances.length > 0) {
    output += '## Distances\n\n'
    for (const d of measurementExport.distances) {
      output += `- ${d.from} → ${d.to}: **${d.distance}px** (${d.axis}-axis)\n`
    }
    output += '\n'
  }

  // Annotations
  if (annotationsOutput) {
    output += '## Annotations\n\n'
    output += annotationsOutput + '\n\n'
  }

  // JSON export (machine-readable)
  output += '## Raw JSON\n\n'
  output += '```json\n'
  output += JSON.stringify(measurementExport, null, 2)
  output += '\n```\n'

  return output
}
