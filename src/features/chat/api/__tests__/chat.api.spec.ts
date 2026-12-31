import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CATALOG_TIMEOUT_MS, GENERATION_TIMEOUT_MS, loadModels, sendMessage } from '../chat.api'
import { catalog, deferred } from '../../__tests__/fixtures'

const fetchMock = vi.fn<typeof fetch>()
const message = { message: 'What is a moisturizer?', modelId: 'opaque-gemini' }

beforeEach(() => {
  vi.useFakeTimers()
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('Chat REST boundary', () => {
  it('uses the catalog route and GET with a linked signal and no cache', async () => {
    fetchMock.mockResolvedValue(Response.json(catalog))
    expect(await loadModels(new AbortController().signal)).toEqual(catalog)
    expect(fetchMock).toHaveBeenCalledWith('/api/chat/models', {
      method: 'GET',
      signal: expect.any(AbortSignal),
      cache: 'no-store',
    })
    expect(vi.getTimerCount()).toBe(0)
  })

  it('whitelists message/modelId/history and nested fields, preserving validated server text', async () => {
    const response = { answer: '  Synthetic answer.\n', outcome: 'answer' }
    fetchMock.mockResolvedValue(Response.json({ ...response, internal: 'not exposed' }))
    const history = [
      { role: 'user', content: 'Earlier question', id: 'local', modelLabel: 'Private label' },
      { role: 'assistant', content: 'Earlier answer', outcome: 'answer', createdAt: 'local' },
    ] as const
    const requestWithExtraDisplayData = { ...message, history, id: 'local', settings: {} }
    expect(await sendMessage(requestWithExtraDisplayData, new AbortController().signal)).toEqual(
      response,
    )
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith('/api/chat/message', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...message,
        history: history.map(({ role, content }) => ({ role, content })),
      }),
      signal: expect.any(AbortSignal),
      cache: 'no-store',
    })
    expect(vi.getTimerCount()).toBe(0)
  })

  it.each([undefined, []])('supports omitted/empty context %#', async (history) => {
    fetchMock.mockResolvedValue(Response.json({ answer: 'answer', outcome: 'answer' }))
    await sendMessage({ ...message, history }, new AbortController().signal)
    expect(fetchMock.mock.calls[0]?.[1]?.body).toBe(JSON.stringify({ ...message, history }))
  })

  it.each(['answer', 'refusal', 'clarification', 'safety'])(
    'accepts outcome %s without inferring it from text',
    async (outcome) => {
      const response = { answer: 'Identical synthetic server text.', outcome }
      fetchMock.mockResolvedValue(Response.json(response))
      expect(await sendMessage(message, new AbortController().signal)).toEqual(response)
      expect(fetchMock).toHaveBeenCalledTimes(1)
    },
  )

  it('accepts exactly 8,000 UTF-16 units, including surrogate pairs', async () => {
    const response = { answer: '🧴'.repeat(4_000), outcome: 'answer' }
    fetchMock.mockResolvedValue(Response.json(response))
    expect(await sendMessage(message, new AbortController().signal)).toEqual(response)
  })

  it.each([
    { models: [], defaultModelId: null },
    { models: [catalog.models[1]], defaultModelId: 'opaque-gemini' },
  ])('accepts an empty or single-entry catalog %#', async (body) => {
    fetchMock.mockResolvedValue(Response.json(body))
    expect(await loadModels(new AbortController().signal)).toEqual(body)
  })

  it.each([
    null,
    [],
    {},
    { models: [], defaultModelId: 'missing' },
    { ...catalog, defaultModelId: null },
    { ...catalog, defaultModelId: 'missing' },
    { models: [catalog.models[0], catalog.models[0]], defaultModelId: 'opaque-groq' },
    { models: [{ id: '', provider: 'groq', label: 'Label' }], defaultModelId: '' },
    { models: [{ id: 'x', provider: 'unknown', label: 'Label' }], defaultModelId: 'x' },
    { models: [{ id: 'x', provider: 'groq', label: '  ' }], defaultModelId: 'x' },
    { models: [null], defaultModelId: null },
  ])('rejects malformed catalog %# without inventing a default', async (body) => {
    fetchMock.mockResolvedValue(Response.json(body))
    await expect(loadModels(new AbortController().signal)).rejects.toMatchObject({
      kind: 'invalid_response',
    })
  })

  it.each([
    null,
    [],
    {},
    { answer: '', outcome: 'answer' },
    { answer: ' \n', outcome: 'answer' },
    { answer: 5, outcome: 'answer' },
    { answer: null, outcome: 'answer' },
    { answer: 'x'.repeat(8_001), outcome: 'answer' },
    { answer: '🧴'.repeat(4_001), outcome: 'safety' },
    { answer: 'Phase 3 response' },
    ...[null, false, 1, {}, [], 'unknown', 'ANSWER'].map((outcome) => ({
      answer: 'text',
      outcome,
    })),
  ])('rejects invalid answer %#', async (body) => {
    fetchMock.mockResolvedValue(Response.json(body))
    await expect(sendMessage(message, new AbortController().signal)).rejects.toMatchObject({
      kind: 'invalid_response',
    })
  })

  it.each([
    [400, 'invalid_request'],
    [413, 'invalid_request'],
    [429, 'rate_limit'],
    [502, 'provider_failure'],
    [503, 'unavailable'],
    [504, 'provider_timeout'],
    [500, 'http'],
    [404, 'not_found'],
  ])('maps HTTP %i before parsing a success body', async (status, kind) => {
    const response = new Response('secret upstream error: not JSON', { status: Number(status) })
    const parse = vi.spyOn(response, 'json')
    fetchMock.mockResolvedValue(response)
    const error = await sendMessage(message, new AbortController().signal).catch(
      (failure: unknown) => failure,
    )
    expect(error).toMatchObject({ kind, status })
    expect(String(error)).not.toContain('secret')
    expect(parse).not.toHaveBeenCalled()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('rejects malformed JSON safely', async () => {
    fetchMock.mockResolvedValue(new Response('<html>not JSON</html>'))
    await expect(loadModels(new AbortController().signal)).rejects.toMatchObject({
      kind: 'invalid_response',
    })
  })

  it('distinguishes network failure from invalid JSON and does not expose raw errors', async () => {
    fetchMock.mockRejectedValue(new TypeError('secret transport details'))
    await expect(sendMessage(message, new AbortController().signal)).rejects.toMatchObject({
      kind: 'network',
      message: 'Could not reach the server. Check your connection and try again manually.',
    })
    expect(vi.getTimerCount()).toBe(0)
  })

  it('does not start an already-cancelled request', async () => {
    const controller = new AbortController()
    controller.abort()
    await expect(loadModels(controller.signal)).rejects.toMatchObject({ kind: 'aborted' })
    expect(fetchMock).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('forwards caller cancellation and clears its deadline even if fetch ignores abort', async () => {
    fetchMock.mockReturnValue(deferred<Response>().promise)
    const controller = new AbortController()
    const result = sendMessage(message, controller.signal).catch((error: unknown) => error)
    const signal = fetchMock.mock.calls[0]?.[1]?.signal
    controller.abort()
    expect(await result).toMatchObject({ kind: 'aborted' })
    expect(signal?.aborted).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
  })

  it.each(['catalog', 'generation'] as const)(
    'enforces the %s deadline without retry',
    async (operation) => {
      fetchMock.mockReturnValue(deferred<Response>().promise)
      const signal = new AbortController().signal
      const promise = operation === 'catalog' ? loadModels(signal) : sendMessage(message, signal)
      const result = promise.catch((error: unknown) => error)
      await vi.advanceTimersByTimeAsync(
        operation === 'catalog' ? CATALOG_TIMEOUT_MS : GENERATION_TIMEOUT_MS,
      )
      expect(await result).toMatchObject({ kind: 'timeout' })
      expect(fetchMock.mock.calls[0]?.[1]?.signal?.aborted).toBe(true)
      expect(fetchMock).toHaveBeenCalledTimes(1)
      expect(vi.getTimerCount()).toBe(0)
    },
  )

  it('keeps the deadline active until the response body has been read', async () => {
    const response = Response.json(catalog)
    vi.spyOn(response, 'json').mockReturnValue(deferred<unknown>().promise)
    fetchMock.mockResolvedValue(response)
    const result = loadModels(new AbortController().signal).catch((error: unknown) => error)
    await vi.advanceTimersByTimeAsync(CATALOG_TIMEOUT_MS)
    expect(await result).toMatchObject({ kind: 'timeout' })
    expect(vi.getTimerCount()).toBe(0)
  })
})
