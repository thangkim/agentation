<script setup lang="ts">
// =============================================================================
// LoginModal
// =============================================================================
//
// Two-step flow:
//   1. Role picker (Designer / PM / Engineer) + shared password
//   2. Display-name prompt (skipped if reviewer already has a name on file)
//
// On success the modal calls `onAuthenticated()` so the host can replay any
// stashed mutation and dismiss the modal.

import { computed, nextTick, onMounted, ref, watch } from 'vue'

import type { LoginCredentials, Reviewer, RoleId } from '../../sync/adapter-types'

const props = defineProps<{
  /** Render the modal? Host controls open/close. */
  shown: boolean
  /** "Reviewer is logged in but missing a display name" — skip step 1. */
  needsDisplayName?: boolean
  reason?: string
  login: (creds: LoginCredentials) => Promise<void>
  setDisplayName: (name: string) => Promise<Reviewer>
  /** Called when the modal can dismiss (login succeeded + name set). */
  onAuthenticated: () => void
  onDismiss: () => void
}>()

type Role = { id: RoleId; label: string }
const ROLES: Role[] = [
  { id: 'designer', label: 'Designer' },
  { id: 'pm', label: 'PM' },
  { id: 'engineer', label: 'Engineer' },
]

const step = ref<'login' | 'name'>(props.needsDisplayName ? 'name' : 'login')
const role = ref<RoleId>('designer')
const password = ref('')
const displayName = ref('')
const submitting = ref(false)
const error = ref<string | null>(null)

const passwordRef = ref<HTMLInputElement | null>(null)
const nameRef = ref<HTMLInputElement | null>(null)

watch(
  () => props.shown,
  (open) => {
    if (!open) return
    error.value = null
    submitting.value = false
    step.value = props.needsDisplayName ? 'name' : 'login'
    nextTick(() => focusActiveStep())
  },
)
watch(
  () => props.needsDisplayName,
  (need) => {
    if (need && step.value === 'login') step.value = 'name'
  },
)

onMounted(() => {
  if (props.shown) focusActiveStep()
})

function focusActiveStep() {
  if (step.value === 'login') passwordRef.value?.focus()
  else nameRef.value?.focus()
}

async function submitLogin() {
  if (submitting.value) return
  if (!password.value.trim()) {
    error.value = 'Password is required'
    return
  }
  submitting.value = true
  error.value = null
  try {
    await props.login({ role: role.value, password: password.value })
    password.value = ''
    step.value = 'name'
    nextTick(() => focusActiveStep())
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Login failed'
  } finally {
    submitting.value = false
  }
}

async function submitName() {
  if (submitting.value) return
  const name = displayName.value.trim()
  if (!name) {
    error.value = 'Name is required'
    return
  }
  submitting.value = true
  error.value = null
  try {
    await props.setDisplayName(name)
    displayName.value = ''
    props.onAuthenticated()
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Could not set name'
  } finally {
    submitting.value = false
  }
}

function onSubmit(e: Event) {
  e.preventDefault()
  if (step.value === 'login') void submitLogin()
  else void submitName()
}

const title = computed(() =>
  step.value === 'login' ? 'Sign in to leave feedback' : 'Pick a display name',
)
</script>

