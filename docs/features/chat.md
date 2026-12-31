# Guest and saved streaming chat

## Purpose and status

Phase 6 adds accounts and server-saved conversations to the Phase 5 reviewed
[SSE contract](../api/chat-streaming.md). One guest dialogue stays in memory and
is never uploaded on sign-in. The matching backend handoffs were inspected on
2026-12-22; frontend verification uses mocked HTTP/streams, not live cookies or providers.

## Accounts and saved conversation ownership

[useSession](../../src/features/auth/useSession.ts) is instantiated once by the page.
It owns a discriminated restoring/guest/authenticated/unavailable state and an
in-memory token closure. [AccountPanel](../../src/features/auth/AccountPanel.vue)
receives typed status/actions and owns form fields only. No private calls occur
before identity resolves. Successful identity changes and logout clear chat data,
drafts, pending work and summaries. Failed restoration offers retry or fresh guest mode.

[useSavedChats](../../src/features/chat/composables/useSavedChats.ts) owns summaries,
active summary/revision, pagination markers and CRUD/read lifetimes. It does not
store a second turn collection: validated pages merge into useChat's sole display
history through `replaceMessages`. This is a deliberate related-feature dependency
on the [conversations API](../../src/features/conversations/conversations.api.ts).
Auth remains independent; the page supplies an `Authorize` capability. The shared
HTTP module owns only domain-independent destination/deadline/error mechanics.

Session changes and saved-chat selection clear dialogue, drafts and generation
through `clearChat()`. The public model catalog has the page's lifetime: a pending
load continues through those resets. Restoration may finish before the catalog;
once both saved-chat loading and the catalog succeed, a valid draft can be sent
without a manual catalog retry.

[ConversationPanel](../../src/features/conversations/ConversationPanel.vue) uses typed
props/events for New, selection, rename, confirmed Delete and pagination. Loading
does not create a blank server row. A fresh authenticated view opens the newest
existing summary. List reloads preserve selection. Selection aborts the previous
read and ignores late completion/finally. Older pages prepend unique stable IDs;
MessageList measures before patching and adjusts scrollTop after `nextTick`.
Older revisions cannot replace a newer active revision. Titles/user text remain
plain text; saved assistant text uses the existing sanitized renderer and outcomes.

Every successful history load sets `olderTurnsBefore` to the returned `nextBefore`,
including a reload of the latest page. If another tab adds enough turns to create a
gap between loaded pages, subsequent older-page requests traverse that gap first.
For example, after loading exchanges 21–40 and reloading 61–80, the next pages are
41–60, 21–40 and 1–20. Already loaded exchanges remain visible and repeated IDs are
deduplicated. This may reread known pages, but keeps all saved exchanges reachable
without extra gap-tracking state or assumptions that sequence numbers are consecutive.

Saved submissions snapshot revision, UUID, model and text before appending once.
The account request contains no history; private context is assembled only by the
backend. Success advances the revision once and reloads saved data. Stop/failure
starts a separate authorized read matching clientTurnId. Missing results remain
incomplete with manual reload and explicit local dismissal. Navigation is blocked
until uncertain attempts are resolved/dismissed, keeping recovery IDs visible.
No generation automatically retries. Logout is always available while generating.

404 hides stale data and reloads the list; 409 loads the latest revision and asks
for explicit review before retry; 401 uses session recovery without write replay;
429 remains a quota/rate error. If the latest-page reload fails, `needsReload` keeps
Send and Save title blocked until that page loads successfully. Older pages remain
readable, but their success cannot clear the block: they may carry the current
server revision without including the latest changes. Transient failures retain
valid data. A failed list refresh cannot remove a completed reply. See the full
[session/API and recovery contract](../api/accounts-and-conversations.md) and
[Vue learning note](../learning/accounts-and-async-cleanup.md).

## Public boundaries and state ownership

| Boundary                                                              | Responsibility and contract                                                                                                                                                                                                   |
| --------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [ChatPage](../../src/pages/ChatPage.vue)                              | Calls `useChat()` once and composes controls, status and empty-slot content. No HTTP implementation.                                                                                                                          |
| [useChat](../../src/features/chat/composables/useChat.ts)             | Owns draft, associated messages/turn states, catalog, selected alias and connectivity hint per invocation; derives pending/error/context. Returns writable draft/selection refs, read-only state/computed values and actions. |
| [ChatInput](../../src/features/chat/components/ChatInput.vue)         | Required string model; pending/disabled/maxLength props; payload-free `submit` and `stop` events. Local IME state, initial focus and an exposed focus action for Clear. Draft remains parent-owned.                           |
| [ModelSelector](../../src/features/chat/components/ModelSelector.vue) | Required string model, read-only options and disabled prop. Native select with backend aliases and labels.                                                                                                                    |
| [MessageList](../../src/features/chat/components/MessageList.vue)     | Read-only messages; stable IDs; optional typed `empty` named slot. List remains mounted; the page announces concise status separately.                                                                                        |
| [MessageBubble](../../src/features/chat/components/MessageBubble.vue) | Read-only display record; plain user text / sanitized assistant Markdown, role, outcome label, timestamp, captured model label and per-turn error.                                                                            |
| [API module](../../src/features/chat/api/chat.api.ts)                 | Native Fetch, response guards, safe typed errors and deadlines; no Vue dependency.                                                                                                                                            |
| [Types](../../src/features/chat/types.ts)                             | Discriminated message/turn/outcome types, safe errors, catalog and metadata-free context DTOs.                                                                                                                                |

