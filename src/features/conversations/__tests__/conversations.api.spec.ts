import { afterEach, describe, expect, it, vi } from 'vitest'
import { createConversationsApi } from '../conversations.api'
import { backendPath, HttpError } from '@/shared/api/http'
const id = '10000000-0000-4000-8000-000000000001'
const summary = {
  id,
  title: 'Synthetic',
  revision: 2,
  createdAt: '2026-12-22T00:00:00Z',
  updatedAt: '2026-12-22T00:00:00Z',
}
const turn = {
  clientTurnId: '20000000-0000-4000-8000-000000000001',
  sequence: 2,
  message: 'Synthetic question',
  answer: 'Synthetic answer',
  outcome: 'answer',
  modelId: 'retired-alias',
  createdAt: '2026-12-22T00:00:00Z',
}
const page = { conversation: summary, turns: [turn], nextBefore: null }
const api = createConversationsApi((_method, signal, operation) => operation('test-token', signal))
const signal = () => new AbortController().signal
afterEach(() => vi.unstubAllGlobals())
describe('saved DTO boundaries', () => {
  it.each([
    null,
    { ...page, conversation: { ...summary, id: 'foreign' } },
    { ...page, conversation: { ...summary, revision: -1 } },
    { ...page, conversation: { ...summary, updatedAt: 'yesterday' } },
    { ...page, turns: [{ ...turn, answer: '' }] },
    { ...page, turns: [{ ...turn, answer: 'a'.repeat(8001) }] },
    { ...page, turns: [{ ...turn, message: 'a'.repeat(2001) }] },
    { ...page, turns: [{ ...turn, outcome: 'unknown' }] },
    { ...page, turns: [{ ...turn, sequence: 3 }] },
    { ...page, turns: [turn, turn] },
    {
      ...page,
      turns: [turn, { ...turn, clientTurnId: '20000000-0000-4000-8000-000000000002', sequence: 1 }],
    },
    { ...page, nextBefore: 1 },
    { ...page, nextBefore: '2' },
    { ...page, turns: [], nextBefore: 2 },
  ])('rejects invalid history %# before rendering', async (body) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json(body)))
    await expect(api.load(id, signal())).rejects.toBeInstanceOf(HttpError)
  })
  it('enforces exclusive before and bounded, unique list pages', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(Response.json(page))
      .mockResolvedValueOnce(Response.json({ items: [summary, summary], nextCursor: null }))
      .mockResolvedValueOnce(
        Response.json({ items: Array.from({ length: 21 }, () => summary), nextCursor: null }),
      )
    vi.stubGlobal('fetch', fetchMock)
    await expect(api.load(id, signal(), 2)).rejects.toBeInstanceOf(HttpError)
    await expect(api.list(signal())).rejects.toBeInstanceOf(HttpError)
    await expect(api.list(signal())).rejects.toBeInstanceOf(HttpError)
  })
  it('encodes an opaque marker, whitelists rename fields and accepts bodyless 204', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ items: [], nextCursor: null }))
      .mockResolvedValueOnce(Response.json(summary))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', fetchMock)
    await api.list(signal(), 'opaque/+=')
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/conversations?cursor=opaque%2F%2B%3D')
    await api.rename(id, ' Synthetic ', 1, signal())
    expect(fetchMock.mock.calls[1]?.[1]?.body).toBe(
      JSON.stringify({ title: 'Synthetic', expectedRevision: 1 }),
    )
    await api.remove(id, signal())
    expect(fetchMock.mock.calls[2]?.[1]?.body).toBeUndefined()
  })
  it.each([
    'https://example.test/api/conversations',
    '//example.test/api/auth/me',
    '/api/auth/../chat',
    '/api/conversations/../../private',
    '/api/chat/models',
  ])('rejects credential destinations %s', (path) => {
    expect(() => backendPath(path)).toThrow(HttpError)
  })
})
