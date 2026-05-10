// =============================================================================
// useReviewer
// =============================================================================
//
// Reactive accessor for the currently signed-in reviewer. Returns the live
// reviewer ref + helpers tied to the singleton CloudflareAdapter exposed via
// useAgentationClient(). Login + display-name flows go through the adapter.

import { computed, type Ref } from 'vue'

import type {
  AgentationClient,
  LoginCredentials,
  Reviewer,
} from '../sync/adapter-types'

export interface UseReviewerReturn {
  reviewer: Readonly<Ref<Reviewer | null>>
  isAuthenticated: Readonly<Ref<boolean>>
  needsDisplayName: Readonly<Ref<boolean>>
  login(creds: LoginCredentials): Promise<void>
  setDisplayName(name: string): Promise<Reviewer>
  logout(): Promise<void>
}

export function useReviewer(
  client: AgentationClient,
  reviewer: Readonly<Ref<Reviewer | null>>,
): UseReviewerReturn {
  const isAuthenticated = computed(() => reviewer.value !== null)

  // Distinguish "logged in but missing display name" from "not logged in":
  // adapter only emits a Reviewer when display name is set, so a stored token
  // with a missing name leaves reviewer === null. Surface that gap to callers.
  const needsDisplayName = computed(() => {
    if (reviewer.value !== null) return false
    return client.auth.isAuthenticated()
  })

  async function login(creds: LoginCredentials): Promise<void> {
    await client.auth.login(creds)
  }

  async function setDisplayName(name: string): Promise<Reviewer> {
    return client.auth.setDisplayName(name)
  }

  async function logout(): Promise<void> {
    await client.auth.logout()
  }

  return {
    reviewer,
    isAuthenticated,
    needsDisplayName,
    login,
    setDisplayName,
    logout,
  }
}
