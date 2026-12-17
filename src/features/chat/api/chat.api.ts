import {
  MAX_ANSWER_LENGTH,
  type ChatApi,
  type ChatErrorKind,
  type ChatModel,
  type ChatOutcome,
  type MessageRequest,
  type MessageResponse,
  type ModelCatalog,
} from '../types'

export const CATALOG_TIMEOUT_MS = 10_000
// Longer than Phase 4's total 60-second backend turn deadline, not one provider stage.
export const GENERATION_TIMEOUT_MS = 70_000

const errorMessages: Record<ChatErrorKind, string> = {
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
  return error instanceof ChatApiError ? error : new ChatApiError('unexpected')
}

function httpError(status: number): ChatApiError {
  switch (status) {
    case 400:
    case 413:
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
  const { id, label, provider } = value as Record<string, unknown>
  return (
    isRecord(value) &&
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
export const chatApi: ChatApi = { loadModels, sendMessage }
