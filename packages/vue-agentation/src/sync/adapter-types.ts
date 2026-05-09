// =============================================================================
// Agentation Adapter Contract
// =============================================================================
//
// Shared interface that every backend implementation (LocalAdapter,
// SupabaseAdapter, future CloudflareAdapter) must satisfy. Consumer code
// (composables, components) calls adapter methods only — never the
// underlying SDK directly. This is what lets us swap backends without
// touching call sites.
//
// Phase 00 ships the types. Implementations land in Phase 03A
// (SupabaseAdapter) and the existing local sync stays as LocalAdapter.

import type { Annotation } from "../types";

// -----------------------------------------------------------------------------
// Identity / Branch metadata
// -----------------------------------------------------------------------------

export type Reviewer = {
  id: string;
  name: string | null;
  email: string | null;
};

export type SessionKey = {
  repo: string;
  branch: string;
  routePath: string;
};

export type SessionContext = SessionKey & {
  /** Build-time commit SHA. May be undefined in local dev. */
  commitSha?: string;
};

export type SessionRecord = SessionKey & {
  id: string;
  latestCommitSha: string | null;
  createdAt: string;
  updatedAt: string;
};

// -----------------------------------------------------------------------------
// Annotation operations
// -----------------------------------------------------------------------------

export type AnnotationFilter = {
  /** When set, return only annotations created against this commit. */
  commitSha?: string;
  /** When false, hide soft-deleted rows. Default: false. */
  includeDeleted?: boolean;
};

export type AnnotationChange =
  | { kind: "created"; annotation: Annotation }
  | { kind: "updated"; annotation: Annotation }
  | { kind: "deleted"; annotationId: string };

export type Unsubscribe = () => void;

// -----------------------------------------------------------------------------
// Remix
// -----------------------------------------------------------------------------

export type RemixRequest = {
  sourceBranch: string;
  sourceCommitSha: string;
  /** Optional reviewer-supplied target branch. Adapter sanitizes. */
  requestedTargetBranch?: string;
};

export type RemixDispatchResult = {
  lineageId: string;
  targetBranch: string;
  /** Filled in async by webhook or status poll; undefined initially. */
  workflowRunUrl?: string;
};

// -----------------------------------------------------------------------------
// Persistence adapter
// -----------------------------------------------------------------------------

export interface PersistenceAdapter {
  resolveSession(ctx: SessionContext): Promise<SessionRecord>;

  listAnnotations(
    sessionId: string,
    filter?: AnnotationFilter,
  ): Promise<Annotation[]>;

  createAnnotation(
    sessionId: string,
    annotation: Annotation,
  ): Promise<Annotation>;

  updateAnnotation(
    annotationId: string,
    patch: Partial<Annotation>,
  ): Promise<Annotation>;

  deleteAnnotation(annotationId: string): Promise<void>;

  /**
   * Subscribe to changes for a session. Returns an unsubscribe fn.
   * Adapters without realtime support may fall back to polling
   * internally — call sites stay the same.
   */
  subscribeAnnotations(
    sessionId: string,
    onChange: (change: AnnotationChange) => void,
  ): Unsubscribe;

  /**
   * Phase 05. Adapters without remix support throw `RemixNotSupported`.
   */
  requestRemix(input: RemixRequest): Promise<RemixDispatchResult>;
}

// -----------------------------------------------------------------------------
// Auth adapter
// -----------------------------------------------------------------------------

export interface AuthAdapter {
  /** Current reviewer or null if not signed in. */
  getReviewer(): Reviewer | null;

  /** Resolves once the initial auth state has loaded. */
  ready(): Promise<void>;

  signInWithMagicLink(email: string): Promise<void>;
  signInAnonymously(): Promise<Reviewer>;
  signOut(): Promise<void>;

  /** Subscribe to reviewer changes. */
  onChange(handler: (reviewer: Reviewer | null) => void): Unsubscribe;
}

// -----------------------------------------------------------------------------
// Composed client
// -----------------------------------------------------------------------------

export type AdapterKind = "local" | "supabase" | "cloudflare";

export type AgentationClientConfig = {
  adapter: AdapterKind;
  /**
   * Backend-neutral config. Each adapter reads what it needs.
   *
   * SupabaseAdapter reads: apiBaseUrl (= SUPABASE_URL), authKey (= anon key).
   * LocalAdapter reads:    apiBaseUrl (= local MCP endpoint).
   * Future CloudflareAdapter reads: apiBaseUrl (= /api/agentation base).
   */
  apiBaseUrl: string;
  authKey?: string;
  /** Build-time identity used to scope sessions. */
  context: SessionContext;
};

export interface AgentationClient {
  readonly persistence: PersistenceAdapter;
  readonly auth: AuthAdapter;
  readonly context: SessionContext;
}

// -----------------------------------------------------------------------------
// Errors
// -----------------------------------------------------------------------------

export class RemixNotSupported extends Error {
  constructor(adapter: AdapterKind) {
    super(`Remix is not supported by adapter "${adapter}".`);
    this.name = "RemixNotSupported";
  }
}

export class AdapterNotConfigured extends Error {
  constructor(adapter: AdapterKind, missing: string) {
    super(`Adapter "${adapter}" missing required config: ${missing}.`);
    this.name = "AdapterNotConfigured";
  }
}
