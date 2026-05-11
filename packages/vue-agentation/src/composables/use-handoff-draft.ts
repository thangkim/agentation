// =============================================================================
// Handoff Draft Composable
// =============================================================================
//
// Reactive wrapper around the localStorage-backed handoff draft.
//   - notes / sections / properties CRUD
//   - debounced trailing-edge autosave (300ms) per red team [H13]
//   - quota-aware: stops autosaving and surfaces a flag without nuking
//     in-memory state when localStorage is full
//   - screenshot data URLs never enter localStorage (saveDraft signature
//     refuses them; addScreenshot keeps them in memory only)
//

import { getCurrentInstance, onBeforeUnmount, reactive, ref, watch } from 'vue'
import {
  HandoffStorageQuotaError,
  clearDraft as clearStoredDraft,
  loadDraft,
  saveDraft,
} from '../handoff/storage'
import {
  DEFAULT_HANDOFF_PREFERENCES,
  type HandoffElementContext,
  type HandoffNote,
  type HandoffPreferences,
  type HandoffSection,
  type HandoffSectionProperty,
  type HandoffSectionType,
} from '../handoff/types'

const AUTOSAVE_DEBOUNCE_MS = 300

export type AddHandoffNoteInput = {
  x: number
  y: number
  element: HandoffElementContext
  additionalElements?: HandoffElementContext[]
  sections?: HandoffSection[]
}

export type ScreenshotMeta = {
  noteId: string
  /** WebP data URL — never persisted, in-memory only */
  dataUrl: string
  width: number
  height: number
  capturedAt: number
}

