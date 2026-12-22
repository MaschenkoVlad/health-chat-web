import { describe, expect, it } from 'vitest'
import {
  createChatStreamParser,
  MAX_EVENT_BYTES,
  MAX_STREAM_BYTES,
  StreamProtocolError,
} from '../sse-parser'
import { frame } from '../../__tests__/fixtures'
import type { ChatStreamEvent } from '../../types'

const encode = (text: string) => new TextEncoder().encode(text)
const start = frame('start', { requestId: 'opaque', modelId: 'opaque-groq' })
const delta = frame('delta', { text: 'Hello 🧴\nworld' })
const complete = frame('complete', { outcome: 'answer' })
const wire = start + delta + complete
function parse(text: string) {
  const parser = createChatStreamParser(() => {})
  parser.push(encode(text))
  return parser.finish()
}

describe('Incremental SSE parser', () => {
  it.each(['\n', '\r\n', '\r'])(
    'handles every possible byte split with %j line endings',
    (newline) => {
      const bytes = encode(wire.split('\n').join(newline))
      for (let index = 0; index <= bytes.length; index++) {
        const events: ChatStreamEvent[] = []
        const parser = createChatStreamParser((event) => events.push(event))
        parser.push(bytes.slice(0, index))
        parser.push(bytes.slice(index))
        expect(parser.finish().answer).toBe('Hello 🧴\nworld')
        expect(events.map((event) => event.type)).toEqual(['start', 'delta', 'complete'])
      }
    },
  )
  it('decodes one byte at a time, multiple frames per read, comments, ignored fields and multiline data', () => {
    const text =
      ': heartbeat\r\nid: ignored\r\nretry: 10\r\n\r\n' +
      start +
      'event: delta\ndata: {"text":\ndata: "🧴"}\n\n' +
      complete +
      ': final heartbeat'
    const parser = createChatStreamParser(() => {})
    for (const byte of encode(text)) parser.push(new Uint8Array([byte]))
    expect(parser.finish().answer).toBe('🧴')
    expect(parse(wire).answer).toBe('Hello 🧴\nworld')
  })
  it('preserves whitespace fragments verbatim and accepts the exact 8k output limit', () => {
    expect(
      parse(start + frame('delta', { text: 'a' }) + frame('delta', { text: ' ' }) + complete)
        .answer,
    ).toBe('a ')
    expect(
      parse(start + frame('delta', { text: '🧴'.repeat(4000) }) + complete).answer.length,
    ).toBe(8000)
  })
  it.each([
    '',
    start,
    start + delta,
    delta + complete,
    complete,
    start + start + delta + complete,
    wire + complete,
    wire + delta,
    wire + frame('error', { code: 'X', message: 'Safe' }),
    start + frame('unknown', { text: 'x' }),
    start + 'event: delta\ndata: {\n\n',
    start + 'event: delta\ndata:\n\n',
    start + 'data: {"text":"x"}\n\n',
    start + frame('delta', { text: '' }),
    start + frame('delta', { text: 4 }),
    start + frame('delta', { text: 'x', extra: 'hidden' }),
    start + frame('delta', { text: 'x'.repeat(8001) }),
    start + frame('delta', { text: 'a'.repeat(4001) }) + frame('delta', { text: 'b'.repeat(4000) }),
    start + frame('delta', { text: '  ' }) + complete,
    start + complete,
    start + delta + frame('complete', { outcome: 'unknown' }),
    start + delta + frame('complete', { outcome: ['answer'] }),
    start + frame('error', { code: 'X' }),
    start + frame('error', { code: '', message: 'safe' }),
    frame('error', { code: 'X', message: 'safe' }),
    frame('start', { requestId: '', modelId: 'model' }),
    frame('start', { requestId: 'id' }),
    frame('start', null),
    frame('start', []),
    wire.trimEnd(),
    wire + 'data: trailing',
    'event: start\nevent: start\ndata: {}\n\n',
  ])('rejects malformed/order/incomplete data %#', (text) => {
    expect(() => parse(text)).toThrow(StreamProtocolError)
  })
  it('accepts one failed terminal after start, without requiring text', () => {
    expect(
      parse(start + frame('error', { code: 'PROVIDER_FAILURE', message: 'Safe' })).terminal.type,
    ).toBe('error')
  })
  it('bounds a line, an event with many lines and total wire overhead', () => {
    expect(() => parse(':' + 'x'.repeat(MAX_EVENT_BYTES))).toThrow(StreamProtocolError)
    expect(() => parse(': x\n'.repeat(MAX_EVENT_BYTES / 4 + 1))).toThrow(StreamProtocolError)
    expect(() => parse(':\n\n'.repeat(MAX_STREAM_BYTES / 3 + 1))).toThrow(StreamProtocolError)
  })
  it('flushes the UTF-8 decoder at EOF and rejects truncated/invalid sequences', () => {
    for (const bytes of [new Uint8Array([0xf0, 0x9f]), new Uint8Array([0xff])]) {
      const parser = createChatStreamParser(() => {})
      parser.push(encode(wire))
      expect(() => {
        parser.push(bytes)
        parser.finish()
      }).toThrow(StreamProtocolError)
    }
  })
})
