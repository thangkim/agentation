// =============================================================================
// useAuthReplay
// =============================================================================
//
// Wraps mutation calls so that an `AuthRequiredError` (token expired)
// stashes the in-flight action, opens the login modal, and replays the
// action after successful re-auth. Reviewers don't lose typed text to
// silent token expiry.

import { ref } from 'vue'

import { AuthRequiredError } from '../sync/adapter-types'

export type PendingAction<T = unknown> = {
  label: string
  run: () => Promise<T>
}

export interface UseAuthReplayReturn {
  pending: ReturnType<typeof ref<PendingAction | null>>
  needsLogin: ReturnType<typeof ref<boolean>>
  guard<T>(label: string, action: () => Promise<T>): Promise<T | null>
  replay(): Promise<void>
  cancel(): void
}

/**
 * `onAuthRequired` is called the first time a pending action is stashed —
 * use it to surface the login modal. The composable deliberately does not
 * import the modal itself so it stays UI-agnostic.
 */
export function useAuthReplay(options: {
  onAuthRequired: () => void
}): UseAuthReplayReturn {
  const pending = ref<PendingAction | null>(null)
  const needsLogin = ref(false)

  async function guard<T>(label: string, action: () => Promise<T>): Promise<T | null> {
    try {
      return await action()
    } catch (err) {
      if (err instanceof AuthRequiredError) {
        pending.value = { label, run: action as () => Promise<unknown> }
        if (!needsLogin.value) {
          needsLogin.value = true
          options.onAuthRequired()
        }
        return null
      }
      throw err
    }
  }

  async function replay(): Promise<void> {
    const action = pending.value
    if (!action) {
      needsLogin.value = false
      return
    }
    pending.value = null
    needsLogin.value = false
    try {
      await action.run()
    } catch (err) {
      if (err instanceof AuthRequiredError) {
        // Re-stash and re-prompt — user maybe cancelled login.
        pending.value = action
        needsLogin.value = true
        options.onAuthRequired()
        return
      }
      console.warn(`[Agentation] Replay of "${action.label}" failed:`, err)
    }
  }

  function cancel() {
    pending.value = null
    needsLogin.value = false
  }

  return { pending, needsLogin, guard, replay, cancel }
}
