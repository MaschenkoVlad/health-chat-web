import { vi } from 'vitest'
import { requestMockReply } from '../mocks/mock-reply'
import type { ChatMessage, ChatOutcome, ModelCatalog } from '../types'

/** Complete display pair with stable association; optional content exercises wire limits. */
export function completedPair(
  id: string,
  outcome: ChatOutcome = 'answer',
  userText = `Question ${id}`,
  answer = `Answer ${id}`,
): [ChatMessage, ChatMessage] {
  const metadata = { turnId: id, createdAt: '2026-01-01T12:00:00Z', modelLabel: 'Test model' }
  return [
    {
      ...metadata,
      id,
      role: 'user',
      modelId: 'opaque-groq',
      content: userText,
      result: { status: 'completed' },
    },
    { ...metadata, id: `${id}-answer`, role: 'assistant', content: answer, outcome },
  ]
}

/** Synthetic catalog aliases/labels deliberately differ from runtime assumptions. */
export const catalog: ModelCatalog = {
  models: [
    { id: 'opaque-groq', provider: 'groq', label: 'Groq test label' },
    { id: 'opaque-gemini', provider: 'gemini', label: 'Gemini test label' },
  ],
  defaultModelId: 'opaque-groq',
}

/** Tests alone adapt the retained Phase 2 deterministic fixture to the real HTTP boundary. */
export function createMockFetch() {
  return vi.fn<typeof fetch>().mockImplementation(async (path, init) => {
    if (path === '/api/chat/models') return Response.json(catalog)
    if (path !== '/api/chat/message' || typeof init?.body !== 'string' || !init.signal) {
      throw new Error('Unexpected test request')
    }
    const body: unknown = JSON.parse(init.body)
    if (
      typeof body !== 'object' ||
      body === null ||
      !('message' in body) ||
      typeof body.message !== 'string'
    ) {
      throw new Error('Invalid test request')
    }
    const answer = await requestMockReply(body.message, init.signal)
    return Response.json({ answer, outcome: 'answer' })
  })
}

/** A deliberately non-cooperative boundary for stale-result tests. */
export function deferred<T>() {
  let resolve: (value: T) => void = () => {
    throw new Error('Promise not initialized')
  }
  let reject: (reason: unknown) => void = () => {
    throw new Error('Promise not initialized')
  }
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise
    reject = rejectPromise
  })
  return { promise, resolve, reject }
}
