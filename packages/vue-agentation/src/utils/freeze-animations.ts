// =============================================================================
// Freeze Animations (Vue-safe)
// =============================================================================
//
// Monkey-patches setTimeout and setInterval so that callbacks are silently
// skipped while frozen. Also injects CSS to pause CSS animations/transitions,
// pauses WAAPI animations, and pauses videos.
//
// [RT-2] IMPORTANT: Does NOT patch requestAnimationFrame — Vue 3's scheduler
// depends on rAF and patching it bricks reactive updates. CSS freeze + WAAPI
// pause handle visual animations; only rAF-based JS animations are unpatched
// (acceptable tradeoff to protect Vue).
//
// Toolbar/popup code must import `originalSetTimeout` etc. to bypass the patch.
//
// Patches are installed as a side effect of importing this module.
// =============================================================================

// Exclude selectors — agentation UI elements should never be frozen
const EXCLUDE_ATTRS = [
  "data-feedback-toolbar",
  "data-annotation-popup",
  "data-annotation-marker",
];
const NOT_SELECTORS = EXCLUDE_ATTRS
  .flatMap((a) => [`:not([${a}])`, `:not([${a}] *)`])
  .join("");

const STYLE_ID = "feedback-freeze-styles";
const STATE_KEY = "__agentation_freeze";

// ---------------------------------------------------------------------------
// Shared mutable state on window (survives HMR module re-execution)
// ---------------------------------------------------------------------------
interface FreezeState {
  frozen: boolean;
  installed: boolean;
  origSetTimeout: typeof setTimeout;
  origSetInterval: typeof setInterval;
  // [RT-2] rAF is NOT patched — Vue scheduler depends on it
  // Queues live on window so they survive HMR module re-execution
  pausedAnimations: Animation[];
  frozenTimeoutQueue: Array<() => void>;
}

function getState(): FreezeState {
  if (typeof window === "undefined") {
    // SSR stub
    return {
      frozen: false,
      installed: true, // prevent patching on server
      origSetTimeout: setTimeout,
      origSetInterval: setInterval,
      pausedAnimations: [],
      frozenTimeoutQueue: [],
    };
  }
  const w = window as any;
  if (!w[STATE_KEY]) {
    w[STATE_KEY] = {
      frozen: false,
      installed: false,
      origSetTimeout: null,
      origSetInterval: null,
      pausedAnimations: [],
      frozenTimeoutQueue: [],
    };
  }
  return w[STATE_KEY];
}

const _s = getState();

// ---------------------------------------------------------------------------
// Install patches (once — survives HMR because `installed` lives on window)
// ---------------------------------------------------------------------------
if (typeof window !== "undefined" && !_s.installed) {
  // Save the real functions
  _s.origSetTimeout = window.setTimeout.bind(window);
  _s.origSetInterval = window.setInterval.bind(window);
  // [RT-2] rAF intentionally NOT patched — Vue 3 scheduler depends on it

  // Patch setTimeout — queue callback when frozen (replayed on unfreeze)
  (window as any).setTimeout = (
    handler: TimerHandler,
    timeout?: number,
    ...args: any[]
  ): number => {
    if (typeof handler === "string") {
      return _s.origSetTimeout(handler, timeout) as unknown as number;
    }
    return _s.origSetTimeout(
      (...a: any[]) => {
        if (_s.frozen) {
          _s.frozenTimeoutQueue.push(() => (handler as Function)(...a));
        } else {
          (handler as Function)(...a);
        }
      },
      timeout,
      ...args,
    ) as unknown as number;
  };

  // Patch setInterval — skip callback when frozen
  (window as any).setInterval = (
    handler: TimerHandler,
    timeout?: number,
    ...args: any[]
  ): number => {
    if (typeof handler === "string") {
      return _s.origSetInterval(handler, timeout) as unknown as number;
    }
    return _s.origSetInterval(
      (...a: any[]) => {
        if (!_s.frozen) (handler as Function)(...a);
      },
      timeout,
      ...args,
    ) as unknown as number;
  };

  _s.installed = true;
}

// ---------------------------------------------------------------------------
// Exports — original (unpatched) timing functions for toolbar/popup use
// ---------------------------------------------------------------------------
export const originalSetTimeout = _s.origSetTimeout;
export const originalSetInterval = _s.origSetInterval;

// ---------------------------------------------------------------------------
// Freeze / Unfreeze
// ---------------------------------------------------------------------------

function isAgentationElement(el: Element | null): boolean {
  if (!el) return false;
  return EXCLUDE_ATTRS.some((attr) => !!el.closest?.(`[${attr}]`));
}

export function freeze(): void {
  if (typeof document === "undefined") return;
  if (_s.frozen) return;
  _s.frozen = true;
  _s.frozenTimeoutQueue = [];

  // CSS injection — pause CSS animations and kill transitions
  let style = document.getElementById(STYLE_ID);
  if (!style) {
    style = document.createElement("style");
    style.id = STYLE_ID;
  }
  style.textContent = `
    *${NOT_SELECTORS},
    *${NOT_SELECTORS}::before,
    *${NOT_SELECTORS}::after {
      animation-play-state: paused !important;
      transition: none !important;
    }
  `;
  document.head.appendChild(style);

  // WAAPI — pause only RUNNING non-agentation animations and store references
  // (pausing finished animations would restart them on play(), breaking entrance anims)
  _s.pausedAnimations = [];
  try {
    document.getAnimations().forEach((anim) => {
      if (anim.playState !== "running") return;
      const target = (anim.effect as KeyframeEffect)?.target as Element | null;
      if (!isAgentationElement(target)) {
        anim.pause();
        _s.pausedAnimations.push(anim);
      }
    });
  } catch {
    // getAnimations may not be available in all environments
  }

  // Pause videos
  document.querySelectorAll("video").forEach((video) => {
    if (!video.paused) {
      video.dataset.wasPaused = "false";
      video.pause();
    }
  });
}

export function unfreeze(): void {
  if (typeof document === "undefined") return;
  if (!_s.frozen) return;
  _s.frozen = false;

  // Replay queued setTimeout callbacks asynchronously (resolves stuck delay()
  // Promises, restarts animation loops interrupted by visibilitychange, etc.)
  // Using origSetTimeout(cb, 0) avoids blocking the main thread in one go.
  // Re-check _s.frozen before executing — if freeze() was called again between
  // scheduling and execution, re-queue the callback instead of running it.
  const timeoutQueue = _s.frozenTimeoutQueue;
  _s.frozenTimeoutQueue = [];
  for (const cb of timeoutQueue) {
    _s.origSetTimeout(() => {
      if (_s.frozen) {
        _s.frozenTimeoutQueue.push(cb);
        return;
      }
      try {
        cb();
      } catch (e) {
        console.warn("[agentation] Error replaying queued timeout:", e);
      }
    }, 0);
  }

  // WAAPI — resume the exact animations we paused BEFORE removing CSS
  // (removing CSS first can cause the browser to replace animation objects)
  for (const anim of _s.pausedAnimations) {
    try {
      anim.play();
    } catch (e) {
      console.warn("[agentation] Error resuming animation:", e);
    }
  }
  _s.pausedAnimations = [];

  // Now remove CSS injection
  document.getElementById(STYLE_ID)?.remove();

  // Resume videos
  document.querySelectorAll("video").forEach((video) => {
    if (video.dataset.wasPaused === "false") {
      video.play().catch(() => {});
      delete video.dataset.wasPaused;
    }
  });
}
