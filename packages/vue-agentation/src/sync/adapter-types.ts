// =============================================================================
// Agentation Adapter Contract
// =============================================================================
//
// Shared interface every backend implementation must satisfy. Consumer code
// (composables, components) calls adapter methods only — never the underlying
// API directly. This is what lets us swap backends without touching call sites.
//
// Backends:
//   - LocalAdapter      — existing MCP / SQLite path for dev
//   - CloudflareAdapter — Pages Functions + D1 for shared previews

import type { Annotation } from "../types";

// -----------------------------------------------------------------------------
// Identity / Branch metadata
// -----------------------------------------------------------------------------

export type RoleId = "designer" | "pm" | "engineer";

export type Reviewer = {
  id: string;
  name: string;
  role: RoleId;
  roleLabel: string;
  isAdmin: boolean;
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
  /** Reviewer id of the session owner / moderator. */
  createdBy: string;
  createdAt: string;
  updatedAt: string;
};

// -----------------------------------------------------------------------------
// Annotation operations
// -----------------------------------------------------------------------------

export type AnnotationFilter = {
  /** When set, return only annotations created against this commit. */
  commitSha?: string;
  /** ISO timestamp; only return rows with `updated_at > since`. */
  since?: string;
  /** When false (default), hide soft-deleted rows. */
  includeDeleted?: boolean;
};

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

export type FeedbackStatus =
  | { enabled: false }
  | { enabled: true; session: SessionRecord };

export interface PersistenceAdapter {
  /** Returns whether feedback is enabled for the given context. Unauthenticated. */
  checkFeedbackStatus(ctx: SessionContext): Promise<FeedbackStatus>;

  /**
   * Enable feedback for a page. Caller becomes session owner / moderator.
   * Idempotent: re-enabling updates `latestCommitSha` if session already exists.
   */
  enableFeedback(ctx: SessionContext): Promise<SessionRecord>;

  /** Soft-disable feedback for a session. Owner / admin only. */
  disableFeedback(sessionId: string): Promise<void>;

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

  /** Bulk soft-delete every annotation on a session. Owner / admin only. */
  clearAnnotations(sessionId: string): Promise<void>;

  /**
   * Triggers the GitHub Actions remix workflow on the backend.
   * Adapters that don't support remix throw `RemixNotSupported`.
   * Only `CloudflareAdapter` will eventually implement this; `LocalAdapter`
   * never will.
   */
  requestRemix(input: RemixRequest): Promise<RemixDispatchResult>;
}

// -----------------------------------------------------------------------------
// Auth adapter (role-based shared accounts)
// -----------------------------------------------------------------------------

export type LoginCredentials = {
  role: RoleId;
  password: string;
};

export interface AuthAdapter {
  /** Current reviewer or null if not signed in. */
  getReviewer(): Reviewer | null;

  /** Resolves once any persisted session token has been validated. */
  ready(): Promise<void>;

  isAuthenticated(): boolean;

  /** Step 1: log in with role + shared password → issues session token. */
  login(creds: LoginCredentials): Promise<void>;

  /** Step 2: set or update the per-person display name on the reviewer row. */
  setDisplayName(name: string): Promise<Reviewer>;

  /** Clear local session token. Server tokens expire on their own clock. */
  logout(): Promise<void>;

  /** Subscribe to reviewer changes. */
  onChange(handler: (reviewer: Reviewer | null) => void): Unsubscribe;
}

export type Unsubscribe = () => void;

// -----------------------------------------------------------------------------
// Composed client
// -----------------------------------------------------------------------------

export type AdapterKind = "local" | "cloudflare";

export type AgentationClientConfig = {
  adapter: AdapterKind;
  /**
   * Backend-neutral config. Each adapter reads what it needs.
   *
   * CloudflareAdapter reads: apiBaseUrl (defaults to same-origin "/api").
   * LocalAdapter      reads: apiBaseUrl (= local MCP endpoint).
   */
  apiBaseUrl?: string;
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

export class AuthRequiredError extends Error {
  constructor(message = "Authentication required") {
    super(message);
    this.name = "AuthRequiredError";
  }
}

export class PermissionDeniedError extends Error {
  constructor(message = "Permission denied") {
    super(message);
    this.name = "PermissionDeniedError";
  }
}
