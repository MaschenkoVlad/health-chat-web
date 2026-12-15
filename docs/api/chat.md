# Chat REST contract

## Status and routing

Phase 3 frontend implements the agreed target below. It uses native Fetch through
[chat.api.ts](../../src/features/chat/api/chat.api.ts), with no Vue dependency or
provider SDK. All browser requests use relative `/api` paths on the frontend origin.
[Vite](../../vite.config.ts) proxies that prefix unchanged to `http://127.0.0.1:3000`
in development. There is no `VITE_API_BASE_URL`, key, prompt or frontend secret.

The separate local backend source was inspected on 2026-12-07: its controller and
DTO support `GET /api/chat/models` and optional `modelId` on POST. At inspection,
its README and API guide still described Phase 2A (Groq only, message-only body).
This is a backend documentation mismatch; no backend files were changed. The
frontend follows this agreed Phase 3 contract, including empty catalogs, without
assuming that every server deployment has upgraded. Live integration is unverified.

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

## Message request and answer

```http
POST /api/chat/message
Content-Type: application/json

{"message":"What is a moisturizer?","modelId":"gemini-default"}
```

HTTP 200:

```json
{ "answer": "Example synthetic answer." }
```

The client always sends the selected ID even though older clients may omit it.
It serializes exactly these two fields, capturing both at acceptance. Neither the
visual message list nor roles, history or system instructions leave through this
request. Changing models affects future requests only. There is no fallback.

The raw draft limit remains 2,000 UTF-16 code units including whitespace, as in
Phase 2; only accepted text is trimmed. The inspected backend counts Unicode code
points after trimming, so the frontend limit is deliberately more conservative for
surrogate pairs and boundary whitespace. Empty/whitespace-only input is blocked.

An answer must be a nonblank string; surrounding whitespace is trimmed. Malformed
JSON, nonobjects, missing/nonstring/empty answers are `invalid_response`. Safe
refusal text in `answer` is a normal assistant response, not a frontend error.
All answer text remains plain text, including markup-like content.

## Error model

The public boundary rejects with `ChatApiError`, carrying a stable `kind`, a local
safe `message`, and optional HTTP `status`. No raw exception cause or server body
is shown or logged. The inspected backend documents a sanitized envelope:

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

Catalog calls have a **10-second** deadline; generation has **30 seconds**, longer
than the inspected backend's default **20-second** generation timeout. If backend
timeouts are raised, review `GENERATION_TIMEOUT_MS` together with proxy timeouts;
this frontend cannot discover server configuration automatically.

The API creates a controller for each call, links the owner's signal and races
fetch plus body reading against cancellation/deadline. The owner signal and
transport signal differ in identity but cancellation propagates. The race settles
even with a test transport that ignores abort. `finally` clears the deadline and
removes the relay listener; caller abort clears its deadline immediately too.

[useChat](../../src/features/chat/composables/useChat.ts) separately guards request
identity before success, error and pending-state updates. It invalidates handles
before aborting on clear/disposal or catalog supersession. An aborted browser
request does **not** prove the provider stopped or consumed no quota.

There are no automatic retries, Stop button or retry-generation button. On failure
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
