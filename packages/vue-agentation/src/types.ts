// =============================================================================
// Shared Types
// =============================================================================

export type Annotation = {
  id: string;
  x: number; // % of viewport width
  y: number; // px from top of document (absolute) OR viewport (if isFixed)
  comment: string;
  element: string;
  elementPath: string;
  timestamp: number;
  selectedText?: string;
  boundingBox?: { x: number; y: number; width: number; height: number };
  nearbyText?: string;
  cssClasses?: string;
  nearbyElements?: string;
  computedStyles?: string;
  fullPath?: string;
  accessibility?: string;
  isMultiSelect?: boolean; // true if created via drag selection
  isFixed?: boolean; // true if element has fixed/sticky positioning (marker stays fixed)
  vueComponents?: string; // Vue component hierarchy (e.g. "<App> <Dashboard> <HButton>")
  sourceFile?: string; // Source file path (dev mode only, e.g. "src/Button.vue:42")
  drawingIndex?: number; // Index of linked draw stroke (if any)
  elementBoundingBoxes?: Array<{
    x: number;
    y: number;
    width: number;
    height: number;
  }>; // Individual bounding boxes for multi-select hover highlighting

  // CSS changes from control panel inspect
  cssChanges?: Array<{ property: string; value: string }>;

  // Valid CSS selector for re-finding element after page refresh
  cssSelector?: string;

  // Live DOM reference (in-memory only, not serialized)
  targetElement?: HTMLElement;

  // Annotation kind (defaults to "feedback" when undefined — backward compat)
  kind?: "feedback" | "placement" | "rearrange";

  // Structured data for placement annotations
  placement?: {
    componentType: string;
    width: number;
    height: number;
    scrollY: number;
    text?: string;
  };

  // Structured data for rearrange annotations
  rearrange?: {
    selector: string;
    label: string;
    tagName: string;
    originalRect: { x: number; y: number; width: number; height: number };
    currentRect: { x: number; y: number; width: number; height: number };
  };

  // Protocol fields (added when syncing to server)
  sessionId?: string;
  url?: string;
  intent?: AnnotationIntent;
  severity?: AnnotationSeverity;
  status?: AnnotationStatus;
  thread?: ThreadMessage[];
  createdAt?: string;
  updatedAt?: string;
  resolvedAt?: string;
  resolvedBy?: "human" | "agent";
  authorId?: string;

  // Author attribution (Cloudflare adapter — feedback mode)
  authorName?: string;
  authorRoleLabel?: string;

  // Lane 1 context capture (auto, no HDS cooperation)
  /** Element-bounded screenshot as data URL (WebP @ 0.8, capped 500 KB). */
  screenshot?: string;
  screenshotMime?: string;
  appContext?: AppContext;

  // Lane 2 context (opt-in semantic labels from useAgentationContext) */
  semanticContext?: Record<string, string>;

  // Local-only sync tracking (not sent to server)
  _syncedTo?: string; // Session ID this annotation was synced to
};

// -----------------------------------------------------------------------------
// Annotation Enums
// -----------------------------------------------------------------------------

export type AnnotationIntent = "fix" | "change" | "question" | "approve";
export type AnnotationSeverity = "blocking" | "important" | "suggestion";
export type AnnotationStatus = "pending" | "acknowledged" | "resolved" | "dismissed";

// -----------------------------------------------------------------------------
// App context (Lane 1 capture)
// -----------------------------------------------------------------------------

export type AppContext = {
  url: string;            // pathname + search + hash
  scrollY: number;        // window.scrollY + closest scrollable ancestor
  viewport: { w: number; h: number };
  overlays: Array<{
    rect: { x: number; y: number; width: number; height: number };
    zIndex: number;
  }>;
};

// -----------------------------------------------------------------------------
// Session
// -----------------------------------------------------------------------------

export type Session = {
  id: string;
  url: string;
  status: SessionStatus;
  createdAt: string;
  updatedAt?: string;
  projectId?: string;
  metadata?: Record<string, unknown>;
};

export type SessionStatus = "active" | "approved" | "closed";

export type SessionWithAnnotations = Session & {
  annotations: Annotation[];
};

// -----------------------------------------------------------------------------
// Thread Messages
// -----------------------------------------------------------------------------

export type ThreadMessage = {
  id: string;
  role: "human" | "agent";
  content: string;
  timestamp: number;
};

