<script setup lang="ts">
// =============================================================================
// FeedbackOverlay
// =============================================================================
//
// Production-safe annotation overlay. Annotate / comment / marker / sync only.
// Lives behind the CloudflareAdapter via useAgentationClient(). No design,
// rearrange, measurement, or inspect tools — those stay in the dev overlay.
//
// Activation flow:
//   1. Reviewer arrives → adapter.checkFeedbackStatus()
//   2. Owner sees "Enable feedback" CTA when feedback is off + authenticated
//   3. Reviewer authenticates via LoginModal on first feedback action
//   4. Adapter polls for new annotations every 8s, paused while tab hidden

import {
  computed,
  nextTick,
  onMounted,
  onUnmounted,
  ref,
  watch,
} from 'vue'

import '../../styles/tokens.css'
import type { Annotation } from '../../types'
import type { AgentationClientConfig, SessionContext } from '../../sync/adapter-types'
import { useAgentationClient } from '../../composables/use-agentation-client'
import { useReviewer } from '../../composables/use-reviewer'
import { useAuthReplay } from '../../composables/use-auth-replay'
import { useFeedbackPolling } from '../../composables/use-feedback-polling'
import { captureAnnotationContext } from '../../composables/use-annotation-context'
import { identifyElement, getElementPath } from '../../utils/element-identification'

import AnnotationPopup from '../AnnotationPopup.vue'
import LoginModal from './LoginModal.vue'

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

