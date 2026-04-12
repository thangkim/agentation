// =============================================================================
// Storage Utilities
// =============================================================================
//
// TODO: Abstract this to accept a StorageAdapter interface for custom storage
// (IndexedDB, API backend, etc.)
//

import type { Annotation } from "../types";

const STORAGE_PREFIX = "feedback-annotations-";
const DEFAULT_RETENTION_DAYS = 7;

export function getStorageKey(pathname: string): string {
  return `${STORAGE_PREFIX}${pathname}`;
}

export function loadAnnotations<T = Annotation>(pathname: string): T[] {
  if (typeof window === "undefined") return [];
  try {
    const stored = localStorage.getItem(getStorageKey(pathname));
    if (!stored) return [];
    const data = JSON.parse(stored);
    const cutoff = Date.now() - DEFAULT_RETENTION_DAYS * 24 * 60 * 60 * 1000;
    return data.filter((a: { timestamp?: number }) => !a.timestamp || a.timestamp > cutoff);
  } catch {
    return [];
  }
}

export function saveAnnotations<T = Annotation>(pathname: string, annotations: T[]): void {
  if (typeof window === "undefined") return;
  try {
    // Strip non-serializable fields (HTMLElement refs) before saving
    const serializable = annotations.map((a: any) => {
      const { targetElement, ...rest } = a;
      return rest;
    });
    localStorage.setItem(getStorageKey(pathname), JSON.stringify(serializable));
  } catch {
    // localStorage might be full or disabled
  }
}

export function clearAnnotations(pathname: string): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(getStorageKey(pathname));
  } catch {
    // ignore
  }
}

/**
 * Load all annotations from localStorage across all pages.
 * Returns a map of pathname -> annotations.
 */
export function loadAllAnnotations<T = Annotation>(): Map<string, T[]> {
  const result = new Map<string, T[]>();
  if (typeof window === "undefined") return result;

  try {
    const cutoff = Date.now() - DEFAULT_RETENTION_DAYS * 24 * 60 * 60 * 1000;
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key?.startsWith(STORAGE_PREFIX)) {
        const pathname = key.slice(STORAGE_PREFIX.length);
        const stored = localStorage.getItem(key);
        if (stored) {
          const data = JSON.parse(stored);
          const filtered = data.filter(
            (a: { timestamp?: number }) => !a.timestamp || a.timestamp > cutoff
          );
          if (filtered.length > 0) {
            result.set(pathname, filtered);
          }
        }
      }
    }
  } catch {
    // ignore errors
  }

  return result;
}

// =============================================================================
// Sync Marker Utilities
// =============================================================================
//
// These helpers manage the `_syncedTo` field on annotations, which tracks
// whether an annotation has been synced to a particular session/destination.
// The underscore prefix indicates this is an internal field.
//

type AnnotationWithSyncMarker = Annotation & { _syncedTo?: string };

/**
 * Save annotations with a sync marker indicating they've been synced to a session.
 * Adds `_syncedTo: sessionId` to each annotation before saving.
 */
export function saveAnnotationsWithSyncMarker(
  pathname: string,
  annotations: Annotation[],
  sessionId: string
): void {
  const marked = annotations.map((annotation) => ({
    ...annotation,
    _syncedTo: sessionId,
  }));
  saveAnnotations(pathname, marked);
}

/**
 * Get annotations that haven't been synced to the given session.
 * Returns annotations without a `_syncedTo` marker, or with a different session ID.
 * If no sessionId provided, returns annotations without any sync marker.
 */
export function getUnsyncedAnnotations(
  pathname: string,
  sessionId?: string
): Annotation[] {
  const annotations = loadAnnotations<AnnotationWithSyncMarker>(pathname);
  return annotations.filter((annotation) => {
    if (!annotation._syncedTo) return true;
    if (sessionId && annotation._syncedTo !== sessionId) return true;
    return false;
  });
}

/**
 * Remove `_syncedTo` markers from all annotations for a pathname.
 * Useful when resetting sync state or changing sync destination.
 */
