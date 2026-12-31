import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { streamMessage, GENERATION_TIMEOUT_MS } from '../chat.api'
import { deferred, frame, streamResponse } from '../../__tests__/fixtures'

const request = { message: 'Synthetic question', modelId: 'opaque-groq', history: [] }
const start = frame('start', { requestId: 'id', modelId: request.modelId })
const finish = frame('complete', { outcome: 'answer' })
const encode = (text: string) => new TextEncoder().encode(text)
const headers = { 'Content-Type': 'text/event-stream; charset=utf-8' }
const fetchMock = vi.fn<typeof fetch>()
const run = (signal = new AbortController().signal, callback = vi.fn()) =>
  streamMessage(request, signal, callback)

beforeEach(() => {
  vi.useFakeTimers()
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('POST SSE boundary', () => {
  it('whitelists the DTO, sets exact headers, emits validated delivery and returns success at EOF', async () => {
    fetchMock.mockResolvedValue(streamResponse('Exact 🧴 text'))
    const onEvent = vi.fn()
    const history = [{ role: 'user' as const, content: 'Prior', id: 'private' }]
    expect(
      await streamMessage({ ...request, history }, new AbortController().signal, onEvent),
    ).toEqual({ answer: 'Exact 🧴 text', outcome: 'answer' })
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith('/api/chat/message', {
      method: 'POST',
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'error',
      signal: expect.any(AbortSignal),
      headers: { Accept: 'text/event-stream', 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...request, history: [{ role: 'user', content: 'Prior' }] }),
    })
    expect(onEvent.mock.calls.map((call) => call[0].type)).toEqual(['start', 'delta'])
    expect(vi.getTimerCount()).toBe(0)
  })
  it.each([
    [400, 'invalid_request'],
    [413, 'invalid_request'],
    [406, 'invalid_request'],
    [429, 'rate_limit'],
    [502, 'provider_failure'],
    [503, 'unavailable'],
    [504, 'provider_timeout'],
    [500, 'http'],
  ])('maps safe HTTP %s errors before parsing SSE', async (status, kind) => {
    fetchMock.mockResolvedValue(
      Response.json(
        { statusCode: status, code: 'CODE', message: 'Do not echo server text' },
        { status: Number(status) },
      ),
    )
    await expect(run()).rejects.toMatchObject({ kind, status })
  })
  it.each([
    Response.json({ answer: 'JSON is not streaming', outcome: 'answer' }),
    new Response('private', { headers: { 'Content-Type': 'text/plain' } }),
    new Response('', { headers: { 'Content-Type': 'text/event-stream; charset=latin1' } }),
    new Response(null, { headers }),
    new Response('private {', { status: 429, headers: { 'Content-Type': 'application/json' } }),
    Response.json({ message: 'private' }, { status: 502 }),
    Response.json({ statusCode: 400, code: 'X', message: 'private' }, { status: 502 }),
  ])('rejects malformed success/error envelopes %#', async (response) => {
    fetchMock.mockResolvedValue(response)
    await expect(run()).rejects.toMatchObject({ kind: 'invalid_response' })
  })
  it('keeps HTML HTTP failures safe without reading raw bodies', async () => {
    fetchMock.mockResolvedValue(new Response('<html>private stack trace</html>', { status: 503 }))
    await expect(run()).rejects.toMatchObject({
      kind: 'unavailable',
      message: 'The service or selected provider is temporarily unavailable.',
    })
  })
  it.each([
    ['PROVIDER_RATE_LIMITED', 'rate_limit'],
    ['PROVIDER_TIMEOUT', 'provider_timeout'],
    ['PROVIDER_FAILURE', 'provider_failure'],
    ['NEW_CODE', 'http'],
  ])('classifies in-stream %s as failure even with HTTP 200', async (code, kind) => {
    fetchMock.mockResolvedValue(
      new Response(start + frame('error', { code, message: 'Safe but not trusted for display' }), {
        headers,
      }),
    )
    await expect(run()).rejects.toMatchObject({ kind })
  })
  it.each([
    start,
    start + frame('delta', { text: 'partial' }),
    start + frame('delta', { text: 'x' }) + finish + finish,
    frame('start', { requestId: 'id', modelId: 'wrong-model' }) +
      frame('delta', { text: 'x' }) +
      finish,
  ])('rejects incomplete/invalid terminal or wrong-model data %#', async (text) => {
    fetchMock.mockResolvedValue(new Response(text, { headers }))
    await expect(run()).rejects.toMatchObject({ kind: 'invalid_response' })
  })
  it('does not settle success before EOF, and releases the lock on success', async () => {
    let source: ReadableStreamDefaultController<Uint8Array> | undefined
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        source = controller
      },
    })
    fetchMock.mockResolvedValue(new Response(body, { headers }))
    const settled = vi.fn()
    const result = run().then(settled)
    source?.enqueue(encode(start + frame('delta', { text: 'x' }) + finish))
    await vi.advanceTimersByTimeAsync(1)
    expect(settled).not.toHaveBeenCalled()
    source?.close()
    await result
    expect(body.locked).toBe(false)
    expect(settled).toHaveBeenCalledWith({ answer: 'x', outcome: 'answer' })
  })
  it.each(['abort', 'timeout', 'invalid'] as const)(
    'cancels/releases a reader on %s without masking primary error',
    async (reason) => {
      const cancel = vi.fn().mockRejectedValue(new Error('private cleanup failure'))
      const body = new ReadableStream<Uint8Array>({
        start(source) {
          if (reason === 'invalid') source.enqueue(encode('event: unknown\ndata: {}\n\n'))
        },
        cancel,
      })
      fetchMock.mockResolvedValue(new Response(body, { headers }))
      const controller = new AbortController()
      const result = run(controller.signal).catch((error: unknown) => error)
      await vi.advanceTimersByTimeAsync(1)
      if (reason === 'abort') controller.abort()
      if (reason === 'timeout') await vi.advanceTimersByTimeAsync(GENERATION_TIMEOUT_MS)
      expect(await result).toMatchObject({
        kind:
          reason === 'invalid' ? 'invalid_response' : reason === 'abort' ? 'aborted' : 'timeout',
      })
      expect(cancel).toHaveBeenCalledOnce()
      expect(body.locked).toBe(false)
      expect(vi.getTimerCount()).toBe(0)
    },
  )
  it('settles abort before headers even if fetch ignores it, then cancels a late body without callbacks', async () => {
    const response = deferred<Response>()
    fetchMock.mockReturnValue(response.promise)
    const controller = new AbortController()
    const callback = vi.fn()
    const result = run(controller.signal, callback).catch((error: unknown) => error)
    controller.abort()
    expect(await result).toMatchObject({ kind: 'aborted' })
    const cancel = vi.fn()
    response.resolve(new Response(new ReadableStream({ cancel }), { headers }))
    await vi.advanceTimersByTimeAsync(0)
    expect(cancel).toHaveBeenCalledOnce()
    expect(callback).not.toHaveBeenCalled()
    expect(fetchMock).toHaveBeenCalledOnce()
  })
  it('does not fetch when already aborted and distinguishes network failures', async () => {
    const controller = new AbortController()
    controller.abort()
    await expect(run(controller.signal)).rejects.toMatchObject({ kind: 'aborted' })
    expect(fetchMock).not.toHaveBeenCalled()
    fetchMock.mockRejectedValue(new TypeError('private network details'))
    await expect(run()).rejects.toMatchObject({ kind: 'network' })
  })
})

