// The Holistics Design System: the vocabulary of the prototypes app, which loads
// Agentation without registering anything.

import { textColors, borderColors } from '@holistics/configs/tokens/tailwind.tokens.mjs'
import type { DesignSystem } from './types'

// Light-theme semantic names only — the dark-* variants belong to dark mode.
const lightKeys = (map: Record<string, string>) => Object.keys(map).filter(key => !key.startsWith('dark-'))

// Keep in sync with the @source inline() safelist in the prototypes app's tailwind.css.
export const HDS: DesignSystem = {
  name: 'hds',
  textStyles: [
    'heading-hero', 'heading-page', 'heading-section',
    'title-sm', 'title-xs', 'title-2xs',
    'body-sm', 'body-xs',
    'description-xs', 'description-2xs',
    'link-xs', 'link-2xs',
    'data-title', 'data-number',
    'code-xs', 'code-2xs',
  ].map(name => `text-${name}`),
  textColors: lightKeys(textColors).map(key => `text-${key}`),
  borderColors: lightKeys(borderColors).map(key => `border-${key}`),
  shadows: ['shadow-none', 'shadow-sm', 'shadow', 'shadow-md', 'shadow-lg', 'shadow-xl'],
  radii: ['none', 'sm', '', 'md', 'lg', 'full'],
  spacing: ['0', '0.5', '1', '1.5', '2', '2.5', '3', '4', '5', '6', '8', '10', '12', '16'],
  borderWidths: ['0', '', '2', '4'],
}
