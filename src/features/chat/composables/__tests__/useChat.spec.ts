import { defineComponent } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { useChat } from '../useChat'
import { catalog, deferred } from '../../__tests__/fixtures'
import type { ChatApi, ModelCatalog } from '../../types'

enableAutoUnmount(afterEach)

function setup() {
  const api = {
    loadModels: vi.fn<ChatApi['loadModels']>().mockResolvedValue(catalog),
    sendMessage: vi.fn<ChatApi['sendMessage']>(),
  }
  let chat: ReturnType<typeof useChat> | undefined
  const wrapper = mount(
    defineComponent({
      setup() {
        chat = useChat(api)
        return () => null
      },
    }),
  )
  if (!chat) throw new Error('Composable was not initialized')
  return { api, chat, wrapper }
}

describe('useChat lifecycle', () => {
  it('captures selection and text once, blocks duplicates, and preserves the next draft', async () => {
    const { api, chat } = setup()
    await flushPromises()
    const answer = deferred<string>()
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
      },
      expect.any(AbortSignal),
    )
    expect(api.loadModels).toHaveBeenCalledTimes(1)
    answer.resolve('answer')
    await pending
    expect(chat.messages.value[1]?.modelLabel).toBe('Gemini test label')
    expect(chat.draft.value).toBe('next draft')
  })

  it.each(['resolve', 'reject'] as const)(
    'ignores a generation %s after clear even when the API ignores abort',
    async (outcome) => {
      const { api, chat } = setup()
      await flushPromises()
      const old = deferred<string>()
      const current = deferred<string>()
      api.sendMessage.mockReturnValueOnce(old.promise).mockReturnValueOnce(current.promise)
      chat.draft.value = 'old'
      const first = chat.sendMessage()
      const oldSignal = api.sendMessage.mock.calls[0]?.[1]
      chat.clearChat()
      expect(oldSignal?.aborted).toBe(true)
      chat.draft.value = 'new'
      const second = chat.sendMessage()
      if (outcome === 'resolve') old.resolve('stale')
      else old.reject(new Error('stale'))
      await first
      expect(chat.messages.value.map((item) => item.content)).toEqual(['new'])
      expect(chat.isPending.value).toBe(true)
      expect(chat.error.value).toBeNull()
      current.resolve('current answer')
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
      const answer = deferred<string>()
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
      if (outcome === 'resolve') answer.resolve('late')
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
