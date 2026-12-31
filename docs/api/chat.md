# Chat REST contract

This document retains the Phase 4 JSON/catalog contract. Phase 5 UI requests opt into
[SSE with Accept: text/event-stream](chat-streaming.md); `sendMessage` and its JSON parser
remain available for existing callers. The Phase 5/6 handoffs were also inspected
on 2026-12-22; see [accounts and conversations](accounts-and-conversations.md).
Live integration remains unverified.

## Status and routing

Phase 4 frontend implements the agreed contract below. It uses native Fetch through
[chat.api.ts](../../src/features/chat/api/chat.api.ts), with no Vue dependency or
provider SDK. All browser requests use relative `/api` paths on the frontend origin.
[Vite](../../vite.config.ts) proxies that prefix unchanged to `http://127.0.0.1:3000`
in development. There is no `VITE_API_BASE_URL`, key, prompt or frontend secret.

The separate backend's `docs/api/chat.md` Phase 4 handoff was inspected read-only on
2026-12-15. It documents the same routes, required outcomes, UTF-16 bounds and
60-second total turn deadline described here; no handoff mismatch was found.
It reports local implementation with real-model behavior unverified. No backend
files were edited and no inference calls were made. Deployment compatibility was
not verified.
Live frontend/backend/provider integration remains **unverified**.

The development proxy is not included in `dist/`; preview proxying is explicitly
disabled. Production hosting must serve the SPA and forward `/api/*` to NestJS
without dropping `/api`. Do not cache chat responses. Same-origin browser routing
does not require cross-origin access. If using a separate browser-facing backend
origin in a future configuration, its `FRONTEND_ORIGIN` must match exactly, such as
`http://localhost:5173` (scheme, hostname and port; no trailing slash). `localhost`
and `127.0.0.1` are different origins. CORS is not authorization.

## Model catalog

```http
GET /api/chat/models
```

HTTP 200, synthetic example:

```json
{
  "models": [
    { "id": "groq-default", "provider": "groq", "label": "Groq" },
    { "id": "gemini-default", "provider": "gemini", "label": "Gemini" }
  ],
  "defaultModelId": "groq-default"
}
```

IDs are opaque backend aliases. The UI does not construct choices from provider
names or vendor model IDs. Labels are server-controlled text, rendered safely.
Only configured entries appear; membership says nothing about credentials, quota
or live health. Loading the catalog never calls a provider from this client.

Runtime guards require nonblank string IDs/labels, provider `groq` or `gemini`,
unique IDs and a default ID present in a nonempty list. A single entry is valid.
An empty list is valid only with `defaultModelId: null`. Missing, invalid or null
defaults in nonempty catalogs reject the whole response; there is no first-item
fallback. Extra response metadata is ignored; known fields still require validation.

On first load the UI selects the valid default. Manual refresh preserves a
still-present selection; a removed selection becomes the new valid default.
Loading, failure or an empty catalog prevents submission. A failed refresh leaves
the last options visible but disabled until a successful manual refresh.

## Message request and outcomes

```http
POST /api/chat/message
Content-Type: application/json
```

Synthetic second-turn request (first turn sends `history: []`):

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

| Field          | Contract                                                                                                        |
| -------------- | --------------------------------------------------------------------------------------------------------------- |
| `message`      | Current trimmed nonblank text, at most 2,000 UTF-16 code units.                                                 |
| `modelId`      | Selected enabled opaque alias. UI always supplies it; backend permits omission for older clients.               |
| `history`      | Optional; omitted/empty means single-turn. Only previous complete user/assistant pairs, in chronological order. |
| History entry  | Exactly `role` and `content`; nonblank content, user ≤2,000 units, assistant ≤8,000 units.                      |
| History bounds | At most 8 entries / 4 pairs and 24,000 aggregate content units; starts user, ends assistant.                    |

All lengths use JavaScript `string.length`: `"🧴".length === 2`. The UI preserves
its earlier conservative **raw draft** limit including whitespace, then trims on
acceptance. Backend current-input validation applies after trimming; history text
is measured as supplied. The backend handoff corrects its earlier code-point rule
to UTF-16. The backend's parser limit is 192 KiB before DTO validation.

The API serializer explicitly picks top-level and nested DTO fields. No local ID,
timestamp, turn status, outcome, model label, budget, settings or instructions are
sent. The current message is captured separately before appending its pending user
record, so that record never enters its own history. Repeated text in distinct
explicit turns is allowed; there is no text-based deduplication.

[Context selection](../learning/conversation-context.md) retains only completed
`answer` pairs; pending/failed/non-answer turns are omitted whole. It selects the
newest eligible suffix within both bounds, skipping corrupt pairs without text
truncation and stopping at the first budget overflow. Older display messages stay
visible. This is a frontend learning policy, **not** a security guarantee. Backend
validation is independent and may trim more old pairs for token budgets.

HTTP 200:

```json
{ "answer": "Example synthetic answer.", "outcome": "answer" }
```

`answer` must be a nonblank string of at most 8,000 UTF-16 units, checked before
any normalization. The client preserves its exact whitespace. `outcome` is required:

