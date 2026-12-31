<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue'
import {
  normalizeEmail,
  validEmail,
  validPassword,
  type Credentials,
  type SessionState,
} from './auth.api'
const props = defineProps<{
  state: SessionState
  isAuthPending: boolean
  error: string
  logoutUnconfirmed: boolean
  authenticate: (mode: 'login' | 'register', credentials: Credentials) => Promise<boolean>
}>()
const emit = defineEmits<{ logout: []; restore: []; guest: []; check: [] }>()
const mode = ref<'login' | 'register' | null>(null)
const email = ref('')
const password = ref('')
const passwordConfirmation = ref('')
const hasAttemptedSubmit = ref(false)
const form = useTemplateRef<HTMLFormElement>('form')
const errors = computed(() => ({
  email: validEmail(normalizeEmail(email.value))
    ? ''
    : 'Enter a valid email of at most 254 characters.',
  password: validPassword(password.value) ? '' : 'Use 15–128 Unicode characters, including spaces.',
  passwordConfirmation:
    mode.value !== 'register' || password.value === passwordConfirmation.value
      ? ''
      : 'Passwords must match.',
}))
function clearSecrets() {
  password.value = ''
  passwordConfirmation.value = ''
  hasAttemptedSubmit.value = false
}
watch(mode, clearSecrets, { flush: 'sync' })
watch(
  () => props.state.status,
  () => {
    clearSecrets()
    mode.value = null
  },
)
async function submit() {
  if (!mode.value || props.isAuthPending) return
  hasAttemptedSubmit.value = true
  if (Object.values(errors.value).some(Boolean)) {
    await nextTick()
    form.value?.querySelector<HTMLInputElement>('[aria-invalid="true"]')?.focus()
    return
  }
  if (
    await props.authenticate(mode.value, {
      email: normalizeEmail(email.value),
      password: password.value,
    })
  ) {
    clearSecrets()
    mode.value = null
  }
}
</script>
<template>
  <section class="account-panel" aria-label="Account">
    <p v-if="state.status === 'restoring'" role="status">Restoring session…</p>
    <template v-else-if="state.status === 'unavailable'">
      <p>Identity is unknown. Private conversations are hidden.</p>
      <button type="button" @click="emit('restore')">Retry session</button>
      <button type="button" @click="emit('guest')">Continue as guest</button>
    </template>
    <template v-else-if="state.status === 'authenticated'">
      <p>Signed in as {{ state.user.email }}. Conversations are saved on the server.</p>
      <button type="button" @click="emit('logout')">Sign out</button>
      <button type="button" :disabled="isAuthPending" @click="emit('check')">Check session</button>
    </template>
    <template v-else>
      <button type="button" :disabled="isAuthPending" @click="mode = 'login'">Sign in</button>
      <button type="button" :disabled="isAuthPending" @click="mode = 'register'">Register</button>
      <form
        v-if="mode"
        ref="form"
        aria-label="Account credentials"
        novalidate
        @submit.prevent="submit"
      >
        <p>
          Temporary guest messages will be discarded when you sign in. They will not be saved or
          uploaded.
        </p>
        <label for="account-email">Email</label>
        <input
          id="account-email"
          v-model.trim="email"
          type="email"
          autocomplete="username"
          :disabled="isAuthPending"
          :aria-invalid="hasAttemptedSubmit && !!errors.email"
          aria-describedby="email-error"
        />
        <p v-if="hasAttemptedSubmit" id="email-error">{{ errors.email }}</p>
        <label for="account-password">Password</label>
        <input
          id="account-password"
          v-model="password"
          type="password"
          :autocomplete="mode === 'register' ? 'new-password' : 'current-password'"
          :disabled="isAuthPending"
          :aria-invalid="hasAttemptedSubmit && !!errors.password"
          aria-describedby="password-error"
        />
        <p v-if="hasAttemptedSubmit" id="password-error">{{ errors.password }}</p>
        <template v-if="mode === 'register'">
          <label for="account-password-confirmation">Confirm password</label>
          <input
            id="account-password-confirmation"
            v-model="passwordConfirmation"
            type="password"
            autocomplete="new-password"
            :disabled="isAuthPending"
            :aria-invalid="hasAttemptedSubmit && !!errors.passwordConfirmation"
            aria-describedby="password-confirmation-error"
          />
          <p v-if="hasAttemptedSubmit" id="password-confirmation-error">
            {{ errors.passwordConfirmation }}
          </p>
        </template>
        <button type="submit" :disabled="isAuthPending">
          {{
            isAuthPending
              ? 'Please wait…'
              : mode === 'register'
                ? 'Create account'
                : 'Sign in to account'
          }}
        </button>
        <button type="button" @click="mode = null">Close</button>
      </form>
    </template>
    <p v-if="error" role="alert">{{ error }}</p>
    <div v-if="logoutUnconfirmed" role="alert">
      <p>
        Local data was cleared, but the browser session may still be active. Server logout was not
        confirmed.
      </p>
      <button type="button" :disabled="isAuthPending" @click="emit('logout')">
        Retry server logout
      </button>
    </div>
  </section>
</template>
<style scoped>
.account-panel {
  padding: 1rem;
  margin-bottom: 1rem;
  border: 1px solid #c7d6ce;
  border-radius: 0.5rem;
  overflow-wrap: anywhere;
}
form {
  display: grid;
  gap: 0.5rem;
  max-width: 32rem;
}
input {
  min-width: 0;
  width: 100%;
  padding: 0.6rem;
}
button {
  min-height: 2.75rem;
  padding: 0.5rem 0.75rem;
  margin: 0.25rem;
  border: 1px solid #c7d6ce;
  border-radius: 0.5rem;
  background: #edf3f0;
  color: #203b34;
  cursor: pointer;
}
[role='alert'],
[aria-invalid='true'] {
  color: #a12d25;
}
</style>