const props = defineProps<{
  context: SessionContext
  /** Override adapter base URL — defaults to same-origin "/api". */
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

const annotations = ref<Annotation[]>([])
const sessionId = computed(() => cli.session.value?.id ?? null)

// ---------------------------------------------------------------------------
// Mount: status check + polling
// ---------------------------------------------------------------------------

const isReady = ref(false)
onMounted(async () => {
  try {
    await cli.readyPromise
    await cli.refreshFeedbackStatus()
  } catch (err) {
    console.warn('[Agentation] Initial status check failed:', err)
  } finally {
    isReady.value = true
  }
})

const polling = useFeedbackPolling({
  adapter: cli.client.persistence,
  sessionId,
  onAnnotations(list) {
    mergeAnnotations(list)
  },
})

watch(sessionId, async (id) => {
  if (id) {
    try {
      const initial = await cli.client.persistence.listAnnotations(id)
      annotations.value = initial
    } catch (err) {
      console.warn('[Agentation] Initial annotation load failed:', err)
    }
    polling.start()
  } else {
    annotations.value = []
    polling.stop()
  }
})

function mergeAnnotations(incoming: Annotation[]) {
  const map = new Map<string, Annotation>()
  for (const a of annotations.value) map.set(a.id, a)
  for (const a of incoming) map.set(a.id, a)
  annotations.value = Array.from(map.values())
}

// ---------------------------------------------------------------------------
// Annotate mode + pending annotation
// ---------------------------------------------------------------------------

const annotateMode = ref(false)
type Pending = {
  rect: { x: number; y: number; width: number; height: number }
  element: string
  elementPath: string
  popupX: number
  popupY: number
  target: HTMLElement
}
const pending = ref<Pending | null>(null)

function toggleAnnotateMode() {
  if (!cli.isFeedbackEnabled.value) return
  if (!reviewerApi.isAuthenticated.value) {
    showLogin.value = true
    return
  }
  annotateMode.value = !annotateMode.value
  if (!annotateMode.value) pending.value = null
}

function clickAnnotate(e: MouseEvent) {
  if (!annotateMode.value) return
  const target = e.target as HTMLElement | null
  if (!target) return
  if (target.closest('[data-feedback-overlay-ui]')) return
  if (target.closest('[data-annotation-marker]')) return
  if (target.closest('[data-annotation-popup]')) return

  e.preventDefault()
  e.stopPropagation()

  const rect = target.getBoundingClientRect()
  const { name, path } = identifyElement(target)
  pending.value = {
    rect: {
      x: rect.left,
      y: rect.top,
      width: rect.width,
      height: rect.height,
    },
    element: name,
    elementPath: path || getElementPath(target),
    popupX: e.clientX,
    popupY: e.clientY,
    target,
  }
}

onMounted(() => {
  if (typeof document !== 'undefined') {
    document.addEventListener('click', clickAnnotate, true)
  }
})
onUnmounted(() => {
  if (typeof document !== 'undefined') {
    document.removeEventListener('click', clickAnnotate, true)
  }
})

// ---------------------------------------------------------------------------
// Submit annotation (via auth-replay guard)
// ---------------------------------------------------------------------------

async function submitPending(text: string) {
  if (!pending.value || !sessionId.value) return
  const p = pending.value
  pending.value = null
  annotateMode.value = false

  await nextTick()
  const ctx = await captureAnnotationContext({
    rects: [p.rect],
    target: p.target,
  })

  const draft: Annotation = {
    id: `local-${Date.now()}`,
    x: ((p.rect.x + p.rect.width / 2) / window.innerWidth) * 100,
    y: p.rect.y + p.rect.height / 2 + window.scrollY,
    comment: text,
    element: p.element,
    elementPath: p.elementPath,
    timestamp: Date.now(),
    boundingBox: {
      x: p.rect.x,
      y: p.rect.y + window.scrollY,
      width: p.rect.width,
      height: p.rect.height,
    },
    appContext: ctx.appContext,
    semanticContext:
      Object.keys(ctx.semanticContext).length > 0
        ? ctx.semanticContext
        : undefined,
    screenshot: ctx.screenshot?.dataUrl,
    screenshotMime: ctx.screenshot?.mime,
  }

  const persisted = await replay.guard('create annotation', () =>
    cli.client.persistence.createAnnotation(sessionId.value!, draft),
  )
  if (persisted) {
    mergeAnnotations([persisted])
  }
}

function cancelPending() {
  pending.value = null
}

// ---------------------------------------------------------------------------
// Marker selection / read view
// ---------------------------------------------------------------------------

const selectedAnnotation = ref<Annotation | null>(null)
const selectedAnchor = ref<{ x: number; y: number } | null>(null)

function showAnnotation(a: Annotation, e: MouseEvent) {
  e.stopPropagation()
  selectedAnnotation.value = a
  selectedAnchor.value = { x: e.clientX, y: e.clientY }
}

function closeSelected() {
  selectedAnnotation.value = null
  selectedAnchor.value = null
}

function canDelete(a: Annotation): boolean {
  const r = cli.reviewer.value
  if (!r) return false
  if (r.isAdmin) return true
  if (a.authorId === r.id) return true
  if (cli.session.value?.createdBy === r.id) return true
  return false
}

async function deleteAnnotation(a: Annotation) {
  closeSelected()
  await replay.guard('delete annotation', async () => {
    await cli.client.persistence.deleteAnnotation(a.id)
    annotations.value = annotations.value.filter((x) => x.id !== a.id)
  })
}

function restoreContext(a: Annotation) {
  if (!a.appContext) return
  const target = a.appContext.url
  if (!target) return
  const current = `${window.location.pathname}${window.location.search}${window.location.hash}`
  if (current !== target) {
    window.history.pushState({}, '', target)
    window.dispatchEvent(new PopStateEvent('popstate'))
  }
  setTimeout(() => {
    window.scrollTo({ top: a.appContext!.scrollY, behavior: 'smooth' })
  }, 50)
}

// ---------------------------------------------------------------------------
// Owner moderation
// ---------------------------------------------------------------------------

const isOwner = computed(() => {
  const r = cli.reviewer.value
  const s = cli.session.value
  if (!r || !s) return false
  return r.id === s.createdBy || r.isAdmin
})

const showOwnerMenu = ref(false)
async function clearAll() {
  if (!sessionId.value) return
  showOwnerMenu.value = false
  await replay.guard('clear annotations', async () => {
    await cli.client.persistence.clearAnnotations(sessionId.value!)
    annotations.value = []
  })
}
async function disableFeedback() {
  showOwnerMenu.value = false
  await replay.guard('disable feedback', async () => {
    await cli.disableFeedback()
    annotations.value = []
  })
}

// ---------------------------------------------------------------------------
// Enable feedback (owner-only CTA)
// ---------------------------------------------------------------------------

const enabling = ref(false)
async function enableFeedback() {
  if (!reviewerApi.isAuthenticated.value) {
    showLogin.value = true
    return
  }
  enabling.value = true
  try {
    await replay.guard('enable feedback', async () => {
      await cli.enableFeedback()
    })
  } finally {
    enabling.value = false
  }
}

// Show "Enable feedback" only to authenticated reviewers when off.
const showEnableCta = computed(
  () =>
    isReady.value &&
    !cli.isFeedbackEnabled.value &&
    reviewerApi.isAuthenticated.value,
)

// Reviewers without auth see nothing until they take an action.
const showOverlayUI = computed(() => isReady.value && cli.isFeedbackEnabled.value)

// ---------------------------------------------------------------------------
// Login modal callbacks
// ---------------------------------------------------------------------------

async function onAuthenticated() {
  showLogin.value = false
  if (replay.pending.value) {
    await replay.replay()
  } else {
    await cli.refreshFeedbackStatus()
  }
}

function onLoginDismiss() {
  showLogin.value = false
  replay.cancel()
}

// ---------------------------------------------------------------------------
// Marker positioning helpers
// ---------------------------------------------------------------------------

const visibleAnnotations = computed(() =>
  annotations.value.filter(
    (a) => !a.status || (a.status !== 'resolved' && a.status !== 'dismissed'),
  ),
)
</script>

<template>
  <Teleport to="body">
    <div
      data-agentation-root
      data-feedback-overlay-ui
      data-agentation-theme="dark"
      :class="['feedback-root', annotateMode ? 'annotate' : '']"
    >
      <!-- Markers layer -->
      <div class="markers" aria-hidden="false">
        <button
          v-for="(a, i) in visibleAnnotations"
          :key="a.id"
          type="button"
          class="marker"
          data-annotation-marker
          :title="a.comment"
          :style="{ left: `${a.x}%`, top: `${a.y}px` }"
          @click="showAnnotation(a, $event)"
        >
          <span v-text="i + 1" />
        </button>
      </div>

      <!-- Pending annotation popup -->
      <AnnotationPopup
        v-if="pending"
        :element="pending.element"
        :style="{
          left: `${pending.popupX}px`,
          top: `${pending.popupY + 12}px`,
        }"
        @submit="submitPending"
        @cancel="cancelPending"
      />

      <!-- Read-only popup for an existing annotation -->
      <div
        v-if="selectedAnnotation && selectedAnchor"
        class="read-popup"
        :style="{
          left: `${selectedAnchor.x}px`,
          top: `${selectedAnchor.y + 12}px`,
        }"
        data-annotation-popup
        @click.stop
      >
        <header>
          <strong v-text="selectedAnnotation.element || 'Annotation'" />
          <button type="button" class="close" @click="closeSelected">×</button>
        </header>
        <p class="body" v-text="selectedAnnotation.comment" />
        <div class="ctx-wrap">
          <div v-if="selectedAnnotation.authorName" class="author">
            <span v-text="selectedAnnotation.authorName" />
            <span v-if="selectedAnnotation.authorRoleLabel" class="role">
              ({{ selectedAnnotation.authorRoleLabel }})
            </span>
          </div>
          <img
            v-if="selectedAnnotation.screenshot"
            :src="selectedAnnotation.screenshot"
            alt="annotation snapshot"
            class="thumb"
          />
          <ol v-if="selectedAnnotation.appContext" class="ctx">
            <li v-text="selectedAnnotation.appContext.url" />
            <li v-if="selectedAnnotation.appContext.overlays.length">
              {{ selectedAnnotation.appContext.overlays.length }} overlay{{
                selectedAnnotation.appContext.overlays.length === 1 ? '' : 's'
              }}
            </li>
            <li
              v-for="[k, v] in Object.entries(selectedAnnotation.semanticContext || {})"
              :key="k"
            >
              {{ k }}: {{ v }}
            </li>
          </ol>
        </div>
        <footer>
          <button
            v-if="selectedAnnotation.appContext?.url"
            type="button"
            class="restore"
            @click="restoreContext(selectedAnnotation)"
          >
            Restore
          </button>
          <button
            v-if="canDelete(selectedAnnotation)"
            type="button"
            class="delete"
            @click="deleteAnnotation(selectedAnnotation)"
          >
            Delete
          </button>
        </footer>
      </div>

      <!-- Floating CTAs -->
      <div v-if="showOverlayUI" class="cta-row">
        <button
          type="button"
          :class="['cta', annotateMode ? 'cta-active' : '']"
          @click="toggleAnnotateMode"
        >
          {{ annotateMode ? 'Cancel comment' : 'Comment' }}
        </button>

        <div v-if="isOwner" class="owner-wrap">
          <button
            type="button"
            class="cta secondary"
            aria-haspopup="menu"
            :aria-expanded="showOwnerMenu"
            @click="showOwnerMenu = !showOwnerMenu"
          >
            Owner
          </button>
          <div v-if="showOwnerMenu" class="owner-menu" role="menu">
            <button type="button" role="menuitem" @click="clearAll">
              Clear all annotations
            </button>
            <button type="button" role="menuitem" @click="disableFeedback">
              Disable feedback
            </button>
          </div>
        </div>

        <span v-if="cli.reviewer.value" class="who">
          {{ cli.reviewer.value.name }} ({{ cli.reviewer.value.roleLabel }})
        </span>
      </div>

      <button
        v-if="showEnableCta"
        type="button"
        class="enable-cta"
        :disabled="enabling"
        @click="enableFeedback"
      >
        {{ enabling ? 'Enabling…' : 'Enable feedback' }}
      </button>

      <!-- Login modal -->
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
    </div>
  </Teleport>
