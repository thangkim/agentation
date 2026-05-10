<script setup lang="ts">
// =============================================================================
// FeedbackOverlay
// =============================================================================
//
// Thin wrapper around the dev-overlay Agentation orchestrator.
// Reuses every piece of the rich annotation UX (hover highlight, click
// selection, drag-select, popup, marker, drawing) and routes annotation
// CRUD through CloudflareAdapter instead of the legacy MCP server sync.
//
// Adds production-only extras on top:
//   • Login modal (role + shared password + display name)
//   • Owner "Enable feedback" / "Disable feedback" CTAs
//   • Element-bounded screenshot + URL/scroll/overlay context capture
//   • Lane 2 semantic labels via useAgentationContext()
//   • Polling with Page Visibility pause
//   • Auth-failure replay (no typed text loss on token expiry)

import { computed, nextTick, onMounted, ref, watch } from 'vue'

import type { Annotation } from '../../types'
import type {
  AgentationClientConfig,
  SessionContext,
} from '../../sync/adapter-types'

import { useAgentationClient } from '../../composables/use-agentation-client'
import { useReviewer } from '../../composables/use-reviewer'
import { useAuthReplay } from '../../composables/use-auth-replay'
import { useFeedbackPolling } from '../../composables/use-feedback-polling'
import { captureAnnotationContext } from '../../composables/use-annotation-context'

import Agentation from '../Agentation.vue'
import LoginModal from './LoginModal.vue'

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

const props = defineProps<{
  context: SessionContext
  apiBaseUrl?: string
}>()

const config = computed<AgentationClientConfig>(() => ({
  adapter: 'cloudflare',
  apiBaseUrl: props.apiBaseUrl,
  context: props.context,
}))

// ---------------------------------------------------------------------------
// Adapter wiring
// ---------------------------------------------------------------------------

const cli = useAgentationClient(config.value)
const reviewerApi = useReviewer(cli.client, cli.reviewer)
const showLogin = ref(false)
const replay = useAuthReplay({
  onAuthRequired: () => {
    showLogin.value = true
  },
})

const sessionId = computed(() => cli.session.value?.id ?? null)

const isReady = ref(false)
onMounted(async () => {
  try {
    await cli.readyPromise
    await cli.refreshFeedbackStatus(props.context)
  } catch (err) {
    console.warn('[Agentation] Initial status check failed:', err)
  } finally {
    isReady.value = true
  }
})

// ---------------------------------------------------------------------------
// Bridge to Agentation orchestrator
// ---------------------------------------------------------------------------

const agentationRef = ref<InstanceType<typeof Agentation> | null>(null)

/** Tracks ids the wrapper has already persisted to skip duplicate sync. */
const remoteIds = new Set<string>()

function applyRemoteList(list: Annotation[]) {
  // Normalise: only keep renderable rows. Skip any local rows that were never
  // committed (id starts with "local-") to avoid clobbering an in-flight save.
  const renderable = list.filter(
    (a) => !a.status || (a.status !== 'resolved' && a.status !== 'dismissed'),
  )
  for (const a of renderable) remoteIds.add(a.id)
  agentationRef.value?.replaceAnnotations(renderable)
}

watch(sessionId, async (id) => {
  remoteIds.clear()
  if (!id) {
    agentationRef.value?.replaceAnnotations([])
    polling.stop()
    return
  }
  try {
    const list = await cli.client.persistence.listAnnotations(id)
    applyRemoteList(list)
  } catch (err) {
    console.warn('[Agentation] Initial annotation load failed:', err)
  }
  polling.start()
})

const polling = useFeedbackPolling({
  adapter: cli.client.persistence,
  sessionId,
  onAnnotations(list) {
    if (!agentationRef.value) return
    const local = agentationRef.value.getAnnotations()
    const map = new Map(local.map((a) => [a.id, a]))
    for (const a of list) map.set(a.id, a)
    applyRemoteList(Array.from(map.values()))
  },
})

// ---------------------------------------------------------------------------
// Annotation event handlers — sync with adapter, enrich with context
// ---------------------------------------------------------------------------

