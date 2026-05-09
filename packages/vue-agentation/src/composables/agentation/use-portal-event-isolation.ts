import { ref, onMounted, onUnmounted } from 'vue'

/**
 * Stops mousedown/click/pointerdown bubbling out of the portal root.
 * Prevents agentation toolbar interactions from leaking into the host page
 * (e.g. closing HDS floating-ui menus or focusing host inputs).
 */
export function usePortalEventIsolation() {
  const portalRef = ref<HTMLDivElement | null>(null)

  onMounted(() => {
    const stop = (e: Event) => {
      if (portalRef.value?.contains(e.target as Node)) {
        e.stopPropagation()
      }
    }
    const events = ['mousedown', 'click', 'pointerdown'] as const
    events.forEach(evt => document.body.addEventListener(evt, stop))
    onUnmounted(() => {
      events.forEach(evt => document.body.removeEventListener(evt, stop))
    })
  })

  return { portalRef }
}
