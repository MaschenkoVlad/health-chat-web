import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import ChatPage from '../ChatPage.vue'
import { catalog, deferred, frame, streamResponse } from '@/features/chat/__tests__/fixtures'
import type { SavedTurn, Summary } from '@/features/conversations/conversations.api'

const firstId = '10000000-0000-4000-8000-000000000001'
const secondId = '10000000-0000-4000-8000-000000000002'
const turnId = '20000000-0000-4000-8000-000000000001'
const now = '2026-12-22T12:00:00.000Z'
const first: Summary = {
  id: firstId,
  title: 'Synthetic skincare',
  revision: 0,
  createdAt: now,
  updatedAt: now,
}
const second: Summary = {
  ...first,
  id: secondId,
  title: 'Synthetic sleep',
  updatedAt: '2026-12-21T12:00:00.000Z',
}
const user = { id: '30000000-0000-4000-8000-000000000001', email: 'demo@example.test' }
const session = { user, accessToken: 'test-only-token', expiresIn: 900 }
function savedTurn(overrides: Partial<SavedTurn> = {}): SavedTurn {
  return {
    clientTurnId: turnId,
    sequence: 1,
    message: 'Synthetic question',
    answer: '**Saved** answer',
    outcome: 'answer',
    modelId: 'retired-alias',
    createdAt: now,
    ...overrides,
  }
}
function backend() {
  let items = [first, second]
  const pages = new Map<
    string,
    { conversation: Summary; turns: SavedTurn[]; nextBefore: number | null }
  >(items.map((item) => [item.id, { conversation: item, turns: [], nextBefore: null }]))
  const requests: { path: string; init?: RequestInit }[] = []
  let override:
    ((path: string, init?: RequestInit) => Response | Promise<Response> | undefined) | undefined
  const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (input, init) => {
    const path = String(input)
    requests.push({ path, init })
    const custom = override?.(path, init)
    if (custom) return custom
    if (path === '/api/chat/models') return Response.json(catalog)
    if (path === '/api/auth/refresh' || path === '/api/auth/login' || path === '/api/auth/register')
      return Response.json(session)
    if (path === '/api/auth/logout') return new Response(null, { status: 204 })
    if (path === '/api/conversations' && init?.method === 'GET')
      return Response.json({ items, nextCursor: null })
    if (path === '/api/conversations' && init?.method === 'POST') {
      const created = {
        ...first,
        id: '10000000-0000-4000-8000-000000000003',
        title: 'New conversation',
      }
      items = [created, ...items]
      pages.set(created.id, { conversation: created, turns: [], nextBefore: null })
      return Response.json(created, { status: 201 })
    }
    const id = path.split('/')[3] ?? ''
    const page = pages.get(id)
    if (page) {
      if (init?.method === 'GET') return Response.json(page)
      if (init?.method === 'DELETE') {
        pages.delete(id)
        items = items.filter((item) => item.id !== id)
        return new Response(null, { status: 204 })
      }
      if (init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body)) as { title: string; expectedRevision: number }
        if (body.expectedRevision !== page.conversation.revision)
          return Response.json(
            { statusCode: 409, code: 'CONFLICT', message: 'Generic' },
            { status: 409 },
          )
        page.conversation = {
          ...page.conversation,
          title: body.title,
          revision: page.conversation.revision + 1,
        }
        items = items.map((item) => (item.id === id ? page.conversation : item))
        return Response.json(page.conversation)
      }
      if (path.endsWith('/messages')) {
        const body = JSON.parse(String(init?.body)) as {
          message: string
          modelId: string
          clientTurnId: string
          expectedRevision: number
        }
        page.conversation = { ...page.conversation, revision: page.conversation.revision + 1 }
        page.turns.push(
          savedTurn({
            clientTurnId: body.clientTurnId,
            sequence: page.conversation.revision,
            message: body.message,
            modelId: body.modelId,
          }),
        )
        items = items.map((item) => (item.id === id ? page.conversation : item))
        return streamResponse('**Saved** answer', 'answer', body.modelId)
      }
    }
    throw new Error(`Unexpected fixture request ${path}`)
  })
  vi.stubGlobal('fetch', fetchMock)
  return {
    pages,
    requests,
    fetchMock,
    override: (handler: NonNullable<typeof override>) => {
      override = handler
    },
    setItems: (next: Summary[]) => {
      items = next
    },
  }
}
function button(wrapper: VueWrapper, text: string) {
  const result = wrapper.findAll('button').find((b) => b.text() === text)
  if (!result) throw new Error(`Missing button: ${text}`)
  return result
}
async function send(wrapper: VueWrapper, text = 'Synthetic question') {
  await wrapper.get('textarea').setValue(text)
  await wrapper.get('form[aria-label="Message composer"]').trigger('submit')
  await flushPromises()
}
enableAutoUnmount(afterEach)
beforeEach(() => {
  vi.useRealTimers()
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('saved chat page with deterministic HTTP and streams', () => {
  it('restores identity before private calls, opens newest without creating or generating', async () => {
    const api = backend()
    const restore = deferred<Response>()
    api.override((path) => (path === '/api/auth/refresh' ? restore.promise : undefined))
    const wrapper = mount(ChatPage)
    await flushPromises()
    expect(wrapper.text()).toContain('Restoring session')
    expect(api.requests.some((r) => r.path.startsWith('/api/conversations'))).toBe(false)
    restore.resolve(Response.json(session))
    await flushPromises()
    expect(wrapper.get('#conversation-heading').text()).toBe(first.title)
    expect(wrapper.find('.clear-button').exists()).toBe(false)
    expect(api.requests.filter((r) => r.init?.method === 'POST')).toHaveLength(1)
    expect(wrapper.html()).not.toContain('test-only-token')
    const privateCalls = api.requests.filter((r) => r.path.startsWith('/api/conversations'))
    expect(
      privateCalls.every(
        (r) => new Headers(r.init?.headers).get('Authorization') === 'Bearer test-only-token',
      ),
    ).toBe(true)
    expect(
      privateCalls.every(
        (r) =>
          r.init?.credentials === 'omit' && !new Headers(r.init?.headers).has('X-Requested-With'),
      ),
    ).toBe(true)
  })
  it('keeps the public catalog request alive through restoration and saved-chat selection', async () => {
    const api = backend()
    const models = deferred<Response>()
    api.override((path) => (path === '/api/chat/models' ? models.promise : undefined))
    const wrapper = mount(ChatPage)
    await flushPromises()
    expect(wrapper.text()).toContain(`Signed in as ${user.email}`)
    expect(wrapper.get('#conversation-heading').text()).toBe(first.title)
    const catalogSignal = api.requests.find((entry) => entry.path === '/api/chat/models')?.init
      ?.signal
    expect(catalogSignal?.aborted).toBe(false)
    expect(wrapper.text()).toContain('Loading models…')
    await wrapper.get('textarea').setValue('Synthetic skincare question')
    expect(button(wrapper, 'Send').attributes('disabled')).toBeDefined()

    await button(wrapper, second.title).trigger('click')
    await flushPromises()
    expect(wrapper.get('#conversation-heading').text()).toBe(second.title)
    expect(wrapper.get('textarea').element.value).toBe('')
    expect(catalogSignal?.aborted).toBe(false)
    expect(wrapper.text()).toContain('Loading models…')

    models.resolve(Response.json(catalog))
    await flushPromises()
    expect(wrapper.text()).not.toContain('Loading models…')
    expect(wrapper.get('select').element.value).toBe(catalog.defaultModelId)
    await wrapper.get('textarea').setValue('Synthetic sleep question')
    expect(button(wrapper, 'Send').attributes('disabled')).toBeUndefined()
    await wrapper.get('form[aria-label="Message composer"]').trigger('submit')
    await flushPromises()
    expect(api.requests.filter((entry) => entry.path === '/api/chat/models')).toHaveLength(1)
    expect(
      api.requests.filter((entry) => entry.path === `/api/conversations/${secondId}/messages`),
    ).toHaveLength(1)
    expect(wrapper.findAll('.message')).toHaveLength(2)
  })
  it('offers retry and guest recovery when another tab keeps the cookie lock', async () => {
    vi.useFakeTimers()
    const api = backend()
    const request = vi.fn(
      (_name: string, options: LockOptions) =>
        new Promise<never>((_resolve, reject) => {
          const abort = () => reject(new DOMException('Lock wait cancelled', 'AbortError'))
          if (options.signal?.aborted) abort()
          else options.signal?.addEventListener('abort', abort, { once: true })
        }),
    )
    vi.stubGlobal('navigator', { onLine: true, locks: { request } })
    const wrapper = mount(ChatPage)
    await flushPromises()
    expect(wrapper.text()).toContain('Restoring session')
    await vi.advanceTimersByTimeAsync(10_000)
    expect(wrapper.text()).not.toContain('Restoring session')
    expect(button(wrapper, 'Retry session').attributes('disabled')).toBeUndefined()
    expect(button(wrapper, 'Continue as guest').attributes('disabled')).toBeUndefined()

    await button(wrapper, 'Retry session').trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('Restoring session')
    expect(request).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(10_000)
    await button(wrapper, 'Continue as guest').trigger('click')
    await wrapper.get('textarea').setValue('Synthetic skincare question')
    expect(button(wrapper, 'Send').attributes('disabled')).toBeUndefined()
    expect(wrapper.text()).not.toContain('Identity is unknown')
    expect(api.requests.map((entry) => entry.path)).toEqual(['/api/chat/models'])
  })
  it('discards guest history only on successful registration and never uploads it', async () => {
    const api = backend()
    api.override((path) =>
      path === '/api/auth/refresh'
        ? new Response(null, { status: 401 })
        : path === '/api/chat/message'
          ? streamResponse('Guest only')
          : undefined,
    )
    const wrapper = mount(ChatPage)
    await flushPromises()
    await send(wrapper, 'Guest synthetic text')
    await button(wrapper, 'Register').trigger('click')
    expect(wrapper.text()).toContain('will not be saved or uploaded')
    await wrapper.get('#account-email').setValue('DEMO@example.test')
    await wrapper.get('#account-password').setValue('synthetic password')
    await wrapper.get('#account-password-confirmation').setValue('synthetic password')
    await wrapper.get('form[aria-label="Account credentials"]').trigger('submit')
    await flushPromises()
    expect(wrapper.text()).not.toContain('Guest synthetic text')
    expect(wrapper.get('textarea').element.value).toBe('')
    expect(
      api.requests.filter(
        (r) => r.path.startsWith('/api/conversations') && r.init?.method !== 'GET',
      ),
    ).toHaveLength(0)
  })
  it.each(['answer', 'refusal', 'clarification', 'safety'] as const)(
    'loads a saved %s with sanitization and historical alias, without generation',
    async (outcome) => {
      const api = backend()
      api.pages.set(firstId, {
        conversation: { ...first, revision: 1 },
        turns: [
          savedTurn({
            outcome,
            answer: '**Reviewed** <img src=x onerror=alert(1)> [bad](javascript:alert(1))',
          }),
        ],
        nextBefore: null,
      })
      const wrapper = mount(ChatPage)
      await flushPromises()
      expect(wrapper.findAll('.message')).toHaveLength(2)
      expect(wrapper.get('.outcome-label').text()).toBe(
        {
          answer: 'Answer',
          refusal: 'Scope guidance',
          clarification: 'Clarification',
          safety: 'Safety guidance',
        }[outcome],
      )
      expect(wrapper.find('img').exists()).toBe(false)
      expect(wrapper.find('.markdown a').exists()).toBe(false)
      expect(wrapper.text()).toContain('retired-alias')
      await wrapper.get('select').setValue('opaque-gemini')
      expect(api.requests.some((r) => r.path.endsWith('/messages'))).toBe(false)
    },
  )
  it('sends a second question once with updated revision, fresh UUID, no history and one displayed result', async () => {
    const api = backend()
    const wrapper = mount(ChatPage)
    await flushPromises()
    await send(wrapper)
    await send(wrapper, 'Second synthetic question')
    const sends = api.requests.filter((r) => r.path.endsWith('/messages'))
    expect(sends).toHaveLength(2)
    const bodies = sends.map((r) => JSON.parse(String(r.init?.body)) as Record<string, unknown>)
    expect(bodies[0]).toEqual({
      message: 'Synthetic question',
      modelId: 'opaque-groq',
      clientTurnId: expect.any(String),
      expectedRevision: 0,
    })
    expect(bodies[1]).toEqual({
      message: 'Second synthetic question',
      modelId: 'opaque-groq',
      clientTurnId: expect.any(String),
      expectedRevision: 1,
    })
    expect(bodies[0]?.clientTurnId).not.toBe(bodies[1]?.clientTurnId)
    expect(bodies[1]?.clientTurnId).toMatch(/^[\da-f-]{36}$/)
    expect(wrapper.findAll('.message')).toHaveLength(4)
    expect(wrapper.findAll('.outcome-label')).toHaveLength(2)
    expect(api.requests.some((r) => r.path === '/api/chat/message')).toBe(false)
  })
  it('creates only on action, renames selected revision and confirms deletion before selecting next', async () => {
    const api = backend()
    const wrapper = mount(ChatPage)
    await flushPromises()
    await button(wrapper, 'Rename chat').trigger('click')
    await wrapper.get('#chat-title').setValue('  Synthetic renamed  ')
    await wrapper.get('form[aria-label="Rename conversation"]').trigger('submit')
    await flushPromises()
    expect(wrapper.get('#conversation-heading').text()).toBe('Synthetic renamed')
    const rename = api.requests.find((r) => r.init?.method === 'PATCH')
    expect(rename?.path).toBe(`/api/conversations/${firstId}`)
    expect(JSON.parse(String(rename?.init?.body))).toEqual({
      title: 'Synthetic renamed',
      expectedRevision: 0,
    })
    await button(wrapper, 'Delete saved chat').trigger('click')
    expect(api.requests.some((r) => r.init?.method === 'DELETE')).toBe(false)
    await button(wrapper, 'Confirm permanent deletion').trigger('click')
    await flushPromises()
    expect(wrapper.get('#conversation-heading').text()).toBe(second.title)
    await button(wrapper, 'New chat').trigger('click')
    await flushPromises()
    expect(wrapper.get('#conversation-heading').text()).toBe('New conversation')
    expect(api.requests.some((r) => r.path.endsWith('/messages'))).toBe(false)
  })
  it('shows an empty state without creating a row', async () => {
    const api = backend()
    api.setItems([])
    const wrapper = mount(ChatPage)
    await flushPromises()
    expect(wrapper.text()).toContain('No saved conversations')
    expect(
      api.requests.some((r) => r.path === '/api/conversations' && r.init?.method === 'POST'),
    ).toBe(false)
    expect(button(wrapper, 'Send').attributes('disabled')).toBeDefined()
  })
  it.each([
    [false, false],
    [false, true],
    [true, false],
    [true, true],
  ])(
    'Stop reconciles commit=%s, partial delivery=%s without retry or duplicate',
    async (committed, partial) => {
      const api = backend()
      api.override((path, init) => {
        if (!path.endsWith('/messages')) return
        const body = JSON.parse(String(init?.body)) as { clientTurnId: string }
        if (committed)
          api.pages.set(firstId, {
            conversation: { ...first, revision: 1 },
            turns: [savedTurn({ clientTurnId: body.clientTurnId })],
            nextBefore: null,
          })
        return new Response(
          new ReadableStream<Uint8Array>({
            start(controller) {
              if (partial)
                controller.enqueue(
                  new TextEncoder().encode(
                    frame('start', { requestId: 'request', modelId: 'opaque-groq' }) +
                      frame('delta', { text: 'Partial' }),
                  ),
                )
            },
          }),
          { headers: { 'Content-Type': 'text/event-stream' } },
        )
      })
      const wrapper = mount(ChatPage)
      await flushPromises()
      await send(wrapper)
      expect(button(wrapper, 'New chat').attributes('disabled')).toBeDefined()
      await button(wrapper, 'Stop generation').trigger('click')
      await flushPromises()
      expect(api.requests.filter((r) => r.path.endsWith('/messages'))).toHaveLength(1)
      expect(wrapper.findAll('.message')).toHaveLength(2)
      expect(wrapper.find('.outcome-label').exists()).toBe(committed)
      expect(wrapper.text().includes('Delivery is incomplete')).toBe(!committed)
      await button(wrapper, 'Reload saved chat').trigger('click')
      await flushPromises()
      expect(wrapper.text().includes('Delivery is incomplete')).toBe(!committed)
      const post = api.requests.find((r) => r.path.endsWith('/messages'))
      const body = JSON.parse(String(post?.init?.body)) as { clientTurnId: string }
      api.pages.set(firstId, {
        conversation: { ...first, revision: 1 },
        turns: [savedTurn({ clientTurnId: body.clientTurnId })],
        nextBefore: null,
      })
      await button(wrapper, 'Reload saved chat').trigger('click')
      await flushPromises()
      expect(wrapper.findAll('.message')).toHaveLength(2)
      expect(wrapper.text()).not.toContain('Delivery is incomplete')
    },
  )
  it('ignores late delivery and drafts after logout without reconciling the old account', async () => {
    const api = backend()
    const delivery = deferred<Response>()
    api.override((path) => (path.endsWith('/messages') ? delivery.promise : undefined))
    const wrapper = mount(ChatPage)
    await flushPromises()
    await send(wrapper)
    await wrapper.get('textarea').setValue('private draft')
    const priorReads = api.requests.filter((r) => r.path === `/api/conversations/${firstId}`).length
    await button(wrapper, 'Sign out').trigger('click')
    await flushPromises()
    delivery.resolve(streamResponse('Late private answer'))
    await flushPromises()
    expect(wrapper.findAll('.message')).toHaveLength(0)
    expect(wrapper.get('textarea').element.value).toBe('')
    expect(wrapper.text()).not.toContain('Late private answer')
    expect(wrapper.text()).not.toContain(first.title)
    expect(api.requests.filter((r) => r.path === `/api/conversations/${firstId}`)).toHaveLength(
      priorReads,
    )
  })
  it.each([401, 403, 404, 409, 429])(
    'handles private %s with reconciliation, no POST replay or guest fallback',
    async (status) => {
      const api = backend()
      api.override((path) =>
        path.endsWith('/messages')
          ? Response.json(
              { statusCode: status, code: 'PUBLIC_ERROR', message: 'Synthetic' },
              { status },
            )
          : undefined,
      )
      const wrapper = mount(ChatPage)
      await flushPromises()
      await send(wrapper)
      expect(api.requests.filter((r) => r.path.endsWith('/messages'))).toHaveLength(1)
      expect(api.requests.some((r) => r.path === '/api/chat/message')).toBe(false)
      expect(api.requests.filter((r) => r.path === '/api/auth/refresh')).toHaveLength(
        status === 401 ? 2 : 1,
      )
      expect(
        api.requests.filter((r) => r.path === `/api/conversations/${firstId}`).length,
      ).toBeGreaterThan(1)
      expect(wrapper.text()).toContain('Delivery is incomplete')
    },
  )
  it('keeps a completed turn when only list refresh fails', async () => {
    const api = backend()
    const wrapper = mount(ChatPage)
    await flushPromises()
    api.override((path) =>
      path === '/api/conversations' ? new Response(null, { status: 503 }) : undefined,
    )
    await send(wrapper)
    expect(wrapper.findAll('.message')).toHaveLength(2)
    expect(wrapper.get('.outcome-label').text()).toBe('Answer')
    expect(wrapper.text()).toContain('Could not complete')
  })
  it('prepends older entries in chronological order and keeps the viewport position', async () => {
    const api = backend()
    api.pages.set(firstId, {
      conversation: { ...first, revision: 3 },
      turns: [savedTurn({ sequence: 3 })],
      nextBefore: 3,
    })
    const wrapper = mount(ChatPage)
    await flushPromises()
    const viewport = wrapper.get<HTMLElement>('[aria-label="Conversation history"]').element
    Object.defineProperty(viewport, 'scrollHeight', {
      configurable: true,
      get: () => wrapper.findAll('.message').length * 100,
    })
    viewport.scrollTop = 40
    api.override((path) =>
      path.endsWith('?before=3')
        ? Response.json({
            conversation: { ...first, revision: 3 },
            turns: [
              savedTurn({
                clientTurnId: '20000000-0000-4000-8000-000000000002',
                sequence: 1,
                message: 'Older question',
              }),
            ],
            nextBefore: null,
          })
        : undefined,
    )
    await button(wrapper, 'Load older messages').trigger('click')
    await flushPromises()
    expect(wrapper.findAll('.message-content')[0]?.text()).toBe('Older question')
    expect(wrapper.findAll('.message')).toHaveLength(4)
    expect(viewport.scrollTop).toBe(240)
    await button(wrapper, 'Reload saved chat').trigger('click')
    await flushPromises()
    expect(wrapper.findAll('.message')).toHaveLength(4)
  })
  it.each([1, 2])(
    'reaches every saved exchange after reloading across multiple new pages (sequence step %i)',
    async (sequenceStep) => {
      const api = backend()
      const turns = Array.from({ length: 80 }, (_, index) =>
        savedTurn({
          clientTurnId: `20000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
          sequence: (index + 1) * sequenceStep,
          message: `Synthetic question ${index + 1}`,
        }),
      )
      let availableTurns = turns.slice(0, 40)
      const historyPath = `/api/conversations/${firstId}`
      api.override((path, init) => {
        if (
          init?.method !== 'GET' ||
          (path !== historyPath && !path.startsWith(`${historyPath}?before=`))
        )
          return
        const before = new URL(path, 'http://localhost').searchParams.get('before')
        const eligibleTurns = availableTurns.filter(
          (turn) => before === null || turn.sequence < Number(before),
        )
        const pageTurns = eligibleTurns.slice(-20)
        return Response.json({
          conversation: { ...first, revision: availableTurns.length * sequenceStep },
          turns: pageTurns,
          nextBefore: eligibleTurns.length > 20 ? (pageTurns[0]?.sequence ?? null) : null,
        })
      })
      const wrapper = mount(ChatPage)
      const displayedQuestions = () =>
        wrapper.findAll('.message-user .message-content').map((message) => message.text())
      await flushPromises()
      expect(displayedQuestions()).toEqual(turns.slice(20, 40).map((turn) => turn.message))

      // Another tab commits forty exchanges before this tab reloads its latest page.
      availableTurns = turns
      await button(wrapper, 'Reload saved chat').trigger('click')
      await flushPromises()
      expect(displayedQuestions()).toEqual(
        [...turns.slice(20, 40), ...turns.slice(60)].map((turn) => turn.message),
      )

      await button(wrapper, 'Load older messages').trigger('click')
      await flushPromises()
      expect(displayedQuestions()).toEqual(turns.slice(20).map((turn) => turn.message))

      // Revisit the already loaded page without duplicating its question/answer pairs.
      await button(wrapper, 'Load older messages').trigger('click')
      await flushPromises()
      expect(displayedQuestions()).toEqual(turns.slice(20).map((turn) => turn.message))
      expect(wrapper.findAll('.message')).toHaveLength(120)

      await button(wrapper, 'Load older messages').trigger('click')
      await flushPromises()
      expect(displayedQuestions()).toEqual(turns.map((turn) => turn.message))
      expect(wrapper.findAll('.message')).toHaveLength(160)
      expect(wrapper.findAll('button').some((item) => item.text() === 'Load older messages')).toBe(
        false,
      )
      expect(
        api.requests
          .filter((request) => request.path.startsWith(historyPath))
          .map((request) => request.path),
      ).toEqual([
        historyPath,
        historyPath,
        `${historyPath}?before=${61 * sequenceStep}`,
        `${historyPath}?before=${41 * sequenceStep}`,
        `${historyPath}?before=${21 * sequenceStep}`,
      ])
    },
  )
  it('does not accept an older page revision over the current revision', async () => {
    const api = backend()
    api.pages.set(firstId, {
      conversation: { ...first, revision: 4 },
      turns: [savedTurn({ sequence: 4 })],
      nextBefore: 4,
    })
    const wrapper = mount(ChatPage)
    await flushPromises()
    api.override((path) =>
      path.endsWith('?before=4')
        ? Response.json({ conversation: { ...first, revision: 2 }, turns: [], nextBefore: null })
        : undefined,
    )
    await button(wrapper, 'Load older messages').trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('older revision')
    expect(wrapper.findAll('.message')).toHaveLength(2)
  })
  it('lets the newest selection win over a late read and its finally handler', async () => {
    const api = backend()
    const oldRead = deferred<Response>()
    api.override((path) => (path === `/api/conversations/${firstId}` ? oldRead.promise : undefined))
    const wrapper = mount(ChatPage)
    await flushPromises()
    await button(wrapper, second.title).trigger('click')
    await flushPromises()
    expect(wrapper.get('#conversation-heading').text()).toBe(second.title)
    oldRead.resolve(
      Response.json({
        conversation: { ...first, revision: 1 },
        turns: [savedTurn()],
        nextBefore: null,
      }),
    )
    await flushPromises()
    expect(wrapper.get('#conversation-heading').text()).toBe(second.title)
    expect(wrapper.findAll('.message')).toHaveLength(0)
    expect(wrapper.text()).not.toContain('Updating saved conversation')
    await send(wrapper)
    expect(api.requests.filter((r) => r.path.endsWith('/messages'))[0]?.path).toBe(
      `/api/conversations/${secondId}/messages`,
    )
  })
  it('deduplicates list pages and preserves the active selection after first-page reload', async () => {
    const api = backend()
    api.override((path) =>
      path === '/api/conversations'
        ? Response.json({ items: [first], nextCursor: 'next' })
        : path === '/api/conversations?cursor=next'
          ? Response.json({ items: [first, second], nextCursor: null })
          : undefined,
    )
    const wrapper = mount(ChatPage)
    await flushPromises()
    await button(wrapper, 'More conversations').trigger('click')
    await flushPromises()
    expect(wrapper.findAll('.saved-panel li')).toHaveLength(2)
    await button(wrapper, second.title).trigger('click')
    await flushPromises()
    await button(wrapper, 'Reload chats').trigger('click')
    await flushPromises()
    expect(wrapper.get('#conversation-heading').text()).toBe(second.title)
  })
  it('hides a missing chat and reloads the list; a transient read failure keeps valid data', async () => {
    const api = backend()
    api.pages.set(firstId, {
      conversation: { ...first, revision: 1 },
      turns: [savedTurn()],
      nextBefore: null,
    })
    const wrapper = mount(ChatPage)
    await flushPromises()
    api.override((path) =>
      path === `/api/conversations/${firstId}` ? new Response(null, { status: 503 }) : undefined,
    )
    await button(wrapper, 'Reload saved chat').trigger('click')
    await flushPromises()
    expect(wrapper.findAll('.message')).toHaveLength(2)
    api.override((path) =>
      path === `/api/conversations/${firstId}` ? new Response(null, { status: 404 }) : undefined,
    )
    api.setItems([second])
    await button(wrapper, 'Reload saved chat before sending').trigger('click')
    await flushPromises()
    expect(wrapper.findAll('.message')).toHaveLength(0)
    expect(wrapper.get('#conversation-heading').text()).toBe(second.title)
  })
  it('reloads a rename conflict without automatically retrying the mutation', async () => {
    const api = backend()
    const wrapper = mount(ChatPage)
    await flushPromises()
    api.pages.set(firstId, {
      conversation: { ...first, title: 'Changed elsewhere', revision: 1 },
      turns: [],
      nextBefore: null,
    })
    await button(wrapper, 'Rename chat').trigger('click')
    await wrapper.get('#chat-title').setValue('My change')
    await wrapper.get('form[aria-label="Rename conversation"]').trigger('submit')
    await flushPromises()
    expect(wrapper.get('#conversation-heading').text()).toBe('Changed elsewhere')
    expect(wrapper.text()).toContain('review it before retrying')
    expect(api.requests.filter((r) => r.init?.method === 'PATCH')).toHaveLength(1)
  })
  it('reconciles premature EOF to a committed result without regenerating', async () => {
    const api = backend()
    api.override((path, init) => {
      if (!path.endsWith('/messages')) return
      const body = JSON.parse(String(init?.body)) as { clientTurnId: string }
      api.pages.set(firstId, {
        conversation: { ...first, revision: 1 },
        turns: [savedTurn({ clientTurnId: body.clientTurnId })],
        nextBefore: null,
      })
      return new Response(
        frame('start', { requestId: 'id', modelId: 'opaque-groq' }) +
          frame('delta', { text: 'Partial' }),
        { headers: { 'Content-Type': 'text/event-stream' } },
      )
    })
    const wrapper = mount(ChatPage)
    await flushPromises()
    await send(wrapper)
    expect(wrapper.findAll('.message')).toHaveLength(2)
    expect(wrapper.get('.outcome-label').text()).toBe('Answer')
    expect(api.requests.filter((r) => r.path.endsWith('/messages'))).toHaveLength(1)
  })

  it('reconciles a total deadline without automatically retrying generation', async () => {
    vi.useFakeTimers()
    const api = backend()
    api.override((path) =>
      path.endsWith('/messages') ? new Promise<Response>(() => {}) : undefined,
    )
    const wrapper = mount(ChatPage)
    await flushPromises()
    await send(wrapper)
    await vi.advanceTimersByTimeAsync(70_000)
    await flushPromises()
    expect(wrapper.text()).toContain('Delivery is incomplete')
    expect(wrapper.text()).toContain('deadline')
    expect(api.requests.filter((r) => r.path.endsWith('/messages'))).toHaveLength(1)
    expect(api.requests.filter((r) => r.path === `/api/conversations/${firstId}`)).toHaveLength(2)
  })
  it('keeps send and rename blocked after an older page succeeds until the newest page loads', async () => {
    const api = backend()
    const currentTurn = savedTurn({ sequence: 3 })
    const newestTurn = savedTurn({
      clientTurnId: '20000000-0000-4000-8000-000000000003',
      sequence: 4,
      message: 'New synthetic skincare question',
    })
    api.pages.set(firstId, {
      conversation: { ...first, revision: 3 },
      turns: [currentTurn],
      nextBefore: 3,
    })
    const wrapper = mount(ChatPage)
    await flushPromises()
    await wrapper.get('textarea').setValue('Synthetic follow-up')
    expect(button(wrapper, 'Send').attributes('disabled')).toBeUndefined()

    const changedConversation = { ...first, revision: 4 }
    api.pages.set(firstId, {
      conversation: changedConversation,
      turns: [currentTurn, newestTurn],
      nextBefore: 3,
    })
    api.setItems([changedConversation, second])
    api.override((path, init) => {
      if (path === `/api/conversations/${firstId}` && init?.method === 'GET')
        return new Response(null, { status: 503 })
      if (path === `/api/conversations/${firstId}?before=3`)
        return Response.json({
          conversation: changedConversation,
          turns: [
            savedTurn({
              clientTurnId: '20000000-0000-4000-8000-000000000002',
              message: 'Older synthetic skincare question',
            }),
          ],
          nextBefore: null,
        })
    })
    await button(wrapper, 'Rename chat').trigger('click')
    await wrapper.get('#chat-title').setValue('My change')
    await wrapper.get('form[aria-label="Rename conversation"]').trigger('submit')
    await flushPromises()
    expect(wrapper.text()).toContain('latest version could not be loaded')
    expect(button(wrapper, 'Save title').attributes('disabled')).toBeDefined()
    expect(button(wrapper, 'Send').attributes('disabled')).toBeDefined()
    expect(button(wrapper, 'Load older messages').attributes('disabled')).toBeUndefined()

    await button(wrapper, 'Load older messages').trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('Older synthetic skincare question')
    expect(wrapper.text()).not.toContain(newestTurn.message)
    expect(button(wrapper, 'Send').attributes('disabled')).toBeDefined()
    await button(wrapper, 'Rename chat').trigger('click')
    await wrapper.get('#chat-title').setValue('My change')
    expect(button(wrapper, 'Save title').attributes('disabled')).toBeDefined()
    await wrapper.get('form[aria-label="Rename conversation"]').trigger('submit')
    await wrapper.get('form[aria-label="Message composer"]').trigger('submit')
    await flushPromises()
    expect(api.requests.filter((r) => r.init?.method === 'PATCH')).toHaveLength(1)
    expect(api.requests.filter((r) => r.path.endsWith('/messages'))).toHaveLength(0)

    api.override(() => undefined)
    await button(wrapper, 'Reload saved chat before sending').trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain(newestTurn.message)
    expect(button(wrapper, 'Send').attributes('disabled')).toBeUndefined()
    await button(wrapper, 'Rename chat').trigger('click')
    expect(button(wrapper, 'Save title').attributes('disabled')).toBeUndefined()
  })
  it('keeps a failed conflict reload explicit and requires reload before another rename', async () => {
    const api = backend()
    const wrapper = mount(ChatPage)
    await flushPromises()
    api.override((path, init) =>
      path === `/api/conversations/${firstId}`
        ? new Response(null, { status: init?.method === 'PATCH' ? 409 : 503 })
        : undefined,
    )
    await button(wrapper, 'Rename chat').trigger('click')
    await wrapper.get('#chat-title').setValue('My change')
    await wrapper.get('form[aria-label="Rename conversation"]').trigger('submit')
    await flushPromises()
    expect(wrapper.text()).toContain('latest version could not be loaded')
    expect(wrapper.text()).not.toContain('latest version was loaded')
    expect(button(wrapper, 'Save title').attributes('disabled')).toBeDefined()
    await wrapper.get('form[aria-label="Rename conversation"]').trigger('submit')
    await flushPromises()
    expect(api.requests.filter((r) => r.init?.method === 'PATCH')).toHaveLength(1)
    api.override(() => undefined)
    await button(wrapper, 'Reload saved chat before sending').trigger('click')
    await flushPromises()
    expect(button(wrapper, 'Rename chat').attributes('disabled')).toBeUndefined()
  })
})