</template>

<style scoped>
.feedback-root {
  font-family: system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
}

.feedback-root.annotate {
  cursor: crosshair;
}

.feedback-root.annotate :deep(*) {
  cursor: crosshair !important;
}

.markers {
  position: absolute;
  inset: 0;
  pointer-events: none;
}

.marker {
  position: absolute;
  transform: translate(-50%, -50%);
  width: 26px;
  height: 26px;
  border-radius: 50%;
  border: 2px solid #fff;
  background: #3c82f7;
  color: #fff;
  font-size: 12px;
  font-weight: 600;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  box-shadow: 0 2px 8px rgb(0 0 0 / 0.25);
  pointer-events: auto;
  z-index: 100000;
  transition: transform 0.15s ease;

  &:hover {
    transform: translate(-50%, -50%) scale(1.08);
  }
}

.cta-row {
  position: fixed;
  bottom: 24px;
  right: 24px;
  display: flex;
  align-items: center;
  gap: 8px;
  z-index: 100002;
}

.cta {
  padding: 10px 14px;
  font-size: 13px;
  font-weight: 500;
  border-radius: 999px;
  border: none;
  background: #1a1a1a;
  color: #fff;
  cursor: pointer;
  box-shadow: 0 4px 16px rgb(0 0 0 / 0.3);
  transition: background-color 0.15s ease, opacity 0.15s ease;

  &:hover { background: #2a2a2a; }
  &.secondary { background: #2a2a2a; }
  &.cta-active { background: #3c82f7; }
}

.owner-wrap {
  position: relative;
}

.owner-menu {
  position: absolute;
  bottom: calc(100% + 8px);
  right: 0;
  background: #1a1a1a;
  color: #fff;
  border-radius: 12px;
  padding: 6px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 200px;
  box-shadow: 0 8px 24px rgb(0 0 0 / 0.35);

  & button {
    background: transparent;
    border: none;
    color: inherit;
    text-align: left;
    padding: 8px 12px;
    border-radius: 8px;
    font-size: 13px;
    cursor: pointer;

    &:hover { background: rgb(255 255 255 / 0.06); }
  }
}

.who {
  font-size: 11px;
  color: rgb(255 255 255 / 0.6);
  background: rgb(0 0 0 / 0.6);
  padding: 6px 10px;
  border-radius: 999px;
}

.enable-cta {
  position: fixed;
  bottom: 24px;
  right: 24px;
  z-index: 100002;
  padding: 10px 14px;
  font-size: 13px;
  font-weight: 500;
  background: #3c82f7;
  color: #fff;
  border: none;
  border-radius: 999px;
  cursor: pointer;
  box-shadow: 0 4px 16px rgb(60 130 247 / 0.4);

  &:hover:not(:disabled) { filter: brightness(1.05); }
  &:disabled { opacity: 0.6; cursor: not-allowed; }
}

.read-popup {
  position: fixed;
  z-index: 100001;
  width: 280px;
  background: #1a1a1a;
  color: #fff;
  border-radius: 12px;
  padding: 12px;
  box-shadow: 0 12px 32px rgb(0 0 0 / 0.35);

  & header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 12px;
    color: rgb(255 255 255 / 0.6);
    margin-bottom: 6px;

    & .close {
      background: transparent;
      border: none;
      color: rgb(255 255 255 / 0.6);
      font-size: 16px;
      cursor: pointer;
    }
  }

  & .body {
    margin: 0 0 8px;
    font-size: 13px;
    color: #fff;
    white-space: pre-wrap;
  }

  & .author {
    font-size: 11px;
    color: rgb(255 255 255 / 0.7);
    margin-bottom: 6px;

    & .role { opacity: 0.7; }
  }

  & .thumb {
    max-width: 100%;
    border-radius: 6px;
    margin-bottom: 6px;
  }

  & .ctx {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    list-style: none;
    padding: 0;
    margin: 0 0 8px;
    font-size: 10px;

    & li {
      padding: 2px 6px;
      background: rgb(255 255 255 / 0.06);
      border-radius: 999px;
      color: rgb(255 255 255 / 0.7);
    }
  }

  & footer {
    display: flex;
    justify-content: flex-end;
    gap: 6px;
  }

  & .restore,
  & .delete {
    padding: 5px 10px;
    font-size: 11px;
    border-radius: 999px;
    border: 1px solid rgb(255 255 255 / 0.15);
    background: transparent;
    color: rgb(255 255 255 / 0.85);
    cursor: pointer;

    &:hover { background: rgb(255 255 255 / 0.08); }
  }

  & .delete {
    color: #f87171;
    border-color: rgb(248 113 113 / 0.3);

    &:hover { background: rgb(248 113 113 / 0.12); }
  }
}
</style>
