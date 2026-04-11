// =============================================================================
// URL Handoff Composable — Syncs measurement mode to ?handoff=true URL param
// =============================================================================

import { watch, onMounted } from 'vue'
import type { Ref } from 'vue'
import type { AgentationMode } from '../extension-api'

export function useUrlHandoff(options: {
  mode: Ref<AgentationMode>
  setMode: (m: AgentationMode) => void
}) {
  const { mode, setMode } = options

  // Check URL on mount
  onMounted(() => {
    if (typeof window === 'undefined') return
    const params = new URLSearchParams(window.location.search)
    if (params.get('handoff') === 'true') {
      setMode('measurement')
    }
  })

  // Sync mode to URL
  watch(mode, (m) => {
    if (typeof window === 'undefined') return
    const url = new URL(window.location.href)
    if (m === 'measurement') {
      url.searchParams.set('handoff', 'true')
    } else {
      url.searchParams.delete('handoff')
    }
    window.history.replaceState({}, '', url.toString())
  })

  function getShareableLink(): string {
    const url = new URL(window.location.href)
    url.searchParams.set('handoff', 'true')
    return url.toString()
  }

  return { getShareableLink }
}
