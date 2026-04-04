// =============================================================================
// Server Sync Composable
// =============================================================================
//
// Manages optional server session lifecycle: create/rejoin sessions, sync local
// annotations on connect, SSE event source for real-time agent updates, and
// periodic health-check reconnect. Falls back gracefully to local-only mode.
//
// Ported from React source ~lines 586-593, 755-1129.
//

import { ref, watch, onMounted, onUnmounted } from 'vue'
import type { Ref } from 'vue'
import type { Annotation } from '../types'
import {
  loadAnnotations,
  loadAllAnnotations,
  saveSessionId,
  loadSessionId,
  clearSessionId,
  saveAnnotationsWithSyncMarker,
} from '../utils/storage'
import { createSession, getSession, syncAnnotation } from '../utils/sync'
import { originalSetInterval, originalSetTimeout } from '../utils/freeze-animations'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type ConnectionStatus = 'disconnected' | 'connecting' | 'connected'

// ---------------------------------------------------------------------------
// Composable
// ---------------------------------------------------------------------------

/** Interval between health checks in ms. */
const HEALTH_CHECK_INTERVAL = 10_000

export function useServerSync(options: {
  endpoint?: string
  initialSessionId?: string | null
  pathname: string
  /** Reactive flag — only start sync after component is mounted */
  mounted: Ref<boolean>
  /** Called when the current annotations list should be replaced (server is authoritative) */
  onAnnotationsReplace: (annotations: Annotation[]) => void
  /** Called when a single annotation should be removed (resolved/dismissed by agent) */
  onAnnotationRemove: (id: string) => void
  /** Called when a placement annotation is resolved/dismissed by the agent */
  onPlacementRemove?: (annotationId: string) => void
  /** Called when a rearrange annotation is resolved/dismissed by the agent */
  onRearrangeRemove?: (annotationId: string) => void
  /** Called after a new session is created */
  onSessionCreated?: (sessionId: string) => void
}) {
  const {
    endpoint,
    initialSessionId,
    pathname,
    mounted,
    onAnnotationsReplace,
    onAnnotationRemove,
    onPlacementRemove,
    onRearrangeRemove,
    onSessionCreated,
  } = options

  // ---------------------------------------------------------------------------
  // Reactive state
  // ---------------------------------------------------------------------------

  const currentSessionId = ref<string | null>(initialSessionId ?? null)
  const connectionStatus = ref<ConnectionStatus>(endpoint ? 'connecting' : 'disconnected')

  // ---------------------------------------------------------------------------
  // Internal refs
  // ---------------------------------------------------------------------------

  let sessionInitialized = false
  let prevConnectionStatus: ConnectionStatus | null = null
  let healthCheckInterval: ReturnType<typeof originalSetInterval> | null = null
  let eventSource: EventSource | null = null

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  function isRenderableAnnotation(a: Annotation): boolean {
    return a.status !== 'resolved' && a.status !== 'dismissed'
  }

  // ---------------------------------------------------------------------------
  // Session initialization
  // ---------------------------------------------------------------------------

  async function initSession() {
    if (!endpoint) return

    connectionStatus.value = 'connecting'

    try {
      const storedSessionId = loadSessionId(pathname)
      const sessionIdToJoin = initialSessionId ?? storedSessionId
      let sessionEstablished = false

      if (sessionIdToJoin) {
        try {
          const session = await getSession(endpoint, sessionIdToJoin)
          currentSessionId.value = session.id
          connectionStatus.value = 'connected'
          saveSessionId(pathname, session.id)
          sessionEstablished = true

          // Merge local annotations not yet on the server
          const allLocal = loadAnnotations<Annotation>(pathname)
          const serverIds = new Set(session.annotations.map(a => a.id))
          const localToMerge = allLocal.filter(a => !serverIds.has(a.id))

          if (localToMerge.length > 0) {
            const pageUrl = `${window.location.origin}${pathname}`
            const results = await Promise.allSettled(
              localToMerge.map(annotation =>
                syncAnnotation(endpoint, session.id, {
                  ...annotation,
                  sessionId: session.id,
                  url: pageUrl,
                }),
              ),
            )

            const synced = results.map((result, i) => {
              if (result.status === 'fulfilled') return result.value
              console.warn('[agentation] Failed to sync annotation:', (result as PromiseRejectedResult).reason)
              return localToMerge[i]
            })

            const merged = [...session.annotations, ...synced].filter(isRenderableAnnotation)
            onAnnotationsReplace(merged)
            saveAnnotationsWithSyncMarker(pathname, merged, session.id)
          } else {
            const renderable = session.annotations.filter(isRenderableAnnotation)
            onAnnotationsReplace(renderable)
            saveAnnotationsWithSyncMarker(pathname, renderable, session.id)
          }
        } catch (joinError) {
          console.warn('[agentation] Could not join session, creating new:', joinError)
          clearSessionId(pathname)
          // sessionEstablished remains false — fall through to create new
        }
      }

      if (!sessionEstablished) {
        const currentUrl = typeof window !== 'undefined' ? window.location.href : '/'
        const session = await createSession(endpoint, currentUrl)
        currentSessionId.value = session.id
        connectionStatus.value = 'connected'
        saveSessionId(pathname, session.id)
        onSessionCreated?.(session.id)

        // Sync all unsynced local annotations across all pages
        const allAnnotations = loadAllAnnotations<Annotation>()
        const baseUrl = typeof window !== 'undefined' ? window.location.origin : ''
        const syncPromises: Promise<void>[] = []

        for (const [pagePath, annotations] of allAnnotations) {
          type AnnotationWithSync = Annotation & { _syncedTo?: string }
          const unsynced = (annotations as AnnotationWithSync[]).filter(a => !a._syncedTo)
          if (unsynced.length === 0) continue

          const pageUrl = `${baseUrl}${pagePath}`
          const isCurrentPage = pagePath === pathname

          syncPromises.push(
            (async () => {
              try {
                const targetSession = isCurrentPage
                  ? session
                  : await createSession(endpoint, pageUrl)

                const results = await Promise.allSettled(
                  unsynced.map(annotation =>
                    syncAnnotation(endpoint, targetSession.id, {
                      ...annotation,
                      sessionId: targetSession.id,
                      url: pageUrl,
                    }),
                  ),
                )

                const syncedAnnotations = results.map((result, i) => {
                  if (result.status === 'fulfilled') return result.value
                  console.warn('[agentation] Failed to sync annotation:', (result as PromiseRejectedResult).reason)
                  return unsynced[i]
                })

                const renderable = syncedAnnotations.filter(isRenderableAnnotation)
                saveAnnotationsWithSyncMarker(pagePath, renderable, targetSession.id)

                if (isCurrentPage) {
                  onAnnotationsReplace(renderable)
                }
              } catch (err) {
                console.warn(`[agentation] Failed to sync annotations for ${pagePath}:`, err)
              }
            })(),
          )
        }

        await Promise.allSettled(syncPromises)
      }
    } catch (error) {
      connectionStatus.value = 'disconnected'
      console.warn('[agentation] Failed to initialize session, using local storage:', error)
    }
  }

  // ---------------------------------------------------------------------------
  // Health check
  // ---------------------------------------------------------------------------

  function startHealthCheck() {
    if (!endpoint) return

    const checkHealth = async () => {
      try {
        const response = await fetch(`${endpoint}/health`)
        connectionStatus.value = response.ok ? 'connected' : 'disconnected'
      } catch {
        connectionStatus.value = 'disconnected'
      }
    }

    checkHealth()
    healthCheckInterval = originalSetInterval(checkHealth, HEALTH_CHECK_INTERVAL)
  }

  function stopHealthCheck() {
    if (healthCheckInterval !== null) {
      clearInterval(healthCheckInterval)
      healthCheckInterval = null
    }
  }

  // ---------------------------------------------------------------------------
  // SSE — real-time annotation status updates from the agent
  // ---------------------------------------------------------------------------

  function startEventSource() {
    if (!endpoint || !currentSessionId.value) return

    eventSource = new EventSource(`${endpoint}/sessions/${currentSessionId.value}/events`)

    const removedStatuses = new Set(['resolved', 'dismissed'])

    const handler = (e: MessageEvent) => {
      try {
        const event = JSON.parse(e.data as string)
        const payload = event.payload as (Annotation & { kind?: string }) | undefined
        if (!payload || !removedStatuses.has(payload.status ?? '')) return

        if (payload.kind === 'placement') {
          onPlacementRemove?.(payload.id)
        } else if (payload.kind === 'rearrange') {
          onRearrangeRemove?.(payload.id)
        } else {
          onAnnotationRemove(payload.id)
        }
      } catch {
        // Ignore parse errors
      }
    }

    eventSource.addEventListener('annotation.updated', handler)

    // [H4 fix] Reconnect on SSE error with backoff
    eventSource.onerror = () => {
      connectionStatus.value = 'connecting'
      stopEventSource()
      // Retry once after 5s — if health check is running, it will also
      // detect reconnection and restart SSE via the session watch
      originalSetTimeout(() => {
        if (!eventSource && currentSessionId.value) {
          startEventSource()
        }
      }, 5000)
    }
  }

  function stopEventSource() {
    if (eventSource) {
      eventSource.close()
      eventSource = null
    }
  }

  // ---------------------------------------------------------------------------
  // Reconnect sync — push any local-only annotations when connection restores
  // ---------------------------------------------------------------------------

  async function syncOnReconnect() {
    if (!endpoint) return

    try {
      const localAnnotations = loadAnnotations<Annotation>(pathname)
      if (localAnnotations.length === 0) return

      const pageUrl = `${window.location.origin}${pathname}`
      let sessionId = currentSessionId.value
      let serverAnnotations: Annotation[] = []

      if (sessionId) {
        try {
          const session = await getSession(endpoint, sessionId)
          serverAnnotations = session.annotations
        } catch {
          const newSession = await createSession(endpoint, pageUrl)
          sessionId = newSession.id
          currentSessionId.value = sessionId
          saveSessionId(pathname, sessionId)
        }
      } else {
        // No session yet — create one (React lines 1079-1085)
        const newSession = await createSession(endpoint, pageUrl)
        sessionId = newSession.id
        currentSessionId.value = sessionId
        saveSessionId(pathname, sessionId)
        onSessionCreated?.(sessionId)
      }

      const serverIds = new Set(serverAnnotations.map(a => a.id))
      const unsynced = localAnnotations.filter(a => !serverIds.has(a.id))
      if (unsynced.length === 0) return

      const results = await Promise.allSettled(
        unsynced.map(annotation =>
          syncAnnotation(endpoint, sessionId, {
            ...annotation,
            sessionId,
            url: pageUrl,
          }),
        ),
      )

      const synced = results.map((result, i) => {
        if (result.status === 'fulfilled') return result.value
        console.warn('[agentation] Failed to sync annotation on reconnect:', (result as PromiseRejectedResult).reason)
        return unsynced[i]
      })

      const merged = [...serverAnnotations, ...synced].filter(isRenderableAnnotation)
      onAnnotationsReplace(merged)
      saveAnnotationsWithSyncMarker(pathname, merged, sessionId)
    } catch (err) {
      console.warn('[agentation] Failed to sync on reconnect:', err)
    }
  }

  // ---------------------------------------------------------------------------
  // Watch mounted — start sync after component is ready
  // ---------------------------------------------------------------------------

  watch(mounted, (isMounted) => {
    if (!isMounted || !endpoint || sessionInitialized) return
    sessionInitialized = true
    initSession()
    startHealthCheck()
  })

  // Watch currentSessionId — (re)start SSE when session is established
  watch(currentSessionId, (id) => {
    stopEventSource()
    if (id && endpoint) startEventSource()
  })

  // Watch connectionStatus — trigger resync when reconnecting
  watch(connectionStatus, (status) => {
    if (prevConnectionStatus === 'disconnected' && status === 'connected') {
      syncOnReconnect()
    }
    prevConnectionStatus = status
  })

  // ---------------------------------------------------------------------------
  // Cleanup
  // ---------------------------------------------------------------------------

  onUnmounted(() => {
    stopHealthCheck()
    stopEventSource()
  })

  return {
    currentSessionId,
    connectionStatus,
  }
}
