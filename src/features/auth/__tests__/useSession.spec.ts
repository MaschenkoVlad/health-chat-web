import { defineComponent, watch } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { useSession } from '../useSession'
import { deferred } from '@/features/chat/__tests__/fixtures'
import { HttpError } from '@/shared/api/http'

const user = { id: '8b99446f-80fe-48b7-a924-82769022d3c8', email: 'demo@example.test' }
const sessionBody = { user, accessToken: 'synthetic-access', expiresIn: 900 }
const credentials = { email: ' Demo@Example.Test ', password: '  synthetic password  ' }
const signal = () => new AbortController().signal
function setup() {
  let session: ReturnType<typeof useSession> | undefined
  const wrapper = mount(
    defineComponent({
      setup() {
        session = useSession()
        return () => null
      },
    }),
  )
  if (!session) throw new Error('Missing session')
  return { session, wrapper }
}
function mockQueuedCookieLocks() {
  const grants: (() => void)[] = []
  const request = vi.fn((_name: string, options: LockOptions, callback: () => Promise<unknown>) => {
    const waiting = deferred<void>()
    const abort = () => waiting.reject(new DOMException('Lock wait cancelled', 'AbortError'))
    if (options.signal?.aborted) abort()
    else options.signal?.addEventListener('abort', abort, { once: true })
    grants.push(() => waiting.resolve(undefined))
    // A signal cancels only a pending lock request, never an acquired lock's callback.
    return waiting.promise
      .finally(() => options.signal?.removeEventListener('abort', abort))
      .then(callback)
  })
  vi.stubGlobal('navigator', { locks: { request } })
  return {
    request,
    grantNext() {
      const grant = grants.shift()
      if (!grant) throw new Error('No queued lock request')
      grant()
    },
  }
}
enableAutoUnmount(afterEach)
beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockResolvedValue(Response.json(sessionBody)))
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('session ownership and auth boundary', () => {
  it('restores once without /me and keeps the token outside reactive public state', async () => {
    const { session } = setup()
    await flushPromises()
    expect(session.state.value).toEqual({ status: 'authenticated', user })
    expect(fetch).toHaveBeenCalledExactlyOnceWith(
      '/api/auth/refresh',
      expect.objectContaining({
        method: 'POST',
        credentials: 'include',
        redirect: 'error',
        body: '{}',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'HealthBeautyAI' },
      }),
    )
    expect(JSON.stringify(session)).not.toContain('synthetic-access')
    expect(localStorage.length).toBe(0)
    expect(sessionStorage.length).toBe(0)
  })
  it.each([401, 503])(
    'initial status %s does not guess an authenticated identity',
    async (status) => {
      vi.mocked(fetch).mockResolvedValueOnce(new Response(null, { status }))
      const { session } = setup()
      await flushPromises()
      expect(session.state.value.status).toBe(status === 401 ? 'guest' : 'unavailable')
      const operation = vi.fn()
      await expect(session.authorize('GET', signal(), operation)).rejects.toBeInstanceOf(HttpError)
      expect(operation).not.toHaveBeenCalled()
      session.continueAsGuest()
      expect(session.state.value.status).toBe('guest')
    },
  )
  it('normalizes only email, never refreshes invalid login and maps generic errors', async () => {
    vi.mocked(fetch).mockResolvedValue(new Response(null, { status: 401 }))
    const { session } = setup()
    await flushPromises()
    await session.authenticate('login', credentials)
    expect(vi.mocked(fetch).mock.calls[1]?.[1]?.body).toBe(
      JSON.stringify({ email: 'demo@example.test', password: credentials.password }),
    )
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(session.error.value).toBe('Unable to sign in with those credentials.')
  })
  it('shares one expiry refresh for concurrent protected operations', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(0)
    const { session } = setup()
    await flushPromises()
    vi.setSystemTime(880_000)
    const refreshed = deferred<Response>()
    vi.mocked(fetch).mockReturnValueOnce(refreshed.promise)
    const operation = vi.fn().mockResolvedValue('ok')
    const a = session.authorize('GET', signal(), operation)
    const b = session.authorize('GET', signal(), operation)
    await flushPromises()
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(operation).not.toHaveBeenCalled()
    refreshed.resolve(Response.json({ ...sessionBody, accessToken: 'new-access' }))
    await Promise.all([a, b])
    expect(operation).toHaveBeenCalledTimes(2)
    expect(operation.mock.calls[0]?.[0]).toBe('new-access')
  })
  it.each(['GET', 'POST', 'PATCH', 'DELETE'])(
    '401 on %s refreshes once and only GET replays',
    async (method) => {
      const { session } = setup()
      await flushPromises()
      vi.mocked(fetch).mockResolvedValueOnce(Response.json(sessionBody))
      const operation = vi.fn().mockRejectedValue(new HttpError(401))
      await expect(session.authorize(method, signal(), operation)).rejects.toMatchObject({
        status: 401,
      })
      expect(operation).toHaveBeenCalledTimes(method === 'GET' ? 2 : 1)
      expect(fetch).toHaveBeenCalledTimes(2)
    },
  )
  it.each([403, 404, 409, 429, 0])('does not refresh or replay on %s', async (status) => {
    const { session } = setup()
    await flushPromises()
    const operation = vi.fn().mockRejectedValue(new HttpError(status))
    await expect(session.authorize('GET', signal(), operation)).rejects.toMatchObject({ status })
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(operation).toHaveBeenCalledTimes(1)
  })
  it('invalidates a different user from refresh without replaying private work', async () => {
    const { session } = setup()
    await flushPromises()
    vi.mocked(fetch).mockResolvedValueOnce(
      Response.json({
        ...sessionBody,
        user: { ...user, id: '9b99446f-80fe-48b7-a924-82769022d3c8' },
      }),
    )
    const operation = vi.fn().mockRejectedValue(new HttpError(401))
    await expect(session.authorize('GET', signal(), operation)).rejects.toMatchObject({
      status: 401,
    })
    expect(session.state.value.status).toBe('unavailable')
    expect(operation).toHaveBeenCalledTimes(1)
  })
  it.each(['refresh', 'login'] as const)(
    'sequences logout after late %s and never restores its UI',
    async (action) => {
      const late = deferred<Response>()
      if (action === 'refresh') vi.mocked(fetch).mockReturnValueOnce(late.promise)
      else vi.mocked(fetch).mockResolvedValueOnce(new Response(null, { status: 401 }))
      const { session } = setup()
      await flushPromises()
      if (action === 'login') {
        vi.mocked(fetch).mockReturnValueOnce(late.promise)
        void session.authenticate('login', credentials)
        await flushPromises()
      }
      vi.mocked(fetch).mockResolvedValueOnce(new Response(null, { status: 204 }))
      const logout = session.logout()
      expect(session.state.value.status).toBe('guest')
      expect(vi.mocked(fetch).mock.calls.some(([path]) => path === '/api/auth/logout')).toBe(false)
      late.resolve(Response.json(sessionBody))
      await logout
      expect(session.state.value.status).toBe('guest')
      expect(session.isAuthPending.value).toBe(false)
      expect(vi.mocked(fetch).mock.lastCall?.[0]).toBe('/api/auth/logout')
    },
  )
  it('aborts protected work on logout and reports unconfirmed revocation', async () => {
    const { session } = setup()
    await flushPromises()
    const pending = deferred<string>()
    let activeSignal: AbortSignal | undefined
    const result = session
      .authorize('GET', signal(), (_token, current) => {
        activeSignal = current
        return pending.promise
      })
      .catch((e) => e)
    vi.mocked(fetch).mockRejectedValueOnce(new TypeError('secret network details'))
    await session.logout()
    expect(activeSignal?.aborted).toBe(true)
    pending.resolve('late private data')
    expect(await result).toBeInstanceOf(HttpError)
    expect(session.logoutUnconfirmed.value).toBe(true)
    vi.mocked(fetch).mockResolvedValueOnce(new Response(null, { status: 204 }))
    await session.logout()
    expect(session.logoutUnconfirmed.value).toBe(false)
  })
  it('uses the Web Lock for cookie mutations and falls back without it', async () => {
    const request = vi.fn(
      async (_name: string, _options: LockOptions, callback: () => Promise<unknown>) => callback(),
    )
    vi.stubGlobal('navigator', { locks: { request } })
    setup()
    await flushPromises()
    expect(request).toHaveBeenCalledWith(
      'health-beauty-auth-cookie',
      { signal: expect.any(AbortSignal) },
      expect.any(Function),
    )
  })
  it('bounds an unresponsive initial restore', async () => {
    vi.useFakeTimers()
    vi.mocked(fetch).mockReturnValue(new Promise(() => {}))
    const { session } = setup()
    await flushPromises()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(session.state.value.status).toBe('unavailable')
    expect(vi.getTimerCount()).toBe(0)
  })
  it('cancels an overdue cookie lock wait and permits a deliberate restore retry', async () => {
    vi.useFakeTimers()
    const locks = mockQueuedCookieLocks()
    const { session } = setup()
    await flushPromises()
    await vi.advanceTimersByTimeAsync(9_999)
    expect(session.state.value.status).toBe('restoring')
    expect(fetch).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(1)
    expect(session.state.value.status).toBe('unavailable')
    expect(session.error.value).toContain('Retry or continue as a guest')
    expect(locks.request.mock.calls[0]?.[1].signal?.aborted).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
    locks.grantNext()
    await flushPromises()
    expect(fetch).not.toHaveBeenCalled()

    const retry = session.restore()
    await flushPromises()
    expect(session.state.value.status).toBe('restoring')
    expect(locks.request).toHaveBeenCalledTimes(2)
    locks.grantNext()
    await retry
    expect(session.state.value).toEqual({ status: 'authenticated', user })
    expect(session.error.value).toBe('')
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(0)
  })
  it('gives the HTTP request its full deadline after waiting for the cookie lock', async () => {
    vi.useFakeTimers()
    const locks = mockQueuedCookieLocks()
    vi.mocked(fetch).mockReturnValue(new Promise(() => {}))
    const { session } = setup()
    await flushPromises()
    await vi.advanceTimersByTimeAsync(9_000)
    locks.grantNext()
    await flushPromises()
    expect(fetch).toHaveBeenCalledTimes(1)
    const requestSignal = vi.mocked(fetch).mock.calls[0]?.[1]?.signal

    await vi.advanceTimersByTimeAsync(9_999)
    expect(session.state.value.status).toBe('restoring')
    expect(requestSignal?.aborted).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(session.state.value.status).toBe('unavailable')
    expect(requestSignal?.aborted).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
  })
  it('cancels the cookie lock wait and its timer when the owner unmounts', async () => {
    vi.useFakeTimers()
    const locks = mockQueuedCookieLocks()
    const { wrapper } = setup()
    await flushPromises()
    wrapper.unmount()
    await flushPromises()
    expect(locks.request.mock.calls[0]?.[1].signal?.aborted).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
    locks.grantNext()
    await flushPromises()
    expect(fetch).not.toHaveBeenCalled()
  })
  it('aborts pending auth timers and ignores completion when its owner unmounts', async () => {
    vi.useFakeTimers()
    const pending = deferred<Response>()
    vi.mocked(fetch).mockReturnValueOnce(pending.promise)
    const { session, wrapper } = setup()
    await flushPromises()
    const requestSignal = vi.mocked(fetch).mock.calls[0]?.[1]?.signal
    wrapper.unmount()
    await flushPromises()
    expect(requestSignal?.aborted).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
    pending.resolve(Response.json(sessionBody))
    await flushPromises()
    expect(session.state.value.status).toBe('guest')
  })
  it('allows deliberate restore in a new generation while the old refresh is settling', async () => {
    const { session } = setup()
    await flushPromises()
    const changed = {
      ...sessionBody,
      user: { ...user, id: '9b99446f-80fe-48b7-a924-82769022d3c8' },
    }
    vi.mocked(fetch)
      .mockResolvedValueOnce(Response.json(changed))
      .mockResolvedValueOnce(Response.json(changed))
    const stop = watch(
      () => session.state.value.status,
      (status) => {
        if (status === 'unavailable') void session.restore()
      },
    )
    try {
      await expect(
        session.authorize('GET', signal(), async () => {
          throw new HttpError(401)
        }),
      ).rejects.toBeInstanceOf(HttpError)
      await flushPromises()
      expect(session.state.value).toEqual({ status: 'authenticated', user: changed.user })
      expect(session.error.value).toBe('')
      expect(fetch).toHaveBeenCalledTimes(3)
    } finally {
      stop()
    }
  })
})
