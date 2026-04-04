// =============================================================================
// Cursor Override Composable
// =============================================================================
//
// Injects a <style> element that overrides cursors on page elements when the
// toolbar is active: crosshair for most elements, text cursor for text elements.
// Ported from React source ~lines 1793-1827.
//

import { watch, onUnmounted } from 'vue'
import type { Ref } from 'vue'

const STYLE_ID = 'feedback-cursor-styles'

const TEXT_ELEMENTS_SELECTOR = [
  'p', 'span', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'li', 'td', 'th', 'label', 'blockquote', 'figcaption',
  'caption', 'legend', 'dt', 'dd', 'pre', 'code',
  'em', 'strong', 'b', 'i', 'u', 's', 'a',
  'time', 'address', 'cite', 'q', 'abbr', 'dfn',
  'mark', 'small', 'sub', 'sup', '[contenteditable]',
].join(', ')

const NOT_AGENTATION = ':not([data-agentation-root]):not([data-agentation-root] *)'

export function useCursorOverride(isActive: Ref<boolean>) {
  function inject() {
    if (typeof document === 'undefined') return
    if (document.getElementById(STYLE_ID)) return

    const style = document.createElement('style')
    style.id = STYLE_ID
    style.textContent = `
      body ${NOT_AGENTATION} {
        cursor: crosshair !important;
      }
      body :is(${TEXT_ELEMENTS_SELECTOR})${NOT_AGENTATION} {
        cursor: text !important;
      }
    `
    document.head.appendChild(style)
  }

  function remove() {
    document.getElementById(STYLE_ID)?.remove()
  }

  watch(isActive, (active) => {
    if (active) {
      inject()
    } else {
      remove()
    }
  }, { immediate: true })

  onUnmounted(remove)
}