export function useHandoffDraft(initialPathname: string) {
  /**
   * Handoff drafts are per-route — and unlike regular annotations (local-dev
   * only) these surface in production feedback previews, so the route key
   * must stay in sync as the SPA navigates. Mirrors what FeedbackOverlay
   * does for annotations on route change, but self-contained inside the
   * composable so consumers don't have to thread a reactive pathname through
   * Agentation.vue's per-page composables.
   */
  const currentPathname = ref(initialPathname)
  const initial = loadDraft(currentPathname.value)

  const notes = ref<HandoffNote[]>(initial.notes)
  const preferences = reactive<HandoffPreferences>({ ...DEFAULT_HANDOFF_PREFERENCES, ...initial.preferences })

  /** Screenshot data URLs live here only — never persisted to localStorage. */
  const screenshots = ref<ScreenshotMeta[]>([])

  /** Set to true when localStorage rejects writes. UI should surface this. */
  const quotaExceeded = ref(false)

  // ---------------------------------------------------------------------------
  // Debounced autosave
  // ---------------------------------------------------------------------------

  let saveTimer: ReturnType<typeof setTimeout> | null = null
  /** When true, scheduleSave is a no-op — used by clearDraft so the watcher
   *  doesn't re-write an empty draft we just removed. */
  let suppressAutosave = false

  function flushSave() {
    if (saveTimer) {
      clearTimeout(saveTimer)
      saveTimer = null
    }
    if (quotaExceeded.value) return
    try {
      saveDraft(currentPathname.value, notes.value, { ...preferences })
    } catch (err) {
      if (err instanceof HandoffStorageQuotaError) {
        quotaExceeded.value = true
      }
      // Other errors swallowed by saveDraft; in-memory state preserved.
    }
  }

  function scheduleSave() {
    if (suppressAutosave) return
    if (saveTimer) clearTimeout(saveTimer)
    saveTimer = setTimeout(flushSave, AUTOSAVE_DEBOUNCE_MS)
  }

  watch(notes, scheduleSave, { deep: true })
  watch(preferences, scheduleSave, { deep: true })

  // Skip the lifecycle hook when called outside a component (tests, ad-hoc usage).
  if (getCurrentInstance()) {
    onBeforeUnmount(() => {
      if (saveTimer) {
        clearTimeout(saveTimer)
        saveTimer = null
      }
      // Final flush so unmount doesn't drop the last edit.
      flushSave()
    })
  }

  // ---------------------------------------------------------------------------
  // Notes CRUD
  // ---------------------------------------------------------------------------

  function addNote(input: AddHandoffNoteInput): HandoffNote {
    const id = generateId('note')
    const sections = input.sections?.length ? input.sections : [createSection(preferences.defaultSectionType)]
    const note: HandoffNote = {
      id,
      x: input.x,
      y: input.y,
      element: stripTextIfDisabled(input.element, preferences.includeTextContent),
      additionalElements: input.additionalElements?.map(el => stripTextIfDisabled(el, preferences.includeTextContent)),
      sections,
      createdAt: Date.now(),
    }
    notes.value.push(note)
    return note
  }

  function updateNote(id: string, patch: Partial<Omit<HandoffNote, 'id' | 'createdAt'>>): HandoffNote | null {
    const idx = notes.value.findIndex(n => n.id === id)
    if (idx === -1) return null
    const current = notes.value[idx]
    const next: HandoffNote = { ...current, ...patch, id: current.id, createdAt: current.createdAt, updatedAt: Date.now() }
    notes.value.splice(idx, 1, next)
    return next
  }

  function removeNote(id: string): void {
    const idx = notes.value.findIndex(n => n.id === id)
    if (idx === -1) return
    notes.value.splice(idx, 1)
    // Drop any screenshots bound to this note.
    screenshots.value = screenshots.value.filter(s => s.noteId !== id)
  }

  // ---------------------------------------------------------------------------
  // Sections / properties helpers
  // ---------------------------------------------------------------------------

  function addSection(noteId: string, type?: HandoffSectionType): HandoffSection | null {
    const note = notes.value.find(n => n.id === noteId)
    if (!note) return null
    const section = createSection(type ?? preferences.defaultSectionType)
    note.sections.push(section)
    note.updatedAt = Date.now()
    return section
  }

  function updateSection(noteId: string, sectionId: string, patch: Partial<Omit<HandoffSection, 'id'>>): void {
    const note = notes.value.find(n => n.id === noteId)
    if (!note) return
    const idx = note.sections.findIndex(s => s.id === sectionId)
    if (idx === -1) return
    note.sections.splice(idx, 1, { ...note.sections[idx], ...patch, id: note.sections[idx].id })
    note.updatedAt = Date.now()
  }

  function removeSection(noteId: string, sectionId: string): void {
    const note = notes.value.find(n => n.id === noteId)
    if (!note) return
    note.sections = note.sections.filter(s => s.id !== sectionId)
    note.updatedAt = Date.now()
  }

  function addProperty(noteId: string, sectionId: string, property: HandoffSectionProperty = { key: '', value: '' }): void {
    const note = notes.value.find(n => n.id === noteId)
    const section = note?.sections.find(s => s.id === sectionId)
    if (!note || !section) return
    section.properties.push({ ...property })
    note.updatedAt = Date.now()
  }

  // ---------------------------------------------------------------------------
  // Screenshots (in-memory only)
  // ---------------------------------------------------------------------------

  function addScreenshot(meta: Omit<ScreenshotMeta, 'capturedAt'>): ScreenshotMeta {
    const entry: ScreenshotMeta = { ...meta, capturedAt: Date.now() }
    // Replace any prior screenshot for this note.
    screenshots.value = screenshots.value.filter(s => s.noteId !== meta.noteId).concat(entry)
    return entry
  }

  function getScreenshot(noteId: string): ScreenshotMeta | undefined {
    return screenshots.value.find(s => s.noteId === noteId)
  }

  // ---------------------------------------------------------------------------
  // Preferences
  // ---------------------------------------------------------------------------

  function setPreference<K extends keyof HandoffPreferences>(key: K, value: HandoffPreferences[K]): void {
    preferences[key] = value
  }

  // ---------------------------------------------------------------------------
  // Reset
  // ---------------------------------------------------------------------------

  function clearDraft(): void {
    suppressAutosave = true
    if (saveTimer) {
      clearTimeout(saveTimer)
      saveTimer = null
    }
    notes.value = []
    screenshots.value = []
    quotaExceeded.value = false
    clearStoredDraft(currentPathname.value)
    // Release the lock on the next microtask, after the watchers have flushed
    // their no-op scheduleSave calls.
    queueMicrotask(() => { suppressAutosave = false })
  }

  // ---------------------------------------------------------------------------
  // SPA route awareness
  // ---------------------------------------------------------------------------
  // Detect SPA navigation (popstate + pushState/replaceState patch + a tick
  // fallback for environments that fire neither) and re-key the draft to the
  // new pathname. Without this, the toolbar keeps showing the old route's
  // count and markers fail to render because cssSelectors target stale DOM.

  function reloadForCurrentRoute() {
    if (typeof window === 'undefined') return
    const next = window.location.pathname
    if (next === currentPathname.value) return
    // Flush pending edits to the OLD pathname before switching keys.
    flushSave()
    suppressAutosave = true
    currentPathname.value = next
    const loaded = loadDraft(next)
    notes.value = loaded.notes
    // Replace preference values in-place so existing reactive consumers stay bound.
    for (const k of Object.keys(preferences) as (keyof HandoffPreferences)[]) {
      delete (preferences as Record<string, unknown>)[k]
    }
    Object.assign(preferences, DEFAULT_HANDOFF_PREFERENCES, loaded.preferences)
    screenshots.value = []
    quotaExceeded.value = false
    queueMicrotask(() => { suppressAutosave = false })
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('popstate', reloadForCurrentRoute)
    // Patch history.pushState/replaceState once globally so Vue Router /
    // Nuxt navigations also notify us. Both call into history API.
    const HIST = window.history as History & { __agentationRoutePatched?: boolean }
    if (!HIST.__agentationRoutePatched) {
      HIST.__agentationRoutePatched = true
      const origPush = HIST.pushState
      const origReplace = HIST.replaceState
      HIST.pushState = function (...args: Parameters<History['pushState']>) {
        const r = origPush.apply(this, args)
        window.dispatchEvent(new Event('agentation:routechange'))
        return r
      }
      HIST.replaceState = function (...args: Parameters<History['replaceState']>) {
        const r = origReplace.apply(this, args)
        window.dispatchEvent(new Event('agentation:routechange'))
        return r
      }
    }
    window.addEventListener('agentation:routechange', reloadForCurrentRoute)

    if (getCurrentInstance()) {
      onBeforeUnmount(() => {
        window.removeEventListener('popstate', reloadForCurrentRoute)
        window.removeEventListener('agentation:routechange', reloadForCurrentRoute)
      })
    }
  }

  return {
    notes,
    preferences,
    screenshots,
    quotaExceeded,
    addNote,
    updateNote,
    removeNote,
    addSection,
    updateSection,
    removeSection,
    addProperty,
    addScreenshot,
    getScreenshot,
    setPreference,
    clearDraft,
    flushSave,
  }
}

export type UseHandoffDraftReturn = ReturnType<typeof useHandoffDraft>

// =============================================================================
// Helpers
// =============================================================================

function createSection(type: HandoffSectionType): HandoffSection {
  return {
    id: generateId('section'),
    type,
    body: '',
    properties: [],
  }
}

function stripTextIfDisabled(element: HandoffElementContext, includeTextContent: boolean): HandoffElementContext {
  if (includeTextContent) return element
  if (!element.textContent) return element
  const clone = { ...element }
  delete clone.textContent
  return clone
}

let counter = 0
function generateId(prefix: string): string {
  counter += 1
  return `${prefix}-${Date.now().toString(36)}-${counter.toString(36)}`
}
