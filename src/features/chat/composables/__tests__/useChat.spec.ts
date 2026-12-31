import { defineComponent } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { useChat } from '../useChat'
import { catalog, deferred } from '../../__tests__/fixtures'
import type { ChatApi, MessageResponse, ModelCatalog } from '../../types'
import { chatApi, ChatApiError, GENERATION_TIMEOUT_MS } from '../../api/chat.api'

enableAutoUnmount(afterEach)

function setup(transport?: ChatApi) {
  const api = {
    loadModels: vi.fn<ChatApi['loadModels']>().mockResolvedValue(catalog),
    sendMessage: vi.fn<ChatApi['sendMessage']>(),
    streamMessage: vi.fn<ChatApi['streamMessage']>(),
  }
  let chat: ReturnType<typeof useChat> | undefined
  const wrapper = mount(
    defineComponent({
      setup() {
        chat = useChat(transport ?? api)
        return () => null
      },
    }),
  )
  if (!chat) throw new Error('Composable was not initialized')
  return { api, chat, wrapper }
}

describe('useChat lifecycle', () => {
  it('captures prior pairs before append and switches provider only on explicit subsequent send', async () => {
    const { api, chat } = setup()
    await flushPromises()
    api.streamMessage.mockResolvedValue({ answer: 'Synthetic first answer', outcome: 'answer' })
    chat.draft.value = 'First question'
    await chat.sendMessage()
    expect(chat.contextPairCount.value).toBe(1)
    chat.selectedModelId.value = 'opaque-gemini'
    expect(api.streamMessage).toHaveBeenCalledTimes(1)
    expect(chat.messages.value).toHaveLength(2)
    const response = deferred<MessageResponse>()
    api.streamMessage.mockReturnValueOnce(response.promise)
    chat.draft.value = 'Second question'
    const pending = chat.sendMessage()
    chat.draft.value = 'Edited next draft'
    chat.selectedModelId.value = 'opaque-groq'
    const snapshot = api.streamMessage.mock.calls[1]?.[0]
    expect(snapshot).toEqual({
      message: 'Second question',
      modelId: 'opaque-gemini',
      history: [
        { role: 'user', content: 'First question' },
        { role: 'assistant', content: 'Synthetic first answer' },
      ],
    })
    response.resolve({ answer: 'Second answer', outcome: 'answer' })
    await pending
    expect(chat.contextPairCount.value).toBe(2)
    expect(snapshot?.history).toHaveLength(2)
    expect(chat.messages.value[3]?.modelLabel).toBe('Gemini test label')
    expect(chat.messages.value[2]?.turnId).toBe(chat.messages.value[3]?.turnId)
  })

  it.each(['answer', 'refusal', 'clarification', 'safety'] as const)(
    'completes %s with server text; only answer becomes future context',
    async (outcome) => {
      const { api, chat } = setup()
      await flushPromises()
      api.streamMessage.mockResolvedValue({ answer: 'Unmodified server text', outcome })
      chat.draft.value = 'Question'
      await chat.sendMessage()
      expect(chat.messages.value[0]).toMatchObject({ result: { status: 'completed' } })
      expect(chat.messages.value[1]).toMatchObject({
        role: 'assistant',
        content: 'Unmodified server text',
        outcome,
      })
      expect(chat.error.value).toBeNull()
      expect(chat.contextPairCount.value).toBe(outcome === 'answer' ? 1 : 0)
      chat.draft.value = 'Next question'
      await chat.sendMessage()
      expect(api.streamMessage.mock.calls[1]?.[0].history).toHaveLength(
        outcome === 'answer' ? 2 : 0,
      )
      expect(api.streamMessage).toHaveBeenCalledTimes(2)
    },
  )

  it('keeps a failed user turn with a safe error, excluding it on a fresh submission', async () => {
    const { api, chat } = setup()
    await flushPromises()
    api.streamMessage.mockRejectedValueOnce(new ChatApiError('rate_limit', 429))
    chat.draft.value = 'Failed question'
    await chat.sendMessage()
    expect(chat.messages.value).toHaveLength(2)
    expect(chat.messages.value[0]).toMatchObject({
      role: 'user',
      result: { status: 'failed', error: { kind: 'rate_limit' } },
    })
    expect(chat.isPending.value).toBe(false)
    expect(chat.context.value).toEqual([])
    expect(api.streamMessage).toHaveBeenCalledTimes(1)
    api.streamMessage.mockResolvedValue({ answer: 'New answer', outcome: 'answer' })
    chat.draft.value = 'New explicit question'
    await chat.sendMessage()
    expect(api.streamMessage.mock.calls[1]?.[0].history).toEqual([])
    expect(chat.messages.value).toHaveLength(4)
    expect(chat.messages.value[0]).toMatchObject({ result: { status: 'failed' } })
  })

  it('bounds six successful exchanges and clears all conversation state while retaining selection', async () => {
    const { api, chat } = setup()
    await flushPromises()
    api.streamMessage.mockResolvedValue({ answer: 'Answer', outcome: 'answer' })
    for (let index = 0; index < 6; index += 1) {
      chat.draft.value = `Question ${index}`
      await chat.sendMessage()
    }
    expect(chat.messages.value).toHaveLength(12)
    expect(chat.contextPairCount.value).toBe(4)
    expect(api.streamMessage.mock.calls[5]?.[0].history?.[0]?.content).toBe('Question 1')
    chat.selectedModelId.value = 'opaque-gemini'
    chat.draft.value = 'Unsent draft'
    chat.clearChat()
    expect(chat.messages.value).toEqual([])
    expect(chat.draft.value).toBe('')
    expect(chat.contextPairCount.value).toBe(0)
    expect(chat.isEmpty.value).toBe(true)
    expect(chat.canClear.value).toBe(false)
    expect(chat.error.value).toBeNull()
    expect(chat.isPending.value).toBe(false)
    expect(chat.selectedModelId.value).toBe('opaque-gemini')
    expect(chat.models.value).toEqual(catalog.models)
    chat.draft.value = 'Fresh'
    await chat.sendMessage()
    expect(api.streamMessage.mock.calls[6]?.[0].history).toEqual([])
  })

  it.each(['clear', 'unmount'] as const)('disposes the real API timer on %s', async (action) => {
    vi.useFakeTimers()
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json(catalog))
      .mockReturnValueOnce(deferred<Response>().promise)
    vi.stubGlobal('fetch', fetchMock)
    try {
      const { chat, wrapper } = setup(chatApi)
      await flushPromises()
      chat.draft.value = 'Question'
      const pending = chat.sendMessage()
      expect(vi.getTimerCount()).toBe(1)
      if (action === 'clear') chat.clearChat()
      else wrapper.unmount()
      await pending
      expect(fetchMock.mock.calls[1]?.[1]?.signal?.aborted).toBe(true)
      expect(vi.getTimerCount()).toBe(0)
      await vi.advanceTimersByTimeAsync(GENERATION_TIMEOUT_MS)
      expect(fetchMock).toHaveBeenCalledTimes(2)
    } finally {
      vi.useRealTimers()
      vi.unstubAllGlobals()
    }
  })

  it('waits beyond the backend deadline, then fails without retry and releases its timer', async () => {
    vi.useFakeTimers()
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json(catalog))
      .mockReturnValueOnce(deferred<Response>().promise)
    vi.stubGlobal('fetch', fetchMock)
    try {
      const { chat } = setup(chatApi)
      await flushPromises()
      chat.draft.value = 'Question'
      const pending = chat.sendMessage()
      await vi.advanceTimersByTimeAsync(60_001)
      expect(chat.isPending.value).toBe(true)
      await vi.advanceTimersByTimeAsync(GENERATION_TIMEOUT_MS - 60_001)
      await pending
      expect(chat.error.value?.kind).toBe('timeout')
      expect(chat.isPending.value).toBe(false)
      expect(chat.messages.value).toHaveLength(2)
      expect(fetchMock.mock.calls[1]?.[1]?.signal?.aborted).toBe(true)
      expect(vi.getTimerCount()).toBe(0)
      await vi.advanceTimersByTimeAsync(GENERATION_TIMEOUT_MS)
      expect(fetchMock).toHaveBeenCalledTimes(2)
    } finally {
      vi.useRealTimers()
      vi.unstubAllGlobals()
    }
  })
  it('captures selection and text once, blocks duplicates, and preserves the next draft', async () => {
    const { api, chat } = setup()
    await flushPromises()
    const answer = deferred<MessageResponse>()
    api.streamMessage.mockReturnValue(answer.promise)
    chat.selectedModelId.value = 'opaque-gemini'
    chat.draft.value = '  synthetic example  '
    const pending = chat.sendMessage()
    expect(chat.messages.value.map((item) => item.content)).toEqual(['synthetic example', ''])
    expect(chat.draft.value).toBe('')
    expect(chat.isPending.value).toBe(true)
    chat.selectedModelId.value = 'opaque-groq'
    chat.draft.value = 'next draft'
    await chat.sendMessage()
    await chat.loadModels()
    expect(api.streamMessage).toHaveBeenCalledExactlyOnceWith(
      {
        message: 'synthetic example',
        modelId: 'opaque-gemini',
        history: [],
      },
      expect.any(AbortSignal),
      expect.any(Function),
    )
    expect(api.loadModels).toHaveBeenCalledTimes(1)
    answer.resolve({ answer: 'answer', outcome: 'answer' })
    await pending
    expect(chat.messages.value[1]?.modelLabel).toBe('Gemini test label')
    expect(chat.draft.value).toBe('next draft')
  })

  it.each(['resolve', 'reject'] as const)(
    'ignores a generation %s after clear even when the API ignores abort',
    async (outcome) => {
      const { api, chat } = setup()
      await flushPromises()
      const old = deferred<MessageResponse>()
      const current = deferred<MessageResponse>()
      api.streamMessage.mockReturnValueOnce(old.promise).mockReturnValueOnce(current.promise)
      chat.draft.value = 'old'
      const first = chat.sendMessage()
      const oldSignal = api.streamMessage.mock.calls[0]?.[1]
      chat.clearChat()
      expect(oldSignal?.aborted).toBe(true)
      chat.draft.value = 'new'
      const second = chat.sendMessage()
      if (outcome === 'resolve') old.resolve({ answer: 'stale', outcome: 'answer' })
      else old.reject(new Error('stale'))
      await first
      expect(chat.messages.value.map((item) => item.content)).toEqual(['new', ''])
      expect(chat.isPending.value).toBe(true)
      expect(chat.error.value).toBeNull()
      current.resolve({ answer: 'current answer', outcome: 'answer' })
      await second
      expect(chat.messages.value.map((item) => item.content)).toEqual(['new', 'current answer'])
    },
  )

  it('keeps a catalog refresh pending when the dialogue is cleared', async () => {
    const { api, chat } = setup()
    await flushPromises()
    api.streamMessage.mockResolvedValueOnce({ answer: 'Synthetic answer', outcome: 'answer' })
    chat.draft.value = 'Synthetic skincare question'
    await chat.sendMessage()
    const updatedCatalog = {
      models: catalog.models.filter((model) => model.id === 'opaque-gemini'),
      defaultModelId: 'opaque-gemini',
    }
    const response = deferred<ModelCatalog>()
    api.loadModels.mockReturnValueOnce(response.promise)
    const pending = chat.loadModels()
    const signal = api.loadModels.mock.calls[1]?.[0]
    chat.draft.value = 'Unsent draft'
    chat.clearChat()
    expect(chat.messages.value).toEqual([])
    expect(chat.draft.value).toBe('')
    expect(signal?.aborted).toBe(false)
    expect(chat.isLoadingModels.value).toBe(true)
    expect(chat.canUseModel.value).toBe(false)

    response.resolve(updatedCatalog)
    await pending
    expect(chat.models.value).toEqual(updatedCatalog.models)
    expect(chat.selectedModelId.value).toBe('opaque-gemini')
    expect(chat.isLoadingModels.value).toBe(false)
    expect(chat.catalogError.value).toBeNull()
    expect(chat.canUseModel.value).toBe(true)
    expect(api.loadModels).toHaveBeenCalledTimes(2)
  })

  it.each(['unmount', 'supersede'] as const)('ignores a late catalog after %s', async (action) => {
    const { api, chat, wrapper } = setup()
    await flushPromises()
    const old = deferred<ModelCatalog>()
    api.loadModels.mockReturnValueOnce(old.promise)
    const pending = chat.loadModels()
    const signal = api.loadModels.mock.calls[1]?.[0]
    if (action === 'unmount') wrapper.unmount()
    else await chat.loadModels()
    expect(signal?.aborted).toBe(true)
    old.resolve({ models: [], defaultModelId: null })
    await pending
    expect(chat.models.value).toEqual(catalog.models)
    expect(chat.selectedModelId.value).toBe('opaque-groq')
  })

  it.each(['resolve', 'reject'] as const)(
    'never mutates state after unmount and a late generation %s',
    async (outcome) => {
      const { api, chat, wrapper } = setup()
      await flushPromises()
      const answer = deferred<MessageResponse>()
      api.streamMessage.mockReturnValue(answer.promise)
      chat.draft.value = 'example'
      const pending = chat.sendMessage()
      wrapper.unmount()
      expect(api.streamMessage.mock.calls[0]?.[1].aborted).toBe(true)
      const before = JSON.stringify({
        messages: chat.messages.value,
        pending: chat.isPending.value,
        error: chat.error.value,
      })
      if (outcome === 'resolve') answer.resolve({ answer: 'late', outcome: 'answer' })
      else answer.reject(new Error('late'))
      await pending
      expect(
        JSON.stringify({
          messages: chat.messages.value,
          pending: chat.isPending.value,
          error: chat.error.value,
        }),
      ).toBe(before)
      await chat.sendMessage()
      await chat.loadModels()
      expect(api.streamMessage).toHaveBeenCalledTimes(1)
      expect(api.loadModels).toHaveBeenCalledTimes(1)
    },
  )

  it('owns independent state per invocation', async () => {
    const first = setup()
    const second = setup()
    await flushPromises()
    first.chat.draft.value = 'only in the first chat'
    first.chat.selectedModelId.value = 'opaque-gemini'
    expect(second.chat.draft.value).toBe('')
    expect(second.chat.selectedModelId.value).toBe('opaque-groq')
  })
})

