export const MOCK_REPLY_DELAY_MS = 600
export const MOCK_ERROR_COMMAND = '/error'

/**
 * Test-only Phase 2 fixture; returns fixed text after a cancellable delay.
 * Runtime chat uses the REST API and never falls back to this function.
 *
 * @param content - Accepted message text; `/error` rejects to demonstrate recovery.
 * @param signal - Owned by the caller; abort clears the timer and rejects with AbortError.
 * @returns Simulated plain text. The same normalized input selects the same fixture.
 * @see docs/features/chat.md
 */
export function requestMockReply(content: string, signal: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException('Mock reply cancelled.', 'AbortError'))
      return
    }

    const timer = setTimeout(() => {
      signal.removeEventListener('abort', cancel)

      const topic = content.trim().toLowerCase()
      if (topic === MOCK_ERROR_COMMAND) {
        reject(new Error('Simulated mock failure.'))
      } else if (topic === 'sleep') {
        resolve('Demo sleep entry: Alex added “read a book” to a fictional evening checklist.')
      } else if (topic === 'skincare') {
        resolve(
          'Demo skincare entry: Sam organized a fictional shelf into “morning” and “evening”.',
        )
      } else {
        resolve(
          'This is a fixed demo reply. Try “sleep” or “skincare” for a fictional sample entry. No health assessment is performed.',
        )
      }
    }, MOCK_REPLY_DELAY_MS)

    function cancel() {
      clearTimeout(timer)
      signal.removeEventListener('abort', cancel)
      reject(new DOMException('Mock reply cancelled.', 'AbortError'))
    }

    signal.addEventListener('abort', cancel, { once: true })
  })
}
