import { backendPath, HttpError } from '@/shared/api/http'
import { createChatStreamParser, MAX_EVENT_BYTES, StreamProtocolError } from './sse-parser'
import {
  MAX_ANSWER_LENGTH,
  type ChatApi,
  type ChatDeliveryEvent,
  type ChatErrorKind,
  type ChatModel,
  type ChatOutcome,
  type MessageRequest,
  type MessageResponse,
  type ModelCatalog,
} from '../types'

export const CATALOG_TIMEOUT_MS = 10_000
// Backend Phase 5/6 handoff specifies a 60s AI deadline plus reviewed delivery.
export const GENERATION_TIMEOUT_MS = 70_000

const errorMessages: Record<ChatErrorKind, string> = {
  unauthenticated:
    'Your session expired. Recover the session, reload the chat, then send explicitly.',
  forbidden: 'The browser request was rejected.',
  not_found: 'This conversation is no longer available.',
  conflict: 'The conversation changed. Reload and review before sending again.',
  invalid_request: 'The request was rejected. Check your message and refresh the model list.',
  rate_limit: 'The service rate or quota limit was reached. Wait before sending a new message.',
  provider_failure: 'The selected provider could not return a complete answer.',
  unavailable: 'The service or selected provider is temporarily unavailable.',
  provider_timeout: 'The provider took too long to answer.',
  http: 'The server could not complete the request.',
  invalid_response: 'The server returned an invalid response.',
  network: 'Could not reach the server. Check your connection and try again manually.',
  timeout: 'The client request deadline was reached.',
  aborted: 'The request was cancelled.',
  unexpected: 'An unexpected error prevented the request from completing.',
}

/** Safe local messages only: never expose server bodies, upstream errors or their causes. */
export class ChatApiError extends Error {
  constructor(
    readonly kind: ChatErrorKind,
    readonly status?: number,
  ) {
    super(errorMessages[kind])
    this.name = 'ChatApiError'
  }
}

/** Normalize unexpected boundary failures without exposing their original message. */
export function toChatError(error: unknown): ChatApiError {
  if (error instanceof HttpError)
    return error.status ? httpError(error.status) : new ChatApiError('network')
  return error instanceof ChatApiError ? error : new ChatApiError('unexpected')
}

