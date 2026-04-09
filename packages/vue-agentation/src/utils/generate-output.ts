import type { Annotation } from '../types'

// Output detail levels and component detection modes
export type OutputDetailLevel = 'compact' | 'standard' | 'detailed' | 'forensic'
export type VueComponentMode = 'off' | 'filtered' | 'smart' | 'all'

export const OUTPUT_TO_VUE_MODE: Record<OutputDetailLevel, VueComponentMode> = {
  compact: 'off',
  standard: 'filtered',
  detailed: 'smart',
  forensic: 'all',
}

export const OUTPUT_DETAIL_OPTIONS: {
  value: OutputDetailLevel
  label: string
  description?: string
}[] = [
  { value: 'compact', label: 'Compact', description: 'No Vue component data' },
  { value: 'standard', label: 'Standard', description: 'User components, hides internals' },
  { value: 'detailed', label: 'Focused', description: 'Only CSS-correlated components' },
  { value: 'forensic', label: 'Forensic', description: 'All components + debug info' },
]

export type CssChangeSummary = {
  selector: string
  property: string
  oldValue: string
  newValue: string
}

export function generateOutput(
  annotations: Annotation[],
  pathname: string,
  detailLevel: OutputDetailLevel = 'standard',
  cssChanges?: CssChangeSummary[],
): string {
  if (annotations.length === 0 && (!cssChanges || cssChanges.length === 0)) return ''

  const viewport =
    typeof window !== 'undefined'
      ? `${window.innerWidth}×${window.innerHeight}`
      : 'unknown'

  let output = `## Page Feedback: ${pathname}\n`
  const formatChangeLabel = (changes?: Array<{ property: string; value: string }>) =>
    changes?.some((change) => change.property === 'textContent') ? 'Changes' : 'CSS Changes'

  if (detailLevel === 'forensic') {
    output += `\n**Environment:**\n`
    output += `- Viewport: ${viewport}\n`
    if (typeof window !== 'undefined') {
      output += `- URL: ${window.location.href}\n`
      output += `- User Agent: ${navigator.userAgent}\n`
      output += `- Timestamp: ${new Date().toISOString()}\n`
      output += `- Device Pixel Ratio: ${window.devicePixelRatio}\n`
    }
    output += `\n---\n`
  } else if (detailLevel !== 'compact') {
    output += `**Viewport:** ${viewport}\n`
  }
  output += '\n'

  annotations.forEach((a, i) => {
    if (detailLevel === 'compact') {
      output += `${i + 1}. **${a.element}**${a.sourceFile ? ` (${a.sourceFile})` : ''}: ${a.comment}`
      if (a.selectedText) {
        output += ` (re: "${a.selectedText.slice(0, 30)}${a.selectedText.length > 30 ? '...' : ''}")`
      }
      if (a.cssChanges?.length) {
        output += ` [CSS: ${a.cssChanges.map(c => `${c.property}:${c.value}`).join(', ')}]`
      }
      output += '\n'
    } else if (detailLevel === 'forensic') {
      output += `### ${i + 1}. ${a.element}\n`
      if (a.isMultiSelect && a.fullPath) {
        output += `*Forensic data shown for first element of selection*\n`
      }
      if (a.fullPath) {
        output += `**Full DOM Path:** ${a.fullPath}\n`
      }
      if (a.cssClasses) {
        output += `**CSS Classes:** ${a.cssClasses}\n`
      }
      if (a.boundingBox) {
        output += `**Position:** x:${Math.round(a.boundingBox.x)}, y:${Math.round(a.boundingBox.y)} (${Math.round(a.boundingBox.width)}×${Math.round(a.boundingBox.height)}px)\n`
      }
      output += `**Annotation at:** ${a.x.toFixed(1)}% from left, ${Math.round(a.y)}px from top\n`
      if (a.selectedText) {
        output += `**Selected text:** "${a.selectedText}"\n`
      }
      if (a.nearbyText && !a.selectedText) {
        output += `**Context:** ${a.nearbyText.slice(0, 100)}\n`
      }
      if (a.computedStyles) {
        output += `**Computed Styles:** ${a.computedStyles}\n`
      }
      if (a.accessibility) {
        output += `**Accessibility:** ${a.accessibility}\n`
      }
      if (a.nearbyElements) {
        output += `**Nearby Elements:** ${a.nearbyElements}\n`
      }
      if (a.sourceFile) {
        output += `**Source:** ${a.sourceFile}\n`
      }
      if (a.vueComponents) {
        output += `**Vue:** ${a.vueComponents}\n`
      }
      output += `**Feedback:** ${a.comment}\n`
      if (a.cssChanges?.length) {
        output += `**${formatChangeLabel(a.cssChanges)}:** ${a.cssChanges.map(c => `${c.property}: ${c.value}`).join('; ')}\n`
      }
      output += '\n'
    } else {
      // standard and detailed
      output += `### ${i + 1}. ${a.element}\n`
      output += `**Location:** ${a.elementPath}\n`
      if (a.sourceFile) {
        output += `**Source:** ${a.sourceFile}\n`
      }
      if (a.vueComponents) {
        output += `**Vue:** ${a.vueComponents}\n`
      }
      if (detailLevel === 'detailed') {
        if (a.cssClasses) {
          output += `**Classes:** ${a.cssClasses}\n`
        }
        if (a.boundingBox) {
          output += `**Position:** ${Math.round(a.boundingBox.x)}px, ${Math.round(a.boundingBox.y)}px (${Math.round(a.boundingBox.width)}×${Math.round(a.boundingBox.height)}px)\n`
        }
      }
      if (a.selectedText) {
        output += `**Selected text:** "${a.selectedText}"\n`
      }
      if (detailLevel === 'detailed' && a.nearbyText && !a.selectedText) {
        output += `**Context:** ${a.nearbyText.slice(0, 100)}\n`
      }
      output += `**Feedback:** ${a.comment}\n`
      if (a.cssChanges?.length) {
        output += `**${formatChangeLabel(a.cssChanges)}:** ${a.cssChanges.map(c => `${c.property}: ${c.value}`).join('; ')}\n`
      }
      output += '\n'
    }
  })

  // Append CSS changes section if any were made via the Inspect panel
  if (cssChanges && cssChanges.length > 0) {
    output += '\n\n## CSS Changes\n'
    for (const change of cssChanges) {
      output += `- \`${change.selector}\`: ${change.property} \`${change.oldValue}\` → \`${change.newValue}\`\n`
    }
  }

  return output.trim()
}