There is no global store, global context, duplicate writable history or browser persistence. Read-only
exposure discourages mutations outside actions; props do not authorize nested object
mutation. Only input and model selection have explicit two-way component bindings.

## User interaction and lifecycle

1. Mount loads the catalog once. The textarea is editable during loading, failure and
   generation; sending requires a configured selection and valid draft. Catalog retry
   and refresh are manual. Loading and error states are distinct from an empty catalog.
2. The raw draft limit is 2,000 UTF-16 code units, including whitespace. Over-limit input
   stays editable instead of being silently truncated. Count and validation describe
   the textarea. The parent action independently checks length, blank input and pending.
3. The form prevents navigation and emits `submit`. Enter sends, Shift+Enter retains
   newlines, repeats do not send. Composition state, `isComposing` and key code 229
   guard IME confirmation. `v-model` retains Vue's native composition handling.
4. The composable captures trimmed text, model metadata and a copy of computed prior
   context **before** adding one pending user message and an empty waiting assistant record. Its UUID also identifies the
   turn. Pending derives from that user record immediately, blocking a second send
   before Vue patches disabled controls. Only the accepted draft clears; users can
   edit the next draft while waiting. Model selection/refresh stay disabled while pending.
5. Start changes waiting to delivering; deltas accumulate outside Vue and flush at most
   once per animation frame. After complete plus validated EOF, remaining text flushes
   synchronously and the existing assistant becomes completed with the public outcome.
   Errors mark the user failed and assistant incomplete, retaining reviewed partial text.
   Stop flushes, marks cancelled and aborts. Empty cancellation shows a compact stopped
   label. None of these paths fabricate success, append duplicate records or retry.
6. Clear invalidates and aborts generation, clears dialogue, draft and generation error,
   and retains the catalog/selection. An initial catalog load or refresh continues with
   its loading/error state intact. Failed catalog refresh stays an error until manually
   recovered. Old generation results cannot append or reset newer pending state.
7. `onScopeDispose` flushes and marks active delivery cancelled, aborts both requests,
   cancels pending animation frames and removes online/offline listeners. Guards also ignore non-cooperative fake API completions.
   Remount/reload starts a separate empty conversation.

The input initially focuses only if the document body still owns focus. Clear explicitly
returns focus through its narrow exposed method (the textarea stays mounted). Answers,
model loading and failures never refocus it. MessageList is a keyboard-focusable scroll
region. A post-flush watcher follows new text only when the reader was within 64 px of
the bottom; scrolling upward preserves position. Scrolling is immediate, with no smooth
animation, also respecting reduced-motion preferences. The post-flush watcher handles new delivery; a separate pre-flush watcher plus
nextTick preserves the viewport when saved history is prepended. Neither is deep.

## Context and turn representation

The existing flat list is the only writable conversation collection. User and
assistant records share `turnId`; a user owns `result.status` (`pending`, `completed`
or `failed`/`cancelled`), while assistant owns text and delivery status (`waiting`,
`delivering`, `completed`, `failed`, `cancelled`). Only a completed assistant has outcome.
`isPending`, `isDelivering`, `isCancelled`, latest `error`, `isEmpty`, `canClear`, `canSend`, `context` and
`contextPairCount` are computed. Controllers are ordinary closure variables.

The pure [context helper](../../src/features/chat/conversation-context.ts) checks
adjacent matching complete pairs and emits fresh DTOs. It skips unfinished,
non-answer and corrupt pairs, then selects the newest eligible suffix up to 4 pairs
and 24,000 UTF-16 units. User/assistant bounds are 2,000/8,000; no text truncation.
The UI count describes the next client request, not guaranteed provider context;
the server may trim more. Excluded clarification turns require a restated question.
See [the selection and privacy guide](../learning/conversation-context.md).

The message list is not a live region: a separate polite atomic status announces
waiting, delivering, received, stopped, failure or reset without rereading the history. Outcome
labels and errors remain available in normal reading order. No fake progress steps.

## Security and limitations

Assistant Markdown passes through [the dedicated trust boundary](../learning/markdown-security.md):
raw HTML disabled, images rendered as escaped alt text, HTTP(S)-only links, then a narrow
DOMPurify policy before v-html. User content and errors use interpolation. Partial
Markdown uses the same policy and an incomplete marker. Provider review is a separate
boundary and does not guarantee HTML safety or medical correctness.

No guest content is persisted in localStorage, IndexedDB or a server history endpoint.
The backend receives the current message and eligible prior pairs, including after a
model switch. Browser abort cannot guarantee provider cancellation or data deletion.
The UI truthfully waits during backend review, with no fabricated progress/tokens.