function httpError(status: number): ChatApiError {
  switch (status) {
    case 401:
      return new ChatApiError('unauthenticated', status)
    case 403:
      return new ChatApiError('forbidden', status)
    case 404:
      return new ChatApiError('not_found', status)
    case 409:
      return new ChatApiError('conflict', status)
    case 400:
    case 413:
    case 406:
      return new ChatApiError('invalid_request', status)
    case 429:
      return new ChatApiError('rate_limit', status)
    case 502:
      return new ChatApiError('provider_failure', status)
    case 503:
      return new ChatApiError('unavailable', status)
    case 504:
      return new ChatApiError('provider_timeout', status)
    default:
      return new ChatApiError('http', status)
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isNonemptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function isOutcome(value: unknown): value is ChatOutcome {
  return ['answer', 'refusal', 'clarification', 'safety'].includes(value as string)
}

function isModel(value: unknown): value is ChatModel {
  if (!isRecord(value)) return false
  const { id, label, provider } = value
  return (
    isNonemptyString(id) &&
    isNonemptyString(label) &&
    ['groq', 'gemini'].includes(provider as string)
  )
}

function isCatalog(value: unknown): value is ModelCatalog {
  if (!isRecord(value) || !Array.isArray(value.models) || !value.models.every(isModel)) {
    return false
  }
  const ids = value.models.map((model) => model.id)
  return (
    new Set(ids).size === ids.length &&
    (ids.length === 0
      ? value.defaultModelId === null
      : typeof value.defaultModelId === 'string' && ids.includes(value.defaultModelId))
  )
}

/**
 * Owns a deadline covering fetch AND body reading, forwarding the caller's cancellation.
 * The race also settles if a test transport ignores abort; listeners/timers always detach.
 * @see docs/api/chat.md
 */
async function requestJson(
  path: string,
  init: RequestInit,
  signal: AbortSignal,
  timeoutMs: number,
): Promise<unknown> {
  if (signal.aborted) throw new ChatApiError('aborted')
  const controller = new AbortController()
  let cancel = () => {}
  let timer: ReturnType<typeof setTimeout> | undefined
  const cancelled = new Promise<never>((_resolve, reject) => {
    cancel = () => {
      clearTimeout(timer)
      reject(new ChatApiError('aborted'))
      controller.abort()
    }
    signal.addEventListener('abort', cancel, { once: true })
    timer = setTimeout(() => {
      reject(new ChatApiError('timeout'))
      controller.abort()
    }, timeoutMs)
  })

  async function readResponse(): Promise<unknown> {
    const response = await fetch(path, { ...init, signal: controller.signal, cache: 'no-store' })
    if (!response.ok) throw httpError(response.status)
    try {
      const body: unknown = await response.json()
      return body
    } catch (error) {
      if (error instanceof SyntaxError) throw new ChatApiError('invalid_response')
      throw error
    }
  }

  try {
    return await Promise.race([readResponse(), cancelled])
  } catch (error) {
    if (error instanceof ChatApiError) throw error
    if (signal.aborted) throw new ChatApiError('aborted')
    if (error instanceof TypeError) throw new ChatApiError('network')
    throw new ChatApiError('unexpected')
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', cancel)
  }
}

/** Load configured metadata only; reject the whole catalog if its invariants are broken. */
export async function loadModels(signal: AbortSignal): Promise<ModelCatalog> {
  const body = await requestJson('/api/chat/models', { method: 'GET' }, signal, CATALOG_TIMEOUT_MS)
  if (!isCatalog(body)) throw new ChatApiError('invalid_response')
  return body
}

/**
 * Sends one explicit request with bounded context. Whitelists DTO fields at both levels.
 * Rejects Phase 3 responses missing outcome; never infers it from text or retries a turn.
 * @throws ChatApiError for HTTP, malformed response, transport, deadline or cancellation failures.
 * @see docs/api/chat.md
 */
export async function sendMessage(
  request: MessageRequest,
  signal: AbortSignal,
): Promise<MessageResponse> {
  const body = await requestJson(
    '/api/chat/message',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: request.message,
        modelId: request.modelId,
        history: request.history?.map(({ role, content }) => ({ role, content })),
      }),
    },
    signal,
    GENERATION_TIMEOUT_MS,
  )
  if (
    !isRecord(body) ||
    !isNonemptyString(body.answer) ||
    body.answer.length > MAX_ANSWER_LENGTH ||
    !isOutcome(body.outcome)
  ) {
    throw new ChatApiError('invalid_response')
  }
  return { answer: body.answer, outcome: body.outcome }
}

/** Default runtime transport; the mock reply module is a test fixture only. */
export const chatApi: ChatApi = { loadModels, sendMessage, streamMessage }

function streamError(code: string): ChatApiError {
  const kinds: Record<string, ChatErrorKind> = {
    INVALID_REQUEST: 'invalid_request',
    CONTEXT_BUDGET_EXCEEDED: 'invalid_request',
    PAYLOAD_TOO_LARGE: 'invalid_request',
    PROVIDER_RATE_LIMITED: 'rate_limit',
    PROVIDER_INVALID_RESPONSE: 'provider_failure',
    PROVIDER_FAILURE: 'provider_failure',
    PROVIDER_UNAVAILABLE: 'unavailable',
    PROVIDER_TIMEOUT: 'provider_timeout',
  }
  return new ChatApiError(
    Object.prototype.hasOwnProperty.call(kinds, code) ? (kinds[code] ?? 'http') : 'http',
  )
}

/**
 * One POST SSE turn, with a deadline spanning headers, reviewed delivery and EOF.
 * Only validated start/delta events reach the owner; completion waits for EOF so trailing
 * protocol violations cannot enter history. Abort settles even if fetch ignores its signal.
 * Reader cancellation is best effort and cannot hide a primary failure or delay settlement.
 * @see docs/api/chat-streaming.md
 */
export async function streamMessage(
  request: MessageRequest,
  signal: AbortSignal,
  onEvent: (event: ChatDeliveryEvent) => void,
): Promise<MessageResponse> {
  return deliverMessage(
    '/api/chat/message',
    {
      message: request.message,
      modelId: request.modelId,
      history: request.history?.map(({ role, content }) => ({ role, content })),
    },
    request.modelId,
    signal,
    onEvent,
  )
}