export function clearSyncMarkers(pathname: string): void {
  const annotations = loadAnnotations<AnnotationWithSyncMarker>(pathname);
  const cleaned = annotations.map((annotation) => {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { _syncedTo, ...rest } = annotation;
    return rest as Annotation;
  });
  saveAnnotations(pathname, cleaned);
}

// =============================================================================
// Layout Mode Storage
// =============================================================================

const DESIGN_PREFIX = "agentation-design-";

export function loadDesignPlacements<T = unknown>(pathname: string): T[] {
  if (typeof window === "undefined") return [];
  try {
    const stored = localStorage.getItem(`${DESIGN_PREFIX}${pathname}`);
    if (!stored) return [];
    return JSON.parse(stored);
  } catch {
    return [];
  }
}

export function saveDesignPlacements<T = unknown>(pathname: string, placements: T[]): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(`${DESIGN_PREFIX}${pathname}`, JSON.stringify(placements));
  } catch {
    // localStorage might be full or disabled
  }
}

export function clearDesignPlacements(pathname: string): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(`${DESIGN_PREFIX}${pathname}`);
  } catch {
    // ignore
  }
}

// =============================================================================
// Rearrange Mode Storage
// =============================================================================

const REARRANGE_PREFIX = "agentation-rearrange-";

export function loadRearrangeState<T = unknown>(pathname: string): T | null {
  if (typeof window === "undefined") return null;
  try {
    const stored = localStorage.getItem(`${REARRANGE_PREFIX}${pathname}`);
    if (!stored) return null;
    return JSON.parse(stored);
  } catch {
    return null;
  }
}

export function saveRearrangeState<T = unknown>(pathname: string, state: T): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(`${REARRANGE_PREFIX}${pathname}`, JSON.stringify(state));
  } catch {
    // localStorage might be full or disabled
  }
}

export function clearRearrangeState(pathname: string): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(`${REARRANGE_PREFIX}${pathname}`);
  } catch {
    // ignore
  }
}

// =============================================================================
// Wireframe Storage (persists wireframe state across page refresh)
// =============================================================================

const WIREFRAME_PREFIX = "agentation-wireframe-";

export function loadWireframeState<T = unknown>(pathname: string): { rearrange: T | null; placements: unknown[]; purpose: string } | null {
  if (typeof window === "undefined") return null;
  try {
    const stored = localStorage.getItem(`${WIREFRAME_PREFIX}${pathname}`);
    if (!stored) return null;
    return JSON.parse(stored);
  } catch {
    return null;
  }
}

export function saveWireframeState(pathname: string, state: { rearrange: unknown; placements: unknown[]; purpose: string }): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(`${WIREFRAME_PREFIX}${pathname}`, JSON.stringify(state));
  } catch {
    // localStorage might be full or disabled
  }
}

export function clearWireframeState(pathname: string): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(`${WIREFRAME_PREFIX}${pathname}`);
  } catch {
    // ignore
  }
}

// =============================================================================
// Session Storage
// =============================================================================

const SESSION_PREFIX = "agentation-session-";

export function getSessionStorageKey(pathname: string): string {
  return `${SESSION_PREFIX}${pathname}`;
}

export function loadSessionId(pathname: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    return localStorage.getItem(getSessionStorageKey(pathname));
  } catch {
    return null;
  }
}

export function saveSessionId(pathname: string, sessionId: string): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(getSessionStorageKey(pathname), sessionId);
  } catch {
    // localStorage might be full or disabled
  }
}

export function clearSessionId(pathname: string): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(getSessionStorageKey(pathname));
  } catch {
    // ignore
  }
}

// =============================================================================
// Annotation History Storage
// =============================================================================

const HISTORY_KEY = 'agentation-annotation-history'
const LEGACY_HISTORY_KEY = 'agentation-copy-history'
const MAX_HISTORY_ITEMS = 10
const HISTORY_SCHEMA_VERSION = 3

/** Serializable annotation snapshot — strips non-serializable fields */
export type AnnotationSnapshot = Omit<Annotation, 'targetElement'>

export type AnnotationHistoryItem = {
  id: string
  timestamp: number
  pathname: string
  summary: string
  /** Full markdown output — only present if entry was created via copy */
  fullOutput?: string
  annotationCount: number
  /** Snapshot of all annotations at the time the entry was created */
  annotations: AnnotationSnapshot[]
}

