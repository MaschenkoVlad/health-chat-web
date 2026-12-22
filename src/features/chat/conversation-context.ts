import {
  MAX_ANSWER_LENGTH,
  MAX_HISTORY_LENGTH,
  MAX_HISTORY_PAIRS,
  MAX_MESSAGE_LENGTH,
  type ChatMessage,
  type HistoryEntry,
} from './types'

function isValidContent(content: unknown, limit: number): content is string {
  return typeof content === 'string' && content.trim().length > 0 && content.length <= limit
}

/**
 * Selects the newest suffix of eligible complete answer pairs, in chronological order.
 * Skips non-answer, unfinished and corrupt pairs (including oversized/blank text or
 * mismatched turn IDs). Stops at the first otherwise eligible pair exceeding the budget;
 * never skips that pair to fill spare space with older text, splits pairs or truncates text.
 * Returns fresh DTOs without mutating the display list or leaking local metadata.
 * @see docs/learning/conversation-context.md
 */
export function buildConversationContext(messages: readonly ChatMessage[]): HistoryEntry[] {
  const history: HistoryEntry[] = []
  let length = 0

  for (let index = messages.length - 2; index >= 0; index -= 1) {
    const user = messages[index]
    const assistant = messages[index + 1]
    if (
      user?.role !== 'user' ||
      user.result.status !== 'completed' ||
      assistant?.role !== 'assistant' ||
      assistant.status !== 'completed' ||
      assistant.turnId !== user.turnId ||
      assistant.outcome !== 'answer' ||
      !isValidContent(user.content, MAX_MESSAGE_LENGTH) ||
      !isValidContent(assistant.content, MAX_ANSWER_LENGTH)
    ) {
      continue
    }

    const pairLength = user.content.length + assistant.content.length
    if (history.length === MAX_HISTORY_PAIRS * 2 || length + pairLength > MAX_HISTORY_LENGTH) {
      break
    }
    history.unshift(
      { role: 'user', content: user.content },
      { role: 'assistant', content: assistant.content },
    )
    length += pairLength
  }
  return history
}
