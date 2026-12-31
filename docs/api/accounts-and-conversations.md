# Accounts and saved conversations — Phase 6

## Handoff and browser setup

Read-only inspection on 2026-12-22 found the separate backend's canonical
`docs/api/auth.md`, `docs/api/conversations.md` and `docs/api/chat-streaming.md`.
The frontend follows them. The truncated task pagination shapes are resolved to
`nextCursor: string | null` and `nextBefore: number | null`, as specified there.
No material contract mismatch was found. Backend code was not changed. Tests here
mock HTTP/streams; actual cookies, database commits, proxy behavior and inference
have **not** been observed in a browser during this phase.

Open `http://localhost:5173` consistently. Keep the existing Vite `/api` proxy to
`http://127.0.0.1:3000`; it changes Host, not the incoming browser Origin. Configure
the backend's `FRONTEND_ORIGIN=http://localhost:5173` and
`AUTH_COOKIE_SECURE=false` for that loopback HTTP setup, following its own setup
and database instructions. HTTPS uses Secure cookies. Do not mix browser hostnames.
Production requires a same-origin `/api` reverse proxy; `vite preview` has no proxy.

All four auth POSTs use `credentials: 'include'`, JSON,
`X-Requested-With: HealthBeautyAI`, and browser-set Origin. Refresh/logout send
`{}`. The browser handles the HttpOnly refresh cookie, scoped to `/api/auth`;
JavaScript neither reads it nor receives a refresh secret in JSON. Bearer requests
use `credentials: 'omit'`, no custom auth header and a closure-owned access token.
Both transports reject redirects. API destinations are fixed relative paths;
no token-bearing external destination can be configured through UI input.

## Session contract

| Method / path             | Request                  | Success                              |
| ------------------------- | ------------------------ | ------------------------------------ |
| POST `/api/auth/register` | `{email,password}`       | 201 session body, cookie             |
| POST `/api/auth/login`    | `{email,password}`       | 200 session body, cookie             |
| POST `/api/auth/refresh`  | `{}` plus browser cookie | 200 session body, replacement cookie |
| POST `/api/auth/logout`   | `{}` plus browser cookie | 204, no JSON; repeatable             |
| GET `/api/auth/me`        | Bearer                   | 200 `{user:{id,email}}`              |

Session body: `{user:{id,email}, accessToken, expiresIn}`. UUID identity, validated
email, nonempty token and positive finite lifetime are checked at the boundary.
Expiry uses the server's seconds; the client does not parse JWT claims. Email is
trimmed/lowercased, validated and capped at 254 characters. The canonical backend
applies **15–128 Unicode code points to both login and registration passwords**.
Passwords retain spaces and are never trimmed/truncated. Confirmation is client-only.

Initial refresh 401 means guest; network/infrastructure failure means unavailable
identity, with private UI hidden until deliberate retry or a fresh guest view.
Login 401 has generic local copy and never triggers refresh. Registration 409 is
also generic. 400, 403 and 429 have distinct local explanations; server error text
is never rendered. Auth/CRUD requests have a 10-second total deadline, including
JSON reading, starting when the HTTP request begins, and 204 is never parsed.

`useSession` shares one refresh promise, refreshes within 30 seconds of expiry
before protected work, and permits at most one protected **GET** replay after 401.
The user and local `sessionVersion` must remain the same. Writes/streams recover the
session on 401 but never replay. A different refresh identity clears private state
and requires deliberate restoration. Failed second GETs do not refresh again.

Cookie mutations serialize in-tab and use the same-origin Web Lock
`health-beauty-auth-cookie` when supported. After reaching the front of the in-tab
queue, each mutation waits at most 10 seconds for that lock. A timeout cancels the
queued lock request so it cannot start an auth write later. A failed refresh then
exposes Retry session and Continue as guest; neither action runs automatically.
Acquiring the lock clears the waiting timer, and the HTTP request receives its own
10-second deadline. The in-tab queue still waits for an already started cookie
mutation to settle before starting the next one. Unmount cancels pending lock waits
and requests and clears their timers. No cross-tab token channel exists.
Without Web Locks, tabs can race refresh rotation; rejection requires deliberate
recovery, never a loop. Locks do not broadcast logout: another tab discovers it
at its next protected operation. Already submitted server work and network-level
cookie effects cannot be undone by an in-memory session-version check.

Logout clears local identity, token, messages, draft, summaries and active work
immediately; its cookie POST waits behind a pending cookie mutation. Late login or
refresh cannot restore local UI. Failed remote logout shows an explicit warning
and retry: local clearing does not establish server revocation.

## Saved records and endpoints

A summary is `{id,title,revision,createdAt,updatedAt}`: UUID, trimmed title of
1–100 UTF-16 units, nonnegative revision, ISO UTC timestamps. A turn is
`{clientTurnId,sequence,message,answer,outcome,modelId,createdAt}`. Sequence is
positive, increases chronologically and may have gaps after renames. All four
outcomes remain displayable; historical public model aliases remain visible even
if removed from the current catalog. Runtime guards reject malformed pages,
duplicate IDs, unordered sequences, over-limit content and invalid markers.