describe('Streaming state and frame batching', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })
  it('batches 100 deltas into one display write, then flushes the last frame on complete', async () => {
    const frames = new Map<number, FrameRequestCallback>()
    let id = 0
    const raf = vi.fn((callback: FrameRequestCallback) => {
      frames.set(++id, callback)
      return id
    })
    const cancel = vi.fn((key: number) => frames.delete(key))
    vi.stubGlobal('requestAnimationFrame', raf)
    vi.stubGlobal('cancelAnimationFrame', cancel)
    const { api, chat } = setup()
    await flushPromises()
    const pending = deferred<MessageResponse>()
    api.streamMessage.mockReturnValue(pending.promise)
    chat.draft.value = 'Batch question'
    const result = chat.sendMessage()
    const event = api.streamMessage.mock.calls[0]?.[2]
    event?.({ type: 'start', requestId: 'id', modelId: 'opaque-groq' })
    expect(chat.isDelivering.value).toBe(true)
    for (let index = 0; index < 100; index++) event?.({ type: 'delta', text: 'x' })
    expect(raf).toHaveBeenCalledOnce()
    expect(chat.messages.value[1]?.content).toBe('')
    frames.get(1)?.(16)
    expect(chat.messages.value[1]?.content).toBe('x'.repeat(100))
    event?.({ type: 'delta', text: '🧴 final' })
    expect(chat.isPending.value).toBe(true)
    expect(chat.contextPairCount.value).toBe(0)
    pending.resolve({ answer: 'x'.repeat(100) + '🧴 final', outcome: 'answer' })
    await result
    expect(chat.messages.value[1]).toMatchObject({
      status: 'completed',
      content: 'x'.repeat(100) + '🧴 final',
    })
    expect(frames.size).toBe(0)
    expect(chat.contextPairCount.value).toBe(1)
  })
  it.each(['before-start', 'partial'] as const)(
    'stops %s immediately, excludes partials, ignores stale callbacks/finally',
    async (mode) => {
      vi.useFakeTimers()
      const { api, chat } = setup()
      await flushPromises()
      const old = deferred<MessageResponse>()
      const current = deferred<MessageResponse>()
      api.streamMessage.mockReturnValueOnce(old.promise).mockReturnValueOnce(current.promise)
      chat.draft.value = 'Old question'
      const first = chat.sendMessage()
      const event = api.streamMessage.mock.calls[0]?.[2]
      if (mode === 'partial') {
        event?.({ type: 'start', requestId: 'id', modelId: 'opaque-groq' })
        event?.({ type: 'delta', text: 'Reviewed partial' })
      }
      chat.stopGeneration()
      expect(api.streamMessage.mock.calls[0]?.[1].aborted).toBe(true)
      expect(chat.messages.value[1]).toMatchObject({
        status: 'cancelled',
        content: mode === 'partial' ? 'Reviewed partial' : '',
      })
      expect(chat.isPending.value).toBe(false)
      expect(chat.isCancelled.value).toBe(true)
      expect(chat.error.value).toBeNull()
      expect(vi.getTimerCount()).toBe(0)
      chat.draft.value = 'Fresh question'
      const second = chat.sendMessage()
      expect(api.streamMessage.mock.calls[1]?.[0].history).toEqual([])
      event?.({ type: 'delta', text: 'STALE' })
      old.resolve({ answer: 'STALE', outcome: 'answer' })
      await first
      expect(chat.isPending.value).toBe(true)
      expect(chat.messages.value.some((item) => item.content.includes('STALE'))).toBe(false)
      current.resolve({ answer: 'Current', outcome: 'answer' })
      await second
      expect(chat.contextPairCount.value).toBe(1)
    },
  )
  it.each(['timeout', 'network', 'provider_failure', 'invalid_response'] as const)(
    'keeps partial text incomplete after %s',
    async (kind) => {
      const { api, chat } = setup()
      await flushPromises()
      api.streamMessage.mockImplementation(async (_request, _signal, emit) => {
        emit({ type: 'start', requestId: 'id', modelId: 'opaque-groq' })
        emit({ type: 'delta', text: 'Reviewed partial' })
        throw new ChatApiError(kind)
      })
      chat.draft.value = 'Question'
      await chat.sendMessage()
      expect(chat.messages.value[1]).toMatchObject({
        status: 'failed',
        content: 'Reviewed partial',
      })
      expect(chat.error.value?.kind).toBe(kind)
      expect(chat.isCancelled.value).toBe(false)
      expect(chat.contextPairCount.value).toBe(0)
    },
  )
})

describe('Streaming scope disposal', () => {
  it('flushes partial text and cancels RAF before ignoring callbacks after unmount', async () => {
    const raf = vi.fn(() => 7)
    const cancel = vi.fn()
    vi.stubGlobal('requestAnimationFrame', raf)
    vi.stubGlobal('cancelAnimationFrame', cancel)
    try {
      const { api, chat, wrapper } = setup()
      await flushPromises()
      const response = deferred<MessageResponse>()
      api.streamMessage.mockReturnValue(response.promise)
      chat.draft.value = 'Question'
      const pending = chat.sendMessage()
      const emit = api.streamMessage.mock.calls[0]?.[2]
      emit?.({ type: 'start', requestId: 'id', modelId: 'opaque-groq' })
      emit?.({ type: 'delta', text: 'Partial' })
      wrapper.unmount()
      expect(cancel).toHaveBeenCalledWith(7)
      expect(chat.messages.value[1]).toMatchObject({ status: 'cancelled', content: 'Partial' })
      emit?.({ type: 'delta', text: 'late' })
      response.resolve({ answer: 'late', outcome: 'answer' })
      await pending
      expect(chat.messages.value[1]).toMatchObject({ status: 'cancelled', content: 'Partial' })
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
