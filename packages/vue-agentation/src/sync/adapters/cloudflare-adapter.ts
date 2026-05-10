// =============================================================================
// CloudflareAdapter
// =============================================================================
// Implements PersistenceAdapter + AuthAdapter against the Pages Functions
// API defined in `server/api/`. Same-origin by default — pass `apiBaseUrl`
// when running the SPA on a different host than the API.

import type { Annotation } from "../../types";
import {
  AuthRequiredError,
  PermissionDeniedError,
  RemixNotSupported,
  type AnnotationFilter,
  type AuthAdapter,
  type FeedbackStatus,
  type LoginCredentials,
  type PersistenceAdapter,
  type RemixDispatchResult,
  type RemixRequest,
  type Reviewer,
  type SessionContext,
  type SessionRecord,
  type Unsubscribe,
} from "../adapter-types";

const TOKEN_KEY = "agentation:cloudflare:token";
const TOKEN_EXPIRES_KEY = "agentation:cloudflare:token-expires";

type LoginResponse = {
  token: string;
  expiresAt: string;
  role: { id: string; label: string; isAdmin: boolean };
  needsDisplayName: boolean;
};

type MeResponse = {
  reviewer: Reviewer | null;
  needsDisplayName: boolean;
};

type SessionResponse = { session: SessionRecord };
type AnnotationResponse = { annotation: Annotation };
type AnnotationsResponse = { annotations: Annotation[] };
type StatusResponse = FeedbackStatus;

function readStoredToken(): string | null {
  if (typeof localStorage === "undefined") return null;
  const expires = localStorage.getItem(TOKEN_EXPIRES_KEY);
  if (expires && new Date(expires.replace(" ", "T") + "Z").getTime() < Date.now()) {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(TOKEN_EXPIRES_KEY);
    return null;
  }
  return localStorage.getItem(TOKEN_KEY);
}

function writeStoredToken(token: string, expiresAt: string): void {
  if (typeof localStorage === "undefined") return;
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(TOKEN_EXPIRES_KEY, expiresAt);
}

function clearStoredToken(): void {
  if (typeof localStorage === "undefined") return;
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(TOKEN_EXPIRES_KEY);
}

export class CloudflareAdapter implements PersistenceAdapter, AuthAdapter {
  private token: string | null;
  private reviewer: Reviewer | null = null;
  private readonly listeners = new Set<(reviewer: Reviewer | null) => void>();
  private readyPromise: Promise<void> | null = null;

  constructor(private readonly apiBaseUrl: string = "/api") {
    this.token = readStoredToken();
  }

  // -------------------------------------------------------------------------
  // HTTP plumbing
  // -------------------------------------------------------------------------

  private url(path: string, query?: Record<string, string | number | undefined>): string {
    const base = this.apiBaseUrl.replace(/\/$/, "");
    const url = `${base}${path.startsWith("/") ? path : `/${path}`}`;
    if (!query) return url;
    const params = Object.entries(query)
      .filter(([, v]) => v !== undefined && v !== null && v !== "")
      .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
    return params.length ? `${url}?${params.join("&")}` : url;
  }

  private async request<T>(
    method: string,
    path: string,
    options: { body?: unknown; query?: Record<string, string | number | undefined>; auth?: boolean } = {},
  ): Promise<T> {
    const headers: Record<string, string> = {};
    if (options.body !== undefined) headers["content-type"] = "application/json";
    if (options.auth !== false && this.token) headers.authorization = `Bearer ${this.token}`;

    const res = await fetch(this.url(path, options.query), {
      method,
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });

    if (res.status === 401) {
      this.handleAuthExpired();
      throw new AuthRequiredError();
    }
    if (res.status === 403) {
      const text = await res.text();
      throw new PermissionDeniedError(text || "Permission denied");
    }
    if (!res.ok) {
      const text = await res.text();
      throw new Error(`${method} ${path} failed: ${res.status} ${text}`);
    }
    if (res.status === 204) return undefined as T;
    return res.json() as Promise<T>;
  }

  private setReviewer(reviewer: Reviewer | null): void {
    this.reviewer = reviewer;
    for (const fn of this.listeners) fn(reviewer);
  }

  private handleAuthExpired(): void {
    if (this.token) {
      this.token = null;
      clearStoredToken();
      this.setReviewer(null);
    }
  }

