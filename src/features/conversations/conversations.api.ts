import { HttpError, isRecord, isUuid, jsonRequest, type Authorize } from '@/shared/api/http'
export interface Summary {
  readonly id: string
  readonly title: string
  readonly revision: number
  readonly createdAt: string
  readonly updatedAt: string
}
export interface SavedTurn {
  readonly clientTurnId: string
  readonly sequence: number
  readonly message: string
  readonly answer: string
  readonly outcome: 'answer' | 'refusal' | 'clarification' | 'safety'
  readonly modelId: string
  readonly createdAt: string
}
export interface TurnPage {
  conversation: Summary
  turns: SavedTurn[]
  nextBefore: number | null
}
const text = (v: unknown, max: number): v is string =>
  typeof v === 'string' && !!v.trim() && v.length <= max
const integer = (v: unknown): v is number =>
  Number.isSafeInteger(v) && typeof v === 'number' && v >= 0
const date = (v: unknown): v is string =>
  typeof v === 'string' &&
  /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(v) &&
  Number.isFinite(Date.parse(v))
function summary(v: unknown): Summary {
  if (
    !isRecord(v) ||
    !isUuid(v.id) ||
    !text(v.title, 100) ||
    !integer(v.revision) ||
    !date(v.createdAt) ||
    !date(v.updatedAt)
  )
    throw new HttpError(0)
  return {
    id: v.id,
    title: v.title,
    revision: v.revision,
    createdAt: v.createdAt,
    updatedAt: v.updatedAt,
  }
}
function turn(v: unknown): SavedTurn {
  if (
    !isRecord(v) ||
    !isUuid(v.clientTurnId) ||
    !integer(v.sequence) ||
    v.sequence < 1 ||
    !text(v.message, 2000) ||
    !text(v.answer, 8000) ||
    !text(v.modelId, 200) ||
    !date(v.createdAt) ||
    (v.outcome !== 'answer' &&
      v.outcome !== 'refusal' &&
      v.outcome !== 'clarification' &&
      v.outcome !== 'safety')
  )
    throw new HttpError(0)
  return {
    clientTurnId: v.clientTurnId,
    sequence: v.sequence,
    message: v.message,
    answer: v.answer,
    outcome: v.outcome,
    modelId: v.modelId,
    createdAt: v.createdAt,
  }
}
export function conversationPath(id: string) {
  if (!isUuid(id)) throw new HttpError(400)
  return `/api/conversations/${id}`
}
/** Validated REST boundary. Ownership is always inferred by the server from bearer auth. */
export function createConversationsApi(authorize: Authorize) {
  const request = (path: string, method: string, signal: AbortSignal, body?: unknown) =>
    authorize(method, signal, (token, authorizedSignal) =>
      jsonRequest(
        path,
        {
          method,
          credentials: 'omit',
          headers: {
            Authorization: `Bearer ${token}`,
            ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
          },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        },
        authorizedSignal,
      ),
    )
  return {
    async list(signal: AbortSignal, cursor?: string) {
      const body = await request(
        `/api/conversations${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`,
        'GET',
        signal,
      )
      if (
        !isRecord(body) ||
        !Array.isArray(body.items) ||
        body.items.length > 20 ||
        !(body.nextCursor === null || text(body.nextCursor, 4096))
      )
        throw new HttpError(0)
      const items = body.items.map(summary)
      if (new Set(items.map((item) => item.id)).size !== items.length) throw new HttpError(0)
      return { items, nextCursor: body.nextCursor }
    },
    async load(id: string, signal: AbortSignal, before?: number): Promise<TurnPage> {
      const body = await request(
        `${conversationPath(id)}${before === undefined ? '' : `?before=${before}`}`,
        'GET',
        signal,
      )
      if (
        !isRecord(body) ||
        !Array.isArray(body.turns) ||
        body.turns.length > 20 ||
        !(body.nextBefore === null || integer(body.nextBefore))
      )
        throw new HttpError(0)
      const conversation = summary(body.conversation)
      const turns = body.turns.map(turn)
      if (
        conversation.id !== id ||
        new Set(turns.map((t) => t.clientTurnId)).size !== turns.length ||
        turns.some(
          (t, i) =>
            t.sequence > conversation.revision ||
            (before !== undefined && t.sequence >= before) ||
            (i > 0 && t.sequence <= (turns[i - 1]?.sequence ?? 0)),
        ) ||
        (body.nextBefore !== null && (body.nextBefore !== turns[0]?.sequence || !turns.length))
      )
        throw new HttpError(0)
      return { conversation, turns, nextBefore: body.nextBefore }
    },
    async create(signal: AbortSignal) {
      return summary(await request('/api/conversations', 'POST', signal, {}))
    },
    async rename(id: string, title: string, expectedRevision: number, signal: AbortSignal) {
      const updated = summary(
        await request(conversationPath(id), 'PATCH', signal, {
          title: title.trim(),
          expectedRevision,
        }),
      )
      if (updated.id !== id) throw new HttpError(0)
      return updated
    },
    async remove(id: string, signal: AbortSignal) {
      await request(conversationPath(id), 'DELETE', signal)
    },
  }
}
