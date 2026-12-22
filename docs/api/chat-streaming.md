# POST SSE chat contract

## Status and integration boundary

Phase 5 frontend implements the contract supplied in the task, alongside the unchanged
[Phase 4 JSON/catalog API](chat.md). On 2026-12-19 the separate local backend had only
Phase 4 documentation, explicitly JSON-only; `docs/api/chat-streaming.md` was absent.
**Live SSE compatibility, review timing and delivery buffering are unverified.** No
provider requests were made. Tests use deterministic Fetch/ReadableStream fixtures.
The described SSE behavior is the agreed target, not an observation of that backend.
A JSON-only backend response is rejected; there is no downgrade or mock fallback.

The frontend retains 70 seconds for generation against the inspected Phase 4 default
60-second whole-turn deadline, and 10 seconds for the catalog. Confirm the Phase 5
whole-turn deadline (including review and delivery) and proxy timeouts before live
integration; 70 seconds is provisional until that handoff exists. No backend code
was changed. Deploying this frontend against the inspected JSON-only backend will
make chat sends fail safely until the matching backend contract is available.

## Request

`GET /api/chat/models` is unchanged. The UI makes exactly one explicit request:

```http
POST /api/chat/message
Accept: text/event-stream
Content-Type: application/json
```

```json
{
  "message": "How often is it typically used?",
  "modelId": "gemini-default",
  "history": [
    { "role": "user", "content": "What is niacinamide?" },
    { "role": "assistant", "content": "It is a form of vitamin B3 used in skincare." }
  ]
}
```

Aliases are opaque backend IDs. Body limits and pair selection remain in the
[JSON contract](chat.md): current message 2,000 UTF-16 units; answer 8,000; at most
4 completed successful answer pairs and 24,000 prior-content units. Both serializers
whitelist current message, alias and nested role/content only. No local IDs, outcome,
labels, timestamps, provider IDs, prompts or hidden classifications are sent.
Selection alone causes no request. There is no retry or provider fallback.

## Successful response and event order

Content type: `text/event-stream; charset=utf-8`. The parser also accepts the bare
`text/event-stream` media type (SSE is UTF-8), case-insensitively. Other media types
or charset parameters are rejected. Frames end with a blank line:

```text
event: start
data: {"requestId":"opaque-correlation-id","modelId":"gemini-default"}

event: delta
data: {"text":"The approved response"}

event: delta
data: {"text":" arrives in text fragments."}

event: complete
data: {"outcome":"answer"}

```

Exactly one `start`, zero or more `delta`, then exactly one `complete` or `error`.
Start fields are nonblank strings; returned model alias must match the request.
Delta has only a nonempty string `text`. Whitespace-only fragments are allowed as
separators within an answer, preserving exact concatenation; an empty fragment or
blank completed answer is invalid. Each delta and the combined answer must fit 8,000
UTF-16 units. Complete has only `outcome`, one of `answer | refusal | clarification |
safety`, and requires a nonblank accumulated answer. No additional payload fields
or unknown event types are accepted. Error can follow start without any text.

A server safe decision uses one delta with its complete server-owned safe text and
complete with the appropriate outcome. These outcomes are successful responses,
not transport failures. The client does not artificially split safe responses.

**Safety buffering is part of the target contract:** the backend collects provider
chunks and reviews the whole output before starting SSE. There may be a long silent
wait before headers/start/first delta. Start indicates delivery of reviewed content,
not the beginning of inference. The UI shows waiting, then delivering; no fake tokens,
percentages or instant-token claim. Reviewed partial text is still incomplete.

## Failure and EOF

Before SSE headers, normal HTTP errors use the documented JSON envelope:

```json
{
  "statusCode": 429,
  "code": "PROVIDER_RATE_LIMITED",
  "message": "The provider rate or quota limit was reached."
}
```

The SSE transport checks `response.ok` first. For JSON errors it validates exactly
statusCode/code/message (status matches HTTP; code/message nonblank) within 64 KiB.
Malformed JSON envelopes become `invalid_response`. Non-JSON proxy errors are mapped
by HTTP status without displaying their bodies. Status mapping retains 400/413/429/
502/503/504/500 behavior and adds 406 as `invalid_request`. Existing JSON callers
retain their original status-based behavior.

After headers, HTTP can already be 200 when this terminal arrives:

```text
event: error
data: {"code":"PROVIDER_FAILURE","message":"The provider request failed."}

```

There must be no complete after error. Known Phase 4 codes map to local safe error
categories; unknown codes map to generic `http`. Server messages are validated but
never displayed verbatim. No raw HTML, provider exception, cause or stack is shown.

The parser rejects duplicate start/terminals, delta before start, events after terminal,
malformed JSON/shapes, oversized data and unknown event names. Comments, id/retry and
unknown SSE fields are ignored; there is no reconnection. LF, CRLF and CR delimiters,
multiline data (joined with newline), arbitrary read boundaries and split multibyte
UTF-8 are supported. Invalid or truncated UTF-8 fails, including on decoder flush.
An unterminated frame is not dispatched at EOF. EOF before start/terminal is failure.

Terminal validation is finalized at EOF to catch trailing events. `streamMessage`
returns success only then; received text remains pending until that point. If a server
leaves the connection open after terminal, the total deadline still applies. Errors
also settle at EOF or on an earlier protocol/transport failure. This finite-response
contract requires the backend to close the response after its terminal frame.

## Bounds, cancellation and cleanup

[Parser](../../src/features/chat/api/sse-parser.ts) bounds decoded frame storage to
64 KiB and total received bytes to 512 KiB, including framing/keepalive overhead.
These are client defense limits, not newly claimed server settings. Excessive tiny
frames or endless keepalives eventually fail even if answer text remains below 8k.
The decoder retains incomplete UTF-8 sequences between reads and flushes at EOF.
No read is assumed to equal an SSE frame or provider token.

[streamMessage](../../src/features/chat/api/chat.api.ts) links the caller signal to
an internal AbortController and races the entire operation against cancellation and
deadline. Cleanup releases timers/listeners and cancels/releases the reader on early
exit without masking errors. A fetch that resolves after cancellation has its body
cancelled and dispatches no events. Only validated start/delta callbacks reach Vue;
the resolved answer/outcome is the terminal result.

Stop/Clear/unmount invalidates ownership and aborts browser work. Partial reviewed
text survives Stop/unmount as cancelled, while Clear removes all dialogue. No partial,
failed or cancelled turn enters context. Client abort does not prove provider execution
or billing stopped. Another explicit Send may consume additional quota.

## Verification and references

- [Parser tests](../../src/features/chat/api/__tests__/sse-parser.spec.ts): every byte
  split, CRLF/CR, emoji, EOF decoder flush, bounds, schema/order and terminal failures.
- [SSE API tests](../../src/features/chat/api/__tests__/chat-stream.spec.ts): exact
  request, headers, HTTP/SSE errors, deadlines, late fetch, cancellation and reader release.
- [Learning guide](../learning/sse-and-fetch-streams.md) and [feature lifecycle](../features/chat.md).
- [MDN Fetch streaming](https://developer.mozilla.org/en-US/docs/Web/API/Fetch_API/Using_Fetch#streaming_the_response_body).
- [WHATWG SSE parsing](https://html.spec.whatwg.org/multipage/server-sent-events.html#parsing-an-event-stream).
