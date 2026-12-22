import { MAX_ANSWER_LENGTH, type ChatOutcome, type ChatStreamEvent } from '../types'

// Includes JSON escaping and framing overhead, independently of the UTF-16 answer limit.
export const MAX_EVENT_BYTES = 64 * 1024
export const MAX_STREAM_BYTES = 512 * 1024

/** Malformed, oversized or incomplete wire data. Contains no untrusted server text. */
export class StreamProtocolError extends Error {
  constructor() {
    super('Invalid or incomplete chat stream.')
    this.name = 'StreamProtocolError'
  }
}

function fail(): never {
  throw new StreamProtocolError()
}

/**
 * Incremental UTF-8/SSE decoder and strict chat event validator, independent of Vue/fetch.
 * push accepts arbitrary byte boundaries. finish flushes the decoder and requires a terminal.
 * Only blank lines dispatch frames; an unterminated final frame is never accepted.
 * Bounds wire bytes, per-frame bytes and accumulated UTF-16 answer length.
 * @see docs/learning/sse-and-fetch-streams.md
 */
export function createChatStreamParser(onEvent: (event: ChatStreamEvent) => void) {
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let line = ''
  let skipLF = false
  let eventName = ''
  let data: string[] = []
  let frameBytes = 0
  let totalBytes = 0
  let started = false
  let terminal: Extract<ChatStreamEvent, { type: 'complete' | 'error' }> | undefined
  let answer = ''
  let finished = false

  function dispatch() {
    if (!eventName && data.length === 0) return
    if (terminal || !eventName || data.length === 0) fail()
    let payload: unknown
    try {
      payload = JSON.parse(data.join('\n'))
    } catch {
      fail()
    }
    if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) fail()
    const body = payload as Record<string, unknown>
    const keys = Object.keys(body)
    const exact = (...expected: string[]) =>
      keys.length === expected.length && expected.every((key) => keys.includes(key))
    const nonblank = (value: unknown): value is string =>
      typeof value === 'string' && value.trim().length > 0
    let event: ChatStreamEvent
    switch (eventName) {
      case 'start':
        if (
          started ||
          !exact('requestId', 'modelId') ||
          !nonblank(body.requestId) ||
          !nonblank(body.modelId)
        )
          fail()
        started = true
        event = { type: 'start', requestId: body.requestId, modelId: body.modelId }
        break
      case 'delta':
        if (!started || !exact('text') || typeof body.text !== 'string' || !body.text.length) fail()
        if (answer.length + body.text.length > MAX_ANSWER_LENGTH) fail()
        answer += body.text
        event = { type: 'delta', text: body.text }
        break
      case 'complete':
        if (
          !started ||
          !exact('outcome') ||
          typeof body.outcome !== 'string' ||
          !['answer', 'refusal', 'clarification', 'safety'].includes(String(body.outcome)) ||
          !answer.trim()
        )
          fail()
        event = { type: 'complete', outcome: body.outcome as ChatOutcome }
        terminal = event
        break
      case 'error':
        if (
          !started ||
          !exact('code', 'message') ||
          !nonblank(body.code) ||
          !nonblank(body.message)
        )
          fail()
        event = { type: 'error', code: body.code, message: body.message }
        terminal = event
        break
      default:
        fail()
    }
    onEvent(event)
  }

  function consumeLine() {
    if (line === '') {
      dispatch()
      eventName = ''
      data = []
      frameBytes = 0
    } else if (!line.startsWith(':')) {
      const colon = line.indexOf(':')
      const field = colon < 0 ? line : line.slice(0, colon)
      let value = colon < 0 ? '' : line.slice(colon + 1)
      if (value.startsWith(' ')) value = value.slice(1)
      if (field === 'event') {
        if (eventName) fail()
        eventName = value
      } else if (field === 'data') data.push(value)
      // SSE id/retry and unknown fields have no meaning for this non-reconnecting client.
    }
    line = ''
  }

  function consume(text: string) {
    for (const char of text) {
      if (skipLF && char === '\n') {
        skipLF = false
        continue
      }
      skipLF = false
      const point = char.codePointAt(0) ?? 0
      frameBytes += point < 0x80 ? 1 : point < 0x800 ? 2 : point < 0x10000 ? 3 : 4
      if (frameBytes > MAX_EVENT_BYTES) fail()
      if (char === '\r' || char === '\n') {
        consumeLine()
        skipLF = char === '\r'
      } else line += char
    }
  }

  function decode(bytes?: Uint8Array): string {
    try {
      return bytes ? decoder.decode(bytes, { stream: true }) : decoder.decode()
    } catch {
      return fail()
    }
  }

  return {
    push(bytes: Uint8Array) {
      if (finished) fail()
      totalBytes += bytes.byteLength
      if (totalBytes > MAX_STREAM_BYTES) fail()
      consume(decode(bytes))
    },
    finish() {
      if (finished) fail()
      finished = true
      consume(decode())
      // An EOF comment/ignored field is harmless; event/data without a blank line is not.
      if (line) consumeLine()
      if (eventName || data.length || !started || !terminal) fail()
      return { answer, terminal }
    },
  }
}
