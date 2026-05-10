// =============================================================================
// useFeedbackPolling
// =============================================================================
//
// Polls `adapter.listAnnotations(sessionId, { since })` at a configurable
// interval. Pauses when `document.hidden` is true so abandoned tabs don't
// drain the free-tier read budget.

import { onUnmounted, ref, watch, type Ref } from 'vue'

import type { Annotation } from '../types'
import type { PersistenceAdapter } from '../sync/adapter-types'

const DEFAULT_INTERVAL_MS = 8000
const MIN_INTERVAL_MS = 3000

export interface UseFeedbackPollingOptions {
  adapter: PersistenceAdapter
  sessionId: Ref<string | null>
  intervalMs?: number
  /** Called whenever a poll yields fresh annotations (already filtered by `since`). */
  onAnnotations: (annotations: Annotation[]) => void
}

export interface UseFeedbackPollingReturn {
  isPolling: Readonly<Ref<boolean>>
  isPaused: Readonly<Ref<boolean>>
  pollNow(): Promise<void>
  start(): void
  stop(): void
}

export function useFeedbackPolling(
  options: UseFeedbackPollingOptions,
): UseFeedbackPollingReturn {
  const interval = Math.max(MIN_INTERVAL_MS, options.intervalMs ?? DEFAULT_INTERVAL_MS)
  const isPolling = ref(false)
  const isPaused = ref(false)
  let timer: ReturnType<typeof setTimeout> | null = null
  let lastUpdatedAt: string | null = null
  let inflight: Promise<void> | null = null

  function maxUpdatedAt(list: Annotation[]): string | null {
    let max: string | null = null
    for (const a of list) {
      const t = a.updatedAt ?? a.createdAt
      if (t && (!max || t > max)) max = t
    }
    return max
  }

  async function pollNow(): Promise<void> {
    if (inflight) return inflight
    if (!options.sessionId.value) return
    if (typeof document !== 'undefined' && document.hidden) {
      isPaused.value = true
      return
    }
    isPaused.value = false
    inflight = (async () => {
      try {
        const id = options.sessionId.value
        if (!id) return
        const list = await options.adapter.listAnnotations(id, {
          since: lastUpdatedAt ?? undefined,
        })
        if (list.length) {
          options.onAnnotations(list)
          const next = maxUpdatedAt(list)
          if (next && (!lastUpdatedAt || next > lastUpdatedAt)) lastUpdatedAt = next
        }
      } catch (err) {
        console.warn('[Agentation] Polling failed:', err)
      } finally {
        inflight = null
      }
    })()
    return inflight
  }

  function schedule() {
    if (!isPolling.value) return
    if (timer) clearTimeout(timer)
    timer = setTimeout(async () => {
      await pollNow()
      schedule()
    }, interval)
  }

  function onVisibility() {
    if (typeof document === 'undefined') return
    if (document.hidden) {
      isPaused.value = true
      if (timer) {
        clearTimeout(timer)
        timer = null
      }
      return
    }
    isPaused.value = false
    if (isPolling.value) {
      void pollNow()
      schedule()
    }
  }

  function start() {
    if (isPolling.value) return
    isPolling.value = true
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibility)
    }
    void pollNow()
    schedule()
  }

  function stop() {
    isPolling.value = false
    if (timer) {
      clearTimeout(timer)
      timer = null
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }

  watch(options.sessionId, (next, prev) => {
    if (next === prev) return
    lastUpdatedAt = null
    if (next && isPolling.value) void pollNow()
  })

  onUnmounted(() => {
    stop()
  })

  return {
    isPolling,
    isPaused,
    pollNow,
    start,
    stop,
  }
}
