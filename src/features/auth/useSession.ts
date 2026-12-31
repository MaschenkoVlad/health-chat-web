import { onMounted, onScopeDispose, readonly, ref } from 'vue'
import { authPost, parseUser, type Credentials, type SessionState } from './auth.api'
import { HttpError, isRecord, jsonRequest, type Authorize } from '@/shared/api/http'

/** One page-owned session. Tokens remain in this closure, never in reactive state.
 * Cookie writes serialize in-tab and under a same-origin Web Lock when supported.
 * @see docs/learning/accounts-and-async-cleanup.md
 */
export function useSession() {
  const state = ref<SessionState>({ status: 'restoring' })
  const sessionVersion = ref(0)
  const isAuthPending = ref(false)
  const error = ref('')
  const logoutUnconfirmed = ref(false)
  let token = ''
  let expiresAt = 0
  let isDisposed = false
  let authOperationId = 0
  const cookieLifetime = new AbortController()
  let lifetime = new AbortController()
  let refreshPromise: Promise<void> | undefined
  let refreshSessionVersion = -1
  let cookieQueue: Promise<unknown> = Promise.resolve()

  function invalidate(next: SessionState) {
    token = ''
    expiresAt = 0
    sessionVersion.value++
    lifetime.abort()
    lifetime = new AbortController()
    state.value = next
  }
  function cookieMutation<T>(operation: () => Promise<T>): Promise<T> {
    const next = cookieQueue
      .catch(() => {})
      .then(async () => {
        if (isDisposed) throw new HttpError(0)
        if (typeof navigator !== 'undefined' && navigator.locks) {
          const lockWaitController = new AbortController()
          const lockWaitSignal = AbortSignal.any([cookieLifetime.signal, lockWaitController.signal])
          const lockWaitTimeout = setTimeout(() => lockWaitController.abort(), 10_000)
          try {
            return await navigator.locks.request(
              'health-beauty-auth-cookie',
              { signal: lockWaitSignal },
              () => {
                // The granted write keeps the lock until its own HTTP operation settles.
                clearTimeout(lockWaitTimeout)
                if (lockWaitSignal.aborted) throw new HttpError(0)
                return operation()
              },
            )
          } finally {
            clearTimeout(lockWaitTimeout)
          }
        }
        return operation()
      })
    cookieQueue = next
    return next
  }
  function refresh(): Promise<void> {
    if (refreshPromise && refreshSessionVersion === sessionVersion.value) return refreshPromise
    const capturedSessionVersion = sessionVersion.value
    refreshSessionVersion = capturedSessionVersion
    const oldId = state.value.status === 'authenticated' ? state.value.user.id : undefined
    const work = cookieMutation(async () => {
      if (isDisposed || capturedSessionVersion !== sessionVersion.value) return
      // Do not abort cookie mutations on logout: logout must run after their response.
      const session = await authPost('refresh', cookieLifetime.signal)
      if (!session || isDisposed || capturedSessionVersion !== sessionVersion.value) return
      if (oldId && oldId !== session.user.id) {
        invalidate({ status: 'unavailable' })
        error.value = 'The browser account changed. Restore the session deliberately to continue.'
        return
      }
      if (!oldId) invalidate({ status: 'authenticated', user: session.user })
      else state.value = { status: 'authenticated', user: session.user }
      error.value = ''
      token = session.accessToken
      expiresAt = Date.now() + session.expiresIn * 1000
    })
      .catch((failure: unknown) => {
        if (isDisposed || capturedSessionVersion !== sessionVersion.value) return
        const next = {
          status:
            failure instanceof HttpError && failure.status === 401
              ? ('guest' as const)
              : ('unavailable' as const),
        }
        if (oldId) invalidate(next)
        else state.value = next
        error.value =
          state.value.status === 'guest'
            ? ''
            : 'Session could not be restored. Retry or continue as a guest.'
      })
      .finally(() => {
        if (refreshPromise === work) refreshPromise = undefined
      })
    refreshPromise = work
    return work
  }
  async function restore() {
    if (isAuthPending.value || isDisposed) return
    state.value = { status: 'restoring' }
    error.value = ''
    await refresh()
  }
  async function authenticate(mode: 'login' | 'register', credentials: Credentials) {
    if (isAuthPending.value || isDisposed) return false
    const capturedAuthOperationId = ++authOperationId
    isAuthPending.value = true
    error.value = ''
    const capturedSessionVersion = sessionVersion.value
    try {
      const session = await cookieMutation(() => authPost(mode, cookieLifetime.signal, credentials))
      if (!session || isDisposed || capturedSessionVersion !== sessionVersion.value) return false
      invalidate({ status: 'authenticated', user: session.user })
      token = session.accessToken
      expiresAt = Date.now() + session.expiresIn * 1000
      logoutUnconfirmed.value = false
      return true
    } catch (failure) {
      if (capturedSessionVersion === sessionVersion.value && !isDisposed) {
        error.value =
          failure instanceof HttpError && failure.status === 401
            ? 'Unable to sign in with those credentials.'
            : failure instanceof HttpError && failure.status === 409
              ? 'Unable to register with those details.'
              : new HttpError(failure instanceof HttpError ? failure.status : 0).message
      }
      return false
    } finally {
      if (!isDisposed && capturedAuthOperationId === authOperationId) isAuthPending.value = false
    }
  }
  async function logout() {
    if (isDisposed) return
    ++authOperationId
    invalidate({ status: 'guest' })
    error.value = ''
    isAuthPending.value = true
    const capturedSessionVersion = sessionVersion.value
    try {
      await cookieMutation(() => authPost('logout', cookieLifetime.signal))
      if (capturedSessionVersion === sessionVersion.value && !isDisposed)
        logoutUnconfirmed.value = false
    } catch {
      if (capturedSessionVersion === sessionVersion.value && !isDisposed)
        logoutUnconfirmed.value = true
    } finally {
      if (capturedSessionVersion === sessionVersion.value && !isDisposed)
        isAuthPending.value = false
    }
  }

  /** Only a protected GET may replay once after 401, and only for the same session/user.
   * Writes recover identity on 401 but always return control for an explicit user action.
   */
  const authorize: Authorize = async (method, signal, operation) => {
    const capturedSessionVersion = sessionVersion.value
    const check = () => {
      if (
        isDisposed ||
        signal.aborted ||
        capturedSessionVersion !== sessionVersion.value ||
        state.value.status !== 'authenticated' ||
        !token
      )
        throw new HttpError(401)
    }
    check()
    if (expiresAt - Date.now() < 30_000) await refresh()
    check()
    const combined = AbortSignal.any([signal, lifetime.signal])
    const usedToken = token
    try {
      const result = await operation(token, combined)
      check()
      return result
    } catch (failure) {
      check()
      if (!(failure instanceof HttpError) || failure.status !== 401) throw failure
      // A concurrent GET may already have replaced the rejected token.
      if (token === usedToken) await refresh()
      check()
      if (method !== 'GET') throw failure
      const result = await operation(token, combined)
      check()
      return result
    }
  }
  async function checkIdentity() {
    const capturedSessionVersion = sessionVersion.value
    error.value = ''
    try {
      const user = await authorize(
        'GET',
        new AbortController().signal,
        async (accessToken, signal) => {
          const body = await jsonRequest(
            '/api/auth/me',
            { credentials: 'omit', headers: { Authorization: `Bearer ${accessToken}` } },
            signal,
          )
          if (!isRecord(body)) throw new HttpError(0)
          return parseUser(body.user)
        },
      )
      if (state.value.status === 'authenticated' && user.id !== state.value.user.id)
        invalidate({ status: 'unavailable' })
    } catch (failure) {
      if (capturedSessionVersion === sessionVersion.value && !isDisposed)
        error.value = failure instanceof HttpError ? failure.message : new HttpError(0).message
    }
  }
  function continueAsGuest() {
    invalidate({ status: 'guest' })
    error.value = ''
  }
  onMounted(() => {
    void restore()
  })
  onScopeDispose(() => {
    isDisposed = true
    cookieLifetime.abort()
    invalidate({ status: 'guest' })
  })
  return {
    state: readonly(state),
    sessionVersion: readonly(sessionVersion),
    isAuthPending: readonly(isAuthPending),
    error: readonly(error),
    logoutUnconfirmed: readonly(logoutUnconfirmed),
    authenticate,
    restore,
    logout,
    continueAsGuest,
    checkIdentity,
    authorize,
  }
}