/** Shared guest/private SSE transport. Private callers whitelist their own body fields. */
export async function deliverMessage(
  path: string,
  body: object,
  modelId: string,
  signal: AbortSignal,
  onEvent: (event: ChatDeliveryEvent) => void,
  token?: string,
): Promise<MessageResponse> {
  if (path !== '/api/chat/message') backendPath(path)
  if (signal.aborted) throw new ChatApiError('aborted')
  const controller = new AbortController()
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined
  let stopped = false
  let eof = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let cancel = () => {}
  function releaseReader() {
    const current = reader
    reader = undefined
    if (!current) return
    if (!eof) {
      try {
        void current.cancel().catch(() => {})
      } catch {
        /* best effort */
      }
    }
    try {
      current.releaseLock()
    } catch {
      /* never mask the primary error */
    }
  }
  const cancelled = new Promise<never>((_resolve, reject) => {
    const stop = (kind: 'aborted' | 'timeout') => {
      stopped = true
      clearTimeout(timer)
      reject(new ChatApiError(kind))
      controller.abort()
      releaseReader()
    }
    cancel = () => stop('aborted')
    signal.addEventListener('abort', cancel, { once: true })
    timer = setTimeout(() => stop('timeout'), GENERATION_TIMEOUT_MS)
  })

  async function receive(): Promise<MessageResponse> {
    const response = await fetch(path, {
      method: 'POST',
      cache: 'no-store',
      signal: controller.signal,
      credentials: 'omit',
      redirect: 'error',
      headers: {
        Accept: 'text/event-stream',
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
    })
    // A non-cooperative fetch can resolve after the race has already settled.
    if (stopped) {
      try {
        await response.body?.cancel()
      } catch {
        /* best effort */
      }
      throw new ChatApiError('aborted')
    }
    const contentType = response.headers.get('content-type') ?? ''
    if (!response.ok) {
      // Preserve safe status classification for HTML/proxy failures; never show body text.
      if (/^application\/json(?:\s*;|$)/i.test(contentType)) {
        let body: unknown
        if (!response.body || typeof response.body.getReader !== 'function')
          throw new ChatApiError('invalid_response')
        try {
          reader = response.body.getReader()
        } catch {
          throw new ChatApiError('invalid_response')
        }
        const decoder = new TextDecoder('utf-8', { fatal: true })
        let text = ''
        let size = 0
        while (!stopped) {
          const chunk = await reader.read()
          if (stopped) throw new ChatApiError('aborted')
          if (chunk.done) {
            eof = true
            break
          }
          size += chunk.value.byteLength
          if (size > MAX_EVENT_BYTES) throw new ChatApiError('invalid_response')
          try {
            text += decoder.decode(chunk.value, { stream: true })
          } catch {
            throw new ChatApiError('invalid_response')
          }
        }
        try {
          body = JSON.parse(text + decoder.decode())
        } catch {
          throw new ChatApiError('invalid_response')
        }
        if (
          !isRecord(body) ||
          Object.keys(body).length !== 3 ||
          body.statusCode !== response.status ||
          !isNonemptyString(body.code) ||
          !isNonemptyString(body.message)
        ) {
          throw new ChatApiError('invalid_response')
        }
      } else {
        try {
          void response.body?.cancel().catch(() => {})
        } catch {
          /* best effort */
        }
      }
      throw httpError(response.status)
    }
    if (
      !/^text\/event-stream(?:\s*;\s*charset=utf-8)?\s*$/i.test(contentType) ||
      !response.body ||
      typeof response.body.getReader !== 'function'
    ) {
      try {
        void response.body?.cancel().catch(() => {})
      } catch {
        /* best effort */
      }
      throw new ChatApiError('invalid_response')
    }
    try {
      reader = response.body.getReader()
    } catch {
      throw new ChatApiError('invalid_response')
    }
    const parser = createChatStreamParser((event) => {
      if (stopped) return
      if (event.type === 'start' && event.modelId !== modelId) throw new StreamProtocolError()
      if (event.type === 'start' || event.type === 'delta') onEvent(event)
    })
    while (!stopped) {
      const chunk = await reader.read()
      if (stopped) throw new ChatApiError('aborted')
      if (chunk.done) {
        eof = true
        break
      }
      parser.push(chunk.value)
    }
    const { answer, terminal } = parser.finish()
    if (terminal.type === 'error') throw streamError(terminal.code)
    return { answer, outcome: terminal.outcome }
  }
  try {
    return await Promise.race([receive(), cancelled])
  } catch (error) {
    if (error instanceof ChatApiError) throw error
    if (error instanceof StreamProtocolError) throw new ChatApiError('invalid_response')
    if (error instanceof TypeError) throw new ChatApiError('network')
    throw new ChatApiError('unexpected')
  } finally {
    stopped = true
    clearTimeout(timer)
    signal.removeEventListener('abort', cancel)
    releaseReader()
  }
}
