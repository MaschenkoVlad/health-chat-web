import { describe, expect, it } from 'vitest'
import { buildConversationContext } from '../conversation-context'
import { completedPair } from './fixtures'
import type { ChatMessage } from '../types'

const contents = (messages: readonly ChatMessage[]) =>
  messages.map(({ role, content }) => ({ role, content }))

describe('Bounded conversation context', () => {
  it('starts empty and includes one complete pair without display metadata', () => {
    expect(buildConversationContext([])).toEqual([])
    const pair = completedPair('first')
    expect(buildConversationContext(pair)).toEqual(contents(pair))
  })

  it('selects the newest four complete pairs in chronological order without mutation', () => {
    const messages = Array.from({ length: 6 }, (_, index) => completedPair(String(index))).flat()
    messages.forEach(Object.freeze)
    Object.freeze(messages)
    const before = JSON.stringify(messages)
    expect(buildConversationContext(messages)).toEqual(contents(messages.slice(4)))
    expect(JSON.stringify(messages)).toBe(before)
    expect(buildConversationContext(messages)[0]).not.toBe(messages[4])
  })

  it('excludes pending, failed and every non-answer outcome with its user text', () => {
    const [pending] = completedPair('pending')
    const [failed] = completedPair('failed')
    const messages: ChatMessage[] = [
      ...completedPair('first'),
      {
        ...failed,
        role: 'user',
        modelId: 'opaque-groq',
        result: { status: 'failed', error: { kind: 'network', message: 'Safe error' } },
      },
      ...completedPair('refusal', 'refusal'),
      ...completedPair('clarification', 'clarification'),
      ...completedPair('safety', 'safety'),
      ...completedPair('last'),
      { ...pending, role: 'user', modelId: 'opaque-groq', result: { status: 'pending' } },
    ]
    expect(buildConversationContext(messages)).toEqual(
      contents([...completedPair('first'), ...completedPair('last')]),
    )
  })

  it('fits exactly 24,000 UTF-16 units and stops when the next older pair exceeds it', () => {
    const oldest = completedPair('oldest', 'answer', 'u', 'a')
    const exact = [
      ...completedPair('one', 'answer', '🧴'.repeat(1_000), 'a'.repeat(2_000)),
      ...completedPair('two', 'answer', 'u'.repeat(2_000), '🧴'.repeat(4_000)),
      ...completedPair('three', 'answer', 'u'.repeat(2_000), 'a'.repeat(8_000)),
    ]
    const result = buildConversationContext([...oldest, ...exact])
    expect(result).toEqual(contents(exact))
    expect(result.reduce((sum, item) => sum + item.content.length, 0)).toBe(24_000)

    const oneOver = [
      ...completedPair('one', 'answer', '🧴'.repeat(1_000), 'a'.repeat(2_001)),
      ...exact.slice(2),
    ]
    // Do not fill the spare 4,000 units with the oldest tiny pair after this boundary.
    expect(buildConversationContext([...oldest, ...oneOver])).toEqual(contents(exact.slice(2)))
  })

  it.each([
    ['u'.repeat(2_001), 'a'],
    ['🧴'.repeat(1_001), 'a'],
    ['u', 'a'.repeat(8_001)],
    ['u', '🧴'.repeat(4_001)],
    [' \n', 'a'],
    ['u', ' \t'],
  ])('skips an invalid pair without truncating either entry %#', (user, answer) => {
    const valid = [...completedPair('before'), ...completedPair('after')]
    expect(
      buildConversationContext([
        ...valid.slice(0, 2),
        ...completedPair('invalid', 'answer', user, answer),
        ...valid.slice(2),
      ]),
    ).toEqual(contents(valid))
  })

  it('skips incomplete and mismatched associations instead of borrowing another answer', () => {
    const [orphan, response] = completedPair('orphan')
    const [other] = completedPair('other')
    const valid = completedPair('valid')
    expect(buildConversationContext([orphan, other, response, ...valid])).toEqual(contents(valid))
  })
})