  // -------------------------------------------------------------------------
  // AuthAdapter
  // -------------------------------------------------------------------------

  getReviewer(): Reviewer | null {
    return this.reviewer;
  }

  isAuthenticated(): boolean {
    return !!this.reviewer;
  }

  ready(): Promise<void> {
    if (this.readyPromise) return this.readyPromise;
    this.readyPromise = (async () => {
      if (!this.token) return;
      try {
        const me = await this.request<MeResponse>("GET", "/auth/me");
        if (me.reviewer) this.setReviewer(me.reviewer);
      } catch {
        // Treat any auth failure as logged-out; user can log in again.
        this.handleAuthExpired();
      }
    })();
    return this.readyPromise;
  }

  async login(creds: LoginCredentials): Promise<void> {
    const res = await this.request<LoginResponse>("POST", "/auth/login", {
      body: creds,
      auth: false,
    });
    this.token = res.token;
    writeStoredToken(res.token, res.expiresAt);
    // Reviewer is incomplete until display name is set.
    this.setReviewer(null);
  }

  async setDisplayName(name: string): Promise<Reviewer> {
    const res = await this.request<{ reviewer: Reviewer }>("POST", "/auth/set-name", {
      body: { name },
    });
    this.setReviewer(res.reviewer);
    return res.reviewer;
  }

  async logout(): Promise<void> {
    if (this.token) {
      try {
        await this.request<unknown>("POST", "/auth/logout");
      } catch {
        // Ignore — local cleanup is enough.
      }
    }
    this.token = null;
    clearStoredToken();
    this.setReviewer(null);
  }

  onChange(handler: (reviewer: Reviewer | null) => void): Unsubscribe {
    this.listeners.add(handler);
    return () => this.listeners.delete(handler);
  }

  // -------------------------------------------------------------------------
  // PersistenceAdapter
  // -------------------------------------------------------------------------

  async checkFeedbackStatus(ctx: SessionContext): Promise<FeedbackStatus> {
    return this.request<StatusResponse>("GET", "/feedback/status", {
      auth: false,
      query: { repo: ctx.repo, branch: ctx.branch, path: ctx.routePath },
    });
  }

  async enableFeedback(ctx: SessionContext): Promise<SessionRecord> {
    const res = await this.request<SessionResponse>("POST", "/feedback/enable", {
      body: {
        repo: ctx.repo,
        branch: ctx.branch,
        routePath: ctx.routePath,
        commitSha: ctx.commitSha ?? null,
      },
    });
    return res.session;
  }

  async disableFeedback(sessionId: string): Promise<void> {
    await this.request<unknown>("DELETE", `/feedback/disable/${encodeURIComponent(sessionId)}`);
  }

  async listAnnotations(sessionId: string, filter?: AnnotationFilter): Promise<Annotation[]> {
    const res = await this.request<AnnotationsResponse>(
      "GET",
      `/sessions/${encodeURIComponent(sessionId)}/annotations`,
      {
        query: {
          since: filter?.since,
          commit: filter?.commitSha,
          includeDeleted: filter?.includeDeleted ? "1" : undefined,
        },
      },
    );
    return res.annotations;
  }

  async createAnnotation(sessionId: string, annotation: Annotation): Promise<Annotation> {
    const res = await this.request<AnnotationResponse>("POST", "/annotations", {
      body: { sessionId, annotation },
    });
    return res.annotation;
  }

  async updateAnnotation(annotationId: string, patch: Partial<Annotation>): Promise<Annotation> {
    const res = await this.request<AnnotationResponse>(
      "PATCH",
      `/annotations/${encodeURIComponent(annotationId)}`,
      { body: { annotation: patch } },
    );
    return res.annotation;
  }

  async deleteAnnotation(annotationId: string): Promise<void> {
    await this.request<unknown>("DELETE", `/annotations/${encodeURIComponent(annotationId)}`);
  }

  async clearAnnotations(sessionId: string): Promise<void> {
    await this.request<unknown>(
      "DELETE",
      `/sessions/${encodeURIComponent(sessionId)}/annotations`,
    );
  }

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  async requestRemix(_input: RemixRequest): Promise<RemixDispatchResult> {
    throw new RemixNotSupported("cloudflare");
  }
}
