import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MOCK_REPLY_DELAY_MS, requestMockReply } from '../mock-reply'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('Mock reply boundary', () => {
  it('selects the same fixture for the same normalized input', async () => {
    const first = requestMockReply('sleep', new AbortController().signal)
    const second = requestMockReply(' SLEEP ', new AbortController().signal)
    await vi.advanceTimersByTimeAsync(MOCK_REPLY_DELAY_MS)
    expect(await first).toBe(await second)
  })

  it('returns a fixed fallback for unknown text', async () => {
    const reply = requestMockReply('arbitrary text', new AbortController().signal)
    await vi.advanceTimersByTimeAsync(MOCK_REPLY_DELAY_MS)
    expect(await reply).toContain('This is a fixed demo reply.')
  })

  it('rejects an already-aborted request without scheduling work', async () => {
    const controller = new AbortController()
    controller.abort()
    await expect(requestMockReply('sleep', controller.signal)).rejects.toMatchObject({
      name: 'AbortError',
    })
    expect(vi.getTimerCount()).toBe(0)
  })

  it('settles a cancelled promise and clears its timer', async () => {
    const controller = new AbortController()
    const reply = requestMockReply('sleep', controller.signal)
    controller.abort()
    await expect(reply).rejects.toMatchObject({ name: 'AbortError' })
    expect(vi.getTimerCount()).toBe(0)
  })
})