| Method / path                           | Request                            | Success                                                         |
| --------------------------------------- | ---------------------------------- | --------------------------------------------------------------- |
| POST `/api/conversations`               | `{}` (server neutral title)        | 201 summary                                                     |
| GET `/api/conversations?cursor=…`       | Omit marker initially              | `{items:Summary[],nextCursor:string \| null}`                   |
| GET `/api/conversations/{id}?before=…`  | Exclusive sequence, omit initially | `{conversation:Summary,turns:Turn[],nextBefore:number \| null}` |
| PATCH `/api/conversations/{id}`         | `{title,expectedRevision}`         | Updated summary                                                 |
| DELETE `/api/conversations/{id}`        | No body                            | 204                                                             |
| POST `/api/conversations/{id}/messages` | Private body below                 | Phase 5 JSON or negotiated SSE                                  |

Every route is bearer-protected. Ownership comes from the server session, never a
client owner ID. Missing/foreign conversations both return 404. Stale revision or
duplicate turn ID returns 409. List pages contain at most 20 summaries ordered by
updatedAt descending, UUID descending on ties. Turn pages contain at most 20 turns
in chronological order; `nextBefore` equals their oldest sequence when more remain.
Page merging deduplicates stable IDs and never applies an older summary revision.

## Separate request builders

Illustrative aliases below stand for the **current selected catalog entry**.

Guest `POST /api/chat/message`:

```json
{ "message": "What is a moisturizer?", "modelId": "catalog-alias", "history": [] }
```

Account `POST /api/conversations/{id}/messages`:

```json
{
  "message": "What is a moisturizer?",
  "modelId": "catalog-alias",
  "clientTurnId": "778f170d-b3c6-418d-8cea-07bb192650e4",
  "expectedRevision": 0
}
```

The account body contains only those four fields. A fresh UUID identifies each
intentional send; no history, owner, token, answer or outcome enters the body.
Only the backend builds private context from up to four newest eligible completed
answer pairs, chronological and within 24,000 UTF-16 units, then its token budget.
The frontend does not derive private context from visible pages. Guest selection
still uses the existing context helper. Both keep the conservative 2,000-unit raw
draft cap and trim on send; saved public answers are nonblank and at most 8,000.

The UI requests SSE with `Accept: text/event-stream`, using one shared
[transport/parser](../../src/features/chat/api/chat.api.ts). JSON remains a backend
option and the existing guest JSON API is retained; the UI does not silently
fallback to JSON or guest. [Phase 5 framing](chat-streaming.md), review waiting,
incremental UTF-8, total 70-second deadline and terminal checks are unchanged.
`requestId` identifies delivery; `clientTurnId` identifies the saved exchange.

## Commit, Stop and reconciliation

A saved pair commits before response headers/bytes. Stop aborts local delivery;
observed cancellation before commit skips persistence, but commit may win. Neither
side can promise that stopping prevents provider charges.

1. A send snapshots the local account version, conversation, revision, alias and UUID.
2. The pending pair appears once. Token freshness is checked before dispatch.
3. Complete + EOF finalizes it once and advances the local revision by one.
4. Success or uncertain failure triggers a separate authorized newest-page read.
5. A matching clientTurnId replaces the local pair with the full saved result.
   Other loaded pages remain. List ordering refreshes without changing selection.

A missing result is inconclusive: retain the visibly incomplete local attempt and
allow manual reload. No generation retry occurs. The UI requires dismissal or
resolution before navigating away from an uncertain attempt, avoiding silent loss
of that recovery ID. Dismissal is local and does not delete any committed turn.
A new question is permitted after a successful revision reload and gets a new ID.
Logout/account change skips old-account reconciliation entirely.

404 hides stale data and refreshes the list; known missing IDs are excluded from
automatic selection to avoid repeated reads of a stale list entry. 409 reloads
current data and requires an explicit reviewed retry. If that reload also fails,
rename remains disabled until a successful reload; the UI does not claim success. Transient read errors retain
valid data; a list-only error never removes a completed answer.

## Sources and verification boundary

- [Auth boundary](../../src/features/auth/auth.api.ts), [session owner](../../src/features/auth/useSession.ts)
- [Saved API](../../src/features/conversations/conversations.api.ts), [saved coordinator](../../src/features/chat/composables/useSavedChats.ts)
- [Page HTTP/stream tests](../../src/pages/__tests__/saved-conversations.spec.ts), [session tests](../../src/features/auth/__tests__/useSession.spec.ts)
- [Fetch credentials](https://developer.mozilla.org/en-US/docs/Web/API/Fetch_API/Using_Fetch), [Set-Cookie](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Set-Cookie), [Web Locks](https://developer.mozilla.org/en-US/docs/Web/API/Web_Locks_API)

These fixtures prove frontend requests and state transitions, not database isolation,
HttpOnly/SameSite behavior, multiple real browser tabs or actual provider billing.
