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

/** The entire single-turn request. Display history must never be serialized here. */
export interface MessageRequest {
  readonly message: string
  readonly modelId: string
}

/** Memory-only display record, deliberately separate from the request DTO. */
export interface ChatMessage {
  readonly id: string
  readonly role: 'user' | 'assistant'
  readonly content: string
  readonly createdAt: string
  readonly modelLabel?: string
}

/** Vue-independent boundary; callers own cancellation, implementations own deadlines. */
export interface ChatApi {
  loadModels(signal: AbortSignal): Promise<ModelCatalog>
  sendMessage(request: MessageRequest, signal: AbortSignal): Promise<string>
}

/** Raw draft limit in UTF-16 code units, including whitespace (Phase 2 behavior). */
export const MAX_MESSAGE_LENGTH = 2_000