describe('Unusable response readers', () => {
  it('rejects a missing reader and a locked stream as invalid response', async () => {
    const missing = new Response('body', { headers })
    Object.defineProperty(missing, 'body', { value: {} })
    fetchMock.mockResolvedValueOnce(missing)
    await expect(run()).rejects.toMatchObject({ kind: 'invalid_response' })
    const locked = new Response('body', { headers })
    const lock = locked.body?.getReader()
    fetchMock.mockResolvedValueOnce(locked)
    await expect(run()).rejects.toMatchObject({ kind: 'invalid_response' })
    lock?.releaseLock()
  })
  it('bounds pre-stream JSON errors', async () => {
    fetchMock.mockResolvedValue(
      Response.json(
        { statusCode: 500, code: 'INTERNAL_ERROR', message: 'x'.repeat(70_000) },
        { status: 500 },
      ),
    )
    await expect(run()).rejects.toMatchObject({ kind: 'invalid_response' })
    expect(vi.getTimerCount()).toBe(0)
  })
  it('normalizes reader network failure and releases the lock', async () => {
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.error(new TypeError('private'))
      },
    })
    fetchMock.mockResolvedValue(new Response(body, { headers }))
    await expect(run()).rejects.toMatchObject({ kind: 'network' })
    expect(body.locked).toBe(false)
  })
})