type AnnotationHistoryStore = {
  version: number
  items: AnnotationHistoryItem[]
}

function migrateHistory(raw: unknown): AnnotationHistoryStore {
  if (Array.isArray(raw)) {
    return { version: HISTORY_SCHEMA_VERSION, items: migrateItems(raw) }
  }
  const store = raw as Partial<AnnotationHistoryStore>
  const items = migrateItems(store.items ?? [])
  return { version: HISTORY_SCHEMA_VERSION, items }
}

/** Migrate legacy items — ensure annotations field, drop removed fields */
function migrateItems(items: any[]): AnnotationHistoryItem[] {
  return items.map(item => ({
    id: item.id,
    timestamp: item.timestamp,
    pathname: item.pathname ?? '',
    summary: item.summary ?? '',
    fullOutput: item.fullOutput || undefined,
    annotationCount: item.annotationCount ?? item.annotations?.length ?? 0,
    annotations: item.annotations ?? [],
  }))
}

export function loadAnnotationHistory(): AnnotationHistoryItem[] {
  if (typeof window === 'undefined') return []
  try {
    // Try new key first, fall back to legacy key
    const stored = localStorage.getItem(HISTORY_KEY)
      ?? localStorage.getItem(LEGACY_HISTORY_KEY)
    if (!stored) return []
    const parsed = JSON.parse(stored)
    return migrateHistory(parsed).items
  } catch {
    return []
  }
}

export function saveAnnotationHistoryItem(item: AnnotationHistoryItem): void {
  if (typeof window === 'undefined') return
  try {
    const items = loadAnnotationHistory()
    items.unshift(item)
    const trimmed = items.slice(0, MAX_HISTORY_ITEMS)
    const store: AnnotationHistoryStore = { version: HISTORY_SCHEMA_VERSION, items: trimmed }
    localStorage.setItem(HISTORY_KEY, JSON.stringify(store))
  } catch {
    // localStorage might be full or disabled
  }
}

export function updateAnnotationHistoryItem(
  id: string,
  patch: Partial<Omit<AnnotationHistoryItem, 'id'>>,
): void {
  if (typeof window === 'undefined') return
  try {
    const items = loadAnnotationHistory()
    const idx = items.findIndex(i => i.id === id)
    if (idx === -1) return
    items[idx] = { ...items[idx], ...patch }
    const store: AnnotationHistoryStore = { version: HISTORY_SCHEMA_VERSION, items }
    localStorage.setItem(HISTORY_KEY, JSON.stringify(store))
  } catch {
    // ignore
  }
}

export function deleteAnnotationHistoryItem(id: string): void {
  if (typeof window === 'undefined') return
  try {
    const items = loadAnnotationHistory().filter(i => i.id !== id)
    const store: AnnotationHistoryStore = { version: HISTORY_SCHEMA_VERSION, items }
    localStorage.setItem(HISTORY_KEY, JSON.stringify(store))
  } catch {
    // ignore
  }
}

export function clearAnnotationHistory(): void {
  if (typeof window === 'undefined') return
  try {
    localStorage.removeItem(HISTORY_KEY)
    localStorage.removeItem(LEGACY_HISTORY_KEY)
  } catch {
    // ignore
  }
}

// =============================================================================
// Toolbar Visibility (per-tab session)
// =============================================================================

const TOOLBAR_HIDDEN_SESSION_KEY = `${SESSION_PREFIX}toolbar-hidden`;

export function loadToolbarHidden(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return sessionStorage.getItem(TOOLBAR_HIDDEN_SESSION_KEY) === "1";
  } catch {
    return false;
  }
}

export function saveToolbarHidden(hidden: boolean): void {
  if (typeof window === "undefined") return;
  try {
    if (hidden) {
      sessionStorage.setItem(TOOLBAR_HIDDEN_SESSION_KEY, "1");
    } else {
      sessionStorage.removeItem(TOOLBAR_HIDDEN_SESSION_KEY);
    }
  } catch {
    // ignore
  }
}
