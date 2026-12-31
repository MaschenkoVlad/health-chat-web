/** Backend aliases are opaque; catalog membership is configuration, not provider health. */
export interface ChatModel {
  readonly id: string
  readonly provider: 'groq' | 'gemini'
  readonly label: string
}

/** A nonempty catalog must name an existing default; only an empty catalog has null. */
export interface ModelCatalog {
  readonly models: readonly ChatModel[]
  readonly defaultModelId: string | null
}

/** Backend-owned outcome; non-answer outcomes are successful responses, not HTTP errors. */
export type ChatOutcome = 'answer' | 'refusal' | 'clarification' | 'safety'

/** Validated server text, preserved verbatim after nonblank/length checks. */
export interface MessageResponse {
  readonly answer: string
  readonly outcome: ChatOutcome
}

/** Wire context contains only complete user/assistant pairs; never local message metadata. */
export interface HistoryEntry {
  readonly role: 'user' | 'assistant'
  readonly content: string
}

/** Current input is separate from a snapshot of bounded prior context. */
export interface MessageRequest {
  readonly message: string
  readonly modelId: string
  readonly history?: readonly HistoryEntry[]
}

/** Safe error categories shared by transport and turn state. */
export type ChatErrorKind =
  | 'unauthenticated'
  | 'forbidden'
  | 'not_found'
  | 'conflict'
  | 'invalid_request'
  | 'rate_limit'
  | 'provider_failure'
  | 'unavailable'
  | 'provider_timeout'
  | 'http'
  | 'invalid_response'
  | 'network'
  | 'timeout'
  | 'aborted'
  | 'unexpected'

/** Local safe message only; no server body, exception cause or provider details. */
export interface ChatError {
  readonly kind: ChatErrorKind
  readonly message: string
  readonly status?: number
}

/** A user record owns turn state; completed answer text lives only in its assistant record. */
export type TurnResult =
  | { readonly status: 'pending' }
  | { readonly status: 'completed' }
  | { readonly status: 'failed'; readonly error: ChatError }
  | { readonly status: 'cancelled' }

interface MessageBase {
  readonly sequence?: number
  readonly id: string
  readonly turnId: string
  readonly content: string
  readonly createdAt: string
  readonly modelLabel: string
}

/**
 * Memory-only flat display list with explicit turn association and role-specific fields.
 * A user owns the turn result; its assistant owns delivery state and partial text.
 * @see docs/learning/conversation-context.md
 */
export type ChatMessage = MessageBase &
  (
    | { readonly role: 'user'; readonly modelId: string; readonly result: TurnResult }
    | ({ readonly role: 'assistant' } & (
        | { readonly status: 'completed'; readonly outcome: ChatOutcome }
        | {
            readonly status: 'waiting' | 'delivering' | 'failed' | 'cancelled'
            readonly outcome?: never
          }
      ))
  )

/** Vue-independent boundary; callers own cancellation, implementations own deadlines. */
export interface ChatApi {
  loadModels(signal: AbortSignal): Promise<ModelCatalog>
  sendMessage(request: MessageRequest, signal: AbortSignal): Promise<MessageResponse>
  streamMessage(
    request: MessageRequest,
    signal: AbortSignal,
    onEvent: (event: ChatDeliveryEvent) => void,
  ): Promise<MessageResponse>
}

/** Validated delivery notifications; success is returned only after terminal validation and EOF. */
export type ChatDeliveryEvent =
  | { readonly type: 'start'; readonly requestId: string; readonly modelId: string }
  | { readonly type: 'delta'; readonly text: string }

/** Exact named SSE event union. No provider metadata crosses this boundary. */
export type ChatStreamEvent =
  | ChatDeliveryEvent
  | { readonly type: 'complete'; readonly outcome: ChatOutcome }
  | { readonly type: 'error'; readonly code: string; readonly message: string }

/** Raw draft limit in UTF-16 code units, including whitespace (Phase 2 behavior). */
export const MAX_MESSAGE_LENGTH = 2_000
/** Phase 4 wire limits, measured with string.length, not tokens or Unicode code points. */
export const MAX_ANSWER_LENGTH = 8_000
export const MAX_HISTORY_PAIRS = 4
export const MAX_HISTORY_LENGTH = 24_000

/** Snapshot built before appending a pending turn; no writable history is shared. */
export interface ChatSubmission {
  send(signal: AbortSignal, onEvent: (event: ChatDeliveryEvent) => void): Promise<MessageResponse>
  settled(completed: boolean): void
}
export interface ChatOptions {
  useGuestContext?: () => boolean
  canSend?: () => boolean
  submission?: (request: MessageRequest, turnId: string) => ChatSubmission | undefined
}