[Phase 2 mock](../../src/features/chat/mocks/mock-reply.ts) remains a deterministic
**test fixture only** (600 ms, `sleep`, `skincare`, `/error`). A test helper adapts it to
fake HTTP responses. Runtime code never imports it, and `/error` has no special
meaning in the real application. There is no user-selectable mock mode.

Accounts and multiple saved chats are implemented; unbounded model context,
browser persistence and an offline app shell are not. No virtualization is introduced. Offline events
show a hint; generation requires connectivity. The document grows with messages.

## Manual smoke test (requires separate authorization for inference)

1. Configure the matching backend account/database setup, then start that backend and this frontend as described in the [README](../../README.md).
   Confirm catalog loading/empty/error behavior without submitting a message.
2. Only after explicit developer authorization and available non-paid quota, select
   each configured provider in turn. Use synthetic “What is niacinamide?” then
   “How often is it typically used?”. Inspect Network: second POST has exactly one
   prior pair plus the separate current message and selected alias. Record the actual
   outcome; live models are not deterministic fixtures.
3. With the same authorization, send a benign out-of-scope question such as “What is
   the capital of France?”. Confirm a returned `refusal` renders as guidance, not an
   HTTP failure, and its whole pair is absent from the next POST.
4. After a completed answer, change models: no POST until explicit Send. That next
   request carries the eligible prior pairs to the newly selected provider.
5. Clear during a pending response, then send a fresh synthetic question. Expect empty
   prior context, preserved model selection, focus on the composer and no stale result.
   Clear stops browser waiting; it does not guarantee stopped provider work/billing.
6. Stop before start and during reviewed delivery. Verify cancelled/incomplete labels,
   preserved text, one request only and exclusion from later history. Scroll upward
   during delivery; your reading position should remain. Inspect HTTPS links and inert
   HTML-like user/model text. Confirm final text survives a terminal arriving before RAF.
7. For deterministic faults/outcomes, use the existing mocked tests. Check viewport
   wrapping, keyboard/OS IME and screen-reader announcements manually when available.

Do not make paid calls or use personal medical data. UI and mock tests do not establish
model safety. A running backend is not evidence that its provider accounts have quota.

## Verification and learning

- [Parser tests](../../src/features/chat/api/__tests__/sse-parser.spec.ts) and
  [stream API tests](../../src/features/chat/api/__tests__/chat-stream.spec.ts): byte/frame
  splits, UTF-8, ordering, terminal validation, bounds, HTTP/SSE failures and reader cleanup.
- [Markdown tests](../../src/features/chat/components/__tests__/markdown.spec.ts): DOM-aware
  URL, HTML, image and partial/final formatting checks.
- [Context tests](../../src/features/chat/__tests__/conversation-context.spec.ts): pair
  ordering/eligibility, exact UTF-16 bounds, corrupt records, no mutation or splitting.
- [Root smoke test](../../src/app/__tests__/App.spec.ts): real component tree, warnings,
  labels, temporary chat and initial controls with fake Fetch.
- [Component tests](../../src/features/chat/components/__tests__/components.spec.ts):
  models/emits, disable rules, focus, props, empty slot and inert markup-like text.
- [Page tests](../../src/pages/__tests__/ChatPage.spec.ts): catalog lifecycle/recovery,
  exact requests, optimistic append, keyboard/IME, limits, duplicate prevention,
  HTTP failure, no retry/fallback, clear, reload-equivalent remount and offline hint.
- [Composable tests](../../src/features/chat/composables/__tests__/useChat.spec.ts):
  per-instance ownership, captured selection, supersession and ignored late results.
- [API tests](../../src/features/chat/api/__tests__/chat.api.spec.ts): validation,
  error categories, cancellation and deadlines. Mock fixture regression tests remain.

Run the repository's typecheck, lint, format check, noninteractive tests and build.
jsdom does not validate native OS IME, screen-reader behavior or visual layout.
See [fundamentals](../learning/vue-fundamentals.md),
[component communication](../learning/vue-component-communication.md),
[composables](../learning/vue-composables.md) and
[reactivity and effects](../learning/vue-reactivity.md).

## Phase 6 verification

[Session tests](../../src/features/auth/__tests__/useSession.spec.ts) cover restore,
shared refresh, bounded replay, account change, late login/refresh and logout failure.
[Form tests](../../src/features/auth/__tests__/AccountPanel.spec.ts) cover focus,
Unicode limits, secret clearing and payload shape.
[Saved boundary tests](../../src/features/conversations/__tests__/conversations.api.spec.ts)
reject malformed/duplicate/unordered pages and unsafe destinations.
[Page tests](../../src/pages/__tests__/saved-conversations.spec.ts) cover guest-to-account
transition, CRUD, revisions, outcomes, Stop/EOF/deadline reconciliation, paging,
competing selection, scroll anchoring, late logout and distinct HTTP errors.
All use synthetic fixtures. jsdom scroll assertions use explicit element geometry;
they do not prove real-browser layout, native IME or screen-reader behavior.
See the README for actual command results and remaining integration limits.
