# SSE over Fetch: bytes, frames and owned delivery

## Learning objective

Trace an arbitrary UTF-8 byte stream through transport, validation, reactive state and
DOM without confusing network reads with model tokens. Read the exact wire contract
in [chat-streaming](../api/chat-streaming.md).

## Three independent boundaries

1. A Fetch `Response.body` is a `ReadableStream<Uint8Array>`. `reader.read()` returns
   whatever bytes the network/proxy/browser currently supplies. One read may contain
   part of a line, several frames, or half of an emoji.
2. SSE is text framing on top of those bytes. The parser accumulates lines, reads
   `event:` and `data:`, joins multiple data lines with newline and dispatches on a
   blank line. CRLF can itself span reads; CR also terminates a line.
3. `delta.text` is application text inside validated JSON. Its boundaries need not
   match provider chunks, words, tokens or Markdown syntax. The backend buffers and
   reviews provider output before emitting these deltas in the agreed Phase 5 contract.

Native EventSource supplies reconnecting GET semantics, not this POST body. Fetch
provides the required headers/body, status inspection and cancellation without another
HTTP dependency. The response is finite: terminal followed by EOF.

## Decoder and parser

[createChatStreamParser](../../src/features/chat/api/sse-parser.ts) is plain TypeScript.
`TextDecoder('utf-8', { fatal: true })` plus `decode(bytes, { stream: true })` retains
incomplete multibyte sequences. Calling `decode()` at EOF flushes that state; a
truncated final character fails rather than being silently replaced. A split emoji
therefore produces exactly one original character, not replacement characters.

The parser holds a partial line, data lines, event name, CRLF state, byte budgets,
accumulated answer and protocol state. Blank lines dispatch; empty/comment-only frames
do nothing. Exactly one start transitions to delivery; delta appends only in delivery;
complete/error transitions to terminal. Subsequent events fail. `finish()` requires a
valid terminal and no pending undispatched event. See the linked contract for limits.
No parser function mutates Vue state or accesses a component.

```text
UTF-8 bytes → TextDecoder → SSE lines/frame → JSON shape + ordering validation
                                               ↓
             API callback (start/delta) → useChat request/turn ownership check
                                               ↓
             local string → scheduled display flush → reactive assistant.content
                                               ↓
             computed sanitized Markdown → Vue DOM patch
terminal + EOF → resolved answer/outcome → final flush → completed turn → eligible context
```

A complete frame alone does not prove the rest of the response is valid. Waiting for
EOF prevents a duplicate terminal or trailing delta from entering future history.
Malformed, missing or oversized data produces a local normalized error; reviewed
partial content stays visible with an incomplete label. An error terminal is never
an assistant success, even under HTTP 200.

## Cancellation and ownership

[streamMessage](../../src/features/chat/api/chat.api.ts) owns transport deadlines and
reader cleanup. `AbortController.abort()` signals cancellation; it does not roll back
remote work. The promise race settles even if a fake fetch ignores abort. Timers and
listeners detach in finally, and a late response is cancelled without callbacks.
Reader cleanup is best effort so a cleanup rejection cannot replace the primary error.

[useChat](../../src/features/chat/composables/useChat.ts) owns the request identity,
captured model/context, turn ID and animation-frame handle. Stop flushes accumulated
text, marks cancelled, invalidates the request, then aborts. Clear uses the same path
before removing records. Scope disposal stops work and removes connectivity listeners.
Callbacks, success, catch and finally all check ownership; an old finally cannot unlock
a newer request. No cancellation triggers an automatic retry.

React effect cleanup is often tied to a render and explicit dependency list. Vue setup
runs once per instance: event handlers use stable refs, and `onScopeDispose` owns this
external lifetime. Neither framework cancels arbitrary fetches automatically.

## Buffering trade-off and limitations

Whole-output review delays first delivery but avoids exposing text before review.
The frontend cannot show genuine provider token progress during that wait. Start means
reviewed delivery, and Stop can interrupt that delivery. Partial text is still incomplete,
even though reviewed, and never enters the next request's history. The actual backend
Phase 5 handoff is missing; these are contract requirements verified with mocks only.

## Self-check

Take the wire fixture containing `🧴`, split its four UTF-8 bytes across reads, and trace
parser → delta → local buffer → RAF → computed sanitized HTML → DOM. Add a complete
frame before the queued RAF runs. Expected: exact text once, no lost suffix, one completed
pair after EOF. Replace complete with EOF: the same text is incomplete and context is empty.

## References

- [MDN TextDecoder.decode and stream option](https://developer.mozilla.org/en-US/docs/Web/API/TextDecoder/decode).
- [MDN ReadableStream reader](https://developer.mozilla.org/en-US/docs/Web/API/ReadableStream/getReader).
- [MDN AbortController](https://developer.mozilla.org/en-US/docs/Web/API/AbortController).
- [Vue 3 lifecycle](https://vuejs.org/guide/essentials/lifecycle.html).
- [Vue batching and DOM timing](vue-reactivity.md).
