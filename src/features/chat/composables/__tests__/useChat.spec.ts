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
    api.sendMessage.mockResolvedValue({ answer: 'Synthetic first answer', outcome: 'answer' })
    chat.draft.value = 'First question'
    await chat.sendMessage()
    expect(chat.contextPairCount.value).toBe(1)
    chat.selectedModelId.value = 'opaque-gemini'
    expect(api.sendMessage).toHaveBeenCalledTimes(1)
    expect(chat.messages.value).toHaveLength(2)
    const response = deferred<MessageResponse>()
    api.sendMessage.mockReturnValueOnce(response.promise)
    chat.draft.value = 'Second question'
    const pending = chat.sendMessage()
    chat.draft.value = 'Edited next draft'
    chat.selectedModelId.value = 'opaque-groq'
    const snapshot = api.sendMessage.mock.calls[1]?.[0]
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
      api.sendMessage.mockResolvedValue({ answer: 'Unmodified server text', outcome })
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
      expect(api.sendMessage.mock.calls[1]?.[0].history).toHaveLength(outcome === 'answer' ? 2 : 0)
      expect(api.sendMessage).toHaveBeenCalledTimes(2)
    },
  )

  it('keeps a failed user turn with a safe error, excluding it on a fresh submission', async () => {
    const { api, chat } = setup()
    await flushPromises()
    api.sendMessage.mockRejectedValueOnce(new ChatApiError('rate_limit', 429))
    chat.draft.value = 'Failed question'
    await chat.sendMessage()
    expect(chat.messages.value).toHaveLength(1)
    expect(chat.messages.value[0]).toMatchObject({
      role: 'user',
      result: { status: 'failed', error: { kind: 'rate_limit' } },
    })
    expect(chat.isPending.value).toBe(false)
    expect(chat.context.value).toEqual([])
    expect(api.sendMessage).toHaveBeenCalledTimes(1)
    api.sendMessage.mockResolvedValue({ answer: 'New answer', outcome: 'answer' })
    chat.draft.value = 'New explicit question'
    await chat.sendMessage()
    expect(api.sendMessage.mock.calls[1]?.[0].history).toEqual([])
    expect(chat.messages.value).toHaveLength(3)
    expect(chat.messages.value[0]).toMatchObject({ result: { status: 'failed' } })
  })

  it('bounds six successful exchanges and clears all conversation state while retaining selection', async () => {
    const { api, chat } = setup()
    await flushPromises()
    api.sendMessage.mockResolvedValue({ answer: 'Answer', outcome: 'answer' })
    for (let index = 0; index < 6; index += 1) {
      chat.draft.value = `Question ${index}`
      await chat.sendMessage()
    }
    expect(chat.messages.value).toHaveLength(12)
    expect(chat.contextPairCount.value).toBe(4)
    expect(api.sendMessage.mock.calls[5]?.[0].history?.[0]?.content).toBe('Question 1')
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
    expect(api.sendMessage.mock.calls[6]?.[0].history).toEqual([])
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
      expect(chat.messages.value).toHaveLength(1)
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
    api.sendMessage.mockReturnValue(answer.promise)
    chat.selectedModelId.value = 'opaque-gemini'
    chat.draft.value = '  synthetic example  '
    const pending = chat.sendMessage()
    expect(chat.messages.value.map((item) => item.content)).toEqual(['synthetic example'])
    expect(chat.draft.value).toBe('')
    expect(chat.isPending.value).toBe(true)
    chat.selectedModelId.value = 'opaque-groq'
    chat.draft.value = 'next draft'
    await chat.sendMessage()
    await chat.loadModels()
    expect(api.sendMessage).toHaveBeenCalledExactlyOnceWith(
      {
        message: 'synthetic example',
        modelId: 'opaque-gemini',
        history: [],
      },
      expect.any(AbortSignal),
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
      api.sendMessage.mockReturnValueOnce(old.promise).mockReturnValueOnce(current.promise)
      chat.draft.value = 'old'
      const first = chat.sendMessage()
      const oldSignal = api.sendMessage.mock.calls[0]?.[1]
      chat.clearChat()
      expect(oldSignal?.aborted).toBe(true)
      chat.draft.value = 'new'
      const second = chat.sendMessage()
      if (outcome === 'resolve') old.resolve({ answer: 'stale', outcome: 'answer' })
      else old.reject(new Error('stale'))
      await first
      expect(chat.messages.value.map((item) => item.content)).toEqual(['new'])
      expect(chat.isPending.value).toBe(true)
      expect(chat.error.value).toBeNull()
      current.resolve({ answer: 'current answer', outcome: 'answer' })
      await second
      expect(chat.messages.value.map((item) => item.content)).toEqual(['new', 'current answer'])
    },
  )

  it.each(['clear', 'unmount', 'supersede'] as const)(
    'ignores a late catalog after %s',
    async (action) => {
      const { api, chat, wrapper } = setup()
      await flushPromises()
      const old = deferred<ModelCatalog>()
      api.loadModels.mockReturnValueOnce(old.promise)
      const pending = chat.loadModels()
      const signal = api.loadModels.mock.calls[1]?.[0]
      if (action === 'clear') chat.clearChat()
      else if (action === 'unmount') wrapper.unmount()
      else await chat.loadModels()
      expect(signal?.aborted).toBe(true)
      old.resolve({ models: [], defaultModelId: null })
      await pending
      expect(chat.models.value).toEqual(catalog.models)
      expect(chat.selectedModelId.value).toBe('opaque-groq')
    },
  )

  it.each(['resolve', 'reject'] as const)(
    'never mutates state after unmount and a late generation %s',
    async (outcome) => {
      const { api, chat, wrapper } = setup()
      await flushPromises()
      const answer = deferred<MessageResponse>()
      api.sendMessage.mockReturnValue(answer.promise)
      chat.draft.value = 'example'
      const pending = chat.sendMessage()
      wrapper.unmount()
      expect(api.sendMessage.mock.calls[0]?.[1].aborted).toBe(true)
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
      expect(api.sendMessage).toHaveBeenCalledTimes(1)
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