async function handleAnnotationAdd(annotation: Annotation) {
  if (!sessionId.value) return
  if (remoteIds.has(annotation.id)) return // came from polling, don't re-sync

  // Multi-select annotations carry every selected element's rect under
  // `elementBoundingBoxes`. We capture the union region from <body> rather
  // than fall back to the first / target element.
  const isMulti = !!annotation.isMultiSelect && !!annotation.elementBoundingBoxes?.length
  const scrollY = window.scrollY
  const toViewport = (b: { x: number; y: number; width: number; height: number }) => ({
    x: b.x,
    y: (annotation.isFixed ? b.y : b.y - scrollY),
    width: b.width,
    height: b.height,
  })

  const rects = isMulti
    ? annotation.elementBoundingBoxes!.map(toViewport)
    : annotation.boundingBox
    ? [toViewport(annotation.boundingBox)]
    : []

  const ctx = await captureAnnotationContext({
    rects,
    // No single target for multi-select — captureAnnotationScreenshot will
    // crop the union region from <body>. Single selections keep the precise
    // hovered element so the screenshot matches the highlight.
    target: isMulti ? null : annotation.targetElement ?? null,
  })

  const enriched: Annotation = {
    ...annotation,
    appContext: ctx.appContext,
    semanticContext:
      Object.keys(ctx.semanticContext).length > 0
        ? ctx.semanticContext
        : undefined,
    screenshot: ctx.screenshot?.dataUrl,
    screenshotMime: ctx.screenshot?.mime,
  }

  const persisted = await replay.guard('create annotation', () =>
    cli.client.persistence.createAnnotation(sessionId.value!, enriched),
  )
  if (!persisted) return
  remoteIds.add(persisted.id)
  // Swap the local-id row with the server-persisted one so attribution
  // (authorName, authorRoleLabel) and the canonical id appear immediately.
  if (persisted.id !== annotation.id) {
    agentationRef.value?.deleteAnnotation(annotation.id)
    const list = agentationRef.value?.getAnnotations() ?? []
    agentationRef.value?.replaceAnnotations([...list, persisted])
  } else {
    agentationRef.value?.updateAnnotation(annotation.id, persisted)
  }
}

async function handleAnnotationDelete(annotation: Annotation) {
  if (!sessionId.value) return
  await replay.guard('delete annotation', () =>
    cli.client.persistence.deleteAnnotation(annotation.id),
  )
}

async function handleAnnotationUpdate(annotation: Annotation) {
  if (!sessionId.value) return
  await replay.guard('update annotation', () =>
    cli.client.persistence.updateAnnotation(annotation.id, annotation),
  )
}

async function handleAnnotationsClear() {
  if (!sessionId.value) return
  await replay.guard('clear annotations', () =>
    cli.client.persistence.clearAnnotations(sessionId.value!),
  )
}

// ---------------------------------------------------------------------------
// Owner moderation + enable / disable
// ---------------------------------------------------------------------------

const isOwner = computed(() => {
  const r = cli.reviewer.value
  const s = cli.session.value
  if (!r || !s) return false
  return r.id === s.createdBy || r.isAdmin
})

const enabling = ref(false)
async function enableFeedback() {
  if (!reviewerApi.isAuthenticated.value) {
    showLogin.value = true
    return
  }
  enabling.value = true
  try {
    await replay.guard('enable feedback', async () => {
      await cli.enableFeedback(props.context)
    })
  } finally {
    enabling.value = false
  }
}

async function disableFeedback() {
  if (!isOwner.value) return
  await replay.guard('disable feedback', async () => {
    await cli.disableFeedback()
    agentationRef.value?.replaceAnnotations([])
  })
}

// Toolbar only renders for authenticated reviewers — anonymous visitors
// just see the chrome bar with a Sign-in CTA. This is what keeps the
// production preview clean: visitors who haven't been invited to leave
// feedback don't see a comment toolbar at all.
const showOverlay = computed(
  () =>
    isReady.value &&
    cli.isFeedbackEnabled.value &&
    reviewerApi.isAuthenticated.value,
)
const showEnableCta = computed(
  () =>
    isReady.value &&
    !cli.isFeedbackEnabled.value &&
    reviewerApi.isAuthenticated.value,
)
// Sign-in CTA always available to anonymous visitors so the would-be
// owner has an entry point on a page that doesn't have a session yet.
// (Reviewers arriving on an already-enabled page also use this.)
const showSignInCta = computed(
  () => isReady.value && !reviewerApi.isAuthenticated.value,
)

async function handleLogout() {
  await reviewerApi.logout()
  // Reset the local state so polling stops and markers clear.
  agentationRef.value?.replaceAnnotations([])
  remoteIds.clear()
}

// ---------------------------------------------------------------------------
// Login modal callbacks
// ---------------------------------------------------------------------------

async function onAuthenticated() {
  showLogin.value = false
  if (replay.pending.value) {
    await replay.replay()
  } else {
    await cli.refreshFeedbackStatus(props.context)
  }
}

function onLoginDismiss() {
  showLogin.value = false
  replay.cancel()
}