<template>
  <Teleport to="body">
    <div v-if="shown" class="login-modal-backdrop" @click.self="onDismiss">
      <div
        class="login-modal"
        role="dialog"
        :aria-label="title"
        @click.stop
      >
        <header class="header">
          <h2 v-text="title" />
          <button
            type="button"
            class="close"
            aria-label="Close"
            @click="onDismiss"
          >
            ×
          </button>
        </header>

        <p v-if="reason" class="reason" v-text="reason" />

        <form class="body" @submit="onSubmit">
          <template v-if="step === 'login'">
            <label class="field">
              <span class="label">Role</span>
              <div class="role-row">
                <button
                  v-for="r in ROLES"
                  :key="r.id"
                  type="button"
                  :class="['role-pill', role === r.id ? 'active' : '']"
                  @click="role = r.id"
                  v-text="r.label"
                />
              </div>
            </label>

            <label class="field">
              <span class="label">Shared password</span>
              <input
                ref="passwordRef"
                v-model="password"
                type="password"
                autocomplete="current-password"
                placeholder="Check Holistics Prototypes on 1Password"
              />
            </label>
          </template>

          <template v-else>
            <label class="field">
              <span class="label">Your name</span>
              <input
                ref="nameRef"
                v-model="displayName"
                type="text"
                autocomplete="name"
                placeholder="e.g. Alice"
                maxlength="60"
              />
              <span class="hint">
                Annotations you create will be attributed to "{{ displayName.trim() || 'Your name' }}".
              </span>
            </label>
          </template>

          <p v-if="error" class="error" v-text="error" />

          <div class="actions">
            <button
              type="button"
              class="cancel"
              :disabled="submitting"
              @click="onDismiss"
            >
              Cancel
            </button>
            <button
              type="submit"
              class="submit"
              :disabled="submitting"
            >
              <span v-if="step === 'login'">Continue</span>
              <span v-else>Save</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.login-modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: 100010;
  background: rgb(0 0 0 / 0.45);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
}

.login-modal {
  width: min(420px, 100%);
  background: #1a1a1a;
  color: rgb(255 255 255 / 0.92);
  border-radius: 16px;
  box-shadow: 0 24px 60px rgb(0 0 0 / 0.45);
  font-family: system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
}

.header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px 20px 8px;

  & h2 {
    font-size: 15px;
    font-weight: 600;
    margin: 0;
  }
}

.close {
  background: transparent;
  border: none;
  color: rgb(255 255 255 / 0.55);
  font-size: 20px;
  cursor: pointer;
  width: 32px;
  height: 32px;
  border-radius: 50%;

  &:hover { background: rgb(255 255 255 / 0.08); color: #fff; }
}

.reason {
  margin: 0 20px;
  padding: 8px 12px;
  font-size: 12px;
  color: rgb(255 255 255 / 0.7);
  background: rgb(255 255 255 / 0.04);
  border-radius: 8px;
}

.body {
  padding: 12px 20px 20px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.field {
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 12px;

  & .label {
    color: rgb(255 255 255 / 0.6);
    font-weight: 500;
  }

  & input {
    background: rgb(255 255 255 / 0.05);
    border: 1px solid rgb(255 255 255 / 0.1);
    color: #fff;
    border-radius: 8px;
    padding: 10px 12px;
    font-size: 13px;
    outline: none;
    transition: border-color 0.15s ease;

    &:focus { border-color: rgb(60 130 247 / 0.8); }
  }

  & .hint {
    color: rgb(255 255 255 / 0.45);
    font-size: 11px;
  }
}

.role-row {
  display: flex;
  gap: 6px;
}

.role-pill {
  flex: 1;
  padding: 8px 10px;
  font-size: 12px;
  font-weight: 500;
  background: rgb(255 255 255 / 0.04);
  color: rgb(255 255 255 / 0.7);
  border: 1px solid rgb(255 255 255 / 0.1);
  border-radius: 999px;
  cursor: pointer;
  transition: background-color 0.15s ease, color 0.15s ease, border-color 0.15s ease;

  &:hover {
    background: rgb(255 255 255 / 0.08);
    color: #fff;
  }

  &.active {
    background: rgb(60 130 247 / 0.2);
    color: #fff;
    border-color: rgb(60 130 247 / 0.6);
  }
}

.error {
  margin: 0;
  color: rgb(248 113 113 / 0.95);
  font-size: 12px;
}

.actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 4px;
}

.cancel,
.submit {
  padding: 8px 16px;
  font-size: 13px;
  font-weight: 500;
  border-radius: 999px;
  border: none;
  cursor: pointer;
  transition: background-color 0.15s ease, opacity 0.15s ease;
}

.cancel {
  background: transparent;
  color: rgb(255 255 255 / 0.6);

  &:hover:not(:disabled) {
    background: rgb(255 255 255 / 0.08);
    color: #fff;
  }
}

.submit {
  background: #3c82f7;
  color: #fff;

  &:hover:not(:disabled) { filter: brightness(1.05); }
  &:disabled { opacity: 0.5; cursor: not-allowed; }
}
</style>
