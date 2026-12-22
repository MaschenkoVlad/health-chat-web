import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import ChatPage from '@/pages/ChatPage.vue'
import * as mockReply from '@/features/chat/mocks/mock-reply'
import {
  createMockFetch,
  catalog,
  deferred,
  streamResponse,
} from '@/features/chat/__tests__/fixtures'

enableAutoUnmount(afterEach)

beforeEach(() => {
  vi.stubGlobal('fetch', createMockFetch())
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-01-01T12:00:00Z'))
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('Guest REST chat', () => {
  it.each([
    ['answer', 'Answer', 1],
    ['refusal', 'Scope guidance', 0],
    ['clarification', 'Clarification', 0],
    ['safety', 'Safety guidance', 0],
  ] as const)(
    'renders %s as server text with a neutral label and correct context count',
    async (outcome, label, count) => {
      const wrapper = mount(ChatPage)
      await flushPromises()
      const answer = '<img src=x onerror="alert(1)">\n[example](javascript:alert(1))'
      vi.mocked(fetch).mockResolvedValueOnce(streamResponse(answer, outcome))
      await wrapper.get('textarea').setValue('Synthetic question')
      await wrapper.get('form').trigger('submit')
      await flushPromises()
      expect(wrapper.get('.outcome-label').text()).toBe(label)
      expect(wrapper.findAll('.message-content')[1]?.element.textContent?.trim()).toBe(answer)
      expect(wrapper.find('.turn-error').exists()).toBe(false)
      expect(wrapper.find('img').exists()).toBe(false)
      expect(wrapper.find('a').exists()).toBe(false)
      expect(wrapper.get('.message-list').attributes('aria-live')).toBeUndefined()
      expect(wrapper.get('.reply-status').text()).toBe('Response received.')
      expect(wrapper.text()).toContain(`${count} exchange(s) available for the next send`)
      expect(wrapper.text()).toContain('selected cloud provider')
      expect(wrapper.text()).toContain('Switching alone sends nothing')
      expect(wrapper.text()).toContain('restate your question')
    },
  )

  it('clears context, error and draft, retains the model, and returns focus to the composer', async () => {
    const wrapper = mount(ChatPage, { attachTo: document.body })
    await flushPromises()
    expect(wrapper.get<HTMLButtonElement>('.clear-button').element.disabled).toBe(true)
    await wrapper.get('select').setValue('opaque-gemini')
    await wrapper.get('textarea').setValue('Synthetic question')
    await wrapper.get('form').trigger('submit')
    expect(wrapper.get('select').element.disabled).toBe(true)
    await vi.advanceTimersByTimeAsync(mockReply.MOCK_REPLY_DELAY_MS)
    expect(wrapper.text()).toContain('1 exchange(s) available')
    await wrapper.get('textarea').setValue('Unsent draft')
    wrapper.get<HTMLButtonElement>('.clear-button').element.focus()
    await wrapper.get('.clear-button').trigger('click')
    expect(document.activeElement).toBe(wrapper.get('textarea').element)
    expect(wrapper.get('textarea').element.value).toBe('')
    expect(wrapper.get('select').element.value).toBe('opaque-gemini')
    expect(wrapper.findAll('.message')).toHaveLength(0)
    expect(wrapper.text()).toContain('0 exchange(s) available')
    expect(wrapper.get<HTMLButtonElement>('.clear-button').element.disabled).toBe(true)
  })

  it('loads the catalog before enabling send and forwards captured text, alias and prior answer pairs', async () => {
    const response = deferred<Response>()
    const fetchMock = vi.mocked(fetch)
    fetchMock.mockReturnValueOnce(response.promise)
    const wrapper = mount(ChatPage)
    await wrapper.get('textarea').setValue('  synthetic question  ')
    expect(wrapper.get('.catalog-status').text()).toContain('Loading models')
    expect(wrapper.get<HTMLSelectElement>('select').element.disabled).toBe(true)
    await wrapper.get('form').trigger('submit')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    response.resolve(Response.json(catalog))
    await flushPromises()
    expect(wrapper.get('select').element.value).toBe('opaque-groq')
    await wrapper.get('select').setValue('opaque-gemini')
    fetchMock.mockResolvedValueOnce(streamResponse('Synthetic answer.', 'answer', 'opaque-gemini'))
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(fetchMock.mock.calls[1]?.[1]?.body).toBe(
      JSON.stringify({
        message: 'synthetic question',
        modelId: 'opaque-gemini',
        history: [],
      }),
    )
    expect(wrapper.findAll('.message-author')[1]?.text()).toBe('Assistant · Gemini test label')
    expect(wrapper.text()).toContain('Synthetic answer.')
    expect(wrapper.text()).toContain('Uses up to 4 recent successful exchanges')
    await wrapper.get('textarea').setValue('next synthetic question')
    await wrapper.get('form').trigger('submit')
    expect(fetchMock.mock.calls[2]?.[1]?.body).toBe(
      JSON.stringify({
        message: 'next synthetic question',
        modelId: 'opaque-gemini',
        history: [
          { role: 'user', content: 'synthetic question' },
          { role: 'assistant', content: 'Synthetic answer.' },
        ],
      }),
    )
  })

  it.each([
    { models: [], defaultModelId: null },
    { models: [catalog.models[1]], defaultModelId: 'opaque-gemini' },
  ])('handles zero/one configured models %#', async (body) => {
    vi.mocked(fetch).mockResolvedValueOnce(Response.json(body))
    const wrapper = mount(ChatPage)
    await flushPromises()
    await wrapper.get('textarea').setValue('synthetic example')
    expect(wrapper.get<HTMLButtonElement>('button[type="submit"]').element.disabled).toBe(
      body.models.length === 0,
    )
    expect(wrapper.get('select').element.value).toBe(body.defaultModelId ?? '')
    expect(wrapper.text().includes('No models are configured')).toBe(body.models.length === 0)
  })

  it.each(['network', 'malformed'] as const)(
    'recovers from %s catalog failure only on manual retry',
    async (failure) => {
      const fetchMock = vi.mocked(fetch)
      if (failure === 'network') fetchMock.mockRejectedValueOnce(new TypeError('unreachable'))
      else fetchMock.mockResolvedValueOnce(Response.json({ ...catalog, defaultModelId: 'missing' }))
      const wrapper = mount(ChatPage)
      await flushPromises()
      expect(wrapper.get('.catalog-status').text()).toContain('Could not load models')
      await wrapper.get('textarea').setValue('synthetic example')
      await wrapper.get('form').trigger('submit')
      await vi.advanceTimersByTimeAsync(60_000)
      expect(fetchMock).toHaveBeenCalledTimes(1)
      await wrapper.get('.catalog-button').trigger('click')
      await flushPromises()
      expect(wrapper.get('select').element.value).toBe('opaque-groq')
      expect(wrapper.get<HTMLButtonElement>('button[type="submit"]').element.disabled).toBe(false)
      expect(wrapper.get('textarea').element.value).toBe('synthetic example')
    },
  )

  it('preserves a valid selection on refresh and replaces a removed alias with the backend default', async () => {
    const wrapper = mount(ChatPage)
    await flushPromises()
    await wrapper.get('select').setValue('opaque-gemini')
    await wrapper.get('.catalog-button').trigger('click')
    await flushPromises()
    expect(wrapper.get('select').element.value).toBe('opaque-gemini')
    vi.mocked(fetch).mockResolvedValueOnce(
      Response.json({
        models: [catalog.models[0]],
        defaultModelId: 'opaque-groq',
      }),
    )
    await wrapper.get('.catalog-button').trigger('click')
    await flushPromises()
    expect(wrapper.get('select').element.value).toBe('opaque-groq')
  })

  it('keeps the selected provider on an HTTP failure without fallback or automatic retry', async () => {
    const wrapper = mount(ChatPage)
    await flushPromises()
    await wrapper.get('select').setValue('opaque-gemini')
    vi.mocked(fetch).mockResolvedValueOnce(new Response('hidden upstream details', { status: 429 }))
    await wrapper.get('textarea').setValue('synthetic example')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(wrapper.get('.turn-error').text()).toContain('rate or quota limit')
    expect(wrapper.text()).not.toContain('hidden upstream details')
    expect(wrapper.get('select').element.value).toBe('opaque-gemini')
    expect(wrapper.findAll('.message')).toHaveLength(2)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(wrapper.findAll('.message')).toHaveLength(2)
  })

  it('updates the offline hint without automatically sending or claiming API reachability', async () => {
    const wrapper = mount(ChatPage)
    await flushPromises()
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    window.dispatchEvent(new Event('offline'))
    await flushPromises()
    expect(wrapper.get('.offline-note').text()).toContain('does not confirm server reachability')
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true)
    window.dispatchEvent(new Event('online'))
    await flushPromises()
    expect(wrapper.find('.offline-note').exists()).toBe(false)
    expect(fetch).toHaveBeenCalledTimes(1)
  })
  it.each(['', ' \n\t ', 'a'.repeat(2_001), ` ${'a'.repeat(2_000)}`])(
    'rejects invalid draft %# without clearing it',
    async (draft) => {
      const wrapper = mount(ChatPage)
      await flushPromises()
      const input = wrapper.get('textarea')
      await input.setValue(draft)

      expect(wrapper.get<HTMLButtonElement>('button[type="submit"]').element.disabled).toBe(true)
      await wrapper.get('form').trigger('submit')
      expect(wrapper.findAll('li')).toHaveLength(0)
      expect(input.element.value).toBe(draft)
      expect(wrapper.get('#character-count').text()).toBe(`${draft.length} / 2000 characters`)
      expect(input.attributes('aria-invalid')).toBe(String(draft.length > 2_000))
      expect(wrapper.get('#length-error').text()).toBe(
        draft.length > 2_000 ? 'Message is too long. Use at most 2,000 characters.' : '',
      )
      expect(vi.getTimerCount()).toBe(0)
    },
  )

  it('accepts exactly 2,000 characters', async () => {
    const wrapper = mount(ChatPage)
    await flushPromises()
    await wrapper.get('textarea').setValue('a'.repeat(2_000))
    expect(wrapper.get<HTMLButtonElement>('button[type="submit"]').element.disabled).toBe(false)
    await wrapper.get('form').trigger('submit')
    expect(wrapper.get('.message-content').text()).toHaveLength(2_000)
  })

  it('accepts trimmed text immediately and appends one delayed reply in order', async () => {
    const wrapper = mount(ChatPage)
    await flushPromises()
    await wrapper.get('textarea').setValue('  sleep \n ')
    await wrapper.get('form').trigger('submit')

    expect(wrapper.find('.conversation-empty').exists()).toBe(false)
    expect(wrapper.findAll('.message-content').map((message) => message.text())).toEqual(['sleep'])
    expect(wrapper.get('textarea').element.value).toBe('')
    expect(wrapper.get('time').attributes('datetime')).toBe('2026-01-01T12:00:00.000Z')
    expect(wrapper.get('.reply-status').text()).toBe('Waiting for a reviewed response…')

    await vi.advanceTimersByTimeAsync(mockReply.MOCK_REPLY_DELAY_MS - 1)
    expect(wrapper.findAll('.message')).toHaveLength(2)
    await vi.advanceTimersByTimeAsync(1)
    expect(wrapper.findAll('.message-author').map((author) => author.text())).toEqual([
      'You',
      'Assistant · Groq test label',
    ])
    expect(wrapper.findAll('.message-content').map((message) => message.text())).toEqual([
      'sleep',
      'Demo sleep entry: Alex added “read a book” to a fictional evening checklist.',
    ])
    expect(wrapper.get('.reply-status').text()).not.toContain('Preparing')
    expect(vi.getTimerCount()).toBe(0)
  })

  it('submits with Enter, prevents a newline, and ignores held-key repeats', async () => {
    const wrapper = mount(ChatPage)
    await flushPromises()
    const input = wrapper.get('textarea')
    await input.setValue('sleep')
    const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
    input.element.dispatchEvent(enter)
    await flushPromises()
    expect(enter.defaultPrevented).toBe(true)
    expect(wrapper.findAll('.message')).toHaveLength(2)
    await vi.advanceTimersByTimeAsync(mockReply.MOCK_REPLY_DELAY_MS)
    await input.setValue('skincare')
    await input.trigger('keydown', { key: 'Enter', repeat: true })
    expect(wrapper.findAll('li')).toHaveLength(2)
    expect(input.element.value).toBe('skincare')
  })

  it.each([{ shiftKey: true }, { isComposing: true }, { keyCode: 229 }])(
    'preserves native Enter behavior for %j',
    async (options) => {
      const wrapper = mount(ChatPage)
      await flushPromises()
      const input = wrapper.get('textarea')
      await input.setValue('sleep')
      const enter = new KeyboardEvent('keydown', {
        key: 'Enter',
        bubbles: true,
        cancelable: true,
        ...options,
      })
      input.element.dispatchEvent(enter)
      await flushPromises()
      expect(enter.defaultPrevented).toBe(false)
      expect(wrapper.findAll('li')).toHaveLength(0)
      expect(input.element.value).toBe('sleep')
    },
  )

  it('blocks form submission throughout IME composition and allows it afterward', async () => {
    const wrapper = mount(ChatPage)
    await flushPromises()
    const input = wrapper.get('textarea')
    await input.setValue('sleep')
    await input.trigger('compositionstart')
    await input.trigger('keydown', { key: 'Enter' })
    await wrapper.get('form').trigger('submit')
    expect(wrapper.get<HTMLButtonElement>('button[type="submit"]').element.disabled).toBe(true)
    expect(wrapper.findAll('li')).toHaveLength(0)
    await input.trigger('compositionend')
    expect(wrapper.get<HTMLButtonElement>('button[type="submit"]').element.disabled).toBe(false)
    await wrapper.get('form').trigger('submit')
    expect(wrapper.findAll('.message')).toHaveLength(2)
  })

  it('blocks duplicate submissions while allowing the next draft to be edited', async () => {
    const wrapper = mount(ChatPage)
    await flushPromises()
    await wrapper.get('textarea').setValue('sleep')
    await wrapper.get('form').trigger('submit')
    await wrapper.get('textarea').setValue('skincare')
    await wrapper.get('form').trigger('submit')
    await wrapper.get('textarea').trigger('keydown', { key: 'Enter' })
    expect(wrapper.get<HTMLButtonElement>('button[type="submit"]').element.disabled).toBe(true)
    expect(wrapper.findAll('.message')).toHaveLength(2)
    expect(vi.getTimerCount()).toBe(2)
    await vi.advanceTimersByTimeAsync(mockReply.MOCK_REPLY_DELAY_MS)
    expect(wrapper.findAll('li')).toHaveLength(2)
    expect(wrapper.get('textarea').element.value).toBe('skincare')
    expect(wrapper.get<HTMLButtonElement>('button[type="submit"]').element.disabled).toBe(false)
  })

  it('keeps accepted history on failure, does not retry, and recovers on a new submission', async () => {
    const wrapper = mount(ChatPage)
    await flushPromises()
    await wrapper.get('textarea').setValue('sleep')
    await wrapper.get('form').trigger('submit')
    await vi.advanceTimersByTimeAsync(mockReply.MOCK_REPLY_DELAY_MS)
    await wrapper.get('textarea').setValue(mockReply.MOCK_ERROR_COMMAND)
    await wrapper.get('form').trigger('submit')
    await vi.advanceTimersByTimeAsync(mockReply.MOCK_REPLY_DELAY_MS)

    expect(wrapper.get('.turn-error').text()).toContain('An unexpected error prevented')
    expect(wrapper.findAll('.message')).toHaveLength(4)
    expect(wrapper.findAll('.message-content')[0]?.text()).toBe('sleep')
    expect(vi.getTimerCount()).toBe(0)
    await vi.advanceTimersByTimeAsync(5_000)
    expect(wrapper.findAll('.message')).toHaveLength(4)

    await wrapper.get('textarea').setValue('skincare')
    expect(wrapper.get<HTMLButtonElement>('button[type="submit"]').element.disabled).toBe(false)
    await wrapper.get('form').trigger('submit')
    expect(wrapper.get('.reply-status').text()).toBe('Waiting for a reviewed response…')
    await vi.advanceTimersByTimeAsync(mockReply.MOCK_REPLY_DELAY_MS)
    expect(wrapper.findAll('.message')).toHaveLength(6)
    expect(wrapper.findAll('.message-content')[4]?.text()).toContain('Demo skincare entry')
    expect(wrapper.get('.reply-status').text()).not.toContain('failed')
  })

  it('renders both user and assistant HTML-like strings as text', async () => {
    const content = '<img src=x onerror="alert(1)"><script>alert(2)</script>'
    vi.spyOn(mockReply, 'requestMockReply').mockResolvedValueOnce(content)
    const wrapper = mount(ChatPage)
    await flushPromises()
    await wrapper.get('textarea').setValue(content)
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(wrapper.findAll('.message-content').map((message) => message.text())).toEqual([
      content,
      content,
    ])
    expect(wrapper.find('img').exists()).toBe(false)
    expect(wrapper.find('script').exists()).toBe(false)
  })

  it('clears messages and the draft, cancels pending work, and accepts a new message', async () => {
    const wrapper = mount(ChatPage)
    await flushPromises()
    await wrapper.get('textarea').setValue('sleep')
    await wrapper.get('form').trigger('submit')
    await wrapper.get('textarea').setValue('unfinished')
    await wrapper.get('.clear-button').trigger('click')
    expect(vi.getTimerCount()).toBe(0)
    await vi.advanceTimersByTimeAsync(mockReply.MOCK_REPLY_DELAY_MS)
    expect(wrapper.findAll('li')).toHaveLength(0)
    expect(wrapper.get('textarea').element.value).toBe('')
    expect(wrapper.text()).toContain('No messages yet')
    await wrapper.get('textarea').setValue('skincare')
    await wrapper.get('form').trigger('submit')
    await vi.advanceTimersByTimeAsync(mockReply.MOCK_REPLY_DELAY_MS)
    expect(wrapper.findAll('li')).toHaveLength(2)
  })

  it('clears the recoverable error', async () => {
    const wrapper = mount(ChatPage)
    await flushPromises()
    await wrapper.get('textarea').setValue('/error')
    await wrapper.get('form').trigger('submit')
    await vi.advanceTimersByTimeAsync(mockReply.MOCK_REPLY_DELAY_MS)
    await wrapper.get('.clear-button').trigger('click')
    expect(wrapper.get('.reply-status').text()).not.toContain('failed')
    expect(wrapper.findAll('li')).toHaveLength(0)
  })

  it.each(['resolve', 'reject'] as const)(
    'ignores a stale %s after clearing and starting another reply',
    async (outcome) => {
      vi.spyOn(mockReply, 'requestMockReply').mockImplementationOnce(
        () =>
          new Promise((resolve, reject) => {
            // Deliberately ignore abort to verify the page's stale-completion guard.
            setTimeout(() => {
              if (outcome === 'resolve') resolve('stale reply')
              else reject(new Error('stale failure'))
            }, 100)
          }),
      )
      const wrapper = mount(ChatPage)
      await flushPromises()
      await wrapper.get('textarea').setValue('old')
      await wrapper.get('form').trigger('submit')
      await wrapper.get('.clear-button').trigger('click')
      await wrapper.get('textarea').setValue('sleep')
      await wrapper.get('form').trigger('submit')

      await vi.advanceTimersByTimeAsync(100)
      expect(wrapper.findAll('.message-content').map((message) => message.text())).toEqual([
        'sleep',
      ])
      expect(wrapper.get('.reply-status').text()).toBe('Waiting for a reviewed response…')
      await vi.advanceTimersByTimeAsync(mockReply.MOCK_REPLY_DELAY_MS)
      expect(wrapper.findAll('li')).toHaveLength(2)
    },
  )

  it('cancels scheduled work on unmount and starts a fresh chat on remount', async () => {
    const request = vi.spyOn(mockReply, 'requestMockReply')
    const wrapper = mount(ChatPage)
    await flushPromises()
    await wrapper.get('textarea').setValue('sleep')
    await wrapper.get('form').trigger('submit')
    const signal = request.mock.calls[0]?.[1]
    expect(vi.getTimerCount()).toBe(2)
    wrapper.unmount()
    expect(signal?.aborted).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
    await vi.advanceTimersByTimeAsync(mockReply.MOCK_REPLY_DELAY_MS)
    const fresh = mount(ChatPage)
    expect(fresh.findAll('li')).toHaveLength(0)
    expect(fresh.get('textarea').element.value).toBe('')
    expect(fresh.get('.reply-status').text()).not.toContain('failed')
  })
})

describe('Stop control', () => {
  it.each([false, true])(
    'stops with partial delivery=%s, keeps draft and permits a new explicit send',
    async (partial) => {
      const wrapper = mount(ChatPage)
      await flushPromises()
      let source: ReadableStreamDefaultController<Uint8Array> | undefined
      const cancel = vi.fn()
      vi.mocked(fetch).mockResolvedValueOnce(
        new Response(
          new ReadableStream<Uint8Array>({
            start(controller) {
              source = controller
            },
            cancel,
          }),
          { headers: { 'Content-Type': 'text/event-stream' } },
        ),
      )
      await wrapper.get('textarea').setValue('Synthetic question')
      await wrapper.get('form').trigger('submit')
      await flushPromises()
      expect(wrapper.get('.reply-status').text()).toContain('Waiting for a reviewed response')
      expect(wrapper.get('select').element.disabled).toBe(true)
      if (partial) {
        source?.enqueue(
          new TextEncoder().encode(
            'event: start\ndata: {"requestId":"id","modelId":"opaque-groq"}\n\nevent: delta\ndata: {"text":"**Reviewed** partial"}\n\n',
          ),
        )
        await flushPromises()
      }
      expect(wrapper.get('.reply-status').text()).toContain(
        partial ? 'Delivering reviewed' : 'Waiting for a reviewed response',
      )
      await wrapper.get('textarea').setValue('Next draft')
      expect(wrapper.get('.stop-button').attributes('type')).toBe('button')
      await wrapper.get('.stop-button').trigger('click')
      await flushPromises()
      expect(cancel).toHaveBeenCalledOnce()
      expect(wrapper.get('.reply-status').text()).toContain('Response stopped')
      expect(wrapper.find('.outcome-label').exists()).toBe(false)
      expect(wrapper.find('.stop-button').exists()).toBe(false)
      expect(wrapper.find('.turn-error').exists()).toBe(false)
      expect(wrapper.get('.delivery-label').text()).toContain(
        partial ? 'Incomplete' : 'Stopped before',
      )
      expect(wrapper.findAll('strong').map((node) => node.text())).toEqual(
        partial ? ['Reviewed'] : [],
      )
      expect(wrapper.get('textarea').element.value).toBe('Next draft')
      expect(wrapper.get('select').element.disabled).toBe(false)
      expect(wrapper.get<HTMLButtonElement>('button[type=submit]').element.disabled).toBe(false)
      expect(wrapper.text()).toContain('0 exchange(s) available')
      expect(fetch).toHaveBeenCalledTimes(2)
    },
  )
})