// Surface the login modal from the chrome bar when the reviewer isn't authed.
function requestLogin() {
  showLogin.value = true
}

// ---------------------------------------------------------------------------
// SPA navigation: re-check feedback status on path change so the overlay
// activates / deactivates per route without a hard reload.
// ---------------------------------------------------------------------------

watch(
  () => props.context.routePath,
  async (newPath, oldPath) => {
    if (newPath === oldPath) return
    await nextTick()
    // Clear local annotation state immediately so the previous page's
    // markers don't bleed onto the new page during the status fetch.
    agentationRef.value?.replaceAnnotations([])
    remoteIds.clear()
    polling.stop()
    try {
      // Pass the live context — refreshFeedbackStatus uses whatever we
      // hand it (otherwise the closure freezes the initial routePath).
      await cli.refreshFeedbackStatus(props.context)
    } catch (err) {
      console.warn('[Agentation] refreshFeedbackStatus on route change failed:', err)
    }
  },
)
</script>

<template>
  <!-- Production overlay = the same Agentation orchestrator the dev path
       uses. We wire its annotation events to the adapter and enrich each
       creation with the production context payload. -->
  <Agentation
    v-if="showOverlay"
    ref="agentationRef"
    feedback-mode
    confirm-delete
    @annotation-add="handleAnnotationAdd"
    @annotation-delete="handleAnnotationDelete"
    @annotation-update="handleAnnotationUpdate"
    @annotations-clear="handleAnnotationsClear"
  />

  <!-- Floating chrome bar: enable / sign-in / who-am-i / logout / owner -->
  <Teleport to="body">
    <div
      v-if="isReady"
      data-feedback-overlay-ui
      class="feedback-chrome"
    >
      <!-- Owner with no session yet: enable feedback for this page. -->
      <button
        v-if="showEnableCta"
        type="button"
        class="cta enable"
        :disabled="enabling"
        @click="enableFeedback"
      >
        {{ enabling ? 'Enabling…' : 'Enable feedback' }}
      </button>

      <!-- Anonymous visitors get a sign-in entry point regardless of
           whether feedback is enabled. The would-be owner uses it to
           enable feedback; reviewers use it to start commenting. -->
      <button
        v-if="showSignInCta"
        type="button"
        class="cta enable"
        @click="requestLogin"
      >
        {{ cli.isFeedbackEnabled.value ? 'Sign in to leave feedback' : 'Sign in' }}
      </button>

      <!-- Authenticated reviewer: identity + logout + owner controls. -->
      <template v-if="showOverlay && cli.reviewer.value">
        <span class="who">
          {{ cli.reviewer.value.name }} ({{ cli.reviewer.value.roleLabel }})
        </span>
        <button
          type="button"
          class="cta secondary"
          @click="handleLogout"
        >
          Sign out
        </button>
        <button
          v-if="isOwner"
          type="button"
          class="cta secondary"
          @click="disableFeedback"
        >
          Disable feedback
        </button>
      </template>
    </div>

    <LoginModal
      :shown="showLogin"
      :needs-display-name="reviewerApi.needsDisplayName.value"
      :reason="
        replay.pending.value
          ? `Sign in to continue: ${replay.pending.value.label}`
          : undefined
      "
      :login="reviewerApi.login"
      :set-display-name="reviewerApi.setDisplayName"
      :on-authenticated="onAuthenticated"
      :on-dismiss="onLoginDismiss"
    />
  </Teleport>
</template>

<style scoped>
.feedback-chrome {
  position: fixed;
  bottom: 24px;
  right: 24px;
  z-index: 100002;
  display: flex;
  align-items: center;
  gap: 8px;
  font-family: system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
}

.cta {
  padding: 9px 14px;
  font-size: 13px;
  font-weight: 500;
  border-radius: 999px;
  border: none;
  cursor: pointer;
  transition: background-color 0.15s ease, opacity 0.15s ease;
}

.cta.enable {
  background: #3c82f7;
  color: #fff;
  box-shadow: 0 4px 16px rgb(60 130 247 / 0.4);
}

.cta.enable:hover:not(:disabled) {
  filter: brightness(1.05);
}

.cta.enable:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.cta.secondary {
  background: #1a1a1a;
  color: #fff;
  box-shadow: 0 4px 16px rgb(0 0 0 / 0.3);
}

.cta.secondary:hover {
  background: #2a2a2a;
}

.who {
  font-size: 11px;
  color: rgb(255 255 255 / 0.85);
  background: rgb(0 0 0 / 0.7);
  padding: 6px 10px;
  border-radius: 999px;
}
</style>
