// =============================================================================
// useAgentationClient
// =============================================================================
//
// Singleton adapter wrapper + reactive reviewer / feedback session state.
// Production feedback overlay reads its persistence + auth surface from here.
//
// The CloudflareAdapter is the only one wired in for now; LocalAdapter still
// uses the legacy `useServerSync` path.

import { computed, onUnmounted, readonly, ref, type Ref } from 'vue'

import { createAgentationClient } from '../sync/client-factory'
import type {
  AgentationClient,
  AgentationClientConfig,
  FeedbackStatus,
  Reviewer,
  SessionContext,
  SessionRecord,
} from '../sync/adapter-types'

// ---------------------------------------------------------------------------
// Module-level singleton
// ---------------------------------------------------------------------------

let _client: AgentationClient | null = null
let _ctx: SessionContext | null = null
const _reviewer = ref<Reviewer | null>(null)
const _ready = ref(false)
let _readyPromise: Promise<void> | null = null
let _unsub: (() => void) | null = null

function ensureClient(config: AgentationClientConfig): AgentationClient {
  if (_client && _ctx && sameContext(_ctx, config.context)) return _client

  if (_unsub) {
    _unsub()
    _unsub = null
  }

  _client = createAgentationClient(config)
  _ctx = config.context
  _reviewer.value = _client.auth.getReviewer()
  _ready.value = false
  _unsub = _client.auth.onChange((reviewer) => {
    _reviewer.value = reviewer
  })
  _readyPromise = _client.auth.ready().then(() => {
    _reviewer.value = _client!.auth.getReviewer()
    _ready.value = true
  })
  return _client
}

function sameContext(a: SessionContext, b: SessionContext): boolean {
  return (
    a.repo === b.repo &&
    a.branch === b.branch &&
    a.routePath === b.routePath &&
    (a.commitSha ?? null) === (b.commitSha ?? null)
  )
}

// ---------------------------------------------------------------------------
// Public composable
// ---------------------------------------------------------------------------

export interface UseAgentationClientReturn {
  client: AgentationClient
  reviewer: Readonly<Ref<Reviewer | null>>
  ready: Readonly<Ref<boolean>>
  readyPromise: Promise<void>
  feedbackStatus: Readonly<Ref<FeedbackStatus | null>>
  isFeedbackEnabled: Readonly<Ref<boolean>>
  session: Readonly<Ref<SessionRecord | null>>
  /**
   * Pass the current SessionContext on every call. SPA navigation changes
   * `routePath`, and the host (FeedbackOverlay) re-reads `props.context`
   * on route change — capturing the closure once at setup would freeze
   * the path to whichever route the component first mounted on.
   */
  refreshFeedbackStatus(ctx?: SessionContext): Promise<FeedbackStatus>
  enableFeedback(ctx?: SessionContext): Promise<SessionRecord>
  disableFeedback(): Promise<void>
}

export function useAgentationClient(
  config: AgentationClientConfig,
): UseAgentationClientReturn {
  const client = ensureClient(config)

  const feedbackStatus = ref<FeedbackStatus | null>(null)

  async function refreshFeedbackStatus(ctx?: SessionContext): Promise<FeedbackStatus> {
    const next = await client.persistence.checkFeedbackStatus(ctx ?? config.context)
    feedbackStatus.value = next
    return next
  }

  async function enableFeedback(ctx?: SessionContext): Promise<SessionRecord> {
    const session = await client.persistence.enableFeedback(ctx ?? config.context)
    feedbackStatus.value = { enabled: true, session }
    return session
  }

  async function disableFeedback(): Promise<void> {
    if (!feedbackStatus.value || !feedbackStatus.value.enabled) return
    await client.persistence.disableFeedback(feedbackStatus.value.session.id)
    feedbackStatus.value = { enabled: false }
  }

  // Don't unbind the singleton's listener on unmount — other consumers may
  // still need reactive reviewer state. Local refs are GC'd naturally.
  onUnmounted(() => {
    /* no-op */
  })

  const session = computed(() =>
    feedbackStatus.value?.enabled ? feedbackStatus.value.session : null,
  )
  const isFeedbackEnabled = computed(() => feedbackStatus.value?.enabled === true)

  return {
    client,
    reviewer: readonly(_reviewer),
    ready: readonly(_ready),
    readyPromise: _readyPromise ?? Promise.resolve(),
    feedbackStatus: readonly(feedbackStatus),
    isFeedbackEnabled: readonly(isFeedbackEnabled),
    session: readonly(session) as Readonly<Ref<SessionRecord | null>>,
    refreshFeedbackStatus,
    enableFeedback,
    disableFeedback,
  }
}

/** Test-only reset hook. */
export function _resetAgentationClient(): void {
  if (_unsub) _unsub()
  _client = null
  _ctx = null
  _reviewer.value = null
  _ready.value = false
  _readyPromise = null
  _unsub = null
}