| Outcome         | UI behavior                                                                  | Included in later context                      |
| --------------- | ---------------------------------------------------------------------------- | ---------------------------------------------- |
| `answer`        | Assistant text, “Answer” label                                               | Yes, with matching user text and within bounds |
| `refusal`       | Assistant text, “Scope guidance” label                                       | No                                             |
| `clarification` | Assistant text, “Clarification” label; user may need to restate the question | No                                             |
| `safety`        | Assistant text, emphasized “Safety guidance” label                           | No                                             |

These are all normal responses. The UI does not infer outcome from text, generate
replacement answers, expose policy internals or claim medical correctness. It
uses plain user text and, in Phase 5, [sanitized assistant Markdown](../learning/markdown-security.md).

Missing/unknown/null/wrong-type outcomes and empty/oversized/nonstring answers are
`invalid_response`. A Phase 3 `{ answer }` response is a **contract mismatch** and
fails validation; it is never treated as reviewed Phase 4 output. Unexpected extra
response metadata is discarded, while required fields must still pass validation.

On each explicit Send, included previous exchanges go through NestJS to the selected
cloud provider, including after a model switch. Switching alone sends no message.
There is no background transfer, fallback, provider memory or persistent guest chat.
Frontend clear does not erase provider-side data; retention depends on the provider.

## Error model

The public boundary rejects with `ChatApiError`, carrying a stable `kind`, a local
safe `message`, and optional HTTP `status`. No raw exception cause or server body
is shown or logged. The backend handoff documents a sanitized envelope:

```json
{
  "statusCode": 429,
  "code": "PROVIDER_RATE_LIMITED",
  "message": "The provider rate or quota limit was reached."
}
```

The frontend checks `response.ok` before parsing success JSON and maps HTTP status
without depending on that body. This also handles HTML proxy errors or differently
shaped route errors safely; it intentionally does not distinguish both 502 codes.

| HTTP / condition         | Local kind         | Meaning                                                          |
| ------------------------ | ------------------ | ---------------------------------------------------------------- |
| 400 / 413                | `invalid_request`  | Check message and refresh catalog.                               |
| 429                      | `rate_limit`       | Rate/quota reached; wait before a fresh submission.              |
| 502                      | `provider_failure` | Provider failed or returned an incomplete/invalid answer.        |
| 503                      | `unavailable`      | Service/provider temporarily unavailable.                        |
| 504                      | `provider_timeout` | Server reports provider timeout.                                 |
| Other non-2xx            | `http`             | Server could not complete this request.                          |
| Bad JSON or shape        | `invalid_response` | Invalid server response.                                         |
| Fetch TypeError          | `network`          | Server unreachable; may include DNS, CORS or connection failure. |
| Client deadline          | `timeout`          | Client stopped waiting.                                          |
| Caller cancellation      | `aborted`          | Clear, disposal or superseded catalog.                           |
| Other unexpected failure | `unexpected`       | Safe generic error.                                              |

The browser's online/offline events update a hint only. Online does not mean the
API is reachable; reconnect does not trigger sending, catalog retries or fallback.
Auth-expiry handling is outside this unauthenticated phase.

## Deadlines, cancellation and retry semantics

Catalog calls retain a **10-second** deadline. A turn has **70 seconds**, longer
than the backend's default **60-second total turn deadline**. The backend may make
up to three upstream calls; the frontend still makes exactly one HTTP request.
The previous 30-second frontend timeout covered Phase 3 only. If backend total
deadlines are raised, review `GENERATION_TIMEOUT_MS` together with proxy timeouts;
this frontend cannot discover server configuration automatically.

The API creates a controller for each call, links the owner's signal and races
fetch plus body reading against cancellation/deadline. The owner signal and
transport signal differ in identity but cancellation propagates. The race settles
even with a test transport that ignores abort. `finally` clears the deadline and
removes the relay listener; caller abort clears its deadline immediately too.

[useChat](../../src/features/chat/composables/useChat.ts) separately guards request
identity before success/error and finally updates. Pending is derived from turn state. It invalidates handles
before aborting: Clear cancels generation only, disposal cancels both requests, and
a new catalog load supersedes the previous one. An aborted browser
request does **not** prove the provider stopped or consumed no quota.

There are no automatic retries or retry-generation button. Phase 5 adds a Stop control
with [explicit partial-response semantics](chat-streaming.md). On failure
the accepted user record stays visible and the user can type a new message. That
is a new generation, potentially duplicating upstream work after an ambiguous
failure. Exactly-once behavior and idempotency are not promised.

## Verification and references

[API tests](../../src/features/chat/api/__tests__/chat.api.spec.ts) mock Fetch and
cover paths, body, signals, HTTP statuses, guards, malformed JSON, deadlines,
body-read timeout and cancellation. [Page tests](../../src/pages/__tests__/ChatPage.spec.ts)
exercise the actual transport with fake responses. No provider calls run in tests.

- [MDN: Fetch and HTTP errors](https://developer.mozilla.org/en-US/docs/Web/API/Fetch_API/Using_Fetch)
- [MDN: AbortController](https://developer.mozilla.org/en-US/docs/Web/API/AbortController)
- [Vite server proxy](https://vite.dev/config/server-options.html#server-proxy)
